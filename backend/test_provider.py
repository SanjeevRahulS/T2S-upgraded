"""Standalone Gate-1 verification script for the active 3D provider.

Sends a sample image through ``inference.generate_glb``, verifies the saved GLB
in ``backend/storage/``, and prints its file size (or a clear error on failure).

Usage:
    python test_provider.py
    python test_provider.py --image path/to/object.png
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from inference import ProviderError, generate_glb, get_active_provider_name

BACKEND_DIR = Path(__file__).resolve().parent
DEFAULT_SAMPLE_IMAGE = BACKEND_DIR / "test_image.jpg"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Test Transform2Shape 3D provider inference via generate_glb()."
    )
    parser.add_argument(
        "image_pos",
        nargs="?",
        type=Path,
        default=None,
        help="Optional positional path to a PNG/JPG image.",
    )
    parser.add_argument(
        "--image",
        type=Path,
        default=DEFAULT_SAMPLE_IMAGE,
        help=f"Path to a PNG/JPG image (default: {DEFAULT_SAMPLE_IMAGE})",
    )
    args = parser.parse_args()
    if args.image_pos is not None:
        args.image = args.image_pos
    return args


def main() -> int:
    args = parse_args()
    image_path = args.image.resolve()
    provider = get_active_provider_name()

    print(f"Active provider : {provider}")
    print(f"Input image     : {image_path}")

    if not image_path.is_file():
        print(f"ERROR: Sample image not found at {image_path}", file=sys.stderr)
        return 1

    try:
        glb_path_str = generate_glb(str(image_path))
        glb_path = Path(glb_path_str)
        size_bytes = glb_path.stat().st_size
        print(f"SUCCESS: Saved GLB to {glb_path}")
        print(f"File size       : {size_bytes:,} bytes ({size_bytes / 1024:.2f} KB)")
        return 0
    except ProviderError as exc:
        print(f"PROVIDER ERROR: {exc}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"UNEXPECTED ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
