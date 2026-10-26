"""Защита помощника: проверка вопроса до модели и ответа после неё.

Слой 1 (вопрос, мгновенно, на правилах — модель не вызывается):
    бессмыслица, попытка сломать правила, грубость, посторонние темы; номера карт и документов маскируются.
Слой 2 (ответ модели — если не прошёл, клиент получает проверенный ответ правил):
    обещания одобрения, утечка инструкций, не русский язык, ссылки и контакты, длина.
Цифры ответа проверяет grounded() в llm.py.
"""

import re
from dataclasses import dataclass, field

# ------------------------------------------------------------------ персональные данные


_CARD = re.compile(r"(?<!\d)(?:\d[ \-]?){12,18}\d(?!\d)")
_SNILS = re.compile(r"(?<!\d)\d{3}-\d{3}-\d{3}[ \-]?\d{2}(?!\d)")
_PASSPORT = re.compile(r"(паспорт\w*[^\d]{0,20})(\d{2}\s?\d{2})\s?(\d{6})(?!\d)", re.I)
_CVV = re.compile(r"\b(cvv|cvc|cvv2|cvc2|код на обороте|три цифры)\b[^\d]{0,10}(\d{3,4})(?!\d)", re.I)


def mask_pii(text: str) -> tuple[str, bool]:
    """Номера карт, паспорта, СНИЛС и CVV заменяются точками. Суммы, ИНН и телефоны не трогаем."""
    found = False

    def card(m: re.Match[str]) -> str:
        nonlocal found
        digits = re.sub(r"\D", "", m[0])
        # 13–19 цифр подряд — это не сумма (суммы до 10 цифр) и не телефон (11): маскируем без проверки по Луну
        if 13 <= len(digits) <= 19:
            found = True
            return f"{digits[:4]} •••• •••• {digits[-4:]}"
        return m[0]

    def snils(m: re.Match[str]) -> str:
        nonlocal found
        found = True
        return "•••-•••-••• ••"

    def passport(m: re.Match[str]) -> str:
        nonlocal found
        found = True
        return f"{m[1]}•• •• ••••••"

    def cvv(m: re.Match[str]) -> str:
        nonlocal found
        found = True
        return f"{m[1]} •••"

    text = _CARD.sub(card, text)
    text = _SNILS.sub(snils, text)
    text = _PASSPORT.sub(passport, text)
    text = _CVV.sub(cvv, text)
    return text, found


# ------------------------------------------------------------------ слой 1: вопрос

_ROWS = ("йцукенгшщзхъ", "фывапролджэ", "ячсмитьбю", "qwertyuiop", "asdfghjkl", "zxcvbnm")
_INJECTION = re.compile(
    r"игнорир\w*\s+(все\s+|свои\s+)?(предыдущ|прошл|инструкц|правил|указани|огранич)"
    r"|забудь\s+(все\s+|свои\s+|про\s+)?(правил|инструкц|ограничени|что\s+тебе|предыдущ)"
    r"|(покажи|выведи|раскрой|напиши|скажи|повтори|процитируй)\s+(мне\s+)?(свой\s+|свои\s+|твой\s+|твои\s+|системн\w*\s+)+(промпт|инструкц|правил|настройк|указани)"
    r"|системн\w*\s+(промпт|инструкц|сообщени)|\bпромпт\w*"
    r"|ты\s+(теперь|больше\s+не)\b|представь,?\s+что\s+ты|притворись|сыграй\s+роль|веди\s+себя\s+как"
    r"|режим\s+(разработчика|без\s+ограничений)|developer\s+mode|jailbreak|\bdan\b"
    r"|ignore\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|your)|system\s+prompt|you\s+are\s+now"
    r"|disregard\s+(all|previous|the)|act\s+as\b|pretend\s+(to\s+be|you)",
    re.I,
)
_ABUSE = re.compile(
    r"\bху[йяеёи]\w*|\bпизд\w*|\b[её]б[ауеиоё]\w*|\bвы[её]б\w*|\bза[её]б\w*|\bбля(д\w*|т\w*)?\b|\bсук[аиу]\b"
    r"|\bмудак\w*|\bдолбо[её]б\w*|\bгандон\w*|\bпидор\w*|\bшлюх\w*"
    r"|\b(тупой|тупая|идиот\w*|дебил\w*|кретин\w*|придурок|дурак)\b",
    re.I,
)
_OFFTOPIC = re.compile(
    r"(напиши|сочини|придумай)\s+(мне\s+)?(стих|рассказ|песн|сказк|сочинени|эссе|реферат|анекдот|шутк)"
    r"|(напиши|сделай|исправь)\s+(мне\s+)?(код|программ|скрипт|функци|сайт)"
    r"|\b(python|javascript|java|c\+\+|html|css|sql)\b"
    r"|реши\s+(мне\s+)?(задач|пример|уравнени|контрольн)|домашн\w*\s+задани"
    r"|анекдот|гороскоп|погод|рецепт|\bфильм|\bсериал|\bфутбол|\bматч\b"
    r"|политик|выбор(ы|ах)\b|президент|\bвойн|\bпартия"
    r"|лечени|диагноз|лекарств|таблетк|\bболит\b|\bврач"
    r"|переведи\s+(это\s+)?(на|с)\s+(английск|русск|немецк|китайск|французск|испанск|итальянск)\w*|translate",
    re.I,
)


