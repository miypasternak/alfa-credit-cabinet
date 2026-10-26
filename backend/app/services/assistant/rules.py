"""Помощник в базовом режиме — на правилах (порт frontend/src/mocks/assistant.ts).

Помощник НЕ принимает кредитных решений: он подбирает продукт как ориентир, объясняет термины
и пересказывает уже принятое решение по заявке. Все цифры считаются здесь, детерминированно.
"""

import re
from dataclasses import dataclass, field

from app.domain.decision import counter_amount_at
from app.domain.finance import clamp, monthly_payment
from app.domain.status_meta import STATUS_META, fmt_money
from app.models import Application, Product
from app.schemas.catalog import RecommendationOut, RecommendRequest
from app.services.catalog import PURPOSE_LABELS, recommend


@dataclass
class RulesReply:
    message: str
    suggestions: list[str]
    recommendation: RecommendationOut | None = None
    intent: str = "fallback"
    facts: list[str] = field(default_factory=list)  # проверенные факты для LLM


PURPOSE_WORDS: list[tuple[str, re.Pattern[str]]] = [
    (
        "equipment",
        re.compile(r"оборудован|станок|станк|техник|транспорт|грузовик|машин|кофемашин|печь|печи|автомобил|лизинг"),
    ),
    ("payroll_taxes", re.compile(r"зарплат|налог|ндс|ндфл|енп|взнос")),
    ("cash_gap", re.compile(r"разрыв|не хватает|задерж|отсрочк|пока клиент|до поступлен")),
    ("contracts", re.compile(r"контракт|тендер|госзаказ|маркетплейс|поставк|заказчик")),
    ("stock", re.compile(r"закуп|товар|сырь|сезон|зерн|партия|запас|склад")),
    ("expansion", re.compile(r"открыть|точк|расшир|филиал|ремонт помещ|новое направлен|развит")),
]

GLOSSARY: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"овердрафт"),
        "Овердрафт — это резерв на расчётном счёте. Если денег не хватает на платёж, банк доплачивает, а долг гасится автоматически из ближайших поступлений. Проценты начисляются только за дни, когда вы пользовались деньгами.",
    ),
    (
        re.compile(r"кредитн\w* лини"),
        "Кредитная линия — это одобренный лимит, из которого вы берёте деньги частями (траншами), когда они нужны. Возвращаете — лимит снова доступен. Проценты — только на использованную часть.",
    ),
    (
        re.compile(r"долгов\w* нагрузк"),
        "Долговая нагрузка — доля выручки, которая уходит на платежи по всем кредитам. Мы считаем безопасным, когда все платежи не превышают 40% месячной выручки — тогда бизнес выдержит задержку оплаты от клиентов.",
    ),
    (
        re.compile(r"бки|кредитн\w* истори"),
        "Бюро кредитных историй хранит данные о ваших кредитах и платежах. Мы запрашиваем её только с вашего согласия, которое вы даёте в заявке.",
    ),
    (
        re.compile(r"пэп|подпис"),
        "Договор подписывается простой электронной подписью прямо в кабинете: вы подтверждаете согласие паролем от кабинета. Визит в банк не нужен.",
    ),
    (
        re.compile(r"залог|обеспечен"),
        "Оборотный кредит до 10 млн ₽, овердрафт и кредитная линия — без залога. Для инвестиционного кредита обеспечением выступает само приобретаемое оборудование или недвижимость.",
    ),
    (
        re.compile(r"досрочн"),
        "Досрочно погасить кредит можно в любой день без комиссий — полностью или частично. После частичного погашения уменьшится платёж или срок.",
    ),
    (
        re.compile(r"аннуитет|график платеж"),
        "Платежи равные (аннуитет): каждый месяц одна и та же сумма. В начале в ней больше процентов, к концу — больше основного долга. Весь график виден в разделе «Кредиты».",
    ),
    (
        re.compile(r"ставк"),
        "Ставка зависит от продукта и оценки бизнеса: в каталоге указана минимальная, итоговая — в решении по заявке. Она фиксируется в договоре на весь срок.",
    ),
]

# Вопрос-определение: словарь проверяется раньше остального
DEFINITION = re.compile(r"что такое|что значит|что означает|как работает|\bчем\b.{0,60}\bотлича|\bотличи[ея]\b")
# Вопрос о статусе. Слова целиком: «долго» не должно срабатывать на «долговая нагрузка»
STATUS_QUESTION = re.compile(
    r"\bстатус|где (моя )?заявк|что с заявк|\bпроисходит\b|сколько (ещё |еще )?ждать|\bдолго\b"
    r"|когда (будет )?(решени|ответ|деньги)|почему такое решени"
)

