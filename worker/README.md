# T2S GPU worker

Runs Hunyuan3D-2 (shape) on a free GPU for better accuracy, multi-view input and text-to-3D.

## Quick start (Kaggle)
1. kaggle.com → Create → Notebook → File → Import notebook → `T2S_GPU_Worker.ipynb`.
2. Settings: Accelerator = GPU (T4/P100), Internet = On.
3. Run all cells. The tunnel cell prints `WORKER_URL` and `WORKER_KEY`.
4. In `backend/.env` set `PROVIDER=remote`, `WORKER_URL`, `WORKER_KEY` (and `FALLBACK_PROVIDER=hf_space`). Restart the backend.
5. The free tunnel URL changes each session — update `WORKER_URL` when you restart the notebook.

## Models
| Input | Model | Notes |
|---|---|---|
| 1 photo | Hunyuan3D-2mini | fast, low VRAM |
| 2–4 photos | Hunyuan3D-2mv | front + left/back/right = much better shape |
| text | SDXL-Turbo → Hunyuan3D-2mini | text → clean image → mesh |

Output is an **untextured shape**, which is what you want for 3D printing.

## Licences (check before commercial use)
Hunyuan3D-2: Tencent community licence (not available in the EU, UK, South Korea). SDXL-Turbo: non-commercial research licence.
Swap `T2I_MODEL` for another text-to-image model if you need a commercial-friendly one.

## Status
Written without access to a GPU, so expect to fix small install/version issues on the first run. Check `worker.log` for errors.
