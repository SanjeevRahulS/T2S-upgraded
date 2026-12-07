"""Hugging Face Space image-to-3D adapter with main/backup Space fallback.

Reads ``HF_SPACE_ID``, ``HF_TOKEN``, ``HF_SPACE_ID_BACKUP``, and
``HF_TOKEN_BACKUP`` from ``backend/.env``. Inspects/uses the real endpoints
for ``stabilityai/stable-fast-3d`` (main) and ``TencentARC/InstantMesh`` (backup),
caches GLBs by input image SHA-256 hash, converts non-GLB meshes via ``trimesh``,
and reports live stages (waiting for provider, generating, converting).
"""

from __future__ import annotations

import hashlib
import logging
import re
import shutil
import time
from pathlib import Path
from typing import Any

import httpx
import trimesh
from gradio_client import Client, handle_file
from gradio_client.exceptions import AppError, AuthenticationError
from gradio_client.utils import Status
from huggingface_hub import HfApi

from config import get_settings
from inference.base import (
    GLB_MAGIC,
    ProviderConfigError,
    ProviderError,
    emit_stage,
    validate_glb_file,
)

logger = logging.getLogger("transform2shape.hf_space")

_PLACEHOLDER_TOKENS = {
    "",
    "your_huggingface_token_here",
    "your_backup_huggingface_token_here",
}
_SLEEPING_STAGES = {"SLEEPING", "PAUSED", "STOPPED"}
_ERROR_STAGES = {"BUILD_ERROR", "RUNTIME_ERROR", "CONFIG_ERROR", "NO_APP_FILE"}
_MESH_SUFFIXES = (".glb", ".gltf", ".obj", ".ply", ".stl", ".off", ".dae")


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _slugify(value: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "_", value).strip("_") or "space"


def _check_space_runtime(space_id: str, token: str | None) -> None:
    """Fail fast with a clear message if the Space is sleeping or errored."""
    try:
        runtime = HfApi(token=token).get_space_runtime(space_id)
    except Exception as exc:
        msg = str(exc)
        lowered = msg.lower()
        if "401" in lowered or "403" in lowered or "unauthorized" in lowered:
            raise ProviderError(
                f"Authentication failed accessing Space '{space_id}': {msg}"
            ) from exc
        if "404" in lowered or "not found" in lowered:
            raise ProviderError(
                f"Space '{space_id}' was not found: {msg}"
            ) from exc
        return

    stage = str(getattr(runtime, "stage", "") or "").upper()
    if stage in _SLEEPING_STAGES:
        raise ProviderError(
            f"Space '{space_id}' is currently {stage.lower()}."
        )
    if stage in _ERROR_STAGES:
        raise ProviderError(
            f"Space '{space_id}' is in an error state ({stage})."
        )


def _classify_space_error(space_id: str, exc: Exception) -> ProviderError:
    """Translate gradio_client / HTTP exceptions into clear ProviderErrors."""
    if isinstance(exc, ProviderError):
        return exc

    raw = str(exc).strip() or exc.__class__.__name__
    lowered = raw.lower()

    if isinstance(exc, AuthenticationError) or "401" in lowered or "unauthorized" in lowered:
        return ProviderError(f"Authentication failed for Space '{space_id}': {raw}")
    if "quota" in lowered or "zerogpu" in lowered or ("gpu" in lowered and "limit" in lowered):
        return ProviderError(f"GPU quota exceeded on Space '{space_id}': {raw}")
    if "sleep" in lowered or "paused" in lowered or "503" in lowered:
        return ProviderError(f"Space '{space_id}' is sleeping or unavailable: {raw}")
    if "queue" in lowered or "timeout" in lowered or "timed out" in lowered:
        return ProviderError(f"Queue or inference timed out on Space '{space_id}': {raw}")
    return ProviderError(f"Space '{space_id}' failed: {raw}")


