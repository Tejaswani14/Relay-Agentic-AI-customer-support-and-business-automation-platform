from __future__ import annotations

import pytest
from pydantic import ValidationError

from backend.app.config import Settings


def _valid_kwargs(**overrides: object) -> dict[str, object]:
    base: dict[str, object] = {
        "database_url": "sqlite:///./var/test.db",
        "session_secret": "a-sufficiently-long-local-test-secret",
        "ollama_url": "http://127.0.0.1:11434",
        "ai_mode": "lite",
    }
    base.update(overrides)
    return base


def test_settings_accepts_loopback_ollama_urls() -> None:
    for url in ("http://127.0.0.1:11434", "http://localhost:11434", "http://[::1]:11434"):
        settings = Settings(_env_file=None, **_valid_kwargs(ollama_url=url))
        assert settings.ollama_url == url


def test_settings_rejects_non_loopback_ollama_url() -> None:
    for bad_url in ("https://api.example.com", "http://192.168.1.25:11434", "ftp://127.0.0.1:11434"):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, **_valid_kwargs(ollama_url=bad_url))


def test_settings_fails_closed_on_missing_or_default_secret() -> None:
    for bad_secret in ("", "   ", "short", "change-me-generate-locally-outside-git"):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, **_valid_kwargs(session_secret=bad_secret))


def test_settings_rejects_blank_database_url() -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **_valid_kwargs(database_url="   "))
