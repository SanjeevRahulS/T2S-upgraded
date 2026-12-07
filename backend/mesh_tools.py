"""Mesh repair, print orientation, real-world scaling and STL export.

Everything here works on plain ``trimesh`` meshes so it runs on any host (no GPU).
Units: the exported STL is in millimetres, Z-up, sitting on the print bed (min Z = 0).
"""

from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Any

import numpy as np
import trimesh

AXES = ("height", "width", "depth", "longest")
MIN_MM = 1.0
MAX_MM = 2000.0
FLOATER_FRACTION = 0.05  # drop loose pieces smaller than 5% of the main body
DEFAULT_LONGEST_MM = 100.0
BED_MARGIN_MM = 4.0

# Rough real-world sizes used ONLY when the user gives no size. Always flagged "estimated".
_SIZE_HINTS: list[tuple[tuple[str, ...], str, float]] = [
    (("water bottle", "bottle", "flask", "tumbler", "thermos"), "height", 260.0),
    (("coffee mug", "mug", "cup"), "height", 95.0),
    (("smartphone", "phone"), "height", 150.0),
    (("vase",), "height", 250.0),
    (("lamp",), "height", 400.0),
    (("shoe", "sneaker"), "longest", 290.0),
    (("book",), "height", 230.0),
    (("figurine", "action figure", "statue", "figure"), "height", 150.0),
    (("remote control", "remote"), "longest", 180.0),
    (("computer mouse", "mouse"), "longest", 110.0),
    (("pen", "pencil"), "longest", 150.0),
    (("spoon", "fork"), "longest", 180.0),
]


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------


def load_mesh(path: Path) -> trimesh.Trimesh:
    """Load GLB/STL/OBJ/PLY into one geometry-only triangle mesh (textures dropped)."""
    loaded = trimesh.load(str(path))
    if isinstance(loaded, trimesh.Scene):
        parts = [g for g in loaded.dump() if isinstance(g, trimesh.Trimesh) and len(g.faces)]
        if not parts:
            raise ValueError("The 3D file contains no triangle geometry.")
        mesh = trimesh.util.concatenate(parts)
    elif isinstance(loaded, trimesh.Trimesh):
        mesh = loaded
    else:
        raise ValueError(f"Unsupported mesh content: {type(loaded).__name__}")

    if mesh.is_empty or len(mesh.faces) == 0:
        raise ValueError("The 3D file contains no triangle geometry.")
    return trimesh.Trimesh(vertices=np.array(mesh.vertices), faces=np.array(mesh.faces), process=False)


# ---------------------------------------------------------------------------
# Repair
# ---------------------------------------------------------------------------


def repair_mesh(mesh: trimesh.Trimesh) -> tuple[trimesh.Trimesh, list[str], list[str]]:
    """Clean a generated mesh for printing. Returns (mesh, repairs_done, warnings)."""
    repairs: list[str] = []
    warnings: list[str] = []

    faces_before = len(mesh.faces)
    mesh.merge_vertices()
    mesh.update_faces(mesh.nondegenerate_faces())
    mesh.update_faces(mesh.unique_faces())
    mesh.remove_unreferenced_vertices()
    removed = faces_before - len(mesh.faces)
    if removed > 0:
        repairs.append(f"Removed {removed:,} duplicate/degenerate triangles")

    # Remove floating fragments (e.g. stray bits the AI invented around the object).
    try:
        parts = mesh.split(only_watertight=False)
        if len(parts) > 1:
            biggest = max(len(p.faces) for p in parts)
            keep = [p for p in parts if len(p.faces) >= max(FLOATER_FRACTION * biggest, 20)]
            dropped = len(parts) - len(keep)
            if dropped > 0 and keep:
                mesh = trimesh.util.concatenate(keep)
                mesh.merge_vertices()
                repairs.append(f"Removed {dropped} floating fragment(s)")
    except Exception as exc:  # missing networkx/scipy or odd topology
        warnings.append(f"Skipped floating-fragment cleanup ({exc.__class__.__name__}).")

    try:
        trimesh.repair.fix_normals(mesh, multibody=True)
        repairs.append("Fixed face orientation / normals")
    except Exception:
        warnings.append("Could not verify face orientation.")

    if not mesh.is_watertight:
        try:
            trimesh.repair.fill_holes(mesh)
            if mesh.is_watertight:
                repairs.append("Filled holes")
        except Exception:
            pass

    if not mesh.is_watertight:
        try:
            import pymeshfix  # optional: pip install pymeshfix

            v, f = pymeshfix.clean_from_arrays(np.array(mesh.vertices), np.array(mesh.faces))
            fixed = trimesh.Trimesh(vertices=v, faces=f, process=True)
            if len(fixed.faces):
                mesh = fixed
                repairs.append("Closed remaining holes with PyMeshFix")
        except ImportError:
            pass
        except Exception as exc:
            warnings.append(f"PyMeshFix failed ({exc.__class__.__name__}).")

    if not mesh.is_watertight:
        warnings.append(
            "Mesh is not fully watertight. Most slicers (PrusaSlicer, Cura, Bambu Studio) can auto-repair "
            "small gaps, but check the preview before printing."
        )
    if len(mesh.faces) > 1_000_000:
        warnings.append("Very dense mesh (>1M triangles); slicing may be slow.")
    return mesh, repairs, warnings


