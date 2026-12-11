# UI ornaments are generated on pure black (no fake checkerboards). This turns "gold linework on black" into a real
# alpha PNG: alpha = brightness of the pixel (max channel, with a small floor cut), colour = un-premultiplied RGB, so the
# ornament composites on any dark plate exactly like the original looked on black.
# Usage:  python tools/ui/key_alpha.py <raw.png> <out.png> [floor=10] [gain=1.15]
# Check:  python tools/ui/key_alpha.py --check <file> [<file> ...]   (size, mode, alpha stats, corner pixels)
import sys
from PIL import Image


def key(src: str, dst: str, floor: int = 10, gain: float = 1.15) -> None:
    im = Image.open(src).convert('RGB')
    px = im.load()
    w, h = im.size
    out = Image.new('RGBA', (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            m = max(r, g, b)
            a = 0 if m <= floor else min(255, int((m - floor) * 255 / (255 - floor) * gain))
            if a == 0:
                op[x, y] = (0, 0, 0, 0)
            else:
                k = 255 / m                      # un-premultiply against black
                op[x, y] = (min(255, int(r * k)), min(255, int(g * k)), min(255, int(b * k)), a)
    out.save(dst)
    print(f'keyed {src} -> {dst} {w}x{h}')


def check(paths: list[str]) -> None:
    for p in paths:
        try:
            im = Image.open(p)
        except Exception as e:  # noqa: BLE001
            print(f'{p}: CANNOT OPEN ({e})')
            continue
        w, h = im.size
        info = f'{p}: {w}x{h} {im.format} mode={im.mode}'
        rgba = im.convert('RGBA')
        px = rgba.load()
        corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
        alphas = list(rgba.getchannel('A').getdata())
        n = len(alphas)
        transparent = sum(1 for a in alphas if a == 0) / n
        opaque = sum(1 for a in alphas if a == 255) / n
        lum = [max(r, g, b) for r, g, b, _ in rgba.getdata()]
        dark = sum(1 for v in lum if v <= 8) / n
        print(f'{info} | alpha: {transparent:.0%} clear, {opaque:.0%} solid | black(<=8): {dark:.0%} | corners: {corners}')


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == '--check':
        check(sys.argv[2:])
    elif len(sys.argv) >= 3:
        key(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 10, float(sys.argv[4]) if len(sys.argv) > 4 else 1.15)
    else:
        print(__doc__ or 'usage: key_alpha.py <raw> <out> | --check <files>')
