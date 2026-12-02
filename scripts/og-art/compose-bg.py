"""Raw Codex PNG (art on near-white) -> 1200x630 cover background PNG, art fitted into the right half.
usage: compose-bg.py raw.png out.jpg [grey_gain]"""
import sys
import numpy as np
from PIL import Image

CANVAS = np.array([251, 251, 250], dtype=np.float32)   # same as the current og-backgrounds
W, H = 1200, 630
BOX = (610, 36, 1172, 594)                              # art area: right of the x=560 text column

src = Image.open(sys.argv[1])
if src.mode == 'RGBA':                                  # transparent raw: flatten onto the canvas colour
    flat = Image.new('RGBA', src.size, tuple(int(c) for c in CANVAS) + (255,))
    flat.alpha_composite(src)
    src = flat
a = np.asarray(src.convert('RGB'), dtype=np.float32)
h, w, _ = a.shape
edge = np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3), a[:, :8].reshape(-1, 3), a[:, -8:].reshape(-1, 3)])
bg = np.median(edge, axis=0)
a = np.clip(a + (CANVAS - bg), 0, 255)                  # map the raw background exactly to the canvas colour
# Darken the grey line work (it reads too quiet at feed size) but not the green
# accent: split each pixel's darkness into a grey part and a green part, scale
# only the grey part.
GREEN = np.array([0, 194, 122], dtype=np.float32)
GREY_GAIN = float(sys.argv[3]) if len(sys.argv) > 3 else 1.45
d = (CANVAS - a).reshape(-1, 3)
basis = np.stack([np.ones(3, np.float32), CANVAS - GREEN], axis=1)
(k, t), *_ = np.linalg.lstsq(basis, d.T, rcond=None)
t = np.clip(t, 0, None)
k = np.where(t > 0.03, k, d.mean(1))
t = np.where(t > 0.03, t, 0)
rest = d - np.outer(k, np.ones(3)) - np.outer(t, CANVAS - GREEN)
d2 = np.outer(np.clip(k, 0, None) * GREY_GAIN + np.clip(k, None, 0), np.ones(3)) + np.outer(t, CANVAS - GREEN) + rest
a = np.clip(CANVAS - d2, 0, 255).reshape(a.shape)
diff = np.abs(a - CANVAS).max(-1)
ys, xs = np.nonzero(diff > 14)
x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
print(f'raw bg {bg.round()}, art bbox x {x0}-{x1} ({x0 / w:.0%}-{x1 / w:.0%}) y {y0}-{y1}')
pad = 6
art = Image.fromarray(a.astype(np.uint8)).crop((max(x0 - pad, 0), max(y0 - pad, 0), min(x1 + pad, w), min(y1 + pad, h)))
bw, bh = BOX[2] - BOX[0], BOX[3] - BOX[1]
scale = min(bw / art.width, bh / art.height)
art = art.resize((round(art.width * scale), round(art.height * scale)), Image.LANCZOS)
out = Image.new('RGB', (W, H), tuple(int(c) for c in CANVAS))
ox = BOX[0] + (bw - art.width) // 2
oy = BOX[1] + (bh - art.height) // 2
out.paste(art, (ox, oy))
out.save(sys.argv[2], quality=90)
print(f'{sys.argv[2]}: art {art.width}x{art.height} at x {ox}-{ox + art.width}, scale {scale:.2f}')
