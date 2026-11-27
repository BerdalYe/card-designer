"""Extract the card artwork from template.psd.

Produces (in app/renderer/assets):
  base.png        the card frame with all editable content (text, energy dots, ability badge) removed
  energy.png      one energy dot sprite
  ability.png     the "Ability" badge sprite
  sample-art.jpg  the picture used on the sample card

How the clean backdrop is made
  * the PSD's embedded preview is the pixel-accurate render of the card
  * every text layer / the energy dots / the ability badge carries Photoshop drop shadows,
    so  preview = backdrop * prod(1 - shadowAlpha)  outside the glyphs.  The shadows are rebuilt from the
    layer-style values stored in the PSD (blur sigma = 0.4 * "size", fitted against the preview)
    and divided back out
  * the glyph pixels themselves are then filled along the diagonal streak direction of the holo background

Usage:  python build_assets.py <template.psd> <app/renderer/assets>
Needs:  pip install psd-tools numpy opencv-python-headless pillow scipy aggdraw
"""
import sys, warnings
warnings.filterwarnings('ignore')
import numpy as np
import cv2
from PIL import Image
from psd_tools import PSDImage

# Drop shadow layer styles as stored in the PSD (opacity, light angle, distance px, size px)
SHADOW_A = [(0.48, 117, 4, 7)]                       # title, HP
SHADOW_B = [(0.48, 117, 4, 7), (0.85, 117, 4, 35)]   # attack / ability text, ability badge, energy dots
SHADOW_C = [(0.78, 117, 2, 5)]                       # footer text
SHADOWS = {
    '90': SHADOW_B, 'Bald Ben': SHADOW_A, 'Illus. Ben Kristian': SHADOW_C,
    'Shining 4 Head': SHADOW_B, 'Support': SHADOW_B,
    'Roll a d20. If 10+ the enemy will be blinded for 1 round': SHADOW_B,
    'When on the bench, Bald Ben will increase your active Troops damage by 25%': SHADOW_B,
    'ability': SHADOW_B, 'HP300': SHADOW_A, 'Blinding Lights': SHADOW_B,
    'Tangen Originals 1': SHADOW_C, '© 2026 Triple Crown Games': SHADOW_C, 'Group 3': SHADOW_B,
}
SIGMA_PER_SIZE = 0.4


def shadows_for(name):
    # Photoshop truncates long layer names, so match by prefix
    for k, v in SHADOWS.items():
        if k.startswith(name) or name.startswith(k):
            return v
    raise KeyError(name)


def walk(layers):
    for l in layers:
        yield l
        if l.is_group():
            yield from walk(l)


def layer_alpha(layer, W, H):
    img = layer.topil()
    out = np.zeros((H, W), np.float32)
    if img is None:
        return out
    a = (np.array(img.getchannel('A')).astype(np.float32) / 255 if 'A' in img.getbands()
         else np.ones((img.height, img.width), np.float32))
    x0, y0 = layer.left, layer.top
    cx0, cy0 = max(x0, 0), max(y0, 0)
    cx1, cy1 = min(x0 + img.width, W), min(y0 + img.height, H)
    out[cy0:cy1, cx0:cx1] = a[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0]
    return out


def shadow_alpha(alpha, opacity, angle, distance, size):
    H, W = alpha.shape
    ang = np.deg2rad(angle)
    M = np.float32([[1, 0, -np.cos(ang) * distance], [0, 1, np.sin(ang) * distance]])
    a = cv2.warpAffine(alpha, M, (W, H), flags=cv2.INTER_LINEAR, borderValue=0)
    a = cv2.GaussianBlur(a, (0, 0), max(SIGMA_PER_SIZE * size, 0.3))
    return np.clip(a * opacity, 0, 1)


def find(psd, name):
    for l in walk(psd):
        if l.name == name:
            return l
    raise KeyError(name)


