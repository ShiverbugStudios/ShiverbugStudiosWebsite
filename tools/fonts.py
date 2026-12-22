"""Makes the two web fonts from the full ones in source/fonts.

    python tools/fonts.py

Keeps only the letters an English site types and the widths and weights the styles use, which takes both to 44 KB
together. Both fonts are under the SIL Open Font License, and its text goes with them. Needs fontTools and brotli.
"""
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
LETTERS = [*range(0x20, 0x7F), *range(0xA0, 0x100), 0x131, 0x152, 0x153, 0x160, 0x161, 0x178, 0x17D, 0x17E, 0x2013, 0x2014, 0x2018,
           0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x20AC, 0x2122, 0x2212, 0x2032, 0x2033]
FONTS = {"anybody": ("Anybody[wdth,wght].ttf", {"wght": 900, "wdth": (80, 115)}),
         "atkinson": ("AtkinsonHyperlegibleNext[wght].ttf", {"wght": (400, 700)})}

for name, (source, limits) in FONTS.items():
    font = instancer.instantiateVariableFont(TTFont(ROOT / "source/fonts" / source), limits)
    if "gvar" in font:  # a letter that never varies loses its entry, and the next step wants one for each
        for glyph in font.getGlyphOrder():
            try:
                font["gvar"].variations[glyph]
            except KeyError:
                font["gvar"].variations[glyph] = []
    options = subset.Options()
    options.flavor, options.layout_features, options.hinting = "woff2", ["kern", "liga", "tnum", "case"], False
    options.desubroutinize, options.notdef_outline, options.name_IDs = True, True, [0, 1, 2, 3, 4, 5, 6, 13, 14]
    maker = subset.Subsetter(options)
    maker.populate(unicodes=LETTERS)
    maker.subset(font)
    font.flavor = "woff2"
    out = ROOT / f"assets/fonts/{name}.woff2"
    font.save(out)
    print(out.name, f"{out.stat().st_size / 1000:.0f} KB")
