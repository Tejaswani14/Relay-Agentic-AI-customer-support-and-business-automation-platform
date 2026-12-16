from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class LoginRequest(BaseModel):
    """Strict login payload validated with Pydantic (rejects unknown fields)."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=256)

    @field_validator("email")
    @classmethod
    def validate_email_format(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not cleaned or not _EMAIL_RE.match(cleaned):
            raise ValueError("Please provide a valid email address.")
        return cleaned

    @field_validator("password")
    @classmethod
    def validate_password_non_empty(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("Password cannot be empty.")
        return value


class SessionResponse(BaseModel):
    """Safe authenticated session representation (never exposes token digests or hashes)."""

    model_config = ConfigDict(extra="forbid")

    actor_id: str
    display_name: str
    email: str
    role: Literal["shopper", "staff", "admin"]
    queues: list[str]
    runtime_mode: Literal["lite", "local_ai"]
    csrf_token: str
