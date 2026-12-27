"""Turns raw/demo/ frames into docs/images/demo.gif. Needs Pillow: python3 store-assets/gif.py"""

import json
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
FRAMES = HERE / "raw" / "demo"
OUT = HERE.parent / "docs" / "images" / "demo.gif"
WIDTH = 960
MAX_BYTES = 3 * 1024 * 1024

spec = json.loads((FRAMES / "frames.json").read_text())
images = []
for item in spec:
    image = Image.open(FRAMES / item["file"]).convert("RGB")
    images.append(image.resize((WIDTH, round(image.height * WIDTH / image.width)), Image.LANCZOS))

# One shared palette, taken from the first and the busiest frame, keeps colours from flickering.
sample = Image.new("RGB", (WIDTH, images[0].height * 2))
sample.paste(images[0], (0, 0))
sample.paste(images[-2], (0, images[0].height))
palette = sample.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
frames = [image.quantize(palette=palette, dither=Image.Dither.NONE) for image in images]

OUT.parent.mkdir(parents=True, exist_ok=True)
frames[0].save(
    OUT,
    save_all=True,
    append_images=frames[1:],
    duration=[item["ms"] for item in spec],
    loop=0,
    optimize=True,
)
size = OUT.stat().st_size
print(f"docs/images/demo.gif  {len(frames)} frames, {sum(i['ms'] for i in spec) / 1000:.1f} s, {size / 1024:.0f} KB")
if size > MAX_BYTES:
    raise SystemExit("demo.gif is over 3 MB")
