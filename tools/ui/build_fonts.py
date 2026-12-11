"""Build the game's bundled UI fonts: subset WOFF2s of Noto Serif KR / Noto Sans KR / Cinzel (all SIL OFL 1.1).

    python tools/ui/build_fonts.py [--serif PATH] [--sans PATH] [--display PATH] [--out DIR] [--only korean|display]
                                   [--compare-static]

Sources default to the Windows fonts folder (%WINDIR%\\Fonts\\NotoSerifKR-VF.ttf / NotoSansKR-VF.ttf). Output goes to
public/assets/fonts/ (relative to the repo root). src/ui/fonts.ts must list the same file names / weights.

Glyph set = the 2,350 KS X 1001 Hangul syllables
          + every character in src/**/*.ts, src/**/*.css, index.html
          + Basic Latin, Latin-1, general punctuation, number forms, arrows, geometric shapes, CJK punctuation,
            Hangul compatibility jamo, fullwidth ASCII.
Faces (the weights the UI really renders: 400 / 500 / 700, measured with a computed-style scan of every UI screen):
  aa-serif.woff2         display serif (titles, names, Latin display, wordmark), variable wght 400–700
  aa-sans.woff2          body text, variable wght 400–700
  aa-sans-900-num.woff2  canvas damage numbers (weights 800 / 900): static 900, digits and a few marks only
  aa-display.woff2       Latin display ('AA Display': wordmark, seed codes, NEW tag, .latin captions), Cinzel
                         (tools/ui/fonts-src/Cinzel-wght.ttf, licence OFL-Cinzel.txt beside it), variable wght 400–700,
                         Basic Latin + Latin-1 + common punctuation only (Hangul in .latin captions falls to 'AA Serif')
A wght 400–700 variable subset is smaller than two static instances per family (see --compare-static) and also
renders 500 exactly, so no weight is ever synthesised.
The faces keep the font's copyright / licence name records (OFL requires the licence to travel with the font).
"""
from __future__ import annotations

import argparse
import io
import os
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[2]
FONTS_DIR = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"

EXTRA_RANGES = [
    (0x0020, 0x007E),  # Basic Latin
    (0x00A0, 0x00FF),  # Latin-1 punctuation / symbols / letters
    (0x2000, 0x206F),  # general punctuation
    (0x2070, 0x209F),  # super / subscripts
    (0x20A0, 0x20BF),  # currency
    (0x2150, 0x218F),  # number forms (Ⅰ Ⅱ Ⅲ …)
    (0x2190, 0x21FF),  # arrows
    (0x2200, 0x22FF),  # math operators (× ± ≤ …)
    (0x2460, 0x24FF),  # enclosed alphanumerics
    (0x2500, 0x257F),  # box drawing
    (0x25A0, 0x25FF),  # geometric shapes (◆ ◇ ▲ ▼ …)
    (0x2600, 0x26FF),  # misc symbols (★ ☆ …) where the font has them
    (0x3000, 0x303F),  # CJK symbols and punctuation
    (0x3131, 0x318E),  # Hangul compatibility jamo
    (0xFF01, 0xFF5E),  # fullwidth ASCII
]
DISPLAY_RANGES = [(0x0020, 0x007E), (0x00A0, 0x00FF), (0x2013, 0x2014), (0x2018, 0x201E), (0x2020, 0x2022),
                  (0x2026, 0x2026), (0x2032, 0x2033), (0x2122, 0x2122), (0x2212, 0x2212)]
NUM_CHARS = "0123456789.,+-−×%kKmMbB▲▼!?() "  # canvas damage numbers (fmt() + weak / resist marks)


def ksx1001_hangul() -> set[int]:
    out = set()
    for c in range(0xAC00, 0xD7A4):
        try:
            if len(chr(c).encode("euc_kr")) == 2:  # 8-byte make-up sequences = not in the 2,350 set
                out.add(c)
        except UnicodeEncodeError:
            pass
    return out


def source_chars() -> set[int]:
    files = list((ROOT / "src").rglob("*.ts")) + list((ROOT / "src").rglob("*.css")) + [ROOT / "index.html"]
    out: set[int] = set()
    for f in files:
        out.update(ord(ch) for ch in f.read_text(encoding="utf-8", errors="ignore") if ord(ch) >= 0x20)
    return out


def text_set() -> set[int]:
    cps = ksx1001_hangul() | source_chars()
    for a, b in EXTRA_RANGES:
        cps.update(range(a, b + 1))
    return cps


