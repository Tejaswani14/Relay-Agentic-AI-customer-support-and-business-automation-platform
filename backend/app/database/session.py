from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.orm import Session, sessionmaker


def build_engine(database_url: str) -> Engine:
    """Create a SQLAlchemy engine with SQLite foreign-key enforcement."""
    connect_args: dict[str, Any] = {}
    if database_url.startswith("sqlite"):
        connect_args["check_same_thread"] = False

    engine = create_engine(database_url, connect_args=connect_args, future=True)

    if database_url.startswith("sqlite"):
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection: Any, _connection_record: Any) -> None:
            if isinstance(dbapi_connection, sqlite3.Connection):
                # Disable sqlite3 implicit transaction handling so SQLAlchemy emits explicit BEGIN
                # and nested SAVEPOINTs roll back cleanly inside the outer transaction.
                dbapi_connection.isolation_level = None
                cursor = dbapi_connection.cursor()
                cursor.execute("PRAGMA foreign_keys = ON")
                cursor.execute("PRAGMA busy_timeout = 10000")
                if not database_url.endswith(":memory:"):
                    cursor.execute("PRAGMA journal_mode = WAL")
                    cursor.execute("PRAGMA synchronous = NORMAL")
                cursor.close()

        @event.listens_for(engine, "begin")
        def _do_sqlite_begin(conn: Any) -> None:
            begin_mode = conn.get_execution_options().get("sqlite_begin_mode", "DEFERRED")
            if begin_mode == "IMMEDIATE":
                conn.exec_driver_sql("BEGIN IMMEDIATE")
            else:
                conn.exec_driver_sql("BEGIN")

    return engine


def build_session_factory(engine: Engine) -> sessionmaker[Session]:
    """Create a configured SQLAlchemy 2.x session factory for read/general operations."""
    return sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )


def build_write_session_factory(engine: Engine) -> sessionmaker[Session]:
    """
    Create a session factory that acquires SQLite's RESERVED write lock up front
    via BEGIN IMMEDIATE, preventing read-to-write upgrade deadlocks across concurrent requests.
    """
    write_bind = (
        engine.execution_options(sqlite_begin_mode="IMMEDIATE")
        if engine.dialect.name == "sqlite"
        else engine
    )
    return sessionmaker(
        bind=write_bind,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )


@contextmanager
def session_scope(session_factory: sessionmaker[Session]) -> Iterator[Session]:
    """Provide a transactional scope around a series of database operations."""
    session = session_factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def check_database_readiness(database_url: str) -> bool:
    """Verify database connectivity, foreign keys, and SQLite FTS5 support."""
    engine: Engine | None = None
    try:
        if database_url.startswith("sqlite:///"):
            raw_path = database_url.removeprefix("sqlite:///")
            if raw_path != ":memory:":
                db_path = Path(raw_path)
                if not db_path.parent.exists():
                    return False

        engine = build_engine(database_url)
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            if database_url.startswith("sqlite"):
                fk_status = conn.execute(text("PRAGMA foreign_keys")).scalar_one()
                if fk_status != 1:
                    return False
                conn.execute(text("CREATE VIRTUAL TABLE temp._fts5_probe USING fts5(body)"))
                conn.execute(text("DROP TABLE temp._fts5_probe"))
        return True
    except Exception:
        return False
    finally:
        if engine is not None:
            engine.dispose()
