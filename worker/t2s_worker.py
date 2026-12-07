"""Transform2Shape GPU worker — Hunyuan3D-2 shape generation behind a small job API.

Runs on a free GPU (Kaggle T4, Colab T4) or any NVIDIA machine, exposed through a tunnel.

Modes
  * 1 photo         -> Hunyuan3D-2mini (fast, low VRAM)
  * 2-4 photos      -> Hunyuan3D-2mv   (multi-view: front/left/back/right = much better accuracy)
  * text prompt     -> SDXL-Turbo makes a clean product image, then Hunyuan3D-2mini builds the mesh

API
  GET  /health
  POST /jobs               multipart: images[] (files), views ("front,left"), prompt, quality
  GET  /jobs/{id}          -> {status: queued|running|done|failed, error?}
  GET  /jobs/{id}/glb      -> GLB bytes (untextured shape — ideal for 3D printing)

Env: WORKER_KEY (shared secret, optional), HUNYUAN_REPO (path to a clone of Tencent/Hunyuan3D-2),
     T2I_MODEL (default stabilityai/sdxl-turbo).
"""

from __future__ import annotations

import gc
import io
import os
import queue
import sys
import tempfile
import threading
import time
import traceback
import uuid
from pathlib import Path

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image

WORKER_KEY = os.getenv("WORKER_KEY", "").strip()
HUNYUAN_REPO = os.getenv("HUNYUAN_REPO", "Hunyuan3D-2")
T2I_MODEL = os.getenv("T2I_MODEL", "stabilityai/sdxl-turbo")
WORK_DIR = Path(tempfile.gettempdir()) / "t2s_worker"
WORK_DIR.mkdir(parents=True, exist_ok=True)

if Path(HUNYUAN_REPO).is_dir() and str(Path(HUNYUAN_REPO).resolve()) not in sys.path:
    sys.path.insert(0, str(Path(HUNYUAN_REPO).resolve()))

VALID_VIEWS = ("front", "left", "back", "right")
QUALITY = {  # steps, octree resolution, chunks (lower chunks = less VRAM)
    "fast": dict(num_inference_steps=25, octree_resolution=256, num_chunks=8000),
    "balanced": dict(num_inference_steps=40, octree_resolution=320, num_chunks=8000),
    "high": dict(num_inference_steps=50, octree_resolution=380, num_chunks=8000),
}

app = FastAPI(title="Transform2Shape GPU worker")
_jobs: dict[str, dict] = {}
_queue: "queue.Queue[str]" = queue.Queue()
_state: dict = {"pipeline": None, "kind": None, "rembg": None, "t2i": None}


def _auth(key: str | None) -> None:
    if WORKER_KEY and key != WORKER_KEY:
        raise HTTPException(status_code=401, detail="Bad or missing X-Worker-Key.")


# ----------------------------------------------------------------------------- models


def _free_gpu() -> None:
    gc.collect()
    try:
        import torch

        torch.cuda.empty_cache()
    except Exception:
        pass


def _get_shape_pipeline(kind: str):
    """Keep only one shape model on the GPU at a time (T4 has ~15 GB)."""
    if _state["kind"] == kind and _state["pipeline"] is not None:
        return _state["pipeline"]
    _state["pipeline"] = None
    _free_gpu()
    from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline

    if kind == "mv":
        pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
            "tencent/Hunyuan3D-2mv", subfolder="hunyuan3d-dit-v2-mv", variant="fp16"
        )
    else:
        pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
            "tencent/Hunyuan3D-2mini", subfolder="hunyuan3d-dit-v2-mini", variant="fp16"
        )
    _state["pipeline"], _state["kind"] = pipe, kind
    return pipe


def _remove_background(img: Image.Image) -> Image.Image:
    img = img.convert("RGBA")
    if img.getchannel("A").getextrema()[0] < 255:  # already a cut-out
        return img
    if _state["rembg"] is None:
        from hy3dgen.rembg import BackgroundRemover

        _state["rembg"] = BackgroundRemover()
    return _state["rembg"](img.convert("RGB"))


def _text_to_image(prompt: str) -> Image.Image:
    import torch
    from diffusers import AutoPipelineForText2Image

    if _state["t2i"] is None:
        _state["t2i"] = AutoPipelineForText2Image.from_pretrained(
            T2I_MODEL, torch_dtype=torch.float16, variant="fp16"
        )
    pipe = _state["t2i"].to("cuda")
    full = (
        f"{prompt}, a single object, full object visible, centered, front view, "
        "plain white background, studio product photo, soft even lighting"
    )
    image = pipe(prompt=full, num_inference_steps=4, guidance_scale=0.0, height=768, width=768).images[0]
    pipe.to("cpu")  # free VRAM for the shape model
    _free_gpu()
    return image