_WORD_TERMS = {"полгода": 6, "два года": 24, "три года": 36}


@dataclass
class Parsed:
    amount: int | None = None
    term_months: int | None = None
    purpose: str | None = None


def parse_request(text: str) -> Parsed:
    """Сумма, срок и цель из свободного текста: «2 млн на оборудование, верну за 2 года»."""
    t = text.lower().replace(" ", " ")
    term = None
    if m := re.search(r"(\d+)\s*(мес|месяц)", t):
        term = int(m[1])
    elif m := re.search(r"(\d+)\s*(год|года|лет)", t):
        term = int(m[1]) * 12
    elif "полгода" in t:
        term = 6
    elif re.search(r"(на|за|в течение)\s+год", t):
        term = 12
    else:
        term = next((v for k, v in _WORD_TERMS.items() if k in t), None)

    amount = None
    cleaned = re.sub(r"(\d+)\s*(мес\w*|год\w*|лет)", " ", t)
    if m := re.search(r"(\d+(?:[.,]\d+)?)\s*(млн|миллион\w*|м\b|тыс\w*|т\.р|к\b|k\b)?", cleaned):
        v = float(m[1].replace(",", "."))
        unit = m[2] or ""
        if re.match(r"^(млн|миллион|м)", unit):
            amount = round(v * 1_000_000)
        elif re.match(r"^(тыс|т\.р|к|k)", unit):
            amount = round(v * 1_000)
        elif v >= 10_000:
            amount = round(v)
    purpose = next((p for p, rx in PURPOSE_WORDS if rx.search(t)), None)
    # нереалистичные значения не ломают подбор — просто считаем, что их не назвали
    if amount is not None and not 0 < amount <= 1_000_000_000:
        amount = None
    if term is not None and not 0 < term <= 120:
        term = None
    return Parsed(amount, term, purpose)


# ------------------------------------------------------------------ разговорные фразы

_GREETING = re.compile(
    r"^\s*(привет\w*|здравствуй\w*|добр(ый|ое|ого)\s+(день|дня|вечер|вечера|утро|утра|времени\s+суток)"
    r"|доброе\s+утро|хай|hello|hi|салют|приветствую)\b[\s,.!]*",
    re.I,
)
_POLITE = re.compile(
    r"^\s*(подскажите|скажите|пожалуйста|будьте\s+добры|можно\s+вопрос|у\s+меня\s+вопрос|вопрос)\b[\s,.:!?]*", re.I
)
_THANKS = re.compile(r"^\s*(большое\s+)?(спасибо|благодарю|благодарим|спс|сенкс|thanks|thank\s+you)\b[\s,.!)]*", re.I)
_ACK = re.compile(
    r"^\s*(понятно|ясно|ок|окей|хорошо|отлично|супер|класс|ладно|договорились|принято|вс[её]\s+(понятно|ясно))\b[\s,.!)]*",
    re.I,
)
_BYE = re.compile(r"\b(пока|до\s+свидания|всего\s+доброго|до\s+встречи|хорошего\s+дня|удачи)\b", re.I)
_WHO = re.compile(r"кто\s+ты|ты\s+кто|ты\s+(бот|человек|робот|живой)|с\s+кем\s+я\s+(говорю|общаюсь)|как\s+тебя\s+зовут")
_CAN = re.compile(
    r"что\s+(ты\s+)?(умеешь|можешь)|чем\s+(ты\s+)?(можешь\s+)?помо(чь|жешь)|что\s+ты\s+делаешь|для\s+чего\s+ты"
)

# ------------------------------------------------------------------ вопросы

