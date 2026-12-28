#!/usr/bin/env python3
"""Extend main-branch INBOX lockup PNG with an S glyph (RGBA). INBOX pixels unchanged."""
from __future__ import annotations

import base64
import io
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
FONT_DIR = Path(__file__).resolve().parent / 'fonts'
BEBAS = FONT_DIR / 'BebasNeue-Regular.ttf'
BEBAS_URL = (
    'https://github.com/google/fonts/raw/main/ofl/bebasneue/BebasNeue-Regular.ttf'
)
SRC = Path('/tmp/lockup-orig.png')
OUT_PNG = ROOT / 'public/brand/inbox-logo-lockup.png'
OUT_SVG = ROOT / 'public/brand/inbox-logo-lockup.svg'

TEXT_TOP = 13
TEXT_BOTTOM = 85
TEXT_START = 155  # O crop start (INBOX region uses x < ~290 unchanged)
CRIMSON = (196, 30, 30, 255)
BEBAS_SIZE = 97


def ensure_bebas() -> Path:
    if BEBAS.is_file():
        return BEBAS
    FONT_DIR.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(BEBAS_URL, BEBAS)
    return BEBAS


def copy_region_exact(dest: Image.Image, src: Image.Image, src_w: int, src_h: int) -> None:
    for y in range(src_h):
        for x in range(src_w):
            dest.putpixel((x, y), src.getpixel((x, y)))


def render_glyph(font: ImageFont.FreeTypeFont, ch: str) -> Image.Image:
    im = Image.new('RGBA', (120, 120), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    draw.text((0, 0), ch, font=font, fill=CRIMSON)
    box = im.getbbox()
    if not box:
        raise SystemExit(f'failed to render {ch!r}')
    return im.crop(box)


def build_lockup() -> Image.Image:
    if not SRC.is_file():
        raise SystemExit(
            f'missing {SRC}; extract with: git show main:public/brand/inbox-logo-lockup.png > {SRC}',
        )

    orig = Image.open(SRC).convert('RGBA')
    w, h = orig.size

    o_crop = orig.crop((TEXT_START, TEXT_TOP, 202, TEXT_BOTTOM))
    x_crop = orig.crop((202, TEXT_TOP, w, TEXT_BOTTOM))
    o_ink = o_crop.getbbox()
    x_ink = x_crop.getbbox()
    if not o_ink or not x_ink:
        raise SystemExit('could not measure O/X ink bounds')

    x_right = 202 + x_ink[2]
    o_right = TEXT_START + o_ink[2]
    x_left = 202 + x_ink[0]
    letter_gap = max(10, x_left - o_right)

    font = ImageFont.truetype(str(ensure_bebas()), BEBAS_SIZE)
    s_glyph = render_glyph(font, 'S')
    sx = x_right + letter_gap
    sy = TEXT_TOP + o_ink[1]
    new_w = sx + s_glyph.width + 10

    out = Image.new('RGBA', (new_w, h), (0, 0, 0, 0))
    copy_region_exact(out, orig, w, h)
    out.paste(s_glyph, (sx, sy), s_glyph)
    return out


def write_svg(png_bytes: bytes, width: int, height: int) -> None:
    b64 = base64.b64encode(png_bytes).decode()
    OUT_SVG.write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" role="img" aria-label="Inboxs">\n'
        f'  <image width="{width}" height="{height}" href="data:image/png;base64,{b64}"/>\n'
        '</svg>\n',
        encoding='utf-8',
    )


def main() -> None:
    out = build_lockup()
    buf = io.BytesIO()
    out.save(buf, format='PNG', optimize=True)
    png_bytes = buf.getvalue()
    OUT_PNG.write_bytes(png_bytes)
    write_svg(png_bytes, out.width, out.height)
    print(f'wrote {OUT_PNG} ({out.width}x{out.height}, {len(png_bytes)} bytes)')


if __name__ == '__main__':
    main()