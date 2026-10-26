"""Проверка ИИ-помощника на этом компьютере: прогрев модели и замер на настоящем вопросе.

Запускается скриптами start.ps1 / start.sh внутри контейнера бэкенда:
    docker compose exec -T backend python -m app.llm_check
Последняя строка вывода — `RESULT {json}` для скрипта запуска.
"""

import json
import os
import sys
import time

import httpx

from app.core.config import get_settings

API = "http://localhost:8000"


def say(msg: str) -> None:
    print(msg, flush=True)


def wait_backend(timeout_s: int = 180) -> bool:
    end = time.monotonic() + timeout_s
    while time.monotonic() < end:
        try:
            if httpx.get(f"{API}/health", timeout=3).status_code == 200:
                return True
        except httpx.HTTPError:
            pass
        time.sleep(2)
    return False


def warm(base: str, model: str, key: str) -> tuple[bool, float, str]:
    """Первый вызов модели: сервер загружает её в память. Ждём долго — на CPU 7B грузится до минуты и больше."""
    started = time.monotonic()
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    try:
        r = httpx.post(
            f"{base.rstrip('/')}/chat/completions",
            headers=headers,
            json={
                "model": model,
                "messages": [{"role": "user", "content": "Ответь одним словом: готов?"}],
                "max_tokens": 8,
                "stream": False,
            },
            timeout=httpx.Timeout(900, connect=10),
        )
        r.raise_for_status()
        return True, time.monotonic() - started, ""
    except httpx.HTTPStatusError as e:
        hint = " (модель не скачана?)" if e.response.status_code == 404 else ""
        return False, time.monotonic() - started, f"HTTP {e.response.status_code}{hint}"
    except httpx.HTTPError as e:
        return False, time.monotonic() - started, type(e).__name__


def real_question(timeout_s: float) -> list[dict]:
    """Настоящий вопрос через API помощника — с инструкциями, фактами и защитой цифр, как в чате."""
    password = os.environ.get("SEED_DEMO_PASSWORD", "demo")
    with httpx.Client(base_url=API, timeout=timeout_s + 15) as c:
        s = c.post("/api/v1/auth/login", json={"email": "coffee@demo.ru", "password": password})
        s.raise_for_status()
        sess = s.json()
        h = {"Authorization": f"Bearer {sess['token']}"}
        body = {"companyId": sess["companies"][0]["id"]}
        out = []
        for q in ("Что такое овердрафт?", "Нужно 2 млн на оборудование, верну за 2 года"):
            # короткая проверка связи снимает 30-секундную паузу после прошлого сбоя — каждый вопрос замеряем честно
            ping = c.post("/api/v1/assistant/status/check", headers=h).json()
            if not ping.get("ok"):  # модель не отвечает и на короткий вопрос — длинный не задаём
                out.append(
                    {
                        "question": q,
                        "seconds": round(ping.get("latencyMs", 0) / 1000, 1),
                        "mode": "rules",
                        "reason": ping.get("reason"),
                    }
                )
                continue
            started = time.monotonic()
            d = c.post("/api/v1/assistant/chat", headers=h, json={**body, "message": q}).json()
            out.append(
                {
                    "question": q,
                    "seconds": round(time.monotonic() - started, 1),
                    "mode": d.get("mode"),
                    "reason": d.get("fallbackReason"),
                }
            )
        return out


def main() -> int:
    s = get_settings()
    base, model = s.assistant_llm_base_url, s.assistant_llm_model
    if not base:
        say("ИИ не подключён (ASSISTANT_LLM_BASE_URL пуст) — помощник работает на правилах.")
        print("RESULT " + json.dumps({"enabled": False}), flush=True)
        return 0
    if not wait_backend():
        say("Бэкенд не поднялся за 3 минуты: docker compose logs backend")
        print("RESULT " + json.dumps({"enabled": True, "ok": False, "error": "backend"}), flush=True)
        return 1

    say(f"Прогреваем модель {model} (первая загрузка в память может занять до пары минут)…")
    ok, warm_s, err = warm(base, model, s.assistant_llm_api_key.get_secret_value())
    if not ok:
        say(f"Модель не ответила: {err}.")
        print("RESULT " + json.dumps({"enabled": True, "ok": False, "error": err, "model": model}), flush=True)
        return 1
    say(f"Модель загружена за {warm_s:.0f} с. Замеряем ответ помощника на настоящих вопросах…")
    runs = real_question(s.assistant_llm_timeout_s)
    for r in runs:
        note = "ответ ИИ" if r["mode"] == "llm" else f"базовый режим ({r['reason']})"
        say(f"  «{r['question']}» — {str(r['seconds']).replace('.', ',')} с, {note}")
    worst = max(r["seconds"] for r in runs)
    all_llm = all(r["mode"] == "llm" for r in runs)
    result = {
        "enabled": True,
        "ok": all_llm,
        "model": model,
        "warmSeconds": round(warm_s, 1),
        "answerSeconds": worst,
        "timeoutSeconds": s.assistant_llm_timeout_s,
    }
    print("RESULT " + json.dumps(result), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
