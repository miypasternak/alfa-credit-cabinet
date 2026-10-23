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


def reply(
    message: str,
    *,
    company_name: str | None,
    products: list[Product],
    app: Application | None,
    last_app: Application | None,
    history: list[str] | None = None,
) -> RulesReply:
    """history — прошлые сообщения клиента в этом диалоге (новые в конце): для уточнений вроде «А если на 2 года?»."""
    t = message.lower()

    # 1. Вопросы о конкретной заявке (страница заявки)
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
    if re.search(
        r"статус|где (моя )?заявк|что с заявк|происходит|сколько (ещё |еще )?ждать|долго|когда (будет )?(решени|ответ|деньги)|почему такое решени",
        t,
    ):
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

    # 2. Словарь: «что такое…», а также короткие вопросы без суммы («Нужен ли залог?», «Какая ставка?»)
    p = parse_request(message)
    question = "?" in t or re.match(
        r"^\s*(нужен|нужна|нужно ли|какая|какой|какие|как|можно ли|сколько|чем|что|зачем)\b", t
    )
    if re.search(r"что такое|чем отлича|как работает|что значит|зачем", t) or (question and not p.amount):
        for rx, text in GLOSSARY:
            if rx.search(t):
                return RulesReply(
                    text,
                    ["Подбери продукт под мою задачу", "Что такое кредитная линия?"],
                    intent="glossary",
                    facts=[text],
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

    return RulesReply(
        f"Я помогу подобрать финансирование{f' для {company_name}' if company_name else ''} и объясню термины. "
        "Опишите задачу своими словами: на что нужны деньги, сколько и когда сможете вернуть.",
        [
            "Нужно 2 млн на оборудование, верну за 2 года",
            "Клиенты платят с задержкой, не хватает на зарплату",
            "Что такое кредитная линия?",
        ],
    )
