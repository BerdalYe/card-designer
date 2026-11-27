"""Extracts the PSD's colour layers so the app can recolour / hide them (Layers panel).

How the PSD builds the card colour
  * Layer 2 (in the "Rarity" group) is a cloud texture - the background colour layer
  * a noise-gradient fill sits on it in Overlay 70 % - the rainbow holo overlay
  * shape layers on top: title bar / HP bubble / footer bar ("bars"), the outer border and the picture frame ("frame")
  so for the card body   card = lerp(L2, Overlay(L2, Noise), 0.70)

Writes to app/renderer/assets/layers/
  layer2.png     the background colour layer (RGB)
  masks.png      R = bars shape, G = frame shape (border ring + picture frame), B = class icon (always kept as is)
  hide.png       R = area the bars cover incl. their edges, G = area the frame covers incl. its drop shadow
  nbody.png      the holo/noise layer as it would be with no bars and no frame (used when they are hidden)

The app derives the per-pixel noise from base.png and layer2.png itself (exact for the original card).

Usage: python build_layers.py <template.psd> <app/renderer/assets>
Needs: pip install psd-tools numpy pillow scipy aggdraw opencv-python-headless
"""
import os, sys, warnings
warnings.filterwarnings('ignore')
import numpy as np
import cv2
from PIL import Image
from psd_tools import PSDImage

A1 = 0.70


def find(psd, name):
    for l in psd.descendants():
        if l.name == name:
            return l
    raise KeyError(name)


def shape_alpha(layer, W, H, ss=4):
    """Anti-aliased alpha of a live rectangle / rounded-rectangle shape layer, from its vector data."""
    from PIL import ImageDraw
    o = layer.origination[0]
    x0, y0, x1, y1 = o.bbox
    r = 0
    radii = getattr(o, 'radii', None)           # only rounded rectangles have radii
    if radii:
        r = float(list(v for k, v in radii.items() if k != b'unitValueQuadVersion')[0])
    img = Image.new('L', (W * ss, H * ss), 0)
    ImageDraw.Draw(img).rounded_rectangle((x0 * ss, y0 * ss, x1 * ss - 1, y1 * ss - 1), radius=r * ss, fill=255)
    return np.array(img.resize((W, H), Image.BOX)).astype(np.float32) / 255


def raw_alpha(layer, W, H):
    img = layer.topil()
    out = np.zeros((H, W), np.float32)
    a = np.array(img.getchannel('A')).astype(np.float32) / 255
    x0, y0 = layer.left, layer.top
    cx0, cy0, cx1, cy1 = max(x0, 0), max(y0, 0), min(x0 + img.width, W), min(y0 + img.height, H)
    out[cy0:cy1, cx0:cx1] = a[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0]
    return out


def invert_noise(F, L2):
    O = (F - (1 - A1) * L2) / A1
    low = O / np.maximum(2 * L2, 1e-6)
    high = 1 - (1 - O) / np.maximum(2 * (1 - L2), 1e-6)
    return np.where(L2 <= 0.5, low, high)


def dir_fill(img, hole, theta):
    """Fill hole pixels by interpolating between the nearest known pixels along direction theta (the holo streaks)."""
    H, W = hole.shape
    known = ~hole
    d = np.array([np.cos(theta), np.sin(theta)])
    ys, xs = np.nonzero(hole)
    n = len(ys)

    def march(sign):
        dist = np.full(n, np.inf, np.float32)
        val = np.zeros((n, img.shape[2]), np.float32)
        alive = np.ones(n, bool)
        for s in range(1, 1600):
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
            val[hit] = img[py[kn], px[kn]]
            alive[hit] = False
            alive[idx[~inside]] = False
        return dist, val

    da, va = march(+1)
    db, vb = march(-1)
    both = np.isfinite(da) & np.isfinite(db)
    fill = np.where(both[:, None], (db[:, None] * va + da[:, None] * vb) / np.where(both, da + db, 1)[:, None], 0)
    oa, ob = np.isfinite(da) & ~both, np.isfinite(db) & ~both
    fill[oa], fill[ob] = va[oa], vb[ob]
    none = ~(np.isfinite(da) | np.isfinite(db))
    fill[none] = img[ys[none], xs[none]]
    out = img.copy()
    out[ys, xs] = fill
    sm = cv2.GaussianBlur(out, (0, 0), 1.5)
    m = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 1.2)[..., None]
    return out * (1 - m) + sm * m


