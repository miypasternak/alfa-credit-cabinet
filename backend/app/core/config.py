"""Конфигурация приложения. Все значения — из переменных окружения (или .env)."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["dev", "test", "prod"] = "dev"
    app_name: str = "alfa-credit-cabinet"
    log_level: str = "INFO"

    # postgresql+asyncpg://user:pass@host:5432/db
    database_url: str = "postgresql+asyncpg://app:app@localhost:5432/credit"
    db_echo: bool = False

    # JWT: секрет обязателен и не короче 32 символов
    jwt_secret: SecretStr = Field(...)
    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = "HS256"
    jwt_issuer: str = "alfa-credit-cabinet"
    jwt_audience: str = "cabinet"
    access_token_ttl_minutes: int = 8 * 60

    # Защита от подбора пароля
    max_failed_logins: int = 5
    lockout_minutes: int = 15

    # Демо-данные (сид) — только для dev/стенда
    seed_demo_data: bool = True
    seed_demo_password: SecretStr = SecretStr("demo")

    # Внешние системы (ЕГРЮЛ, БКИ, ФНС, АБС) — в демо их имитирует сервис mock_services
    integrations_url: str = "http://localhost:8100"
    # Необязательно: свой адрес у отдельной системы (пусто — INTEGRATIONS_URL). Так реальные источники
    # подключаются по одному, например настоящий ЕГРЮЛ, а БКИ пока смоделированное.
    integrations_egrul_url: str = ""
    integrations_bki_url: str = ""
    integrations_fns_url: str = ""
    integrations_core_url: str = ""
    integrations_ocr_url: str = ""
    integrations_timeout_s: float = 3.0
    integrations_retries: int = 2
    integrations_cache_ttl_s: int = 30

    # Конвейер заявок
    pipeline_step_seconds: float = 1.5  # базовая пауза между шагами (делится на скорость демо)
    worker_poll_seconds: float = 0.5
    embedded_worker: bool = False  # true — воркер внутри API (удобно для локального запуска без compose)

    # Отменённые клиентом заявки сами пропадают из его списка через N дней (0 — только вручную)
    cancelled_autohide_days: int = 30

    # Студия синтетических данных (только демо-стенд)
    studio_max_clients: int = 200

    # Документы
    upload_dir: str = "./data/uploads"
    max_upload_mb: int = 15

    # Помощник: LLM с открытыми весами через OpenAI-совместимый API. Пусто — только режим правил.
    assistant_llm_base_url: str = ""  # Ollama: http://ollama:11434/v1 · vLLM: http://host:8000/v1
    assistant_llm_api_key: SecretStr = SecretStr("")  # для Ollama не нужен
    assistant_llm_model: str = "qwen2.5:1.5b"
    assistant_llm_timeout_s: float = 60.0  # CPU-ноутбук: модель 1.5b отвечает за 5–15 с, 7B — до минуты
    assistant_rate_per_minute: int = 20
    assistant_rate_per_day: int = 200
    assistant_history_limit: int = 50  # сообщений в переписке на пару «пользователь + компания»
    assistant_history_days: int = 30  # переписка старше — удаляется

    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:8080"]

    @field_validator("jwt_secret")
    @classmethod
    def _secret_strength(cls, v: SecretStr) -> SecretStr:
        if len(v.get_secret_value()) < 32:
            raise ValueError("JWT_SECRET должен быть не короче 32 символов")
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
