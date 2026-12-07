"""Shared provider interfaces, stage reporting hooks, exceptions, and GLB validation."""

from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path
from typing import Callable, Iterator, Protocol

GLB_MAGIC = b"glTF"

StageCallback = Callable[[str], None]
_stage_callback_var: ContextVar[StageCallback | None] = ContextVar(
    "transform2shape_stage_callback",
    default=None,
)


class ProviderError(RuntimeError):
    """Raised when a 3D inference provider fails to produce a valid GLB."""


class ProviderConfigError(ProviderError):
    """Raised when provider configuration or credentials are missing/invalid."""


class ProviderAdapter(Protocol):
    """Interface that every provider adapter module must implement."""

    name: str

    def generate_glb(self, image_path: Path, output_path: Path) -> Path:
        """Convert ``image_path`` to a GLB saved at ``output_path``."""
        ...


@contextmanager
def stage_callback_scope(callback: StageCallback | None) -> Iterator[None]:
    """Attach a per-execution stage callback without altering ``generate_glb``."""
    token = _stage_callback_var.set(callback)
    try:
        yield
    finally:
        _stage_callback_var.reset(token)


def emit_stage(stage: str) -> None:
    """Report a live inference stage to the active job tracker, if any."""
    callback = _stage_callback_var.get()
    if callback is not None:
        callback(stage)


def validate_glb_file(path: Path) -> None:
    """Ensure ``path`` exists, is non-empty, and starts with the GLB header."""
    if not path.is_file():
        raise ProviderError(f"Provider did not create GLB file at {path}")

    size = path.stat().st_size
    if size < 12:
        raise ProviderError(
            f"Generated GLB at {path} is too small ({size} bytes) to be valid."
        )

    with path.open("rb") as handle:
        header = handle.read(4)

    if header != GLB_MAGIC:
        raise ProviderError(
            f"Downloaded file at {path} is not a valid binary GLB "
            f"(expected magic {GLB_MAGIC!r}, got {header!r})."
        )