# ---------------------------------------------------------------------------
# Orientation + scale
# ---------------------------------------------------------------------------


def orient_for_printing(mesh: trimesh.Trimesh, up_axis: str = "y") -> trimesh.Trimesh:
    """Rotate to Z-up and place the object on the bed, centred on X/Y."""
    up = (up_axis or "y").lower()
    if up == "y":
        mesh.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    elif up == "-y":
        mesh.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
    elif up != "z":
        raise ValueError(f"MESH_UP_AXIS must be y, -y or z (got {up_axis!r})")
    return place_on_bed(mesh)


def place_on_bed(mesh: trimesh.Trimesh) -> trimesh.Trimesh:
    lo, hi = mesh.bounds
    mesh.apply_translation([-(lo[0] + hi[0]) / 2.0, -(lo[1] + hi[1]) / 2.0, -lo[2]])
    return mesh


def _dims(mesh: trimesh.Trimesh) -> dict[str, float]:
    ex = mesh.extents
    return {"width": float(ex[0]), "depth": float(ex[1]), "height": float(ex[2]), "longest": float(max(ex))}


def scale_factor_for(mesh: trimesh.Trimesh, axis: str, mm: float) -> float:
    if axis not in AXES:
        raise ValueError(f"axis must be one of {', '.join(AXES)}")
    if not (MIN_MM <= mm <= MAX_MM):
        raise ValueError(f"size must be between {MIN_MM:g} and {MAX_MM:g} mm")
    current = _dims(mesh)[axis]
    if current <= 1e-9:
        raise ValueError("Mesh has zero size along that axis.")
    return mm / current


def fit_scale_for(mesh: trimesh.Trimesh, build_volume: tuple[float, float, float]) -> float:
    ex = mesh.extents
    usable = [max(1.0, b - 2 * BED_MARGIN_MM) for b in build_volume]
    return float(min(usable[i] / max(ex[i], 1e-9) for i in range(3)))


def estimate_size_hint(text: str | None) -> tuple[str, float, str] | None:
    """Very rough real-world size from words like 'water bottle'. Returns (axis, mm, matched_word)."""
    if not text:
        return None
    lowered = text.lower()
    for words, axis, mm in _SIZE_HINTS:
        for word in words:
            if re.search(rf"\b{re.escape(word)}s?\b", lowered):
                return axis, mm, word
    return None


# ---------------------------------------------------------------------------
# Reporting
# ---------------------------------------------------------------------------


