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

    async def _get(self, system: str, path: str, *, allow_404: bool = False) -> Any:
        key = f"{system}:{path}"
        if self.cache_ttl_s and (hit := self._cache.get(key)) and hit[0] > time.monotonic():
            return hit[1]
        last = "unknown"
        for attempt in range(self.retries + 1):
            try:
                r = await self.http.get(path)
                if r.status_code == 404 and allow_404:
                    data = None
                elif r.status_code >= 500:
                    last = f"HTTP {r.status_code}"
                    raise httpx.HTTPStatusError(last, request=r.request, response=r)
                else:
                    r.raise_for_status()
                    data = r.json()
                if self.cache_ttl_s:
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

    async def registry(self, inn: str) -> Registry:
        d = await self._get("egrul", f"/egrul/{inn}")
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

    async def bki(self, inn: str) -> BkiReport:
        d = await self._get("bki", f"/bki/{inn}")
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

    async def transparent(self, inn: str) -> TransparentBusiness:
        d = await self._get("fns", f"/fns/transparent/{inn}")
        return TransparentBusiness(
            mass_address=d["mass_address"],
            tax_arrears=d["tax_arrears"],
            employees=d["employees"],
            disqualified_director=d["disqualified_director"],
        )

    async def account(self, inn: str) -> Account | None:
        """None — компания не обслуживается в банке (нет счёта)."""
        d = await self._get("core", f"/core-banking/accounts/{inn}", allow_404=True)
        if d is None:
            return None
        return Account(
            balance=d["balance"], turnover=[TurnoverPoint(t["month"], t["inflow"], t["outflow"]) for t in d["turnover"]]
        )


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