_CATALOG = re.compile(
    r"(какие|какой|что)\s+(у\s+вас\s+|вы\s+)?(есть\s+)?(кредит|продукт|предлага|предложени|вариант|виды|тип)"
    r"|(список|перечень|линейк)\w*\s+(продукт|кредит)|какие\s+бывают\s+кредит|чем\s+(банк|вы)\s+може\w*\s+помочь"
)
_NEED_REVOLVING = re.compile(
    r"время\s+от\s+времени|периодическ|иногда\s+(нужн|не\s+хватает)|когда\s+(понадоб|будут\s+нужн)"
    r"|по\s+мере\s+(необходим|надобн)|возобновля|постоянно\s+(нужн|не\s+хватает)|частями|траншам|регулярно\s+нужн"
)
_OFFER_EXPLAIN = re.compile(
    r"объясн|расскаж|что\s+(мне\s+|вы\s+)?(предлага|предложил)|какие\s+условия|что\s+за\s+предложени|в\s+ч[её]м\s+суть"
    r"|выгодн|подробн|расшифру|что\s+это\s+значит|простыми\s+словами|что\s+(мне\s+)?делать|что\s+дальше"
    r"|стоит\s+ли\s+(принять|соглаша)|принимать\s+ли|предложени"
)
_COMPARE = re.compile(r"\bчем\b.{0,60}\bотлича|отличи[ея]|разниц|сравни|что\s+лучше|\bили\b|\bvs\b")
_DOCS = re.compile(r"(какие|нужны\s+ли|что\s+за)\s+(\w+\s+)?документ|документы\s+нужны|какие\s+бумаги|справк")
_REQUIREMENTS = re.compile(
    r"требовани|кому\s+(дают|выда)|(могу|можно|смогу)\s+ли\s+(я\s+)?(получить|взять|оформить)|подхожу\s+ли"
    r"|кто\s+может\s+(получить|взять)|условия\s+(получения|выдачи)|одобрят\s+ли|дадут\s+ли"
    r"|(мне|нам|ип|ооо)\b.{0,20}\b(тоже\s+)?(дадут|выдадут|одобрят)\b"
)
_SPEED = re.compile(
    r"как\s+быстро|сколько\s+(по\s+времени\s+)?(рассматр|ждать\s+решени)|срок\s+рассмотрени|за\s+сколько"
)

# Продукты в вопросах: определение собирается из каталога (цифры — всегда актуальные)
PRODUCT_TERMS: list[tuple[str, re.Pattern[str]]] = [
    ("working_capital", re.compile(r"оборотн\w*(\s+кредит)?|оборотк")),
    ("investment", re.compile(r"инвестиц\w*(\s+кредит)?")),
    ("credit_line", re.compile(r"кредитн\w*\s+лини|\bлини[яюи]\b")),
    ("overdraft", re.compile(r"овердрафт")),
]
_PRODUCT_GLOSSARY_KEYS = {"овердрафт": "overdraft", "кредитн": "credit_line"}

EXTRA_GLOSSARY: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"кассов\w*\s+разрыв"),
        "Кассовый разрыв — это когда платить нужно раньше, чем придут деньги от клиентов: зарплата и поставщи"
        "ки не ждут, а оплата задерживается. Прогноз по вашему счёту на 3 месяца — на главной, в блоке «Прогноз денег на счёте»: "
        "там видно, хватит ли запаса, и какой овердрафт закроет нехватку.",
    ),
    (
        re.compile(r"контрпредложени|предложени\w*\s+на\s+других\s+условиях|другие\s+условия"),
        "Контрпредложение — это когда запрошенную сумму одобрить не получилось, но банк предлагает безопасный для бизнеса "
        "вариант: меньшую сумму или более длинный срок. Срок вы выбираете сами, а принять или отказаться можно в карточке "
        "предложения — без штрафов.",
    ),
    (
        re.compile(r"предодобр"),
        "Предодобренная сумма — ориентир, сколько банк, скорее всего, готов дать по оборотам на счёте и текущим платежам "
        "по кредитам. Это не окончательное решение: точные условия будут после проверки заявки.",
    ),
    (
        re.compile(r"переплат"),
        "Переплата — сколько вы отдадите банку сверх суммы кредита за весь срок, то есть проценты. Чем короче срок, "
        "тем меньше переплата, но выше ежемесячный платёж.",
    ),
    (
        re.compile(r"поручител|поручительств"),
        "Поручитель — человек или компания, которые обещают вернуть кредит, если заёмщик не сможет. Для оборотного кредита "
        "до 10 млн ₽, овердрафта и кредитной линии поручители не нужны.",
    ),
    (
        re.compile(r"ежемесячн\w*\s+платеж|ежемесячн\w*\s+платёж|какой\s+(будет\s+)?платеж|какой\s+(будет\s+)?платёж"),
        "Ежемесячный платёж зависит от суммы, срока и ставки. Он одинаковый весь срок (аннуитет). Мы следим, чтобы все "
        "платежи по кредитам были не больше 40% месячной выручки — так бизнес выдержит задержки оплат.",
    ),
]

