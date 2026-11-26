"""Build the desk props and the app/tray icons from the source art in art/props.

    python scripts/build_props.py

art/props/mouse_<theme>.png -> assets/props/mouse_<theme>.webp  (one mouse per keyboard theme, buttons facing the viewer)
art/props/pad_<theme>.png   -> assets/props/pad_<theme>.webp    (the matching mouse pad)
art/props/hand.png   -> assets/props/hand.webp    (petting hand)
art/props/icon.png   -> assets/icon.png (512), assets/tray.png (16) + @1.5x/@2x (24/32)
SPDX-License-Identifier: GPL-3.0-only
"""
import os
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART = os.path.join(ROOT, 'art', 'props')
OUT = os.path.join(ROOT, 'assets', 'props')


def trimmed(name):
    im = Image.open(os.path.join(ART, name)).convert('RGBA')
    a = im.getchannel('A').point(lambda v: 255 if v > 8 else 0)
    return im.crop(a.getbbox())


def fit(im, w=None, h=None):
    if w:
        h = round(im.height * w / im.width)
    else:
        w = round(im.width * h / im.height)
    return im.resize((w, h), Image.LANCZOS)


def save_webp(im, name):
    os.makedirs(OUT, exist_ok=True)
    im.save(os.path.join(OUT, name), 'WEBP', quality=92, method=6)
    print('props', name, im.size)


def square(im, margin):
    side = round(max(im.size) * (1 + margin * 2))
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.alpha_composite(im, ((side - im.width) // 2, (side - im.height) // 2))
    return sq


def icon_sizes():
    src = square(trimmed('icon.png'), 0.03)
    src.resize((512, 512), Image.LANCZOS).save(os.path.join(ROOT, 'assets', 'icon.png'), optimize=True)
    for size, suffix in ((16, ''), (24, '@1.5x'), (32, '@2x')):
        # downscale in two steps and sharpen a touch so the face still reads at tray size
        im = src.resize((size * 4, size * 4), Image.LANCZOS).resize((size, size), Image.LANCZOS)
        im = im.filter(ImageFilter.UnsharpMask(radius=0.6, percent=60, threshold=1))
        im.save(os.path.join(ROOT, 'assets', f'tray{suffix}.png'), optimize=True)
    print('icons ok')


if __name__ == '__main__':
    for f in sorted(os.listdir(ART)):
        if f.startswith('mouse_') and f.endswith('.png'):
            save_webp(fit(trimmed(f), h=180), f[:-4] + '.webp')
        if f.startswith('pad_') and f.endswith('.png'):
            save_webp(fit(trimmed(f), w=260), f[:-4] + '.webp')
    save_webp(fit(trimmed('hand.png'), w=320), 'hand.webp')
    icon_sizes()