def _extract_file_path(item: Any) -> Path | None:
    """Extract any single existing local file path from a Gradio File/Image output."""
    if isinstance(item, str):
        p = Path(item)
        return p if p.is_file() else None
    if isinstance(item, dict):
        for key in ("path", "value"):
            if key in item:
                found = _extract_file_path(item[key])
                if found is not None:
                    return found
    if isinstance(item, (list, tuple)):
        for sub in item:
            found = _extract_file_path(sub)
            if found is not None:
                return found
    return None


def _extract_mesh_path(result: Any) -> Path | None:
    """Locate the returned 3D mesh file path (never matching preview images)."""
    candidates: list[Path] = []

    def _collect(item: Any) -> None:
        if isinstance(item, str):
            p = Path(item)
            if p.is_file() and p.suffix.lower() in _MESH_SUFFIXES:
                candidates.append(p)
        elif isinstance(item, dict):
            for key in ("path", "value"):
                if key in item:
                    _collect(item[key])
        elif isinstance(item, (list, tuple)):
            for sub in item:
                _collect(sub)

    _collect(result)
    if not candidates:
        return None

    # Prefer explicit GLB over other 3D formats (e.g. InstantMesh returns (OBJ, GLB)).
    glb_candidates = [p for p in candidates if p.suffix.lower() == ".glb"]
    if glb_candidates:
        return glb_candidates[-1]
    return candidates[-1]


def _save_as_glb(source_mesh: Path, destination_glb: Path) -> Path:
    """Save ``source_mesh`` as a validated GLB, converting via trimesh if needed."""
    destination_glb.parent.mkdir(parents=True, exist_ok=True)
    temp_path = destination_glb.with_suffix(".glb.part")

    try:
        is_glb_ext = source_mesh.suffix.lower() == ".glb"
        with source_mesh.open("rb") as handle:
            starts_with_glb = handle.read(4) == GLB_MAGIC

        if is_glb_ext and starts_with_glb:
            shutil.copy2(source_mesh, temp_path)
        else:
            loaded = trimesh.load(str(source_mesh))
            if isinstance(loaded, trimesh.Scene) and not loaded.geometry:
                raise ProviderError(
                    f"Mesh '{source_mesh.name}' contains no geometry."
                )
            if isinstance(loaded, trimesh.Trimesh) and loaded.is_empty:
                raise ProviderError(f"Mesh '{source_mesh.name}' is empty.")
            loaded.export(str(temp_path), file_type="glb")

        temp_path.replace(destination_glb)
    except ProviderError:
        temp_path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        temp_path.unlink(missing_ok=True)
        raise ProviderError(
            f"Failed to save/convert Space output '{source_mesh.name}' to GLB: {exc}"
        ) from exc

    validate_glb_file(destination_glb)
    return destination_glb


def _run_job_with_stage(
    job: Any,
    space_id: str,
    timeout_seconds: float,
) -> Any:
    """Wait for a Gradio job while emitting real queue vs generating stages."""
    deadline = time.monotonic() + timeout_seconds
    saw_processing = False

    try:
        while not job.done():
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError(f"Timed out after {int(timeout_seconds)}s")

            status = job.status()
            code = getattr(status, "code", None)
            if code == Status.PROCESSING and not saw_processing:
                saw_processing = True
                emit_stage("generating")
            elif not saw_processing:
                emit_stage("waiting for provider")

            time.sleep(min(0.5, max(0.05, remaining)))

        return job.result(timeout=max(1.0, deadline - time.monotonic()))
    except TimeoutError as exc:
        last_status = None
        try:
            last_status = job.status()
        except Exception:
            pass
        try:
            job.cancel()
        except Exception:
            pass
        raise ProviderError(
            f"Space '{space_id}' timed out after {int(timeout_seconds)}s "
            f"(last status: {last_status})."
        ) from exc