def geometry_report(mesh: trimesh.Trimesh, build_volume: tuple[float, float, float]) -> dict[str, Any]:
    ex = mesh.extents
    watertight = bool(mesh.is_watertight)
    volume = abs(float(mesh.volume)) / 1000.0 if watertight else None  # mm^3 -> cm^3
    fits = all(ex[i] <= build_volume[i] for i in range(3))
    return {
        "dimensions_mm": {"x": round(float(ex[0]), 2), "y": round(float(ex[1]), 2), "z": round(float(ex[2]), 2)},
        "volume_cm3": round(volume, 2) if volume is not None else None,
        "watertight": watertight,
        "triangles": int(len(mesh.faces)),
        "fits_build_volume": bool(fits),
        "build_volume_mm": [round(v, 1) for v in build_volume],
    }


def _export_stl(mesh: trimesh.Trimesh, stl_path: Path) -> None:
    data = mesh.export(file_type="stl")
    if not data:
        raise ValueError("STL export produced no data.")
    stl_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = stl_path.with_suffix(".stl.part")
    tmp.write_bytes(data if isinstance(data, (bytes, bytearray)) else str(data).encode("utf-8"))
    tmp.replace(stl_path)


# ---------------------------------------------------------------------------
# Public entry points
# ---------------------------------------------------------------------------


def build_print_stl(
    model_path: Path,
    stl_path: Path,
    *,
    build_volume: tuple[float, float, float],
    up_axis: str = "y",
    target_axis: str | None = None,
    target_mm: float | None = None,
    hint_text: str | None = None,
) -> dict[str, Any]:
    """GLB -> repaired, upright, real-size STL (mm). Returns a JSON-safe report."""
    mesh = load_mesh(model_path)
    mesh, repairs, warnings = repair_mesh(mesh)
    mesh = orient_for_printing(mesh, up_axis)

    note = ""
    if target_mm is not None:
        axis = target_axis or "height"
        factor = scale_factor_for(mesh, axis, target_mm)
        source = "user"
        note = f"Scaled so the {axis} is {target_mm:g} mm"
    else:
        hint = estimate_size_hint(hint_text)
        if hint:
            axis, mm, word = hint
            factor = scale_factor_for(mesh, axis, mm)
            source = "estimated"
            note = f"Estimated from the word '{word}' (typical {axis} ≈ {mm:g} mm). Enter the real size to be exact."
        else:
            factor = scale_factor_for(mesh, "longest", DEFAULT_LONGEST_MM)
            source = "default"
            note = f"No size given — longest side set to {DEFAULT_LONGEST_MM:g} mm. Enter the real size to be exact."

    mesh.apply_scale(factor)
    mesh = place_on_bed(mesh)
    _export_stl(mesh, stl_path)

    report = geometry_report(mesh, build_volume)
    report.update(
        {
            "scale_factor": round(float(factor), 6),
            "size_source": source,
            "size_note": note,
            "repairs": repairs,
            "warnings": warnings,
        }
    )
    if not report["fits_build_volume"]:
        report["warnings"].append("Larger than your printer's build volume — use 'Fit to bed' or enter a smaller size.")
    return report


def rescale_stl(
    stl_path: Path,
    *,
    build_volume: tuple[float, float, float],
    target_axis: str | None = None,
    target_mm: float | None = None,
    fit_to_bed: bool = False,
) -> dict[str, Any]:
    """Rescale an already-built STL in place (no re-repair). Returns geometry fields for the report."""
    mesh = load_mesh(stl_path)
    if fit_to_bed:
        factor = fit_scale_for(mesh, build_volume)
        source, note = "fit_to_bed", "Scaled to fit the printer bed"
    elif target_mm is not None:
        axis = target_axis or "height"
        factor = scale_factor_for(mesh, axis, target_mm)
        source, note = "user", f"Scaled so the {axis} is {target_mm:g} mm"
    else:
        raise ValueError("Provide a size in mm or choose fit-to-bed.")

    mesh.apply_scale(factor)
    mesh = place_on_bed(mesh)
    _export_stl(mesh, stl_path)

    report = geometry_report(mesh, build_volume)
    report.update({"size_source": source, "size_note": note, "scale_applied": round(float(factor), 6)})
    return report
