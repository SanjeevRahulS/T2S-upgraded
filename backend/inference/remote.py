"""Client for the GPU worker (worker/t2s_worker.py) running on Kaggle / Colab / a local GPU.

The worker uses an async job API (submit -> poll -> download) so long generations never hit the
~100 s request limit of free tunnels (Cloudflare / ngrok).
"""

from __future__ import annotations

import logging
import mimetypes
import time
from pathlib import Path

import httpx

from config import get_settings
from inference.base import ProviderConfigError, ProviderError, emit_stage, validate_glb_file

logger = logging.getLogger("transform2shape.remote")

POLL_SECONDS = 2.0
MAX_CONSECUTIVE_POLL_ERRORS = 8


class RemoteWorkerAdapter:
    """Image(s) or text -> GLB via the self-hosted GPU worker."""

    name = "remote"

    def _headers(self) -> dict[str, str]:
        s = get_settings()
        headers = {"ngrok-skip-browser-warning": "1"}
        if s.worker_key:
            headers["X-Worker-Key"] = s.worker_key
        return headers

    def health(self) -> dict:
        s = get_settings()
        if not s.worker_url:
            raise ProviderConfigError("WORKER_URL is not set in backend/.env.")
        try:
            r = httpx.get(f"{s.worker_url}/health", headers=self._headers(), timeout=20.0)
            r.raise_for_status()
            return r.json()
        except httpx.HTTPError as exc:
            raise ProviderError(
                "GPU worker is unreachable. Is the Kaggle/Colab notebook still running, and does WORKER_URL "
                f"match the current tunnel address? ({exc.__class__.__name__})"
            ) from exc

    def generate(
        self,
        images: list[tuple[Path, str]],
        prompt: str | None,
        quality: str,
        output_path: Path,
    ) -> Path:
        s = get_settings()
        emit_stage("waiting for provider")
        self.health()

        files = []
        for path, _view in images:
            mime = mimetypes.guess_type(path.name)[0] or "image/jpeg"
            files.append(("images", (path.name, path.read_bytes(), mime)))
        data = {
            "views": ",".join(view for _p, view in images),
            "prompt": prompt or "",
            "quality": quality,
        }

        timeout = httpx.Timeout(120.0, connect=20.0)
        with httpx.Client(timeout=timeout, headers=self._headers()) as client:
            try:
                created = client.post(f"{s.worker_url}/jobs", data=data, files=files or None)
            except httpx.HTTPError as exc:
                raise ProviderError(f"Could not submit the job to the GPU worker: {exc.__class__.__name__}") from exc
            if created.status_code >= 400:
                raise ProviderError(f"GPU worker rejected the job ({created.status_code}): {created.text[:300]}")
            job_id = created.json()["id"]

            deadline = time.monotonic() + s.worker_timeout_seconds
            errors = 0
            while True:
                if time.monotonic() > deadline:
                    raise ProviderError(f"GPU worker timed out after {s.worker_timeout_seconds}s.")
                time.sleep(POLL_SECONDS)
                try:
                    r = client.get(f"{s.worker_url}/jobs/{job_id}")
                    r.raise_for_status()
                    info = r.json()
                    errors = 0
                except httpx.HTTPError as exc:
                    errors += 1
                    if errors >= MAX_CONSECUTIVE_POLL_ERRORS:
                        raise ProviderError(
                            f"Lost contact with the GPU worker ({exc.__class__.__name__}). "
                            "The notebook session or tunnel may have stopped."
                        ) from exc
                    continue

                status = info.get("status")
                if status == "queued":
                    emit_stage("waiting for provider")
                elif status == "running":
                    emit_stage("generating")
                elif status == "failed":
                    raise ProviderError(f"GPU worker failed: {info.get('error') or 'unknown error'}")
                elif status == "done":
                    break

            emit_stage("converting")
            output_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = output_path.with_suffix(".glb.part")
            try:
                with client.stream("GET", f"{s.worker_url}/jobs/{job_id}/glb") as resp:
                    if resp.status_code >= 400:
                        raise ProviderError(f"Could not download the GLB ({resp.status_code}).")
                    with tmp.open("wb") as out:
                        for chunk in resp.iter_bytes(65536):
                            out.write(chunk)
            except httpx.HTTPError as exc:
                tmp.unlink(missing_ok=True)
                raise ProviderError(f"Download from the GPU worker failed: {exc.__class__.__name__}") from exc
            tmp.replace(output_path)

        validate_glb_file(output_path)
        logger.info("Generated GLB via GPU worker -> %s", output_path)
        return output_path

    # ProviderAdapter protocol (single image) so PROVIDERS["remote"] works with generate_glb().
    def generate_glb(self, image_path: Path, output_path: Path) -> Path:
        return self.generate([(image_path, "front")], None, "balanced", output_path)
