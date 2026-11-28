"""Builds the layered cat sprites used by the app from the source art in art/.

Source art (1024x1024 RGBA, transparent background) lives in art/<cat>/:
  base.png    - the full cat, front paws resting at the bottom
  nolegs.png  - same image with the front legs painted out (body layer)
  cover*.png  - painted upper-body poses
  <face>.png  - edits of base.png with a different expression (blink, happy, sleep, hiss, shock)

Output, in assets/cats/<cat>/:
  body.png            - nolegs, aligned to base
  leg_l.png/leg_r.png - the front legs cut out of base.png (feathered top edge)
  face_<name>.png     - just the head region of each expression, feathered, aligned to base
  pose_<name>.webp    - head, raised paws and chest in a single layer
  rig.json            - anchor points (in the 1024 source space) used by the renderer

Usage: python scripts/build_sprites.py <cat>   (reads art/<cat>/rig_src.json for the hand-tuned regions)
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT_SIZE = 768  # sprites are stored at 768px; plenty for 300% zoom


def load(p):
    return Image.open(p).convert('RGBA')


def head_box(img):
    """Bounding box of the opaque pixels in the upper part of the image (head + ears)."""
    a = np.asarray(img.split()[-1]) > 128
    rows = np.where(a.any(axis=1))[0]
    top, bot = rows[0], rows[-1]
    cut = top + int((bot - top) * 0.5)
    cols = np.where(a[top:cut].any(axis=0))[0]
    return top, cols[0], cols[-1]


def phase_shift(a, b):
    fa, fb = np.fft.fft2(a), np.fft.fft2(b)
    r = fb * np.conj(fa)
    r /= np.abs(r) + 1e-6
    corr = np.fft.ifft2(r).real
    dy, dx = np.unravel_index(np.argmax(corr), corr.shape)
    if dy > a.shape[0] // 2: dy -= a.shape[0]
    if dx > a.shape[1] // 2: dx -= a.shape[1]
    return int(dx), int(dy)


def align(img, ref, use_scale=False):
    """Scale (from the head width) then translate (phase correlation) img onto ref."""
    sc = 1.0
    if use_scale:
        t0, l0, r0 = head_box(ref)
        t1, l1, r1 = head_box(img)
        sc = (r0 - l0) / max(1, (r1 - l1))
        if abs(sc - 1) > 0.01:
            w = round(img.width * sc)
            big = img.resize((w, w), Image.LANCZOS)
            canvas = Image.new('RGBA', img.size, (0, 0, 0, 0))
            off = (img.width - w) // 2
            canvas.paste(big, (off, off), big) if off >= 0 else canvas.paste(big.crop((-off, -off, -off + img.width, -off + img.height)), (0, 0))
            img = canvas
        else:
            sc = 1.0
    a = np.asarray(img.split()[-1], dtype=np.float32)
    b = np.asarray(ref.split()[-1], dtype=np.float32)
    dx, dy = phase_shift(a, b)
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    out.paste(img, (dx, dy), img)
    return out, (round(sc, 3), dx, dy)


def feather_mask(size, shape, radius):
    m = Image.new('L', size, 0)
    d = ImageDraw.Draw(m)
    if shape['type'] == 'ellipse':
        cx, cy, rx, ry = shape['cx'], shape['cy'], shape['rx'], shape['ry']
        d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=255)
    else:
        d.polygon([tuple(p) for p in shape['points']], fill=255)
    return m.filter(ImageFilter.GaussianBlur(radius))


def apply_mask(img, mask):
    r, g, b, a = img.split()
    a = Image.fromarray((np.asarray(a, dtype=np.float32) * np.asarray(mask, dtype=np.float32) / 255).astype(np.uint8))
    return Image.merge('RGBA', (r, g, b, a))


def save(img, path):
    s = OUT_SIZE / img.width
    img.resize((OUT_SIZE, round(img.height * s)), Image.LANCZOS).save(path, 'WEBP', quality=90, method=6)


def main(cat):
    src = ROOT / 'art' / cat
    out = ROOT / 'assets' / 'cats' / cat
    out.mkdir(parents=True, exist_ok=True)
    for old in list(out.glob('*.png')) + list(out.glob('*.webp')):
        old.unlink()
    cfg = json.loads((src / 'rig_src.json').read_text(encoding='utf8'))
    base = load(src / 'base.png')
    # body layer: legs (and, when a tail layer exists, the tail) painted out; the head stays in, so there are
    # no seams - expressions are drawn on top of it
    body_src = src / 'body.png' if (src / 'body.png').exists() else src / 'nolegs.png'
    body, off = align(load(body_src), base)
    print('body offset', off)
    save(body, out / 'body.webp')
    rig = {'size': base.width, 'scale': cfg.get('scale', 1), 'legs': {}, 'faces': [], 'head': cfg['head']}
    head_mask = feather_mask(base.size, cfg['head'], cfg['head'].get('feather', 14))

    tail_src = src / 'tail.png'
    if tail_src.exists():
        tail, off = align(load(tail_src), base)
        print('tail offset', off)
        a = np.asarray(tail.split()[-1])
        tail.putalpha(Image.fromarray(np.where(a > 24, a, 0).astype(np.uint8)))
        x0, y0, x1, y1 = tail.getbbox()
        cut = tail.crop((x0, y0, x1, y1))
        s_ = OUT_SIZE / base.width
        cut.resize((round(cut.width * s_), round(cut.height * s_)), Image.LANCZOS).save(out / 'tail.webp', 'WEBP', quality=92, method=6)
        # pivot: the middle of the lowest opaque rows (where the tail leaves the body)
        aa = np.asarray(cut.split()[-1]) > 128
        rows = np.where(aa.any(axis=1))[0]
        band = aa[rows[-1] - 12:rows[-1] + 1]
        xs = np.where(band.any(axis=0))[0]
        rig['tail'] = {'box': [x0, y0, x1, y1], 'base': [int(x0 + xs.mean()), int(y0 + rows[-1] - 8)]}
        print('tail', rig['tail'])

    # eyes: find the two blue irises in the neutral face so the app can redraw them looking around
    arr = np.asarray(base).astype(int)
    r_, g_, b_, a_ = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]
    blue = (b_ > r_ + 40) & (b_ > g_ + 10) & (a_ > 200)
    ys, xs = np.where(blue)
    if len(xs) > 500:
        mid = (xs.min() + xs.max()) / 2
        eyes = []
        for sel in (xs < mid, xs >= mid):
            X, Y = xs[sel], ys[sel]
            eyes.append({'cx': float((X.min() + X.max()) / 2), 'cy': float((Y.min() + Y.max()) / 2),
                         'rx': float((X.max() - X.min()) / 2 / 0.9), 'ry': float((Y.max() - Y.min()) / 2 / 0.9)})
        e0 = eyes[0]
        def col(fy):
            y = int(e0['cy'] + fy * e0['ry'] * 0.85)
            xs_ = range(int(e0['cx'] - e0['rx'] * 0.6), int(e0['cx'] + e0['rx'] * 0.6))
            px = [arr[y, x, :3] for x in xs_ if blue[y, x]]
            c = np.mean(px, axis=0) if px else np.array([90, 150, 210])
            return '#%02x%02x%02x' % tuple(int(v) for v in c)
        rig['eyes'] = {'list': eyes, 'irisTop': col(-0.75), 'irisMid': col(0.35), 'irisBottom': col(0.8),
                       'pupil': '#141a26', 'pupilEdge': '#2a3550', 'pupilR': cfg.get('pupilR', 0.66)}
        print('eyes', rig['eyes'])

    legs_src = src / 'legs.png'
    if legs_src.exists():
        # clean leg layer painted by the artist/model: everything but the two front legs is transparent.
        legs, off = align(load(legs_src), base)
        print('legs offset', off)
        a = np.asarray(legs.split()[-1])
        a = np.where(a > 24, a, 0).astype(np.uint8)  # drop faint haze so edges stay clean
        legs.putalpha(Image.fromarray(a))
        cols = np.where((a > 64).any(axis=0))[0]
        # split at the emptiest column between the two legs
        mid0, mid1 = cols[0] + (cols[-1] - cols[0]) // 3, cols[0] + 2 * (cols[-1] - cols[0]) // 3
        colsum = (a > 64).sum(axis=0)
        split = mid0 + int(np.argmin(colsum[mid0:mid1]))
        for side, (x0c, x1c) in (('l', (0, split)), ('r', (split, base.width))):
            part = Image.new('RGBA', base.size, (0, 0, 0, 0))
            part.paste(legs.crop((x0c, 0, x1c, base.height)), (x0c, 0))
            x0, y0, x1, y1 = part.getbbox()
            cut = part.crop((x0, y0, x1, y1))
            # fade the top ~40px so the leg melts into the chest fur instead of ending in a hard edge
            al = np.asarray(cut.split()[-1], dtype=np.float32)
            ramp = np.clip(np.arange(al.shape[0]) / 40.0, 0, 1)[:, None]
            cut.putalpha(Image.fromarray((al * ramp).astype(np.uint8)))
            s_ = OUT_SIZE / base.width
            cut.resize((round(cut.width * s_), round(cut.height * s_)), Image.LANCZOS).save(out / f'leg_{side}.webp', 'WEBP', quality=92, method=6)
            cx = (x0 + x1) / 2
            paw_h = cfg.get('pawHeight', 95)
            rig['legs'][side] = {'box': [x0, y0, x1, y1], 'shoulder': [cx, y0 + 10], 'paw': [cx, y1 - paw_h * 0.45], 'pawTop': y1 - paw_h}
            print('leg', side, rig['legs'][side])
    else:
        for side in ('l', 'r'):
            leg = cfg['legs'][side]
            m = feather_mask(base.size, {'type': 'poly', 'points': leg['points']}, leg.get('feather', 3))
            cut = apply_mask(base, m)
            x0, y0, x1, y1 = cut.getbbox()
            cut = cut.crop((x0, y0, x1, y1))
            s_ = OUT_SIZE / base.width
            cut.resize((round(cut.width * s_), round(cut.height * s_)), Image.LANCZOS).save(out / f'leg_{side}.webp', 'WEBP', quality=92, method=6)
            rig['legs'][side] = {'box': [x0, y0, x1, y1], 'shoulder': leg['shoulder'], 'paw': leg['paw'], 'pawTop': leg['pawTop']}
    for face in cfg['faces']:
        p = src / f'{face}.png'
        if not p.exists():
            print('missing face', face)
            continue
        img, off = align(load(p), base)
        print(face, 'offset', off)
        cut = apply_mask(img, head_mask)
        x0, y0, x1, y1 = cut.getbbox()
        cut = cut.crop((x0, y0, x1, y1))
        s = OUT_SIZE / base.width
        cut.resize((round(cut.width * s), round(cut.height * s)), Image.LANCZOS).save(out / f'face_{face}.webp', 'WEBP', quality=90, method=6)
        rig['faces'].append({'name': face, 'box': [x0, y0, x1, y1]})
    if 'poses' in cfg:
        poses = cfg['poses']
        w, h = base.size
        # Trace the clear gap beside the right elbow separately: feathering here would pick up tail fur.
        silhouette = Image.new('L', base.size, 0)
        ImageDraw.Draw(silhouette).polygon([(0, 0), (w, 0), *map(tuple, poses['tailEdge']), (poses['tailEdge'][-1][0], h), (0, h)], fill=255)
        rig['tailEdge'] = poses['tailEdge']
        rig['poseBodyFrom'] = poses['bodyFrom']
        rig['poses'] = []
        for name, filename in poses['images'].items():
            img, off = align(load(src / filename), base)
            edge = poses.get('chestEdges', {}).get(name, poses['chestEdge'])
            chest = feather_mask(base.size, {'type': 'poly', 'points': [(0, 0), (w, 0), *reversed(edge)]}, poses['feather'])
            cut = apply_mask(apply_mask(img, silhouette), chest)
            box = cut.getbbox()
            cut = cut.crop(box)
            s = OUT_SIZE / base.width
            cut.resize((round(cut.width * s), round(cut.height * s)), Image.LANCZOS).save(out / f'pose_{name}.webp', 'WEBP', quality=90, method=6)
            rig['poses'].append({'name': name, 'box': list(box)})
            print('pose', name, 'offset', off, 'box', box)
    (out / 'rig.json').write_text(json.dumps(rig, indent=1), encoding='utf8')
    # bundle every cat's rig into one script (file:// pages can't fetch JSON)
    rigs = {}
    for d in sorted((ROOT / 'assets' / 'cats').iterdir()):
        if (d / 'rig.json').exists():
            rigs[d.name] = json.loads((d / 'rig.json').read_text(encoding='utf8'))
    (ROOT / 'assets' / 'cats' / 'rigs.js').write_text('window.PawRigs = ' + json.dumps(rigs) + ';\n', encoding='utf8')
    print('done', out)


if __name__ == '__main__':
    main(sys.argv[1])
