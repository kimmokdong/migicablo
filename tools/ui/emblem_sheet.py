# Review sheet for emblem cut-outs: python tools/ui/emblem_sheet.py <prefix> <out.png> id1 id2 ...
# Rows: 128 / 48 / 24 / 16 px on the UI panel colour, then the raw painting. Writes cut-outs to captures/emb/.
import os, subprocess, sys
from PIL import Image
prefix, out, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
R = 'tools/ui/raw/final/emblems'
os.makedirs('captures/emb', exist_ok=True)
ids = [k for k in ids if os.path.exists(f'{R}/{prefix}_{k}.png')]
subprocess.run([sys.executable, 'tools/ui/cut_black.py', '--measure'] + [f'{R}/{prefix}_{k}.png' for k in ids])
for k in ids:
    subprocess.run([sys.executable, 'tools/ui/cut_black.py', f'{R}/{prefix}_{k}.png', f'captures/emb/{prefix}_{k}.webp'], check=True, stdout=subprocess.DEVNULL)
C = 140
sh = Image.new('RGB', (len(ids) * C, 140 + 60 + 36 + 28 + 140), (28, 20, 38))
for n, k in enumerate(ids):
    im = Image.open(f'captures/emb/{prefix}_{k}.webp').convert('RGBA'); y = 6
    for s in (128, 48, 24, 16):
        t = im.resize((s, s), Image.LANCZOS); sh.paste(t, (n * C + (C - s) // 2, y), t); y += s + 12
    sh.paste(Image.open(f'{R}/{prefix}_{k}.png').convert('RGB').resize((128, 128), Image.LANCZOS), (n * C + 6, y))
sh.save(out); print(len(ids), 'emblems ->', out)
