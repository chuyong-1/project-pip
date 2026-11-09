r"""Renders Pip's poses (tools/pip-poses.json, made by `node tools/pip-preview.mjs`) into tools/pip-sheet.png.

Usage:  node tools/pip-preview.mjs  &&  .venv\Scripts\python tools\pip_sheet.py
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).parent
SCALE = 8  # each pixel becomes an 8×8 square
COLS = 4
PAD = 16
LABEL = 18
BG = (21, 22, 26)


def hex_rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))


def main() -> None:
    poses: dict[str, list[list[str | None]]] = json.loads((HERE / "pip-poses.json").read_text(encoding="utf-8"))
    first = next(iter(poses.values()))
    cell_w, cell_h = len(first[0]) * SCALE, len(first) * SCALE
    rows = (len(poses) + COLS - 1) // COLS
    sheet = Image.new("RGB", (PAD + COLS * (cell_w + PAD), PAD + rows * (cell_h + LABEL + PAD)), BG)
    draw = ImageDraw.Draw(sheet)
    for i, (name, grid) in enumerate(poses.items()):
        ox = PAD + (i % COLS) * (cell_w + PAD)
        oy = PAD + (i // COLS) * (cell_h + LABEL + PAD)
        draw.text((ox, oy), name, fill=(200, 200, 210))
        for y, row in enumerate(grid):
            for x, color in enumerate(row):
                if color:
                    x0, y0 = ox + x * SCALE, oy + LABEL + y * SCALE
                    draw.rectangle([x0, y0, x0 + SCALE - 1, y0 + SCALE - 1], fill=hex_rgb(color))
    out = HERE / "pip-sheet.png"
    sheet.save(out)
    print(f"wrote {out.name} ({sheet.width}x{sheet.height})")


if __name__ == "__main__":
    main()
