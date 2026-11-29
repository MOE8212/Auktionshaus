"""Erzeugt „glossy“ Studio-Bilder für die Hero-Vorschau (Platzhalter bis zum echten Shooting).

Objekt wird mit rembg (isnet-general-use) freigestellt und auf einen per Code erzeugten
farbigen Verlauf mit Lichtkegel, Spiegelboden und Schatten gesetzt. Das Objekt selbst wird
nicht per KI verändert: nur Farbe +25 %, leichter Kontrast, Lanczos-Skalierung (max. 2x) und
Unschärfemaske.

Aufruf:  py tools/glossy.py <quelle.jpg> <ziel-ohne-endung> <farbe-hell> <farbe-dunkel> [breite-anteil]
Ausgabe: <ziel>-960.jpg, <ziel>-1440.jpg, <ziel>-2000.jpg  (16:10)
"""
import sys
import numpy as np
from PIL import Image, ImageEnhance, ImageFilter
from rembg import remove, new_session

W, H = 2000, 1250          # 16:10 wie bisheriges Hero-Bild
FLOOR = 0.60               # Lage der Bodenkante (Anteil der Höhe)


def hex2rgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)


def background(light, dark):
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    # Grundverlauf: oben heller, zum Boden dunkler
    t = np.clip(y / (H * FLOOR), 0, 1)[..., None]
    base = light * (1 - t) * 0.55 + dark * (0.45 + 0.55 * t)
    # Lichtkegel oben Mitte
    d = np.sqrt(((x - W * 0.5) / (W * 0.42)) ** 2 + ((y - H * 0.12) / (H * 0.55)) ** 2)
    spot = np.clip(1 - d, 0, 1)[..., None] ** 1.6
    img = base * (1 - spot) + (light * 1.15) * spot
    # Boden: dunkel, leicht glänzend
    fl = y >= H * FLOOR
    tf = np.clip((y - H * FLOOR) / (H * (1 - FLOOR)), 0, 1)[..., None]
    floor = dark * (0.75 - 0.45 * tf)
    img = np.where(fl[..., None], floor, img)
    # Glanzlinie an der Bodenkante
    g = np.exp(-((y - H * FLOOR) / 5.0) ** 2)[..., None] * np.clip(1 - np.abs(x - W / 2) / (W * 0.62), 0, 1)[..., None]
    img = img + g * (light * 0.6 + 40)
    # Vignette
    v = np.sqrt(((x - W / 2) / (W * 0.75)) ** 2 + ((y - H * 0.45) / (H * 0.85)) ** 2)
    img = img * np.clip(1.15 - 0.55 * v, 0.35, 1)[..., None]
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), 'RGB')


def main():
    src, dst, light, dark = sys.argv[1:5]
    frac = float(sys.argv[5]) if len(sys.argv) > 5 else 0.62
    light, dark = hex2rgb(light), hex2rgb(dark)
    im = Image.open(src).convert('RGB')
    cut = remove(im, session=new_session('isnet-general-use'), post_process_mask=True)
    bbox = cut.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()
    cut = cut.crop(bbox)
    rgb, a = cut.convert('RGB'), cut.getchannel('A')
    rgb = ImageEnhance.Color(rgb).enhance(1.25)
    rgb = ImageEnhance.Contrast(rgb).enhance(1.06)
    # Größe: Breite = frac * W, Höhe begrenzt, max. 2x
    s = min(W * frac / cut.width, H * 0.50 / cut.height, 2.0)
    size = (round(cut.width * s), round(cut.height * s))
    rgb = rgb.resize(size, Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1.6, percent=70, threshold=2))
    a = a.resize(size, Image.LANCZOS)
    obj = rgb.convert('RGBA'); obj.putalpha(a)

    bg = background(light, dark).convert('RGBA')
    ox = (W - size[0]) // 2
    oy = int(H * FLOOR) - size[1] + int(size[1] * 0.015)
    # Schatten unter dem Objekt
    sh = Image.new('L', (W, H), 0)
    sa = np.zeros((H, W), np.float32)
    yy, xx = np.mgrid[0:H, 0:W]
    cy = H * FLOOR + 4
    sa = np.exp(-(((xx - W / 2) / (size[0] * 0.48)) ** 6) - (((yy - cy) / 14.0) ** 2)) * 170
    sh = Image.fromarray(sa.astype(np.uint8)).filter(ImageFilter.GaussianBlur(10))
    bg = Image.composite(Image.new('RGBA', (W, H), (0, 0, 0, 255)), bg, sh)
    # Spiegelung
    ref = obj.transpose(Image.FLIP_TOP_BOTTOM)
    ra = np.array(ref.getchannel('A'), np.float32)
    fade = np.clip(1 - np.linspace(0, 1, ra.shape[0]) / 0.55, 0, 1) ** 1.5 * 0.32
    ref.putalpha(Image.fromarray((ra * fade[:, None]).astype(np.uint8)))
    ref = ref.filter(ImageFilter.GaussianBlur(1.2))
    bg.alpha_composite(ref, (ox, int(H * FLOOR) + 2))
    bg.alpha_composite(obj, (ox, oy))
    out = bg.convert('RGB')
    for w in (960, 1440, 2000):
        out.resize((w, round(w * H / W)), Image.LANCZOS).save(f'{dst}-{w}.jpg', quality=84, optimize=True, progressive=True)
    print('ok', dst, size)


if __name__ == '__main__':
    main()