def main(psd_path, assets):
    psd = PSDImage.open(psd_path)
    W, H = psd.size
    outdir = os.path.join(assets, 'layers')
    os.makedirs(outdir, exist_ok=True)

    l2 = find(psd, 'Layer 2').topil()
    assert np.array(l2.getchannel('A')).min() == 255
    L2 = np.array(l2.convert('RGB')).astype(np.float32) / 255
    Image.fromarray((L2 * 255 + 0.5).astype(np.uint8)).save(os.path.join(outdir, 'layer2.png'), optimize=True)

    # ---- shapes
    bars = np.maximum.reduce([shape_alpha(find(psd, n), W, H) for n in ('Rectangle 6 copy', 'Rectangle 7', 'Rectangle 6')])
    inner = shape_alpha(find(psd, 'Rectangle 4'), W, H)          # everything inside the outer border
    picframe = shape_alpha(find(psd, 'Rectangle 2'), W, H)       # the picture frame
    window = shape_alpha(find(psd, 'Rectangle 8'), W, H)         # the picture window (covered by the picture)
    icon = raw_alpha(find(psd, 'troop'), W, H)                   # class icon (smart object pixels)
    print('mask coverage  bars %.3f  inner %.3f  picframe %.3f  window %.3f  icon %.4f' % (bars.mean(), inner.mean(), picframe.mean(), window.mean(), icon.mean()))

    k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    k13 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))
    ring = 1 - cv2.erode(inner, k13)                              # border incl. its thin light edge line and glow
    frame = np.clip(np.maximum(ring, picframe * (1 - window)), 0, 1)
    icon_keep = cv2.dilate(icon, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))

    # hide areas: shapes plus their effects (bevel edges; the picture frame casts a drop shadow 11 px down, size 16)
    k5 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    bars_hide = cv2.GaussianBlur(cv2.dilate(bars, k5), (0, 0), 1.5)
    M = np.float32([[1, 0, 0], [0, 1, 11]])
    shadow = cv2.GaussianBlur(cv2.warpAffine(picframe, M, (W, H)), (0, 0), 0.4 * 16)
    frame_hide = np.clip(np.maximum.reduce([cv2.dilate(frame, k5), np.clip(shadow * 1.6, 0, 1)]), 0, 1)
    frame_hide = cv2.GaussianBlur(frame_hide, (0, 0), 1.5)

    def save_rgb(path, r, g, b):
        arr = np.stack([r, g, b], -1)
        Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, optimize=True)

    save_rgb(os.path.join(outdir, 'masks.png'), bars, frame, icon_keep)
    save_rgb(os.path.join(outdir, 'hide.png'), bars_hide, frame_hide, np.zeros_like(bars))

    # ---- noise layer without the bars / frame / icon (for hidden bars or frame)
    F = np.array(Image.open(os.path.join(assets, 'base.png')).convert('RGB')).astype(np.float32) / 255
    N = np.clip(invert_noise(F, L2), 0, 1)
    hole = (np.maximum.reduce([bars_hide, frame_hide, icon_keep, window]) > 0.02)
    hole = cv2.dilate(hole.astype(np.uint8), k5).astype(bool)
    theta = np.deg2rad(34.5)                                      # holo streak direction (see build_assets.py)
    Nb = dir_fill(N, hole, theta)
    Image.fromarray((np.clip(Nb, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(outdir, 'nbody.png'), optimize=True)

    # debug preview: card rebuilt with no bars / frame
    body = (1 - A1) * L2 + A1 * np.where(L2 <= 0.5, 2 * L2 * Nb, 1 - 2 * (1 - L2) * (1 - Nb))
    prev = np.concatenate([F, np.stack([bars, frame, icon_keep], -1), body], 1)
    Image.fromarray((np.clip(prev, 0, 1) * 255).astype(np.uint8)).resize((952 * 3 // 3, 1332 // 3)).save(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), 'layers_preview.png'))
    print('done')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
