"""Send a generated STL to a 3D printer (OctoPrint or Moonraker/Klipper).

Important: the backend must be able to reach the printer's URL. A backend running on Vercel/Render
cannot see a printer on your home network, so for live printing run the backend on a machine on the
same network as the printer (or expose OctoPrint through a tunnel). Starting a print is only done
when the caller explicitly asks for it.

Printers print G-code, not STL. Set SLICER_BIN (PrusaSlicer CLI) + SLICER_CONFIG (an exported .ini)
to slice automatically. Without a slicer, OctoPrint still receives the STL (slice it there);
Moonraker needs G-code and will report that.
"""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

from config import get_settings


class PrinterError(RuntimeError):
    """Raised when the printer or slicer cannot be reached / rejects the file."""


def printer_configured() -> bool:
    s = get_settings()
    return s.printer_type in ("octoprint", "moonraker") and bool(s.printer_url)


def printer_info() -> dict[str, Any]:
    s = get_settings()
    host = urlparse(s.printer_url).netloc if s.printer_url else ""
    return {
        "configured": printer_configured(),
        "type": s.printer_type or None,
        "host": host or None,
        "slicer_configured": bool(s.slicer_bin and s.slicer_config),
        "build_volume_mm": list(s.build_volume_mm),
    }


def _slice_to_gcode(stl_path: Path) -> Path:
    s = get_settings()
    gcode_path = stl_path.with_suffix(".gcode")
    cmd = [s.slicer_bin, "--export-gcode", "--load", s.slicer_config, "--output", str(gcode_path), str(stl_path)]
    try:
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    except FileNotFoundError as exc:
        raise PrinterError(f"Slicer not found at SLICER_BIN={s.slicer_bin!r}") from exc
    except subprocess.TimeoutExpired as exc:
        raise PrinterError("Slicing timed out after 5 minutes.") from exc
    if result.returncode != 0 or not gcode_path.is_file():
        tail = (result.stderr or result.stdout or "").strip()[-400:]
        raise PrinterError(f"Slicing failed: {tail or 'unknown slicer error'}")
    return gcode_path


def send_to_printer(stl_path: Path, name: str, start: bool = False) -> dict[str, Any]:
    s = get_settings()
    if not printer_configured():
        raise PrinterError("No printer configured. Set PRINTER_TYPE and PRINTER_URL in backend/.env.")

    upload_path = stl_path
    sliced = False
    if s.slicer_bin and s.slicer_config:
        upload_path = _slice_to_gcode(stl_path)
        sliced = True
    elif start:
        raise PrinterError(
            "Can't start a print from an STL. Configure SLICER_BIN and SLICER_CONFIG so the backend can "
            "slice to G-code, or slice the STL in your printer software and start it there."
        )

    filename = f"{name}{upload_path.suffix}"
    headers = {"X-Api-Key": s.printer_api_key} if s.printer_api_key else {}
    try:
        with upload_path.open("rb") as handle, httpx.Client(timeout=httpx.Timeout(60.0, connect=10.0)) as client:
            if s.printer_type == "octoprint":
                response = client.post(
                    f"{s.printer_url}/api/files/local",
                    headers=headers,
                    files={"file": (filename, handle, "application/octet-stream")},
                    data={"select": "true" if start else "false", "print": "true" if start else "false"},
                )
            else:  # moonraker
                response = client.post(
                    f"{s.printer_url}/server/files/upload",
                    headers=headers,
                    files={"file": (filename, handle, "application/octet-stream")},
                    data={"print": "true" if start else "false"},
                )
    except httpx.HTTPError as exc:
        raise PrinterError(f"Could not reach the printer at {s.printer_url}: {exc.__class__.__name__}") from exc

    if response.status_code == 401 or response.status_code == 403:
        raise PrinterError("Printer rejected the API key (PRINTER_API_KEY).")
    if response.status_code >= 400:
        raise PrinterError(f"Printer returned {response.status_code}: {response.text[:200]}")

    return {
        "uploaded": filename,
        "printer": s.printer_type,
        "sliced_to_gcode": sliced,
        "started": bool(start),
    }