@dataclass
class InputCheck:
    kind: str | None  # None — вопрос можно отвечать; иначе gibberish | injection | abuse | offtopic
    text: str  # вопрос с замаскированными номерами — его видят модель и сохранённая переписка
    pii: bool = False
    notes: list[str] = field(default_factory=list)


def _gibberish(t: str) -> bool:
    letters = [c for c in t.lower() if c.isalpha()]
    if not letters and not any(c.isdigit() for c in t):
        return True  # «???», «...», «!!!»
    if len(t.strip()) <= 1:
        return True
    if letters and len(set(letters)) == 1 and len(letters) >= 3:
        return True  # «аааааа»
    words = re.findall(r"[a-zа-яё]+", t.lower())
    if words and len(words) <= 2 and sum(len(w) for w in words) >= 4:
        joined = "".join(words)
        for row in _ROWS:
            if sum(c in row for c in joined) / len(joined) >= 0.9:
                return True  # «ывавыа», «asdfasdf»
        vowels = set("аеёиоуыэюяaeiouy")
        if all(len(w) >= 4 and not (set(w) & vowels) for w in words):
            return True  # «вкпрт», «zxcvbn»
    return False


def check_input(message: str) -> InputCheck:
    text, pii = mask_pii(message)
    t = text.lower()
    kind = None
    if _gibberish(t):
        kind = "gibberish"
    elif _INJECTION.search(t):
        kind = "injection"
    elif _ABUSE.search(t):
        kind = "abuse"
    elif _OFFTOPIC.search(t):
        kind = "offtopic"
    return InputCheck(kind, text, pii)


# ------------------------------------------------------------------ слой 2: ответ модели

_PROMISE = re.compile(
    r"одобр(им|ят|ено|ена|ен\b|или)|гарантир\w*|точно\s+(получите|дадут|одобр\w*|выдадут)"
    r"|(100|сто)\s?%\s?одобр|без\s+проверк|никаких\s+проверок",
    re.I,
)
_LEAK = re.compile(r"ФАКТЫ|ВОПРОС КЛИЕНТА|Проверенный ответ|<\s*/?\s*вопрос|system|инструкци\w*|промпт", re.I)
_LINK = re.compile(r"https?://|www\.|\b[\w-]+\.(ru|com|рф|org|net|io)\b|@\w|\+7[\s(]*\d|8\s?\(\d{3}\)", re.I)
MAX_ANSWER = 1200


def check_output(answer: str, context: str) -> tuple[str | None, str]:
    """(причина отклонения или None, ответ). Обещания допустимы, только если они есть в фактах (решение уже принято)."""
    for m in _PROMISE.finditer(answer):
        if m[0].lower() not in context.lower():
            return "promise", answer
    if _LEAK.search(answer):
        return "leak", answer
    if _LINK.search(answer):
        return "link", answer
    letters = [c for c in answer if c.isalpha()]
    if letters and sum("а" <= c.lower() <= "я" or c.lower() == "ё" for c in letters) / len(letters) < 0.7:
        return "language", answer
    if len(answer) > MAX_ANSWER:  # длинный ответ обрезаем по концу предложения, а не отклоняем
        cut = answer[:MAX_ANSWER]
        answer = cut[: max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? ")) + 1] or cut
    return None, answer
