"""Нагрузочный прогон: задержки API и пропускная способность конвейера заявок.

    uv run python scripts/loadtest.py --url http://localhost:8000 --requests 2000 --concurrency 50 --apps 60

Требует запущенный стенд с демо-данными. Для замера конвейера запускайте backend/worker
с PIPELINE_STEP_SECONDS=0 (без демо-пауз между шагами), иначе измерите искусственные задержки.
Создаёт заявки кофейни — после прогона нажмите «Демо» → «Сброс».
"""

import argparse
import asyncio
import statistics
import time
import uuid

import httpx

COFFEE = "d38625fb-37ac-5bda-891e-27fba669438b"
FINAL = {"APPROVED", "COUNTER_OFFER", "REJECTED", "MANUAL_REVIEW", "NEEDS_INFO"}


def pct(values: list[float], p: float) -> float:
    s = sorted(values)
    return s[min(len(s) - 1, int(len(s) * p))]


async def login(c: httpx.AsyncClient, email: str) -> dict[str, str]:
    r = await c.post("/api/v1/auth/login", json={"email": email, "password": "demo"})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['token']}"}


async def read_load(c: httpx.AsyncClient, h: dict, total: int, concurrency: int) -> None:
    paths = [
        "/api/v1/products",
        f"/api/v1/applications/page?companyId={COFFEE}&scope=active",
        f"/api/v1/feed?companyId={COFFEE}",
        f"/api/v1/companies/{COFFEE}/overview",
        f"/api/v1/loans?companyId={COFFEE}",
    ]
    lat: dict[str, list[float]] = {p.split("?")[0]: [] for p in paths}
    errors = 0
    sem = asyncio.Semaphore(concurrency)

    async def one(i: int) -> None:
        nonlocal errors
        path = paths[i % len(paths)]
        async with sem:
            t = time.perf_counter()
            r = await c.get(path, headers=h)
            lat[path.split("?")[0]].append((time.perf_counter() - t) * 1000)
            errors += r.status_code >= 400

    started = time.perf_counter()
    await asyncio.gather(*(one(i) for i in range(total)))
    wall = time.perf_counter() - started
    print(
        f"\nЧтение: {total} запросов, {concurrency} параллельно, {wall:.1f} с, "
        f"{total / wall:.0f} запр/с, ошибок {errors}"
    )
    print(f"{'метод':45} {'p50, мс':>8} {'p95, мс':>8} {'p99, мс':>8}")
    for path, v in lat.items():
        print(f"{path:45} {statistics.median(v):8.0f} {pct(v, 0.95):8.0f} {pct(v, 0.99):8.0f}")
    allv = [x for v in lat.values() for x in v]
    print(f"{'все':45} {statistics.median(allv):8.0f} {pct(allv, 0.95):8.0f} {pct(allv, 0.99):8.0f}")


async def pipeline_load(c: httpx.AsyncClient, h: dict, n: int) -> None:
    ids, submit_at = [], {}
    started = time.perf_counter()
    for _ in range(n):
        r = await c.post(
            "/api/v1/applications",
            headers=h,
            json={
                "companyId": COFFEE,
                "productCode": "working_capital",
                "amount": 1_000_000,
                "termMonths": 12,
                "purpose": "stock",
            },
        )
        app = r.json()
        await c.patch(
            f"/api/v1/applications/{app['id']}",
            headers=h,
            json={"companyConfirmed": True, "consentBki": True, "consentPersonalData": True},
        )
        r = await c.post(f"/api/v1/applications/{app['id']}/submit", headers={**h, "Idempotency-Key": uuid.uuid4().hex})
        r.raise_for_status()
        ids.append(app["id"])
        submit_at[app["id"]] = time.perf_counter()
    submitted = time.perf_counter() - started
    done: dict[str, float] = {}
    deadline = time.perf_counter() + 600
    while len(done) < n and time.perf_counter() < deadline:
        for i in ids:
            if i in done:
                continue
            s = (await c.get(f"/api/v1/applications/{i}", headers=h)).json()["status"]
            if s in FINAL:
                done[i] = time.perf_counter() - submit_at[i]
        await asyncio.sleep(0.2)
    wall = time.perf_counter() - started
    t = list(done.values())
    print(
        f"\nКонвейер: {n} заявок, отправка {submitted:.1f} с, все решения за {wall:.1f} с "
        f"({len(done) / wall * 60:.0f} решений/мин), не дошли: {n - len(done)}"
    )
    if t:
        print(
            f"от отправки до решения: p50 {statistics.median(t):.1f} с, p95 {pct(t, 0.95):.1f} с, макс {max(t):.1f} с"
        )


async def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--url", default="http://localhost:8000")
    p.add_argument("--requests", type=int, default=2000)
    p.add_argument("--concurrency", type=int, default=50)
    p.add_argument("--apps", type=int, default=60, help="сколько заявок прогнать через конвейер (0 — пропустить)")
    a = p.parse_args()
    async with httpx.AsyncClient(base_url=a.url, timeout=60, limits=httpx.Limits(max_connections=a.concurrency)) as c:
        h = await login(c, "coffee@demo.ru")
        await read_load(c, h, a.requests, a.concurrency)
        if a.apps:
            await pipeline_load(c, h, a.apps)


if __name__ == "__main__":
    asyncio.run(main())
