"""Swappable 3D inference provider package.

Exports ``generate_glb(image_path)`` (single image, kept for test_provider.py) and
``generate_model(request)`` (multi-image / text), selecting the adapter from ``PROVIDER``.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from config import get_settings
from inference.base import ProviderAdapter, ProviderConfigError, ProviderError, emit_stage
from inference.hf_space import HfSpaceAdapter
from inference.remote import RemoteWorkerAdapter

logger = logging.getLogger("transform2shape.inference")

# Register one adapter factory per provider here to swap backends via .env.
PROVIDERS: dict[str, Callable[[], ProviderAdapter]] = {
    "hf_space": HfSpaceAdapter,
    "remote": RemoteWorkerAdapter,
}


@dataclass
class GenerationRequest:
    images: list[Path] = field(default_factory=list)
    views: list[str] = field(default_factory=list)  # parallel to images: front/left/back/right
    prompt: str | None = None
    quality: str = "balanced"  # fast | balanced | high

    @property
    def is_text_only(self) -> bool:
        return not self.images and bool(self.prompt)


def get_active_provider_name() -> str:
    """Return the configured ``PROVIDER`` identifier from ``.env``."""
    return get_settings().provider


def remote_ready() -> bool:
    s = get_settings()
    return s.provider == "remote" and bool(s.worker_url)


def get_provider_adapter() -> ProviderAdapter:
    provider_name = get_active_provider_name()
    factory = PROVIDERS.get(provider_name)
    if factory is None:
        supported = ", ".join(sorted(PROVIDERS))
        raise ProviderConfigError(f"Unsupported PROVIDER={provider_name!r}. Supported providers: {supported}")
    return factory()


def _new_output_path() -> Path:
    models_dir = get_settings().storage_dir / "models"
    models_dir.mkdir(parents=True, exist_ok=True)
    return models_dir / f"{uuid.uuid4().hex}.glb"


def generate_model(request: GenerationRequest) -> str:
    """Generate a GLB from 1-4 photos and/or a text prompt. Returns the saved GLB path."""
    settings = get_settings()
    for path in request.images:
        if not path.is_file():
            raise FileNotFoundError(f"Input image not found: {path}")
    if not request.images and not request.prompt:
        raise ProviderError("Provide at least one image or a text prompt.")

    output_path = _new_output_path()
    pairs = list(zip(request.images, request.views or ["front"] * len(request.images)))

    if settings.provider == "remote":
        remote = RemoteWorkerAdapter()
        try:
            return str(remote.generate(pairs, request.prompt, request.quality, output_path))
        except ProviderConfigError:
            raise
        except ProviderError as exc:
            fallback = settings.fallback_provider
            can_fallback = fallback == "hf_space" and len(request.images) >= 1 and not request.is_text_only
            if not can_fallback:
                raise
            logger.warning("GPU worker failed (%s); falling back to Hugging Face Space (front image only).", exc)
            emit_stage("waiting for provider")
            front = next((p for p, v in pairs if v == "front"), request.images[0])
            return str(HfSpaceAdapter().generate_glb(front, output_path))

    # PROVIDER=hf_space: single-image only.
    if request.is_text_only:
        raise ProviderError(
            "Text-to-3D needs the GPU worker. Set PROVIDER=remote and WORKER_URL in backend/.env "
            "(see worker/README.md)."
        )
    if len(request.images) > 1:
        logger.info("hf_space supports one image; using the front view only.")
    front = next((p for p, v in pairs if v == "front"), request.images[0])
    return str(PROVIDERS[settings.provider]().generate_glb(front, output_path))


def generate_glb(image_path: str) -> str:
    """Single-image convenience wrapper (used by test_provider.py)."""
    src_path = Path(image_path).resolve()
    if not src_path.is_file():
        raise FileNotFoundError(f"Input image not found: {src_path}")
    return generate_model(GenerationRequest(images=[src_path], views=["front"]))


__all__ = [
    "GenerationRequest",
    "PROVIDERS",
    "ProviderConfigError",
    "ProviderError",
    "generate_glb",
    "generate_model",
    "get_active_provider_name",
    "get_provider_adapter",
    "remote_ready",
]