def _call_stable_fast_3d(
    client: Client,
    space_id: str,
    image_path: Path,
    timeout_seconds: float,
) -> Any:
    """Call stabilityai/stable-fast-3d (/run_button) with fastest valid settings."""
    job = client.submit(
        input_image=handle_file(str(image_path)),
        foreground_ratio=0.85,
        remesh_option="None",
        vertex_count=-1,
        texture_size=512,
        api_name="/run_button",
    )
    return _run_job_with_stage(job, space_id, timeout_seconds)


def _call_instant_mesh(
    client: Client,
    space_id: str,
    image_path: Path,
    timeout_seconds: float,
) -> Any:
    """Call TencentARC/InstantMesh multi-step pipeline with fastest sample_steps=30."""
    started = time.monotonic()

    def _remaining() -> float:
        rem = timeout_seconds - (time.monotonic() - started)
        if rem <= 0:
            raise ProviderError(
                f"Space '{space_id}' timed out after {int(timeout_seconds)}s."
            )
        return rem

    # Step 1: validate input image
    check_job = client.submit(
        input_image=handle_file(str(image_path)),
        api_name="/check_input_image",
    )
    _run_job_with_stage(check_job, space_id, _remaining())

    # Step 2: preprocess / remove background
    prep_job = client.submit(
        input_image=handle_file(str(image_path)),
        do_remove_background=True,
        api_name="/preprocess",
    )
    prep_res = _run_job_with_stage(prep_job, space_id, _remaining())
    processed_path = _extract_file_path(prep_res)
    if processed_path is None:
        raise ProviderError(
            f"InstantMesh '/preprocess' did not return a processed image: {prep_res!r}"
        )

    # Step 3: multi-view diffusion (minimum/fastest valid sample_steps=30)
    mvs_job = client.submit(
        input_image=handle_file(str(processed_path)),
        sample_steps=30,
        sample_seed=42,
        api_name="/generate_mvs",
    )
    _run_job_with_stage(mvs_job, space_id, _remaining())

    # Step 4: 3D reconstruction -> (OBJ, GLB)
    make3d_job = client.submit(api_name="/make3d")
    return _run_job_with_stage(make3d_job, space_id, _remaining())


def _call_hunyuan3d(
    client: Client,
    space_id: str,
    image_path: Path,
    api_name: str,
    timeout_seconds: float,
) -> Any:
    """Call tencent/Hunyuan3D-2 (/shape_generation or /generation_all)."""
    job = client.submit(
        caption=None,
        image=handle_file(str(image_path)),
        mv_image_front=None,
        mv_image_back=None,
        mv_image_left=None,
        mv_image_right=None,
        steps=30,
        guidance_scale=5.0,
        seed=1234,
        octree_resolution=256,
        check_box_rembg=True,
        num_chunks=8000,
        randomize_seed=True,
        api_name=api_name,
    )
    return _run_job_with_stage(job, space_id, timeout_seconds)


