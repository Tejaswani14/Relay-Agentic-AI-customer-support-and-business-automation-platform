from __future__ import annotations

from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_PLACEHOLDER_SECRET = "change-me-generate-locally-outside-git"
_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}


class Settings(BaseSettings):
    """Application settings loaded from environment and local .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = Field(default="sqlite:///./var/relay.db")
    upload_dir: Path = Field(default=Path("./var/uploads"))
    ai_mode: Literal["lite", "local_ai"] = Field(default="lite")
    ollama_url: str = Field(default="http://127.0.0.1:11434")
    ollama_model: str = Field(default="qwen2.5:0.5b")
    allow_demo_reset: bool = Field(default=False)
    retention_days: int = Field(default=30, ge=1)
    session_cookie_name: str = Field(default="relay_session", min_length=1)
    session_cookie_secure: bool = Field(default=False)
    session_idle_timeout_minutes: int = Field(default=30, ge=1)
    session_absolute_timeout_minutes: int = Field(default=480, ge=1)
    login_rate_limit_attempts: int = Field(default=5, ge=1)
    login_rate_limit_window_seconds: int = Field(default=60, ge=1)
    message_rate_limit_per_minute: int = Field(default=20, ge=1)
    kb_max_upload_bytes: int = Field(default=5 * 1024 * 1024, ge=1024)
    kb_max_pdf_pages: int = Field(default=200, ge=1)
    kb_max_extracted_chars: int = Field(default=500_000, ge=1000)
    kb_processing_timeout_seconds: float = Field(default=15.0, gt=0.0)
    kb_chunk_min_tokens: int = Field(default=180, ge=20)
    kb_chunk_max_tokens: int = Field(default=220, ge=50)
    kb_chunk_overlap_tokens: int = Field(default=30, ge=0)
    session_secret: str = Field(default="")
    allowed_origins: str = Field(
        default="http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:8000,http://localhost:8000"
    )

    @field_validator("database_url")
    @classmethod
    def validate_database_url(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("DATABASE_URL must be configured")
        return value.strip()

    @field_validator("session_secret")
    @classmethod
    def validate_session_secret(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned or cleaned == _PLACEHOLDER_SECRET:
            raise ValueError(
                "SESSION_SECRET must be set to a locally generated secret outside Git"
            )
        if len(cleaned) < 16:
            raise ValueError("SESSION_SECRET must be at least 16 characters")
        return cleaned

    @field_validator("ollama_url")
    @classmethod
    def validate_ollama_url(cls, value: str) -> str:
        parsed = urlparse(value.strip())
        if parsed.scheme not in {"http", "https"} or parsed.hostname not in _LOOPBACK_HOSTS:
            raise ValueError(
                "OLLAMA_URL must use a loopback host (127.0.0.1, localhost, or ::1)"
            )
        return value.strip().rstrip("/")

    @property
    def allowed_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]


def load_settings() -> Settings:
    """Load and validate application configuration from environment/.env."""
    return Settings()
