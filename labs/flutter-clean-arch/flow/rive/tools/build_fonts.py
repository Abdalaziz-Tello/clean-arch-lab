#!/usr/bin/env python3
"""Build the two small fonts flow.riv embeds (run with `python3 -I`, needs fontTools).

  FlowMono-Regular.ttf   IBM Plex Mono 400 (Latin) + IBM Plex Sans Arabic 400 (core Arabic),
                         plus hand-drawn → ✓ ✕. Used for hop labels, roles and badges.
  FlowMono-SemiBold.ttf  IBM Plex Mono 600 (Latin) plus the same three symbols. Used for node labels.

Both sources are SIL OFL 1.1 (see fonts/OFL.txt). The OFL reserves the name "Plex", so the
modified fonts are renamed "Flow Mono".

Usage: python3 -I tools/build_fonts.py <plex-mono-400.woff> <plex-mono-600.woff> <plex-sans-arabic-400.woff>
(the @fontsource/ibm-plex-mono and @fontsource/ibm-plex-sans-arabic "latin"/"arabic" files work).
"""
import os
import sys
import tempfile

from fontTools import subset
from fontTools.merge import Merger
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'fonts')

LATIN = 'U+0020-007E,U+00A0,U+00B7,U+00D7,U+2013,U+2014,U+2026'
ARABIC = 'U+060C,U+061B,U+061F,U+0621-0652,U+0660-0669,U+0640,U+200C-200F'
ARABIC_FEATURES = ['init', 'medi', 'fina', 'isol', 'rlig', 'liga', 'calt', 'mark', 'mkmk', 'ccmp']


def subset_font(src, dst, unicodes, features):
    opts = subset.Options()
    opts.flavor = None
    opts.hinting = False
    opts.desubroutinize = True
    opts.layout_features = features
    opts.notdef_outline = True
    opts.name_IDs = ['*']
    font = subset.load_font(src, opts)
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=subset.parse_unicodes(unicodes))
    sub.subset(font)
    subset.save_font(font, dst, opts)


def poly(pen, pts):
    pen.moveTo(pts[0])
    for p in pts[1:]:
        pen.lineTo(p)
    pen.closePath()


def bar(pen, x0, y0, x1, y1, w):
    """A straight stroke of width w from (x0,y0) to (x1,y1), as a quad."""
    dx, dy = x1 - x0, y1 - y0
    n = (dx * dx + dy * dy) ** 0.5
    ox, oy = -dy / n * w / 2, dx / n * w / 2
    poly(pen, [(x0 + ox, y0 + oy), (x1 + ox, y1 + oy), (x1 - ox, y1 - oy), (x0 - ox, y0 - oy)])


def add_symbols(font, weight):
    """Draw → ✓ ✕ on the 600-unit mono advance, so labels stay aligned."""
    w = 70 if weight == 400 else 92
    glyphs = {}

    pen = TTGlyphPen(None)  # → arrow
    bar(pen, 70, 330, 470, 330, w)
    poly(pen, [(560, 330), (380, 500), (380 - w * 0.2, 450), (470, 330), (380 - w * 0.2, 210), (380, 160)])
    glyphs[0x2192] = ('uni2192', pen.glyph())

    pen = TTGlyphPen(None)  # ✓ check
    bar(pen, 70, 340, 230, 150, w)
    bar(pen, 205, 150, 540, 560, w)
    glyphs[0x2713] = ('uni2713', pen.glyph())

    pen = TTGlyphPen(None)  # ✕ cross
    bar(pen, 110, 120, 490, 520, w)
    bar(pen, 110, 520, 490, 120, w)
    glyphs[0x2715] = ('uni2715', pen.glyph())

    order = font.getGlyphOrder()
    for cp, (name, glyph) in glyphs.items():
        order.append(name)
        font['glyf'][name] = glyph
        glyph.recalcBounds(font['glyf'])
        font['hmtx'][name] = (600, glyph.xMin)
        for table in font['cmap'].tables:
            if table.isUnicode():
                table.cmap[cp] = name
    font.setGlyphOrder(order)
    font['maxp'].numGlyphs = len(order)


def rename(font, style):
    legacy = 'Flow Mono' if style == 'Regular' else f'Flow Mono {style}'
    names = {1: legacy, 2: 'Regular', 4: f'Flow Mono {style}',
             6: f'FlowMono-{style.replace(" ", "")}', 16: 'Flow Mono', 17: style}
    table = font['name']
    table.names = [n for n in table.names if n.nameID not in (1, 2, 3, 4, 6, 16, 17)]
    for nid, value in names.items():
        table.setName(value, nid, 3, 1, 0x409)
        table.setName(value, nid, 1, 0, 0)
    table.setName(f'Flow Mono {style}; built from IBM Plex (OFL 1.1)', 3, 3, 1, 0x409)


def main(mono400, mono600, arabic400):
    os.makedirs(OUT, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        m4 = os.path.join(tmp, 'm4.ttf')
        m6 = os.path.join(tmp, 'm6.ttf')
        ar = os.path.join(tmp, 'ar.ttf')
        subset_font(mono400, m4, LATIN, [])
        subset_font(mono600, m6, LATIN, [])
        subset_font(arabic400, ar, ARABIC, ARABIC_FEATURES)

        regular = Merger().merge([m4, ar])
        add_symbols(regular, 400)
        rename(regular, 'Regular')
        regular.save(os.path.join(OUT, 'FlowMono-Regular.ttf'))

        semi = TTFont(m6)
        add_symbols(semi, 600)
        rename(semi, 'SemiBold')
        semi.save(os.path.join(OUT, 'FlowMono-SemiBold.ttf'))

    for f in ('FlowMono-Regular.ttf', 'FlowMono-SemiBold.ttf'):
        p = os.path.join(OUT, f)
        cmap = TTFont(p).getBestCmap()
        need = [0x41, 0x2026, 0x2192, 0x2713, 0x2715] + ([0x0628, 0x060C] if 'Regular' in f else [])
        missing = [hex(c) for c in need if c not in cmap]
        print(f, os.path.getsize(p), 'bytes', 'missing ' + ','.join(missing) if missing else 'ok')


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