def _clean_mesh(mesh):
    try:
        from hy3dgen.shapegen import DegenerateFaceRemover, FloaterRemover

        mesh = FloaterRemover()(mesh)
        mesh = DegenerateFaceRemover()(mesh)
    except Exception:
        pass
    return mesh


# ----------------------------------------------------------------------------- job runner


def _run(job_id: str) -> None:
    import torch

    job = _jobs[job_id]
    job["status"] = "running"
    try:
        preset = QUALITY.get(job["quality"], QUALITY["balanced"])
        gen = torch.Generator(device="cpu").manual_seed(12345)
        views: dict[str, Image.Image] = {}

        if job["images"]:
            for view, data in job["images"]:
                views[view] = _remove_background(Image.open(io.BytesIO(data)))
        else:
            views["front"] = _remove_background(_text_to_image(job["prompt"]))

        if len(views) >= 2:
            pipe = _get_shape_pipeline("mv")
            paths = {}
            for view, img in views.items():
                path = WORK_DIR / f"{job_id}_{view}.png"
                img.save(path)
                paths[view] = str(path)
            result = pipe(image=paths, generator=gen, output_type="trimesh", **preset)
        else:
            pipe = _get_shape_pipeline("mini")
            result = pipe(image=views["front"], generator=gen, output_type="trimesh", **preset)

        mesh = _clean_mesh(result[0])
        out = WORK_DIR / f"{job_id}.glb"
        mesh.export(str(out))
        job["glb"] = str(out)
        job["status"] = "done"
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        message = str(exc) or exc.__class__.__name__
        if "out of memory" in message.lower():
            message = "GPU out of memory. Try quality=fast or fewer views."
            _state["pipeline"], _state["kind"] = None, None
            _free_gpu()
        job["status"] = "failed"
        job["error"] = message
    finally:
        job["images"] = []  # drop uploaded bytes


def _worker_loop() -> None:
    while True:
        job_id = _queue.get()
        try:
            _run(job_id)
        finally:
            _queue.task_done()


threading.Thread(target=_worker_loop, daemon=True).start()


# ----------------------------------------------------------------------------- API


@app.get("/health")
def health(x_worker_key: str | None = Header(default=None)) -> dict:
    _auth(x_worker_key)
    gpu = None
    try:
        import torch

        gpu = torch.cuda.get_device_name(0) if torch.cuda.is_available() else None
    except Exception:
        pass
    return {"status": "ok", "gpu": gpu, "loaded": _state["kind"], "queued": _queue.qsize()}


@app.post("/jobs", status_code=202)
async def create_job(
    images: list[UploadFile] = File(default=[]),
    views: str = Form(""),
    prompt: str = Form(""),
    quality: str = Form("balanced"),
    x_worker_key: str | None = Header(default=None),
) -> dict:
    _auth(x_worker_key)
    uploads = [u for u in images if u.filename]
    labels = [v.strip().lower() for v in views.split(",") if v.strip()] or list(VALID_VIEWS[: len(uploads)])
    if not uploads and len(prompt.strip()) < 3:
        raise HTTPException(status_code=400, detail="Send images or a prompt.")
    if len(uploads) > 4 or len(labels) != len(uploads) or any(v not in VALID_VIEWS for v in labels):
        raise HTTPException(status_code=400, detail="Up to 4 images with labels front/left/back/right.")
    if uploads and "front" not in labels:
        raise HTTPException(status_code=400, detail="A front view is required.")
    data = [(label, await u.read()) for label, u in zip(labels, uploads)]

    job_id = uuid.uuid4().hex
    _jobs[job_id] = {
        "status": "queued",
        "images": data,
        "prompt": prompt.strip(),
        "quality": quality,
        "created": time.time(),
    }
    _queue.put(job_id)
    return {"id": job_id}


@app.get("/jobs/{job_id}")
def job_status(job_id: str, x_worker_key: str | None = Header(default=None)) -> dict:
    _auth(x_worker_key)
    job = _jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Unknown job.")
    return {"status": job["status"], "error": job.get("error")}


@app.get("/jobs/{job_id}/glb")
def job_glb(job_id: str, x_worker_key: str | None = Header(default=None)):
    _auth(x_worker_key)
    job = _jobs.get(job_id)
    if job is None or job.get("status") != "done" or not job.get("glb"):
        raise HTTPException(status_code=404, detail="Result not ready.")
    return FileResponse(job["glb"], media_type="model/gltf-binary", filename=f"{job_id}.glb")