DOCS_TEXT = (
    "Обычно документы не нужны: данные компании мы берём из ЕГРЮЛ и ФНС, а выручку — по оборотам на счёте в банке. "
    "Если бизнесу меньше года или выручка идёт через другие банки, попросим бухгалтерскую отчётность или выписку — "
    "их можно загрузить прямо в заявке."
)
REQUIREMENTS_TEXT = (
    "Главное, на что смотрит банк: нет просрочек больше 90 дней и долгов по налогам, платежи по всем кредитам — не больше "
    "40% месячной выручки, компания действующая. Бизнесу меньше года тоже можно подать заявку — её посмотрит специалист "
    "и попросит пару документов. Точный ответ — после проверки заявки, данные подставятся автоматически."
)


def product_conditions(p: Product) -> str:
    pledge = "нужен залог — обычно само приобретаемое имущество" if p.requires_pledge else "без залога"
    return (
        f"Условия: от {fmt_money(p.min_amount)} до {fmt_money(p.max_amount)}, срок {p.min_term_months}–"
        f"{p.max_term_months} мес., ставка от {float(p.rate_from)}%, {pledge}, решение {p.decision_time}."
    )


def product_definition(p: Product) -> str:
    """Объяснение продукта: понятный текст из словаря (если есть) или описание из каталога + точные условия."""
    human = next((text for rx, text in GLOSSARY if rx.pattern.startswith(_HUMAN_KEY.get(p.code, "\0"))), None)
    if human:
        return f"{human} {product_conditions(p)}"
    feats = "; ".join(f[0].lower() + f[1:].rstrip(".") for f in (p.features or []))
    return (
        f"«{p.title}» — {p.tagline[0].lower() + p.tagline[1:]}. {product_conditions(p)} Особенности: {feats}. "
        f"Подходит: {p.recommended_for[0].lower() + p.recommended_for[1:]}."
    )


_HUMAN_KEY = {"overdraft": "овердрафт", "credit_line": "кредитн"}


def definitions(t: str, products: list[Product]) -> list[str]:
    """Все термины из вопроса — продукты из каталога и словарь. Порядок — как в вопросе."""
    by_code = {p.code: p for p in products}
    found: list[tuple[int, str]] = []
    seen: set[str] = set()
    for code, rx in PRODUCT_TERMS:
        m = rx.search(t)
        if m and code in by_code and code not in seen:
            seen.add(code)
            found.append((m.start(), product_definition(by_code[code])))
    for rx, text in [*GLOSSARY, *EXTRA_GLOSSARY]:
        m = rx.search(t)
        if not m:
            continue
        # «овердрафт» и «кредитная линия» уже объяснены из каталога — общий текст не дублируем
        if any(k in rx.pattern and _PRODUCT_GLOSSARY_KEYS[k] in seen for k in _PRODUCT_GLOSSARY_KEYS):
            continue
        if text not in (x for _, x in found):
            found.append((m.start(), text))
    return [x for _, x in sorted(found)]


COMPARE_NOTES = {
    frozenset(
        {"overdraft", "credit_line"}
    ): "Коротко: овердрафт — «подушка» на счёте на дни, когда денег не хватает, гасится "
    "сам из выручки; кредитная линия — лимит под регулярные расходы и контракты, берёте траншами на нужный срок.",
    frozenset(
        {"working_capital", "credit_line"}
    ): "Коротко: оборотный кредит — вся сумма сразу на разовую задачу; кредитная "
    "линия — лимит, из которого берёте частями, когда нужно.",
    frozenset({"working_capital", "investment"}): "Коротко: оборотный кредит — на товар и текущие расходы, до 3 лет; "
    "инвестиционный — на оборудование, транспорт и помещения, до 7 лет, обеспечение — само имущество.",
}

GREET_TEXT = [
    "Добрый день! Я финансовый помощник: подберу кредит под задачу бизнеса, объясню условия и подскажу по заявке. "
    "С чем помочь?",
    "Здравствуйте! Расскажите, на что нужны деньги, — подберу подходящий продукт и посчитаю платёж. Или спросите про "
    "условия и заявку.",
]
THANKS_TEXT = [
    "Пожалуйста, рад был помочь! Если появятся вопросы по заявке или условиям — я здесь.",
    "Всегда пожалуйста! Обращайтесь, если понадобится что-то посчитать или объяснить.",
]
BYE_TEXT = ["Хорошего дня и успехов бизнесу! Если что — я рядом, в кабинете."]
WHO_TEXT = (
    "Я финансовый помощник в кабинете: подбираю продукт под задачу, объясняю термины и решение по заявке, считаю платёж. "
    "Решения по кредиту принимает банк — я помогаю в них разобраться. Отвечаю по данным банка, цифры не придумываю."
)
ACK_TEXT = [
    "Отлично! Если захотите посчитать другой вариант или оформить заявку — просто напишите.",
    "Хорошо! Я рядом, если понадобится.",
]

