"""Background job management, persistence, real stages, and GLB-to-STL conversion."""

from __future__ import annotations

import json
import threading
import time
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from config import get_settings
from inference import GenerationRequest, generate_model, get_active_provider_name
from inference.base import stage_callback_scope
from mesh_tools import build_print_stl, rescale_stl

JobStatus = Literal["pending", "processing", "done", "failed"]
JobStage = Literal[
    "queued",
    "waiting for provider",
    "generating",
    "converting",
    "repairing",
    "done",
    "failed",
]


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class JobRecord:
    """Metadata and artifact paths for a single image-to-3D generation job."""

    id: str
    status: JobStatus
    stage: JobStage
    provider: str
    input_path: str
    glb_path: str | None = None
    stl_path: str | None = None
    error: str | None = None
    created_at: str = ""
    completed_at: str | None = None
    created_at_ts: float = 0.0
    completed_at_ts: float | None = None
    # --- v0.2: multi-image, text prompt, sizing, print report
    mode: str = "image"  # "image" | "text"
    prompt: str | None = None
    extra_input_paths: list[str] = field(default_factory=list)  # additional views beyond input_path
    views: list[str] = field(default_factory=list)  # one label per image (input_path first)
    quality: str = "balanced"
    target_axis: str | None = None
    target_mm: float | None = None
    report: dict | None = None

    def all_input_paths(self) -> list[str]:
        return ([self.input_path] if self.input_path else []) + list(self.extra_input_paths)

    def elapsed_seconds(self) -> float:
        end_ts = self.completed_at_ts if self.completed_at_ts is not None else time.time()
        return round(max(0.0, end_ts - self.created_at_ts), 2)


