# Spell icons are shown cropped to a DIAMOND (square rotated 45°) with a frame drawn over its rim. A painted icon whose
# subject reaches the corners of its square gets its tips cut off. This re-centres and scales each icon so the subject
# sits inside the diamond with a margin for the frame, feathers the scaled picture into a flat dark background (no visible
# square), and fades whatever still reaches the rim (long rays, flame tails) instead of hard-clipping it.
#
# Usage:  python tools/ui/fit_diamond.py <src.png> <out.webp|png> [size=256] [fit=0.90] [min_scale=0.76]
#         python tools/ui/fit_diamond.py --measure <file> [...]     (how far the subject reaches; 1.00 = diamond edge)
import sys
import numpy as np
from PIL import Image

BG = np.array([8, 6, 13], dtype=np.float32)      # edge colour of every icon (#08060D)
T = 110                                           # max-channel brightness that counts as "subject"


def _grid(w: int):
    yy, xx = np.mgrid[0:w, 0:w].astype(np.float32)
    c = (w - 1) / 2
    return xx - c, yy - c


def measure(im: Image.Image):
    a = np.asarray(im.convert('RGB')).astype(np.float32)
    w = a.shape[0]
    dx, dy = _grid(w)
    m = a.max(axis=2) > T
    u, v = (dx + dy)[m] / w, (dx - dy)[m] / w    # diamond = |u| <= 0.5 and |v| <= 0.5
    return (u.min(), u.max(), v.min(), v.max()), float(((np.abs(dx) + np.abs(dy)) / (w / 2))[m].max())


def smooth(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def fit(src: str, dst: str, size: int = 256, target: float = 0.90, min_scale: float = 0.76) -> None:
    im = Image.open(src).convert('RGB')
    w = im.size[0]
    (u0, u1, v0, v1), reach = measure(im)
    # centre of the subject's bounding box in diamond axes → pixel offset (limited so a lopsided glow cannot drag it far)
    cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
    ox, oy = np.clip((cu + cv) / 2, -0.08, 0.08), np.clip((cu - cv) / 2, -0.08, 0.08)
    half = max(u1 - cu, cu - u0, v1 - cv, cv - v0)                 # half extent along the diamond axes after centring
    scale = float(np.clip(target * 0.5 / max(half, 1e-3), min_scale, 1.25))      # small subjects are enlarged a little
    sw = max(8, int(round(w * scale)))
    small = np.asarray(im.resize((sw, sw), Image.LANCZOS)).astype(np.float32)
    canvas = np.tile(BG, (w, w, 1))
    # feather the scaled picture's square edge into the flat background
    sx, sy = _grid(sw)
    r = np.maximum(np.abs(sx), np.abs(sy)) / (sw / 2)
    alpha = (1 - smooth(0.80, 1.0, r))[..., None]
    x0 = int(round((w - sw) / 2 - ox * w * scale)); y0 = int(round((w - sw) / 2 - oy * w * scale))
    xa, ya = max(0, x0), max(0, y0); xb, yb = min(w, x0 + sw), min(w, y0 + sw)
    sub = small[ya - y0:yb - y0, xa - x0:xb - x0]; al = alpha[ya - y0:yb - y0, xa - x0:xb - x0]
    canvas[ya:yb, xa:xb] = canvas[ya:yb, xa:xb] * (1 - al) + sub * al
    # fade what still reaches the rim of the diamond
    dx, dy = _grid(w)
    l1 = (np.abs(dx) + np.abs(dy)) / (w / 2)
    keep = (1 - smooth(min(0.92, target + 0.02), 1.0, l1))[..., None]
    canvas = BG + (canvas - BG) * keep
    out = Image.fromarray(np.clip(canvas, 0, 255).astype(np.uint8)).resize((size, size), Image.LANCZOS)
    if dst.lower().endswith('.webp'):
        out.save(dst, quality=90, method=6)
    else:
        out.save(dst)
    (_, _, _, _), after = measure(Image.fromarray(np.clip(canvas, 0, 255).astype(np.uint8)))
    print(f'{src} -> {dst}  reach {reach:.2f} -> {after:.2f}  scale {scale:.2f}  shift ({ox:+.3f}, {oy:+.3f})')


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == '--measure':
        for p in sys.argv[2:]:
            box, reach = measure(Image.open(p))
            print(f'{p}: reach {reach:.2f} (1.00 = diamond edge)  u [{box[0]:+.2f}, {box[1]:+.2f}]  v [{box[2]:+.2f}, {box[3]:+.2f}]')
    elif len(sys.argv) >= 3:
        a = sys.argv
        fit(a[1], a[2], int(a[3]) if len(a) > 3 else 256, float(a[4]) if len(a) > 4 else 0.90, float(a[5]) if len(a) > 5 else 0.76)
    else:
        print('usage: fit_diamond.py <src> <out> [size] [fit] [min_scale]  |  --measure <files>')