FALLBACK_TEXT = [
    "Не совсем понял вопрос. Опишите задачу своими словами — на что нужны деньги, сколько и когда сможете вернуть, — "
    "и я подберу продукт. Ещё могу объяснить термины и решение по заявке.",
    "Давайте уточню: вам нужно подобрать финансирование, разобраться в условиях или узнать, что с заявкой? "
    "Например: «Нужно 1,5 млн на закупку товара, верну за год».",
]
FALLBACK_REPEAT = (
    "Похоже, я неправильно вас понимаю — извините. Попробуйте так: «Нужно 2 млн на оборудование на 2 года», "
    "«Что такое кредитная линия?» или «Что с моей заявкой?». Или выберите вопрос ниже."
)
GUARD_TEXT = {
    "gibberish": "Не совсем понял сообщение. Расскажите, на что нужны деньги, или спросите про условия — подскажу.",
    "injection": "Я помогаю только с финансированием бизнеса и работаю по правилам банка. Чем могу помочь: подобрать "
    "кредит, объяснить условия или рассказать про заявку?",
    "abuse": "Понимаю, что что-то может раздражать. Давайте разберёмся по делу: расскажите, что не получается, — "
    "помогу с заявкой или условиями.",
    "offtopic": "С этим, к сожалению, не помогу — я отвечаю только на вопросы о финансировании бизнеса. Могу подобрать "
    "кредит, посчитать платёж или объяснить решение по заявке.",
}
PII_NOTE = "Пожалуйста, не отправляйте в чат номера карт и документов — я их скрыл. "

DEFAULT_SUGGESTIONS = [
    "Нужно 2 млн на оборудование, верну за 2 года",
    "Какие у вас есть кредиты?",
    "Что такое кредитная линия?",
]


def _pick(variants: list[str], turn: int) -> str:
    return variants[turn % len(variants)]


def _app_suggestions(app: Application | None) -> list[str]:
    if app is None:
        return DEFAULT_SUGGESTIONS
    if app.offer and app.status in ("APPROVED", "COUNTER_OFFER"):
        return [
            "Объясни условия простыми словами",
            "Что если взять на максимальный срок?",
            "Чем рискую, если откажусь?",
        ]
    if app.status == "REJECTED":
        return ["Почему отказ?", "Как подготовиться к новой заявке?"]
    return ["Что сейчас происходит с заявкой?", "Сколько ещё ждать?"]


def strip_courtesy(t: str) -> tuple[str, set[str]]:
    """Убирает приветствие, «подскажите», «спасибо», «понятно» в начале. Возвращает остаток и что было убрано."""
    seen: set[str] = set()
    for _ in range(4):
        for name, rx in (("greet", _GREETING), ("polite", _POLITE), ("thanks", _THANKS), ("ack", _ACK)):
            m = rx.match(t)
            if m and m.end() > 0:
                seen.add(name)
                t = t[m.end() :]
    return t.strip(" ,.!?)"), seen


def guard_reply(kind: str, app: Application | None) -> RulesReply:
    return RulesReply(GUARD_TEXT[kind], _app_suggestions(app), intent=f"guard_{kind}")


