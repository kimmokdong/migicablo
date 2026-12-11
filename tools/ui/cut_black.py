# Emblem icons are generated as an opaque painting on PURE BLACK. This cuts the black away and keeps the subject whole:
#   1. flood from the canvas border through every pixel darker than HALO (brightest channel) — that region is
#      "outside": black background plus the soft glow around the subject;
#   2. outside pixels get alpha from their brightness (so a glow fades out instead of leaving a dark ring) and their
#      colour is un-premultiplied against black; everything the flood could not reach is the subject and stays opaque,
#      including its dark interior shadows (the bright rim around the silhouette is what stops the flood);
#   3. crop to the subject, pad to a square with a small margin, resample, save WebP with alpha.
#   Ring-shaped emblems: --holes N also clears ENCLOSED pure-black areas (brightness <= N, at least 600 px), e.g. the
#   inside of a ring, which the border flood cannot reach. Off by default so dark interior shadows stay opaque.
# Usage:  python tools/ui/cut_black.py <raw.png> <out.webp> [--size 192] [--halo 90] [--margin 0.06] [--holes 10]
# Check:  python tools/ui/cut_black.py --measure <raw.png> [...]   (border blackness, subject box, leak estimate)
import sys
from collections import deque

import numpy as np
from PIL import Image

FLOOR = 8          # brightness at or below this is fully transparent outside the subject


def outside_mask(m: np.ndarray, halo: int) -> np.ndarray:
    h, w = m.shape
    dark = m <= halo
    out = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if dark[y, x] and not out[y, x]:
                out[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if dark[y, x] and not out[y, x]:
                out[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and dark[ny, nx] and not out[ny, nx]:
                out[ny, nx] = True
                q.append((ny, nx))
    return out


def open_holes(m: np.ndarray, out: np.ndarray, halo: int, holes: int, min_area: int = 600) -> np.ndarray:
    """Add enclosed pure-black regions (and the glow fading into them) to the outside mask."""
    h, w = m.shape
    black = (m <= holes) & ~out
    seen = np.zeros((h, w), dtype=bool)
    dark = m <= halo
    out = out.copy()
    for sy, sx in zip(*np.nonzero(black)):
        if seen[sy, sx]:
            continue
        comp = [(int(sy), int(sx))]
        seen[sy, sx] = True
        k = 0
        while k < len(comp):
            y, x = comp[k]
            k += 1
            for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= ny < h and 0 <= nx < w and black[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    comp.append((ny, nx))
        if len(comp) < min_area:
            continue
        q = deque(comp)
        for y, x in comp:
            out[y, x] = True
        while q:                                             # let the hole's own soft edge fade like the outer glow
            y, x = q.popleft()
            for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= ny < h and 0 <= nx < w and dark[ny, nx] and not out[ny, nx]:
                    out[ny, nx] = True
                    q.append((ny, nx))
    return out


def cut(rgb: np.ndarray, halo: int, holes: int = 0) -> np.ndarray:
    m = rgb.max(axis=2).astype(np.float32)
    out = outside_mask(m, halo)
    if holes > 0:
        out = open_holes(m, out, halo, holes)
    alpha = np.full(m.shape, 255.0, dtype=np.float32)
    ramp = np.clip((m - FLOOR) / max(1.0, halo - FLOOR), 0.0, 1.0) * 255.0
    alpha[out] = ramp[out]
    col = rgb.astype(np.float32)
    k = np.where(out & (m > FLOOR), np.minimum(4.0, halo / np.maximum(m, 1.0)), 1.0)   # un-premultiply the glow
    col = np.clip(col * k[..., None], 0, 255)
    col[alpha <= 0] = 0
    return np.dstack([col, alpha]).astype(np.uint8)


def measure(path: str, halo: int) -> None:
    rgb = np.asarray(Image.open(path).convert('RGB'))
    h, w, _ = rgb.shape
    m = rgb.max(axis=2)
    b = 24
    border = max(int(m[:b].max()), int(m[-b:].max()), int(m[:, :b].max()), int(m[:, -b:].max()))
    ys, xs = np.nonzero(m > 40)
    if len(xs) == 0:
        print(f'{path}: {w}x{h} EMPTY')
        return
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
    out = outside_mask(m.astype(np.float32), halo)
    box = out[y0:y1 + 1, x0:x1 + 1]
    solid = 1.0 - float(box.mean())                       # share of the subject box that stays opaque
    print(f'{path}: {w}x{h}  border max {border}  box {x1 - x0 + 1}x{y1 - y0 + 1} at ({(x0 + x1) // 2},{(y0 + y1) // 2})'
          f'  opaque share of box {solid:.2f}')


def main() -> None:
    a = sys.argv[1:]

    def opt(name: str, default: float) -> float:
        if name in a:
            i = a.index(name)
            v = float(a[i + 1])
            del a[i:i + 2]
            return v
        return default

    size = int(opt('--size', 192))
    halo = int(opt('--halo', 90))
    margin = opt('--margin', 0.06)
    holes = int(opt('--holes', 0))
    if a and a[0] == '--measure':
        for p in a[1:]:
            measure(p, halo)
        return
    if len(a) != 2:
        print(__doc__ or 'usage: cut_black.py <raw.png> <out.webp> [--size N] [--halo N] [--margin F] [--holes N]')
        sys.exit(2)
    src, dst = a
    rgba = cut(np.asarray(Image.open(src).convert('RGB')), halo, holes)
    al = rgba[..., 3]
    ys, xs = np.nonzero(al > 24)
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1
    side = int(max(x1 - x0, y1 - y0) * (1 + 2 * margin))
    canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    crop = Image.fromarray(rgba, 'RGBA').crop((x0, y0, x1, y1))
    canvas.paste(crop, ((side - (x1 - x0)) // 2, (side - (y1 - y0)) // 2))
    canvas.resize((size, size), Image.LANCZOS).save(dst, 'WEBP', quality=92, method=6)
    print(f'{src} -> {dst}  subject {x1 - x0}x{y1 - y0} -> {size}x{size}')


if __name__ == '__main__':
    main()