class JobStore:
    """Thread-safe job registry backed by JSON files in ``backend/storage/jobs/``."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, JobRecord] = {}
        self._load_existing()

    def _jobs_dir(self) -> Path:
        jobs_dir = get_settings().storage_dir / "jobs"
        jobs_dir.mkdir(parents=True, exist_ok=True)
        return jobs_dir

    def _job_file(self, job_id: str) -> Path:
        return self._jobs_dir() / f"{job_id}.json"

    def _save_locked(self, record: JobRecord) -> None:
        target = self._job_file(record.id)
        tmp = target.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(asdict(record), indent=2), encoding="utf-8")
        tmp.replace(target)

    def _load_existing(self) -> None:
        jobs_dir = self._jobs_dir()
        for path in jobs_dir.glob("*.json"):
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                # Backfill new fields for jobs saved by earlier server versions.
                data.setdefault(
                    "stage",
                    "done" if data.get("status") == "done" else "failed",
                )
                data.setdefault("created_at_ts", time.time())
                data.setdefault("completed_at_ts", None)
                record = JobRecord(**data)
                if record.status in ("pending", "processing"):
                    record.status = "failed"
                    record.stage = "failed"
                    record.error = "Server restarted before generation completed."
                    record.completed_at = _utc_now_iso()
                    record.completed_at_ts = time.time()
                    self._save_locked(record)
                self._jobs[record.id] = record
            except Exception:
                continue

    def create_job(
        self,
        job_id: str,
        input_paths: list[Path],
        *,
        prompt: str | None = None,
        views: list[str] | None = None,
        quality: str = "balanced",
        target_axis: str | None = None,
        target_mm: float | None = None,
    ) -> JobRecord:
        record = JobRecord(
            id=job_id,
            status="pending",
            stage="queued",
            provider=get_active_provider_name(),
            input_path=str(input_paths[0]) if input_paths else "",
            created_at=_utc_now_iso(),
            created_at_ts=time.time(),
            mode="image" if input_paths else "text",
            prompt=prompt or None,
            extra_input_paths=[str(p) for p in input_paths[1:]],
            views=list(views or []),
            quality=quality,
            target_axis=target_axis,
            target_mm=target_mm,
        )
        with self._lock:
            self._jobs[record.id] = record
            self._save_locked(record)
        return record

    def new_job_id(self) -> str:
        return uuid.uuid4().hex

    def get_job(self, job_id: str) -> JobRecord | None:
        with self._lock:
            record = self._jobs.get(job_id)
            if record is None:
                return None
            return JobRecord(**asdict(record))

    def _update_job(
        self,
        job_id: str,
        *,
        status: JobStatus | None = None,
        stage: JobStage | None = None,
        glb_path: str | None = None,
        stl_path: str | None = None,
        error: str | None = None,
        completed_at: str | None = None,
        completed_at_ts: float | None = None,
        report: dict | None = None,
    ) -> None:
        with self._lock:
            record = self._jobs[job_id]
            if status is not None:
                record.status = status
            if stage is not None:
                record.stage = stage
            if glb_path is not None:
                record.glb_path = glb_path
            if stl_path is not None:
                record.stl_path = stl_path
            if error is not None:
                record.error = error
            if completed_at is not None:
                record.completed_at = completed_at
            if completed_at_ts is not None:
                record.completed_at_ts = completed_at_ts
            if report is not None:
                record.report = report
            self._save_locked(record)

    def run_generation_job(self, job_id: str) -> None:
        """Run inference (photos and/or text) in a worker thread, then repair + build the STL."""
        job = self.get_job(job_id)
        if job is None:
            return

        valid_stages = {"queued", "waiting for provider", "generating", "converting", "repairing"}

        def _on_stage(next_stage: str) -> None:
            if next_stage in valid_stages:
                self._update_job(job_id, stage=next_stage)  # type: ignore[arg-type]

        self._update_job(job_id, status="processing", stage="waiting for provider")
        try:
            request = GenerationRequest(
                images=[Path(p) for p in job.all_input_paths()],
                views=job.views,
                prompt=job.prompt,
                quality=job.quality,
            )
            with stage_callback_scope(_on_stage):
                glb_path = generate_model(request)
            self._update_job(job_id, glb_path=glb_path)

            # Repair + real-size STL. A failure here must not throw away a good GLB.
            self._update_job(job_id, stage="repairing")
            try:
                self._build_stl(job_id)
            except Exception as exc:  # noqa: BLE001
                self._update_job(job_id, report={"error": f"STL preparation failed: {exc}"})

            self._update_job(
                job_id,
                status="done",
                stage="done",
                completed_at=_utc_now_iso(),
                completed_at_ts=time.time(),
            )
        except Exception as exc:
            self._update_job(
                job_id,
                status="failed",
                stage="failed",
                error=str(exc) or exc.__class__.__name__,
                completed_at=_utc_now_iso(),
                completed_at_ts=time.time(),
            )

    def _stl_path_for(self, job_id: str) -> Path:
        models_dir = get_settings().storage_dir / "models"
        models_dir.mkdir(parents=True, exist_ok=True)
        return models_dir / f"{job_id}.stl"

    def _build_stl(self, job_id: str) -> dict:
        job = self.get_job(job_id)
        if job is None or not job.glb_path or not Path(job.glb_path).is_file():
            raise FileNotFoundError(f"GLB file for job '{job_id}' is missing.")
        settings = get_settings()
        stl_path = self._stl_path_for(job_id)
        report = build_print_stl(
            Path(job.glb_path),
            stl_path,
            build_volume=settings.build_volume_mm,
            up_axis=settings.mesh_up_axis,
            target_axis=job.target_axis,
            target_mm=job.target_mm,
            hint_text=job.prompt,
        )
        self._update_job(job_id, stl_path=str(stl_path), report=report)
        return report

    def get_or_create_stl(self, job_id: str) -> Path:
        """Return the repaired, real-size STL for a finished job (building it if needed)."""
        job = self.get_job(job_id)
        if job is None:
            raise FileNotFoundError(f"Job '{job_id}' not found.")
        if job.stl_path and Path(job.stl_path).is_file():
            return Path(job.stl_path)
        try:
            self._build_stl(job_id)
        except Exception as exc:
            raise RuntimeError(f"Failed to build STL: {exc}") from exc
        refreshed = self.get_job(job_id)
        assert refreshed is not None and refreshed.stl_path
        return Path(refreshed.stl_path)

    def rescale(
        self,
        job_id: str,
        *,
        axis: str | None,
        mm: float | None,
        fit_to_bed: bool,
    ) -> dict:
        """Change the real-world size of the STL (uniform scale) and refresh the report."""
        stl_path = self.get_or_create_stl(job_id)
        job = self.get_job(job_id)
        assert job is not None
        geometry = rescale_stl(
            stl_path,
            build_volume=get_settings().build_volume_mm,
            target_axis=axis,
            target_mm=mm,
            fit_to_bed=fit_to_bed,
        )
        merged = dict(job.report or {})
        merged.pop("error", None)
        merged.update(geometry)
        # Keep repair notes; drop the stale scale fields from the first build.
        merged.pop("scale_factor", None)
        warnings = [w for w in merged.get("warnings", []) if "build volume" not in w]
        if not geometry["fits_build_volume"]:
            warnings.append("Larger than your printer's build volume — use 'Fit to bed' or enter a smaller size.")
        merged["warnings"] = warnings
        self._update_job(job_id, report=merged)
        return merged


job_store = JobStore()