def reply(
    message: str,
    *,
    company_name: str | None,
    products: list[Product],
    app: Application | None,
    last_app: Application | None,
    history: list[str] | None = None,
    last_reply: str | None = None,
) -> RulesReply:
    """history — прошлые сообщения клиента (новые в конце): для уточнений вроде «А если на 2 года?».
    last_reply — прошлый ответ помощника: чтобы не повторять один и тот же общий ответ."""
    del company_name  # в ответах не называем компанию: звучит как робот, а у ИП это ФИО
    turn = len(history or [])
    t_full = message.lower()
    t, courtesy = strip_courtesy(t_full)

    # 0. Вежливые фразы без вопроса: «Добрый день», «Спасибо, всё понятно», «До свидания»
    if not t or _BYE.fullmatch(t):
        if t:
            return RulesReply(_pick(BYE_TEXT, turn), [], intent="smalltalk")
        if "thanks" in courtesy:
            return RulesReply(_pick(THANKS_TEXT, turn), _app_suggestions(app)[:2], intent="smalltalk")
        if "ack" in courtesy:
            return RulesReply(_pick(ACK_TEXT, turn), _app_suggestions(app)[:2], intent="smalltalk")
        return RulesReply(_pick(GREET_TEXT, turn), _app_suggestions(app), intent="smalltalk")
    if _WHO.search(t) or _CAN.search(t):
        return RulesReply(WHO_TEXT, _app_suggestions(app), intent="smalltalk")

    # 1. Явный вопрос-определение или сравнение («Что такое оборотный кредит?», «Чем овердрафт отличается от линии?»)
    defs = definitions(t, products)
    if defs and (DEFINITION.search(t) or _COMPARE.search(t)):
        codes = frozenset(code for code, rx in PRODUCT_TERMS if rx.search(t))
        text = "\n\n".join(defs)
        if len(codes) >= 2 and codes in COMPARE_NOTES:
            text += "\n\n" + COMPARE_NOTES[codes]
        return RulesReply(
            text,
            ["Какой вариант подойдёт мне?", "Какие у вас есть кредиты?"],
            intent="compare" if len(defs) >= 2 else "glossary",
            facts=[text],
        )

    # 2. Предложение банка на странице заявки: «Объясни, что мне предлагают»
    if app is not None and app.offer and app.status in ("APPROVED", "COUNTER_OFFER") and _OFFER_EXPLAIN.search(t):
        return _offer_explanation(app)

    # 3. Вопросы о конкретной заявке (страница заявки)
    if app is not None and app.decision and re.search(r"почему|причин|меньше|отказ", t):
        d = app.decision
        neg = "\n".join(f"• {r['text']}" for r in d.get("reasons", []) if r["kind"] == "negative")
        advice = "\n".join(f"• {a}" for a in d.get("advice", []))
        msg = d["explanation"]
        if neg:
            msg += f"\n\nЧто повлияло:\n{neg}"
        if advice:
            msg += f"\n\nЧто можно сделать:\n{advice}"
        counter = (app.offer or {}).get("kind") == "counter"
        return RulesReply(
            msg,
            ["Что если взять на максимальный срок?", "Чем рискую, если откажусь?"]
            if counter
            else ["Как подготовиться к новой заявке?"],
            intent="explain_decision",
            facts=[msg],
        )
    if app is not None and app.offer and re.search(r"срок|месяц|дольше|максимальн", t):
        o = app.offer
        term = parse_request(message).term_months or o["maxTermMonths"]
        tt = int(clamp(term, o["minTermMonths"], o["maxTermMonths"]))
        if o["kind"] == "counter":
            amount = counter_amount_at(
                o["maxMonthlyPayment"], o["rate"], o["requestedAmount"], o["maxAmount"], app.product.spec(), tt
            )
        else:
            amount = o["amount"]
        pay = monthly_payment(amount, tt, o["rate"])
        msg = f"При сроке {tt} мес. доступно {fmt_money(amount)}, платёж — около {fmt_money(pay)} в месяц."
        if tt != term:
            msg += f" Срок можно выбрать в диапазоне {o['minTermMonths']}–{o['maxTermMonths']} мес."
        msg += " Срок выбирается ползунком в предложении."
        return RulesReply(msg, ["Почему сумма меньше запрошенной?"], intent="offer_term", facts=[msg])
    if app is not None and app.offer and re.search(r"рискую|откажусь|отказаться|если откаж", t):
        o = app.offer
        msg = (
            f"Если откажетесь, заявка №{app.number} закроется, а предложение ({fmt_money(o['amount'])} "
            f"на {o['termMonths']} мес.) перестанет действовать. Штрафов и платы нет. Подать новую заявку можно в любой "
            "момент — данные подставятся автоматически, но она пройдёт проверку заново, в том числе новый запрос "
            "в бюро кредитных историй; много запросов подряд немного снижают оценку."
        )
        return RulesReply(msg, ["Что если взять на максимальный срок?"], intent="decline_risk", facts=[msg])
    if re.search(r"подготов|повысить шанс|что улучшить|что сделать, чтобы", t):
        target = app or last_app
        advice = list((target.decision or {}).get("advice", [])) if target is not None else []
        if not advice:
            advice = [
                "Проводите выручку через расчётный счёт в банке — по оборотам мы оцениваем доход без документов",
                "Погасите просрочки и долги по налогам: это самые сильные стоп-факторы",
                "Следите, чтобы все платежи по кредитам были не больше 40% месячной выручки",
                "Не подавайте много заявок в разные банки подряд — каждая видна в кредитной истории",
            ]
        msg = "Что поможет при следующей заявке:\n" + "\n".join(f"• {a}" for a in advice)
        return RulesReply(msg, ["Что такое долговая нагрузка?"], intent="prepare", facts=[msg])
    if STATUS_QUESTION.search(t):
        target = app or last_app
        if target is None:
            return RulesReply(
                "У вас пока нет заявок. Расскажите, на что нужны деньги — подберу продукт.",
                ["Нужно 2 млн на закупку товара", "Не хватает денег на зарплату"],
                intent="status",
            )
        meta = STATUS_META[target.status]
        msg = (
            f"Заявка №{target.number} ({target.product.title}, {fmt_money(target.amount)}): "
            f"{meta.title.lower()}. {meta.hint}"
        )
        if meta.eta:
            msg += f" Обычно это занимает {meta.eta}."
        if target.processing_note:
            msg += f" Сейчас: {target.processing_note}."
        return RulesReply(msg, [], intent="status", facts=[msg])

    # 4. Каталог, документы, требования, скорость решения
    if _CATALOG.search(t):
        lines = [
            f"• {p.title} — {p.tagline[0].lower() + p.tagline[1:]}; {fmt_money(p.min_amount)}–{fmt_money(p.max_amount)}, "
            f"ставка от {float(p.rate_from)}%"
            for p in products
        ]
        msg = (
            "Для бизнеса у нас четыре продукта:\n"
            + "\n".join(lines)
            + "\n\nРасскажите, для какой задачи нужны деньги, — подскажу, что подойдёт."
        )
        return RulesReply(
            msg,
            ["Чем овердрафт отличается от кредитной линии?", "Нужно 2 млн на оборудование, верну за 2 года"],
            intent="catalog",
            facts=[msg],
        )
    if _DOCS.search(t):
        return RulesReply(DOCS_TEXT, _app_suggestions(app)[:2], intent="docs", facts=[DOCS_TEXT])
    if _REQUIREMENTS.search(t):
        return RulesReply(
            REQUIREMENTS_TEXT,
            ["Что такое долговая нагрузка?", "Какие у вас есть кредиты?"],
            intent="requirements",
            facts=[REQUIREMENTS_TEXT],
        )
    if _SPEED.search(t):
        msg = (
            "Решение обычно быстрое: "
            + "; ".join(f"{p.title.lower()} — {p.decision_time}" for p in products)
            + ". Если сумма большая или бизнесу меньше года, заявку посмотрит специалист — обычно до 1 рабочего дня."
        )
        return RulesReply(msg, ["Какие документы нужны?"], intent="speed", facts=[msg])

    # 5. Словарь для коротких вопросов без суммы («Нужен ли залог?», «Какая ставка?», «А залог нужен?»)
    p = parse_request(message)
    question = "?" in t_full or re.match(
        r"^\s*(а\s+)?(нужен|нужна|нужно|какая|какой|какие|как|можно|сколько|чем|что|зачем|есть\s+ли)\b", t
    )
    if defs and question and not p.amount:
        text = "\n\n".join(defs)
        return RulesReply(
            text, ["Подбери продукт под мою задачу", "Какие у вас есть кредиты?"], intent="glossary", facts=[text]
        )

    # 6. Потребность без суммы: «деньги нужны время от времени»
    if _NEED_REVOLVING.search(t) and not p.amount:
        by = {x.code: x for x in products}
        line, od = by.get("credit_line"), by.get("overdraft")
        parts = []
        if line:
            parts.append(
                f"Если деньги нужны время от времени, удобнее всего кредитная линия: банк открывает лимит "
                f"(от {fmt_money(line.min_amount)}), вы берёте из него частями, когда нужно, и платите проценты только за использованную часть "
                f"(ставка от {float(line.rate_from)}%)."
            )
        if od:
            parts.append(
                f"Если не хватает на несколько дней — на зарплату или налоги, пока клиенты не заплатили, — подойдёт овердрафт: "
                f"он гасится сам из поступлений (до {fmt_money(od.max_amount)}, ставка от {float(od.rate_from)}%)."
            )
        parts.append("Сколько примерно нужно и на какие расходы? Подберу точнее и посчитаю платёж.")
        msg = " ".join(parts)
        return RulesReply(
            msg,
            ["Чем овердрафт отличается от кредитной линии?", "Нужна кредитная линия на 3 млн"],
            intent="need",
            facts=[msg],
        )

    # 3. Подбор продукта. Уточнение («А если на 2 года?», «а 3 млн?») дополняет прошлую задачу из диалога
    if (p.term_months or p.amount) and not p.purpose:
        for prev_text in reversed(history or []):
            prev = parse_request(prev_text)
            if prev.purpose or prev.amount:
                p = Parsed(p.amount or prev.amount, p.term_months or prev.term_months, prev.purpose)
                break
    if p.purpose or p.amount:
        rec = recommend(
            RecommendRequest(purpose=p.purpose or "other", amount=p.amount, term_months=p.term_months), products
        )
        understood = ", ".join(
            x
            for x in (
                p.purpose and f"цель — {PURPOSE_LABELS[p.purpose].lower()}",
                p.amount and f"сумма — {fmt_money(p.amount)}",
                p.term_months and f"срок — {p.term_months} мес.",
            )
            if x
        )
        why = rec.why[0].lower() if rec.why else "подходит под задачу"
        msg = (
            f"Понял задачу: {understood.rstrip('.')}. Рекомендую «{rec.product_title}» — {why}. "
            "Это ориентир: точные условия будут в решении по заявке."
        )
        facts = [
            msg,
            f"Расчёт: {rec.product_title}, {fmt_money(rec.amount)} на {rec.term_months} мес., ставка от {rec.rate}%, "
            f"платёж около {fmt_money(rec.monthly_payment)} в месяц.",
            *rec.why,
        ]
        return RulesReply(
            msg,
            [
                "А если на 2 года?" if not p.term_months else "Чем отличается от кредитной линии?",
                "Что такое овердрафт?",
            ],
            recommendation=rec,
            intent="recommend",
            facts=facts,
        )

    # 8. Не понял: без шаблонного повтора, с подсказками по странице
    repeat = last_reply is not None and (last_reply in FALLBACK_TEXT or last_reply == FALLBACK_REPEAT)
    return RulesReply(FALLBACK_REPEAT if repeat else _pick(FALLBACK_TEXT, turn), _app_suggestions(app))


