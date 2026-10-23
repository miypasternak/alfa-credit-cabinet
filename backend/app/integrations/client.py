"""Клиент внешних систем: таймауты, повторы с нарастающей задержкой, короткий кэш,
адаптеры «формат поставщика → наш формат» (anti-corruption layer).

Сейчас все системы имитирует сервис mock_services. Чтобы подключить настоящий источник,
достаточно заменить URL и адаптер конкретной системы — остальной код не меняется.
"""

import asyncio
import logging
import time
from datetime import date
from typing import Any

import httpx

from app.core.config import get_settings
from app.domain.scoring import TurnoverPoint
from app.integrations.models import Account, BkiLoan, BkiReport, Registry, TransparentBusiness

log = logging.getLogger(__name__)

SYSTEM_NAMES = {
    "egrul": "ЕГРЮЛ/ЕГРИП",
    "bki": "бюро кредитных историй",
    "fns": "ФНС «Прозрачный бизнес»",
    "core": "автоматизированная банковская система",
    "ocr": "сервис распознавания документов",
}


class IntegrationError(Exception):
    """Внешняя система недоступна после всех повторов."""

    def __init__(self, system: str, reason: str):
        super().__init__(f"{system}: {reason}")
        self.system = system
        self.reason = reason


class SourcesClient:
    def __init__(self, http: httpx.AsyncClient, *, retries: int = 2, cache_ttl_s: int = 30):
        self.http = http
        self.retries = retries
        self.cache_ttl_s = cache_ttl_s
        self._cache: dict[str, tuple[float, Any]] = {}

    def invalidate(self, prefix: str) -> None:
        for key in [k for k in self._cache if k.startswith(prefix)]:
            del self._cache[key]

    async def _get(self, system: str, path: str, *, allow_404: bool = False, fresh: bool = False) -> Any:
        return await self._request("GET", system, path, allow_404=allow_404, fresh=fresh)

    async def _request(
        self, method: str, system: str, path: str, *, json: Any = None, allow_404: bool = False, fresh: bool = False
    ) -> Any:
        key = f"{system}:{path}"
        cacheable = method == "GET" and self.cache_ttl_s > 0
        if cacheable and not fresh and (hit := self._cache.get(key)) and hit[0] > time.monotonic():
            return hit[1]
        last = "unknown"
        for attempt in range(self.retries + 1):
            try:
                r = await self.http.request(method, path, json=json)
                if r.status_code == 404 and allow_404:
                    data = None
                elif r.status_code >= 500:
                    last = f"HTTP {r.status_code}"
                    raise httpx.HTTPStatusError(last, request=r.request, response=r)
                else:
                    r.raise_for_status()
                    data = r.json()
                if cacheable:
                    self._cache[key] = (time.monotonic() + self.cache_ttl_s, data)
                return data
            except httpx.HTTPStatusError as e:
                if e.response.status_code < 500:  # 4xx — повтор не поможет
                    raise IntegrationError(system, f"HTTP {e.response.status_code}") from e
                last = f"HTTP {e.response.status_code}"
            except (httpx.TimeoutException, httpx.TransportError) as e:
                last = type(e).__name__
            if attempt < self.retries:
                delay = 0.2 * 2**attempt  # 0.2 c, 0.4 c, …
                log.warning(
                    f"integration_retry {system} attempt={attempt + 1} reason={last}",
                    extra={"event": "integration_retry"},
                )
                await asyncio.sleep(delay)
        raise IntegrationError(system, last)

    # ------------------------------------------------------------------ адаптеры

    async def registry(self, inn: str, *, fresh: bool = False) -> Registry:
        d = await self._get("egrul", f"/egrul/{inn}", fresh=fresh)
        name: str = d["name_short"]
        legal_form = "ИП" if len(inn) == 12 else "АО" if name.startswith(("АО", "ПАО")) else "ООО"
        return Registry(
            inn=d["inn"],
            ogrn=d["ogrn"],
            name=name,
            full_name=d["name_full"],
            legal_form=legal_form,
            director=d["director"]["fio"],
            okved=d["okved"]["code"],
            okved_name=d["okved"]["name"],
            address=d["address"],
            registered_at=date.fromisoformat(d["reg_date"]),
            status="active" if d["status"] == "ДЕЙСТВУЮЩЕЕ" else "liquidating",
        )

    async def bki(self, inn: str, *, fresh: bool = False) -> BkiReport:
        d = await self._get("bki", f"/bki/{inn}", fresh=fresh)
        loans = [
            BkiLoan(
                creditor=x["creditor"],
                type=x["type"],
                amount=x["amount"],
                outstanding=x["outstanding"],
                monthly_payment=x["monthly_payment"],
                max_overdue_days=x["max_overdue_days"],
                opened_at=date.fromisoformat(x["opened_at"]),
            )
            for x in d["loans"]
        ]
        return BkiReport(
            score=d["score"], inquiries_90d=d["inquiries_90d"], max_overdue_days=d["max_overdue_days"], loans=loans
        )

    async def transparent(self, inn: str, *, fresh: bool = False) -> TransparentBusiness:
        d = await self._get("fns", f"/fns/transparent/{inn}", fresh=fresh)
        return TransparentBusiness(
            mass_address=d["mass_address"],
            tax_arrears=d["tax_arrears"],
            employees=d["employees"],
            disqualified_director=d["disqualified_director"],
        )

    async def account(self, inn: str, *, fresh: bool = False) -> Account | None:
        """None — компания не обслуживается в банке (нет счёта)."""
        d = await self._get("core", f"/core-banking/accounts/{inn}", allow_404=True, fresh=fresh)
        if d is None:
            return None
        return Account(
            balance=d["balance"], turnover=[TurnoverPoint(t["month"], t["inflow"], t["outflow"]) for t in d["turnover"]]
        )

    async def recognize_document(self, inn: str, code: str, file_name: str) -> tuple[dict[str, str], int | None]:
        """OCR: ключевые поля для показа + выручка в месяц, если документ её содержит."""
        d = await self._request(
            "POST", "ocr", "/ocr/recognize", json={"inn": inn, "code": code, "file_name": file_name}
        )
        return d["fields"], d.get("revenue_monthly")

    async def credit_account(self, inn: str, amount: int, reference: str) -> int:
        """Зачисление на расчётный счёт. Повтор с тем же reference безопасен — деньги не задвоятся."""
        d = await self._request(
            "POST", "core", f"/core-banking/accounts/{inn}/credit", json={"amount": amount, "reference": reference}
        )
        self.invalidate(f"core:/core-banking/accounts/{inn}")
        return d["balance"]

    # --- управление имитатором (только демо-режим)
    async def set_control(self, **control: Any) -> dict:
        current = (await self.http.get("/_control")).json()
        r = await self.http.put("/_control", json={**current, **control})
        self._cache.clear()
        return r.json()

    async def reset_simulator(self) -> None:
        await self.http.post("/_reset")
        self._cache.clear()


_client: SourcesClient | None = None


def get_sources() -> SourcesClient:
    """Зависимость FastAPI: один клиент (пул соединений) на процесс."""
    global _client
    if _client is None:
        s = get_settings()
        http = httpx.AsyncClient(base_url=s.integrations_url, timeout=httpx.Timeout(s.integrations_timeout_s))
        _client = SourcesClient(http, retries=s.integrations_retries, cache_ttl_s=s.integrations_cache_ttl_s)
    return _client


async def close_sources() -> None:
    global _client
    if _client is not None:
        await _client.http.aclose()
    _client = None
