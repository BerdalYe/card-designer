"""Draws the app icon (app/build/icon.ico) and the installer artwork (installer/*.bmp).

Usage: python make_icon.py <repo root>      Needs: pip install pillow
"""
import sys, os
from PIL import Image, ImageDraw, ImageFilter

root = sys.argv[1]
S = 1024


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def card_icon(size=S):
    """A holographic trading card with energy dots."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    k = size / 1024
    # card body: diagonal purple/blue holo gradient
    cw, ch = int(640 * k), int(900 * k)
    x0, y0 = (size - cw) // 2, (size - ch) // 2
    grad = Image.new('RGB', (cw, ch))
    px = grad.load()
    for y in range(ch):
        for x in range(cw):
            t = (x / cw * 0.55 + y / ch * 0.9) % 1.0
            band = abs(((t * 3.2) % 1.0) - 0.5) * 2
            c = lerp((176, 64, 226), (84, 92, 235), band)
            px[x, y] = lerp(c, (240, 150, 235), max(0, 0.25 - abs(t - 0.5)) * 1.2)
    mask = Image.new('L', (cw, ch), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, cw - 1, ch - 1), radius=int(70 * k), fill=255)
    shadow = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle((x0, y0 + int(18 * k), x0 + cw, y0 + ch + int(18 * k)), radius=int(70 * k), fill=(0, 0, 0, 150))
    shadow = shadow.filter(ImageFilter.GaussianBlur(int(22 * k)))
    img = Image.alpha_composite(img, shadow)
    img.paste(grad, (x0, y0), mask)
    d = ImageDraw.Draw(img)
    # dark border
    d.rounded_rectangle((x0, y0, x0 + cw - 1, y0 + ch - 1), radius=int(70 * k), outline=(70, 10, 100, 255), width=int(16 * k))
    # picture window
    wx0, wy0, wx1, wy1 = x0 + int(60 * k), y0 + int(110 * k), x0 + cw - int(60 * k), y0 + int(520 * k)
    d.rounded_rectangle((wx0 - int(10 * k), wy0 - int(10 * k), wx1 + int(10 * k), wy1 + int(10 * k)), radius=int(14 * k), fill=(240, 220, 250, 255))
    win = Image.new('RGB', (wx1 - wx0, wy1 - wy0))
    wp = win.load()
    for y in range(win.height):
        for x in range(win.width):
            wp[x, y] = lerp((40, 28, 82), (110, 70, 190), y / win.height)
    img.paste(win, (wx0, wy0))
    # sun + hills in the window
    d.ellipse((wx1 - int(190 * k), wy0 + int(40 * k), wx1 - int(80 * k), wy0 + int(150 * k)), fill=(255, 226, 110, 255))
    d.polygon([(wx0, wy1), (wx0 + int(150 * k), wy0 + int(240 * k)), (wx0 + int(290 * k), wy1)], fill=(28, 20, 60, 255))
    d.polygon([(wx0 + int(180 * k), wy1), (wx0 + int(330 * k), wy0 + int(200 * k)), (wx1, wy1)], fill=(20, 14, 48, 255))
    # title bar
    d.rounded_rectangle((x0 + int(60 * k), y0 + int(36 * k), x0 + cw - int(60 * k), y0 + int(86 * k)), radius=int(14 * k), fill=(48, 20, 110, 235))
    # energy dots
    r = int(34 * k)
    for i in range(3):
        cx = x0 + int(100 * k) + i * int(88 * k)
        cy = y0 + int(610 * k)
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(246, 246, 250, 255), outline=(150, 150, 165, 255), width=int(5 * k))
        bolt = [(cx + 6 * k, cy - 22 * k), (cx - 14 * k, cy + 4 * k), (cx - 1 * k, cy + 4 * k), (cx - 6 * k, cy + 22 * k), (cx + 14 * k, cy - 6 * k), (cx + 1 * k, cy - 6 * k)]
        d.polygon(bolt, fill=(30, 30, 40, 255))
    # text lines
    d.rounded_rectangle((x0 + int(60 * k), y0 + int(700 * k), x0 + cw - int(60 * k), y0 + int(722 * k)), radius=int(10 * k), fill=(255, 255, 255, 235))
    d.rounded_rectangle((x0 + int(60 * k), y0 + int(748 * k), x0 + cw - int(180 * k), y0 + int(770 * k)), radius=int(10 * k), fill=(255, 255, 255, 190))
    return img


icon = card_icon()
os.makedirs(os.path.join(root, 'app', 'build'), exist_ok=True)
sizes = [256, 128, 64, 48, 32, 24, 16]
icon.save(os.path.join(root, 'app', 'build', 'icon.ico'), sizes=[(s, s) for s in sizes])
icon.resize((256, 256), Image.LANCZOS).save(os.path.join(root, 'app', 'build', 'icon.png'))

# ---- installer artwork (WiX UI): 493x312 welcome/finish panel, 493x58 banner
inst = os.path.join(root, 'installer')
os.makedirs(inst, exist_ok=True)
dlg = Image.new('RGB', (493, 312), (255, 255, 255))
side = Image.new('RGB', (164, 312))
sp = side.load()
for y in range(312):
    for x in range(164):
        sp[x, y] = lerp((38, 38, 44), (20, 62, 130), (y / 312) * 0.8 + (x / 164) * 0.2)
dlg.paste(side, (0, 0))
dlg.paste(card_icon(200).resize((132, 132), Image.LANCZOS), (16, 90), card_icon(200).resize((132, 132), Image.LANCZOS))
dlg.save(os.path.join(inst, 'dialog.bmp'))

banner = Image.new('RGB', (493, 58), (255, 255, 255))
ImageDraw.Draw(banner).rectangle((0, 56, 493, 58), fill=(20, 115, 230))
banner.paste(card_icon(120).resize((44, 44), Image.LANCZOS), (440, 7), card_icon(120).resize((44, 44), Image.LANCZOS))
banner.save(os.path.join(inst, 'banner.bmp'))
print('icon + installer art written')