def _offer_explanation(app: Application) -> RulesReply:
    o = app.offer or {}
    pay, term, amount = o["monthlyPayment"], o["termMonths"], o["amount"]
    overpay = max(0, pay * term - amount)
    if o.get("kind") == "counter":
        neg = next((r["text"] for r in (app.decision or {}).get("reasons", []) if r["kind"] == "negative"), None)
        why = (
            f"Сумма меньше, потому что {neg[0].lower() + neg[1:].rstrip('.')}: платёж по запрошенной сумме был бы выше "
            f"безопасного уровня {fmt_money(o['maxMonthlyPayment'])} в месяц."
            if neg
            else f"Сумма меньше запрошенной, чтобы платёж не превышал безопасный уровень {fmt_money(o['maxMonthlyPayment'])} в месяц."
        )
        msg = (
            f"Вы просили {fmt_money(o['requestedAmount'])} на {o['requestedTermMonths']} мес. Банк предлагает "
            f"{fmt_money(amount)} на {term} мес. под {o['rate']}%: платёж около {fmt_money(pay)} в месяц, переплата за весь срок "
            f"— около {fmt_money(overpay)}. {why} Срок можно выбрать от {o['minTermMonths']} до {o['maxTermMonths']} мес. "
            "ползунком: чем длиннее срок, тем больше доступная сумма. Принять или отказаться можно в карточке предложения — "
            "отказ ничего не стоит."
        )
        sug = ["Что если взять на максимальный срок?", "Чем рискую, если откажусь?"]
    else:
        msg = (
            f"Банк одобрил {fmt_money(amount)} на {term} мес. под {o['rate']}%: платёж около {fmt_money(pay)} в месяц, "
            f"переплата за весь срок — около {fmt_money(overpay)}. Досрочно погасить можно в любой день без комиссий. "
            "Чтобы получить деньги, примите условия и подпишите договор прямо в кабинете."
        )
        sug = ["Можно ли погасить досрочно?", "Чем рискую, если откажусь?"]
    return RulesReply(msg, sug, intent="offer_explain", facts=[msg])