class HfSpaceAdapter:
    """Provider adapter calling main HF Space with one-shot backup Space fallback."""

    name = "hf_space"

    def _cache_path(self, cache_dir: Path, space_id: str, image_hash: str) -> Path:
        return cache_dir / f"{_slugify(space_id)}_{image_hash}.glb"

    def _try_cache(self, cache_path: Path, output_path: Path, space_id: str) -> bool:
        if not cache_path.is_file():
            return False
        try:
            validate_glb_file(cache_path)
            emit_stage("converting")
            output_path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(cache_path, output_path)
            logger.info("Reused cached GLB from Space '%s': %s", space_id, cache_path)
            print(f"Space used      : {space_id} (cached)")
            return True
        except ProviderError:
            cache_path.unlink(missing_ok=True)
            return False

    def _invoke_space(
        self,
        space_id: str,
        token: str,
        image_path: Path,
        output_path: Path,
        cache_path: Path,
        api_name: str,
        timeout_seconds: int,
    ) -> Path:
        emit_stage("waiting for provider")
        _check_space_runtime(space_id, token)

        try:
            client = Client(
                space_id,
                token=token,
                httpx_kwargs={"timeout": httpx.Timeout(120.0, connect=30.0)},
                verbose=False,
            )
            lowered = space_id.lower()
            if "stable-fast-3d" in lowered:
                result = _call_stable_fast_3d(client, space_id, image_path, timeout_seconds)
            elif "instantmesh" in lowered:
                result = _call_instant_mesh(client, space_id, image_path, timeout_seconds)
            elif "hunyuan3d" in lowered:
                result = _call_hunyuan3d(client, space_id, image_path, api_name, timeout_seconds)
            else:
                raise ProviderConfigError(
                    f"No verified endpoint mapping for Space '{space_id}'. "
                    "Inspect client.view_api() and add an explicit handler in hf_space.py."
                )
        except AppError as exc:
            raise _classify_space_error(space_id, exc) from exc
        except Exception as exc:
            raise _classify_space_error(space_id, exc) from exc

        mesh_path = _extract_mesh_path(result)
        if mesh_path is None:
            raise ProviderError(
                f"Space '{space_id}' did not return a 3D mesh file. Raw result: {result!r}"
            )

        emit_stage("converting")
        _save_as_glb(mesh_path, output_path)
        shutil.copy2(output_path, cache_path)
        logger.info("Generated GLB via Space '%s' -> %s", space_id, output_path)
        print(f"Space used      : {space_id}")
        return output_path

    def generate_glb(self, image_path: Path, output_path: Path) -> Path:
        settings = get_settings()
        main_space = settings.hf_space_id
        main_token = settings.hf_token
        backup_space = settings.hf_space_id_backup
        backup_token = settings.hf_token_backup or main_token

        if not main_space:
            raise ProviderConfigError(
                "HF_SPACE_ID is not configured. Set HF_SPACE_ID in backend/.env."
            )
        if main_token in _PLACEHOLDER_TOKENS:
            raise ProviderConfigError(
                "HF_TOKEN is not configured. Set a valid HF_TOKEN in backend/.env."
            )

        image_hash = _sha256_file(image_path)
        cache_dir = settings.storage_dir / "cache" / "hf_space"
        cache_dir.mkdir(parents=True, exist_ok=True)

        main_cache = self._cache_path(cache_dir, main_space, image_hash)
        if self._try_cache(main_cache, output_path, main_space):
            return output_path

        try:
            return self._invoke_space(
                main_space,
                main_token,
                image_path,
                output_path,
                main_cache,
                settings.hf_api_name,
                settings.hf_timeout_seconds,
            )
        except ProviderConfigError:
            raise
        except ProviderError as main_exc:
            if not backup_space or backup_space == main_space:
                raise main_exc

            logger.warning(
                "Main Space '%s' failed (%s); retrying once with backup Space '%s'.",
                main_space,
                main_exc,
                backup_space,
            )
            if backup_token in _PLACEHOLDER_TOKENS:
                raise ProviderError(
                    f"Main Space '{main_space}' failed: {main_exc} | "
                    f"Backup Space '{backup_space}' failed: HF_TOKEN_BACKUP/HF_TOKEN is not configured."
                ) from main_exc

            backup_cache = self._cache_path(cache_dir, backup_space, image_hash)
            if self._try_cache(backup_cache, output_path, backup_space):
                return output_path

            try:
                return self._invoke_space(
                    backup_space,
                    backup_token,
                    image_path,
                    output_path,
                    backup_cache,
                    settings.hf_api_name,
                    settings.hf_timeout_seconds,
                )
            except ProviderError as backup_exc:
                raise ProviderError(
                    f"Both Hugging Face Spaces failed. "
                    f"Main ({main_space}): {main_exc} | "
                    f"Backup ({backup_space}): {backup_exc}"
                ) from backup_exc
