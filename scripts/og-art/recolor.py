"""Swap the amber accent of a raw for brand green, keeping grey lines and shading.
Each pixel's darkness below the canvas is split into a grey part k*(1,1,1) and
an accent part t*(canvas - accent); the accent part is re-tinted green.
usage: recolor.py raw.png out.png"""
import sys
import numpy as np
from PIL import Image

src = Image.open(sys.argv[1]).convert('RGB')
a = np.asarray(src, dtype=np.float32)
edge = np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3)])
C = np.median(edge, axis=0)
AMBER = np.array([245, 165, 36], np.float32)
GREEN = np.array([0, 194, 122], np.float32)
d = C - a
basis = np.stack([np.ones(3, np.float32), C - AMBER], axis=1)       # 3x2
coef, *_ = np.linalg.lstsq(basis, d.reshape(-1, 3).T, rcond=None)   # 2xN
k, t = coef
t = np.clip(t, 0, None)
k = np.where(t > 0, k, d.reshape(-1, 3).mean(1))
out = C - (np.outer(k, np.ones(3)) + np.outer(t, C - GREEN))
out = np.where((t > 0.03)[:, None], out, a.reshape(-1, 3))
Image.fromarray(np.clip(out, 0, 255).reshape(a.shape).astype(np.uint8)).save(sys.argv[2])
print(sys.argv[2], 'recoloured px', int((t > 0.03).sum()))
