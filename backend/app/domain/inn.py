"""Проверка ИНН по контрольным разрядам (10 знаков — юрлицо, 12 — ИП)."""

import re

_W10 = (2, 4, 10, 3, 5, 9, 4, 6, 8)
_W11 = (7, 2, 4, 10, 3, 5, 9, 4, 6, 8)
_W12 = (3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8)


def _check(digits: list[int], weights: tuple[int, ...]) -> int:
    return sum(w * d for w, d in zip(weights, digits, strict=False)) % 11 % 10


def is_valid_inn(value: str) -> bool:
    if not re.fullmatch(r"\d{10}|\d{12}", value or ""):
        return False
    d = [int(c) for c in value]
    if len(d) == 10:
        return _check(d, _W10) == d[9]
    return _check(d, _W11) == d[10] and _check(d, _W12) == d[11]
