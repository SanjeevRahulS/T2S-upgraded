"""Centralized configuration loader for the Transform2Shape backend.

Reads settings from ``backend/.env`` (if present) and process environment
variables. Kept dependency-light so both ``test_provider.py`` and the FastAPI
service share the exact same configuration logic.
"""

from __future__ import annotations

import os
import tempfile
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent
ENV_PATH = BACKEND_DIR / ".env"

# Load backend/.env without overriding variables already exported in the shell.
load_dotenv(dotenv_path=ENV_PATH, override=False)

DEFAULT_CORS_ORIGINS = ("http://localhost:3000", "http://127.0.0.1:3000")
DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
DEFAULT_HF_TIMEOUT_SECONDS = 300
DEFAULT_HOST = "0.0.0.0"
DEFAULT_PORT = 8000
DEFAULT_WORKER_TIMEOUT_SECONDS = 900
DEFAULT_BUILD_VOLUME_MM = (220.0, 220.0, 250.0)


@dataclass(frozen=True)
class Settings:
    """Runtime settings resolved from ``.env`` and environment variables."""

    host: str
    port: int
    provider: str
    hf_space_id: str
    hf_token: str
    hf_space_id_backup: str
    hf_token_backup: str
    hf_api_name: str
    hf_timeout_seconds: int
    cors_origins: list[str]
    cors_origin_regex: str | None
    storage_dir: Path
    max_upload_bytes: int
    # --- GPU worker (PROVIDER=remote): Kaggle/Colab/local GPU running worker/t2s_worker.py
    worker_url: str
    worker_key: str
    worker_timeout_seconds: int
    fallback_provider: str
    # --- 3D printing
    printer_type: str  # "", "octoprint" or "moonraker"
    printer_url: str
    printer_api_key: str
    slicer_bin: str
    slicer_config: str
    build_volume_mm: tuple[float, float, float]
    mesh_up_axis: str  # axis the generated GLB treats as "up" (glTF default: y)


def _parse_cors_origins(raw: str | None) -> list[str]:
    if not raw or not raw.strip():
        return list(DEFAULT_CORS_ORIGINS)
    origins = [item.strip().rstrip("/") or item.strip() for item in raw.split(",") if item.strip()]
    return origins or list(DEFAULT_CORS_ORIGINS)


def _resolve_storage_dir(raw: str | None) -> Path:
    if (not raw or not raw.strip()) and os.getenv("VERCEL"):
        target = Path(tempfile.gettempdir()) / "transform2shape"
        target.mkdir(parents=True, exist_ok=True)
        return target

    target = Path(raw.strip()) if raw and raw.strip() else Path("storage")
    if not target.is_absolute():
        target = BACKEND_DIR / target
    try:
        target.mkdir(parents=True, exist_ok=True)
        return target
    except OSError:
        if os.getenv("VERCEL"):
            fallback = Path(tempfile.gettempdir()) / "transform2shape"
            fallback.mkdir(parents=True, exist_ok=True)
            return fallback
        raise


def _clean_env(name: str, default: str = "") -> str:
    """Return an env value with whitespace and wrapping quotes removed."""
    value = (os.getenv(name) or default).strip()
    while len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"', "`"):
        value = value[1:-1].strip()
    return value.strip("'\"` ")


def _parse_positive_int(raw: str | None, default: int) -> int:
    if not raw or not raw.strip():
        return default
    try:
        value = int(raw.strip())
    except ValueError as exc:
        raise ValueError(f"Expected integer setting, got {raw!r}") from exc
    if value <= 0:
        raise ValueError(f"Expected positive integer setting, got {value}")
    return value


def _parse_build_volume(raw: str | None) -> tuple[float, float, float]:
    if not raw or not raw.strip():
        return DEFAULT_BUILD_VOLUME_MM
    try:
        parts = [float(item) for item in raw.replace("x", ",").replace("X", ",").split(",") if item.strip()]
    except ValueError as exc:
        raise ValueError(f"BUILD_VOLUME_MM must look like 220,220,250 (got {raw!r})") from exc
    if len(parts) != 3 or any(value <= 0 for value in parts):
        raise ValueError(f"BUILD_VOLUME_MM needs three positive numbers (got {raw!r})")
    return (parts[0], parts[1], parts[2])


def get_settings() -> Settings:
    """Reload ``.env`` if newly created and return current ``Settings``."""
    if ENV_PATH.is_file():
        load_dotenv(dotenv_path=ENV_PATH, override=False)

    return Settings(
        host=os.getenv("HOST", DEFAULT_HOST).strip() or DEFAULT_HOST,
        port=_parse_positive_int(os.getenv("PORT"), DEFAULT_PORT),
        provider=os.getenv("PROVIDER", "hf_space").strip().lower() or "hf_space",
        hf_space_id=_clean_env("HF_SPACE_ID"),
        hf_token=_clean_env("HF_TOKEN"),
        hf_space_id_backup=_clean_env("HF_SPACE_ID_BACKUP"),
        hf_token_backup=_clean_env("HF_TOKEN_BACKUP"),
        hf_api_name=os.getenv("HF_API_NAME", "/shape_generation").strip() or "/shape_generation",
        hf_timeout_seconds=_parse_positive_int(
            os.getenv("HF_TIMEOUT_SECONDS"),
            DEFAULT_HF_TIMEOUT_SECONDS,
        ),
        cors_origins=_parse_cors_origins(os.getenv("CORS_ORIGINS")),
        cors_origin_regex=os.getenv("CORS_ORIGIN_REGEX", "").strip() or None,
        storage_dir=_resolve_storage_dir(os.getenv("STORAGE_DIR")),
        max_upload_bytes=_parse_positive_int(
            os.getenv("MAX_UPLOAD_BYTES"),
            DEFAULT_MAX_UPLOAD_BYTES,
        ),
        worker_url=_clean_env("WORKER_URL").rstrip("/"),
        worker_key=_clean_env("WORKER_KEY"),
        worker_timeout_seconds=_parse_positive_int(
            os.getenv("WORKER_TIMEOUT_SECONDS"),
            DEFAULT_WORKER_TIMEOUT_SECONDS,
        ),
        fallback_provider=_clean_env("FALLBACK_PROVIDER").lower(),
        printer_type=_clean_env("PRINTER_TYPE").lower(),
        printer_url=_clean_env("PRINTER_URL").rstrip("/"),
        printer_api_key=_clean_env("PRINTER_API_KEY"),
        slicer_bin=_clean_env("SLICER_BIN"),
        slicer_config=_clean_env("SLICER_CONFIG"),
        build_volume_mm=_parse_build_volume(os.getenv("BUILD_VOLUME_MM")),
        mesh_up_axis=(_clean_env("MESH_UP_AXIS", "y").lower() or "y"),
    )