def main(src, outdir):
    psd = PSDImage.open(src)
    W, H = psd.size
    final = np.array(psd.composite().convert('RGB')).astype(np.float32)

    # ---- collect editable pieces
    pieces = []   # (alpha, shadows)
    for l in walk(psd):
        if not l.visible:
            continue
        if l.kind == 'type' or l.name == 'ability':
            pieces.append((layer_alpha(l, W, H), shadows_for(l.name)))
        elif l.name == 'Group 3':
            a = np.zeros((H, W), np.float32)
            for c in l:
                a = np.maximum(a, layer_alpha(c, W, H))
            pieces.append((a, shadows_for('Group 3')))

    # ---- undo the shadows
    T = np.ones((H, W), np.float32)
    glyph = np.zeros((H, W), np.float32)
    for alpha, shs in pieces:
        glyph = np.maximum(glyph, alpha)
        for (op, ang, dist, size) in shs:
            T *= 1 - shadow_alpha(alpha, op, ang, dist, size)
    U = np.clip(final / np.clip(T, 0.25, 1)[..., None], 0, 255).astype(np.float32)

    hole = (glyph > 0.003).astype(np.uint8) * 255
    hole = cv2.dilate(hole, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    known = hole == 0

    # ---- dominant streak direction (structure tensor on the lower body)
    g = cv2.cvtColor(U.astype(np.uint8), cv2.COLOR_RGB2GRAY).astype(np.float32)
    gx, gy = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    sel = np.zeros((H, W), bool)
    sel[690:1250, 30:920] = True
    sel &= cv2.erode(known.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
    Jxx, Jyy, Jxy = (gx * gx)[sel].sum(), (gy * gy)[sel].sum(), (gx * gy)[sel].sum()
    theta = 0.5 * np.arctan2(2 * Jxy, Jxx - Jyy) + np.pi / 2
    d = np.array([np.cos(theta), np.sin(theta)])
    print('streak direction (deg):', round(float(np.degrees(theta)), 1))

    # ---- fill the holes by interpolating between the nearest known pixels along the streaks
    ys, xs = np.nonzero(hole)
    n = len(ys)

    def march(sign):
        dist = np.full(n, np.inf, np.float32)
        val = np.zeros((n, 3), np.float32)
        alive = np.ones(n, bool)
        for s in range(1, 160):
            idx = np.nonzero(alive)[0]
            if not len(idx):
                break
            px = np.rint(xs[idx] + sign * s * d[0]).astype(int)
            py = np.rint(ys[idx] + sign * s * d[1]).astype(int)
            inside = (px >= 0) & (px < W) & (py >= 0) & (py < H)
            kn = np.zeros(len(idx), bool)
            kn[inside] = known[py[inside], px[inside]]
            hit = idx[kn]
            dist[hit] = s
            val[hit] = U[py[kn], px[kn]]
            alive[hit] = False
            alive[idx[~inside]] = False
        return dist, val

    da, va = march(+1)
    db, vb = march(-1)
    both = np.isfinite(da) & np.isfinite(db)
    wa = np.where(both, db / (da + db), 0)[:, None]
    wb = np.where(both, da / (da + db), 0)[:, None]
    fill = wa * va + wb * vb
    oa, ob = np.isfinite(da) & ~np.isfinite(db), np.isfinite(db) & ~np.isfinite(da)
    fill[oa], fill[ob] = va[oa], vb[ob]
    none = ~(np.isfinite(da) | np.isfinite(db))
    fill[none] = U[ys[none], xs[none]]
    out = U.copy()
    out[ys, xs] = fill
    sm = cv2.GaussianBlur(out, (0, 0), 1.2)
    m = cv2.GaussianBlur(hole.astype(np.float32) / 255, (0, 0), 1.0)[..., None]
    out = out * (1 - m) + sm * m
    Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(f'{outdir}/base.png', optimize=True)

    # ---- sprites
    find(psd, 'energy-icon').composite().save(f'{outdir}/energy.png', optimize=True)
    find(psd, 'ability').composite().save(f'{outdir}/ability.png', optimize=True)

    # ---- sample picture (the PSD's art layer)
    art = find(psd, 'Layer 5').topil().convert('RGB')
    art.save(f'{outdir}/sample-art.jpg', quality=92)
    print('art layer', art.size, 'placed at', find(psd, 'Layer 5').offset)
    print('done')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
