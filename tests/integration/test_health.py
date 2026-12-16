from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.main import create_app


def _make_settings(tmp_path: Path, db_url: str, ai_mode: str = "lite") -> Settings:
    return Settings(
        _env_file=None,
        database_url=db_url,
        upload_dir=tmp_path / "uploads",
        ai_mode=ai_mode,
        ollama_url="http://127.0.0.1:11434",
        session_secret="test-local-secret-at-least-16-chars",
    )


def test_health_returns_ready_and_lite_mode(tmp_path: Path) -> None:
    db_file = tmp_path / "relay_test.db"
    settings = _make_settings(tmp_path, f"sqlite:///{db_file.as_posix()}")
    app = create_app(settings)

    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"ready": True, "mode": "lite"}
    assert response.headers.get("X-Request-ID", "").startswith("req-")


def test_health_returns_503_when_database_unavailable(tmp_path: Path) -> None:
    missing_parent = tmp_path / "missing_dir" / "relay.db"
    settings = _make_settings(tmp_path, f"sqlite:///{missing_parent.as_posix()}")
    app = create_app(settings)

    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 503
    payload = response.json()
    assert payload["code"] == "SERVICE_UNAVAILABLE"
    assert payload["retryable"] is True
    assert payload["request_id"] == response.headers.get("X-Request-ID")
    assert str(tmp_path) not in response.text


def test_unknown_api_route_returns_json_404(tmp_path: Path) -> None:
    db_file = tmp_path / "relay_test.db"
    settings = _make_settings(tmp_path, f"sqlite:///{db_file.as_posix()}")
    app = create_app(settings)

    with TestClient(app) as client:
        response = client.get("/api/v1/does-not-exist")

    assert response.status_code == 404
    payload = response.json()
    assert payload["code"] == "NOT_FOUND"
    assert payload["retryable"] is False
    assert payload["request_id"] == response.headers.get("X-Request-ID")


def test_health_falls_back_to_lite_when_local_ai_unreachable(tmp_path: Path, monkeypatch) -> None:
    import httpx

    def _fail_get(*_args, **_kwargs):
        raise httpx.ConnectError("Connection refused")

    monkeypatch.setattr(httpx, "get", _fail_get)

    db_file = tmp_path / "relay_test.db"
    settings = _make_settings(tmp_path, f"sqlite:///{db_file.as_posix()}", ai_mode="local_ai")
    app = create_app(settings)

    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"ready": True, "mode": "lite"}
