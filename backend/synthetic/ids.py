"""Синтетические реквизиты с корректными контрольными суммами: ИНН (10/12 знаков), ОГРН (13) и ОГРНИП (15)."""

import random

from app.domain.inn import _W10, _W11, _W12, _check


def inn_legal(rnd: random.Random, region: str = "77") -> str:
    body = [int(c) for c in region] + [rnd.randrange(10) for _ in range(7)]
    return "".join(map(str, body)) + str(_check(body, _W10))


def inn_person(rnd: random.Random, region: str = "77") -> str:
    body = [int(c) for c in region] + [rnd.randrange(10) for _ in range(8)]
    c11 = _check(body, _W11)
    c12 = _check([*body, c11], _W12)
    return "".join(map(str, body)) + f"{c11}{c12}"


def ogrn(rnd: random.Random, region: str, year: int, *, person: bool) -> str:
    """ОГРН: 1 + год + регион + номер + контрольная цифра; ОГРНИП: 3 + … (15 знаков)."""
    yy = f"{year % 100:02d}"
    if person:
        body = "3" + yy + region + "".join(str(rnd.randrange(10)) for _ in range(9))
        return body + str(int(body) % 13 % 10)
    body = "1" + yy + region + "".join(str(rnd.randrange(10)) for _ in range(7))
    return body + str(int(body) % 11 % 10)


def valid_ogrn(value: str) -> bool:
    if len(value) == 13 and value.isdigit():
        return int(value[:12]) % 11 % 10 == int(value[12])
    if len(value) == 15 and value.isdigit():
        return int(value[:14]) % 13 % 10 == int(value[14])
    return False