def subset_font(font: TTFont, unicodes: set[int]) -> TTFont:
    opts = subset.Options()
    opts.flavor = None
    opts.layout_features = ["kern", "liga", "clig", "calt", "ccmp", "locl", "mark", "mkmk", "palt", "vkrn"]
    opts.name_IDs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14]  # keep copyright + licence records
    opts.name_languages = [0x409]
    opts.hinting = False
    opts.notdef_outline = True
    opts.recalc_bounds = True
    opts.drop_tables += ["DSIG", "VORG", "vhea", "vmtx"]
    s = subset.Subsetter(opts)
    s.populate(unicodes=sorted(unicodes))
    s.subset(font)
    return font


def woff2_bytes(font: TTFont) -> bytes:
    font.flavor = "woff2"
    buf = io.BytesIO()
    font.save(buf)
    return buf.getvalue()


def build_static(src: Path, unicodes: set[int], weight: int, family: str) -> bytes:
    font = TTFont(src)
    subset_font(font, unicodes)  # subset first: instancing the full 24 MB CJK font is slow
    inst = instancer.instantiateVariableFont(font, {"wght": weight}, updateFontNames=False)
    inst["OS/2"].usWeightClass = weight
    # family / style names so a devtools font panel reads sensibly (CSS uses the FontFace family, not these)
    style = "Bold" if weight >= 700 else "Regular"
    name = inst["name"]
    for rec in list(name.names):
        if rec.nameID in (1, 2, 3, 4, 6, 16, 17):
            name.removeNames(nameID=rec.nameID)
    full = f"{family} {weight}"
    name.setName(family, 1, 3, 1, 0x409)
    name.setName(style, 2, 3, 1, 0x409)
    name.setName(f"{full};subset", 3, 3, 1, 0x409)
    name.setName(full, 4, 3, 1, 0x409)
    name.setName(re.sub(r"\s+", "", full), 6, 3, 1, 0x409)
    return woff2_bytes(inst)


def build_variable(src: Path, unicodes: set[int], lo: int, hi: int) -> bytes:
    font = TTFont(src)
    subset_font(font, unicodes)
    inst = instancer.instantiateVariableFont(font, {"wght": (lo, hi)}, updateFontNames=False)
    return woff2_bytes(inst)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--serif", type=Path, default=FONTS_DIR / "NotoSerifKR-VF.ttf")
    ap.add_argument("--sans", type=Path, default=FONTS_DIR / "NotoSansKR-VF.ttf")
    ap.add_argument("--display", type=Path, default=ROOT / "tools" / "ui" / "fonts-src" / "Cinzel-wght.ttf")
    ap.add_argument("--out", type=Path, default=ROOT / "public" / "assets" / "fonts")
    ap.add_argument("--only", choices=["korean", "display"], help="build only the Korean faces or only the display face")
    ap.add_argument("--compare-static", action="store_true", help="also report the size of static 400 + 700 instances")
    a = ap.parse_args()
    need = {"korean": (a.serif, a.sans), "display": (a.display,)}.get(a.only, (a.serif, a.sans, a.display))
    for p in need:
        if not p.is_file():
            print(f"missing source font: {p}", file=sys.stderr)
            return 1
    a.out.mkdir(parents=True, exist_ok=True)

    total = 0

    def emit(name: str, data: bytes) -> None:
        nonlocal total
        (a.out / name).write_bytes(data)
        total += len(data)
        print(f"  {name:24s} {len(data) / 1024:8.1f} KB")

    text: set[int] = set()
    if a.only != "display":
        text = text_set()
        print(f"glyph set: {len(text)} code points ({len(ksx1001_hangul())} KS X 1001 Hangul)")
        emit("aa-serif.woff2", build_variable(a.serif, text, 400, 700))
        emit("aa-sans.woff2", build_variable(a.sans, text, 400, 700))
        emit("aa-sans-900-num.woff2", build_static(a.sans, {ord(c) for c in NUM_CHARS}, 900, "AA Sans Num"))
    if a.only != "korean":
        disp = {c for lo, hi in DISPLAY_RANGES for c in range(lo, hi + 1)}
        emit("aa-display.woff2", build_variable(a.display, disp, 400, 700))
    print(f"  {'total':24s} {total / 1024:8.1f} KB")
    if a.compare_static and text:
        for label, src in (("serif", a.serif), ("sans", a.sans)):
            n = sum(len(build_static(src, text, w, label)) for w in (400, 700))
            print(f"  (static {label} 400 + 700: {n / 1024:.1f} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
