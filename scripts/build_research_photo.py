#!/usr/bin/env python3
"""Convert the research tile's mislabeled TIFF to a web-friendly JPEG.

The original file (images/roots.jpeg) contains TIFF data despite its extension,
which is not consistently supported by browsers. Keep the source unchanged,
and generate images/roots-display.jpg without copying EXIF metadata.

Run locally with: python -m pip install Pillow && python scripts/build_research_photo.py
"""
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "images" / "roots.jpeg"
OUTPUT = ROOT / "images" / "roots-display.jpg"
MAX_DIMENSION = 1800


def main() -> None:
    if not SOURCE.is_file():
        raise SystemExit(f"Missing research image: {SOURCE}")

    with Image.open(SOURCE) as original:
        original.load()
        print(f"Source: {original.format}, {original.width}x{original.height}")
        # Apply source orientation before discarding private/camera metadata.
        corrected = ImageOps.exif_transpose(original)
        rgb = corrected.convert("RGB")
        rgb.thumbnail((MAX_DIMENSION, MAX_DIMENSION), Image.Resampling.LANCZOS)
        rgb.save(OUTPUT, format="JPEG", quality=86, optimize=True, progressive=True)

    with Image.open(OUTPUT) as check:
        check.verify()
        if check.format != "JPEG":
            raise SystemExit("Unexpected output format: not JPEG")
    if OUTPUT.read_bytes()[:3] != b"\xff\xd8\xff":
        raise SystemExit("Output is missing the JPEG signature")
    print(f"Created {OUTPUT.relative_to(ROOT)} ({OUTPUT.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
