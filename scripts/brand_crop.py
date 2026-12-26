#!/usr/bin/env python3
"""Make the Atlas pictures of ITOC from docs/brand/atlas-card.webp, the picture in Atlas's card on the HackNyang home page.

usage: python3 scripts/brand_crop.py        needs Pillow (system python3-pil is enough; not a runtime dependency of ITOC)
  apps/web/public/brand/atlas-176.png   the card: Atlas with the telephone in an indigo ring, for the menu, the sign-in page and the portal
  apps/web/public/brand/atlas-352.png   the same, large: empty screens and the 404 and error pages
  apps/web/public/favicon-32.png        the same picture, closer to the face, for the browser tab
  apps/web/public/apple-touch-icon.png  the picture without the ring, for the home screen of a phone (it rounds the corners itself)
  docs/brand/atlas.png                  the card of the README
The ring has the measures of the home page (css/site.css, .ring). Where the picture comes from: docs/brand/PROVENANCE.md.
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RING, INK = "#6a5cff", "#3b2519"        # --c of .c-atlas and --ink of the home page
FACE = (48, -8, 252, 196)               # the whole head with both ears, centred, inside a circle
BIG = 1408                              # work size: every picture below is a downscale of it


def disc(margin):
    m = Image.new("L", (BIG, BIG), 0)
    ImageDraw.Draw(m).ellipse((margin, margin, BIG - 1 - margin, BIG - 1 - margin), fill=255)
    return m


def crop(picture, box):
    """picture.crop, with the top row of pixels stretched upwards where the box starts above the picture (it would be black)."""
    left, top, right, bottom = box
    if top >= 0:
        return picture.crop(box)
    out = Image.new("RGB", (right - left, bottom - top))
    out.paste(picture.crop((left, 0, right, bottom)), (0, -top))
    out.paste(picture.crop((left, 0, right, 1)).resize((right - left, -top)), (0, 0))
    return out


def card(picture, ink=2.5 / 124, ring=.045):
    """The picture in a ring; ink and ring are widths as a share of the whole."""
    ink, edge = BIG * ink, BIG * (ink + ring)
    side = round(BIG - 2 * edge)
    c = Image.new("RGBA", (BIG, BIG), RING)
    c.paste(picture.resize((side, side), Image.LANCZOS), (round(edge), round(edge)), disc(edge).crop((round(edge), round(edge), round(edge) + side, round(edge) + side)))
    out = Image.new("RGBA", (BIG, BIG), INK)
    out.paste(c, (0, 0), disc(ink))
    out.putalpha(disc(0))
    return out


def main() -> None:
    picture = Image.open(ROOT / "docs/brand/atlas-card.webp").convert("RGB")
    whole, tab = card(picture), card(crop(picture, FACE), ink=0, ring=.06)
    web = ROOT / "apps/web/public"
    for im, size, path in ((whole, 176, web / "brand/atlas-176.png"), (whole, 352, web / "brand/atlas-352.png"), (tab, 32, web / "favicon-32.png"),
                           (picture, 180, web / "apple-touch-icon.png"), (whole, 352, ROOT / "docs/brand/atlas.png")):
        im.resize((size, size), Image.LANCZOS).save(path, optimize=True)
        print(path.relative_to(ROOT), size)


if __name__ == "__main__":
    main()
