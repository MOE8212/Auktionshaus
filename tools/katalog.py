"""Erzeugt die Vorschau-Bilder für Laufband und Bildraster (Platzhalter bis zu echten Katalogfotos).

Objekt wird mit rembg (isnet-general-use) freigestellt und auf reines Weiß gesetzt (ohne Vignette),
mit leichtem Bodenschatten. Detailansichten sind Ausschnitte desselben Fotos. Das Objekt selbst wird
nicht per KI verändert: nur Farbe +10 %, leichter Kontrast, Lanczos-Skalierung (max. 2x),
Unschärfemaske.

Aufruf:  py tools/katalog.py            (liest die Liste unten, schreibt bilder/katalog/*-600.jpg und *-1200.jpg)
         py tools/katalog.py --nur id    (nur ein Bild neu erzeugen)
Ausgabe: 4:3, -600 für Raster/Laufband, -1200 für die Vergrößerung (bzw. kleiner, wenn die Quelle nicht reicht)
"""
import os
import sys
import numpy as np
from PIL import Image, ImageEnhance, ImageFilter
from rembg import remove, new_session

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'bilder', 'katalog')
CACHE = os.path.join(ROOT, 'tools', '.freisteller')   # Zwischenablage, nicht im Repo
ASPECT = 4 / 3

# id, Quelle, Ausschnitt (Anteile der Objekt-Box x0, y0, x1, y1) oder None für Gesamtansicht
BILDER = [
    ('krokodil', 'bilder/versteigert/los_2672.jpg', None),
    ('rheingold', 'bilder/dampfer.jpg', None),
    ('brunsvik', 'bilder/brunsvik.jpg', None),
    ('karussell', 'bilder/karussell.jpg', None),
    ('emily', 'bilder/versteigert/los_2626.jpg', None),
    ('leiterwagen', 'bilder/versteigert/los_0110.jpg', None),
    ('lok-usa', 'bilder/versteigert/los_1594.jpg', None),
    ('taxi', 'bilder/taxi_glossy.jpg', None),
    ('feuerwehrauto', 'bilder/versteigert/los_0816.jpg', None),
    ('windmuehle', 'bilder/versteigert/los_0012.jpg', None),
    ('bahnhofshalle', 'bilder/versteigert/los_1359.jpg', None),
    ('motoryacht', 'bilder/versteigert/los_0048.jpg', None),
    ('feuerspritze', 'bilder/versteigert/los_0090.jpg', None),
    ('strassenbahn', 'bilder/versteigert/los_0952.jpg', None),
    ('droschke', 'bilder/versteigert/los_0737.jpg', None),
    ('eindecker', 'bilder/versteigert/los_2526.jpg', None),
    ('dampflok', 'bilder/versteigert/los_8435.jpg', None),
    ('dampfmaschine', 'bilder/versteigert/los_8579.jpg', None),
    ('augusta-victoria', 'bilder/presse/karte-augusta-victoria.jpg', None),
    ('dampfmaschinenfabrik', 'bilder/presse/karte-dampfmaschinenfabrik.jpg', None),
    ('e-werk', 'bilder/presse/2014-dampfmaschine-e-werk.jpg', None),
    ('hauptbahnhof', 'bilder/presse/2014-stuttgarter-bahnhof.jpg', None),
]
DETAILS = {}   # id-detailN -> (basis-id, box); wird unten ergänzt


def freistellen(key, src):
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, key + '.png')
    if os.path.exists(p):
        return Image.open(p)
    im = Image.open(os.path.join(ROOT, src)).convert('RGB')
    cut = remove(im, session=SESSION(), post_process_mask=True)
    bbox = cut.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()
    cut = cut.crop(bbox)
    cut.save(p)
    return cut


_s = None


def SESSION():
    global _s
    if _s is None:
        _s = new_session('isnet-general-use')
    return _s


def aufraeumen(a):
    """Kleine abgelöste Reste der Freistellung entfernen (< 0,4 % der Objektfläche)."""
    import cv2
    m = (np.array(a) > 24).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
    if n <= 2:
        return a
    gross = st[1:, cv2.CC_STAT_AREA].sum()
    weg = [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] < gross * 0.004]
    arr = np.array(a)
    arr[np.isin(lab, weg)] = 0
    return Image.fromarray(arr)


def auf_weiss(cut, box, W):
    """Objekt (oder Ausschnitt) mittig auf weißes 4:3-Bild der Breite W setzen."""
    H = round(W / ASPECT)
    cut = cut.copy()
    cut.putalpha(aufraeumen(cut.getchannel('A')))
    if box:
        x0, y0, x1, y1 = box
        cut = cut.crop((round(cut.width * x0), round(cut.height * y0), round(cut.width * x1), round(cut.height * y1)))
        fw, fh = 0.96, 0.94          # Detail: fast formatfüllend
    else:
        fw, fh = 0.84, 0.70          # Gesamtansicht: Luft rundum (3:2-Zuschnitt im Laufband bleibt sicher)
    rgb, a = cut.convert('RGB'), cut.getchannel('A')
    rgb = ImageEnhance.Color(rgb).enhance(1.10)
    rgb = ImageEnhance.Contrast(rgb).enhance(1.04)
    s = min(W * fw / cut.width, H * fh / cut.height, 2.0)
    size = (max(1, round(cut.width * s)), max(1, round(cut.height * s)))
    rgb = rgb.resize(size, Image.LANCZOS)
    if s > 1:
        rgb = rgb.filter(ImageFilter.UnsharpMask(radius=1.4, percent=60, threshold=2))
    a = a.resize(size, Image.LANCZOS)
    obj = rgb.convert('RGBA')
    obj.putalpha(a)
    bg = Image.new('RGBA', (W, H), (255, 255, 255, 255))
    ox = (W - size[0]) // 2
    oy = (H - size[1]) // 2 + (round(H * 0.03) if not box else 0)
    if not box:
        # weicher Bodenschatten unter dem Objekt
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        cy = oy + size[1] - size[1] * 0.01
        sa = np.exp(-(((xx - W / 2) / (size[0] * 0.47)) ** 4) - (((yy - cy) / (H * 0.018)) ** 2)) * 60
        sh = Image.fromarray(sa.astype(np.uint8)).filter(ImageFilter.GaussianBlur(W / 200))
        bg = Image.composite(Image.new('RGBA', (W, H), (60, 56, 50, 255)), bg, sh)
    bg.alpha_composite(obj, (ox, oy))
    return bg.convert('RGB'), s


def erzeugen(name, key, src, box):
    cut = freistellen(key, src)
    os.makedirs(OUT, exist_ok=True)
    # Zoom-Größe: nicht mehr als 2x hochrechnen
    big = 1200
    probe, s = auf_weiss(cut, box, big)
    if s >= 2.0:
        # Quelle reicht nicht für 1200 px: kleinere Vergrößerungsdatei
        lim = cut.width * ((box[2] - box[0]) if box else 1) * 2 / (0.96 if box else 0.84)
        big = max(600, int(lim) // 10 * 10)
        probe, s = auf_weiss(cut, box, big)
    probe.save(os.path.join(OUT, f'{name}-1200.jpg'), quality=84, optimize=True, progressive=True)
    small, _ = auf_weiss(cut, box, 600)
    small.save(os.path.join(OUT, f'{name}-600.jpg'), quality=82, optimize=True, progressive=True)
    print('ok', name, probe.size)


def main():
    nur = sys.argv[sys.argv.index('--nur') + 1] if '--nur' in sys.argv else None
    quellen = {k: s for k, s, _ in BILDER}
    for k, s, box in BILDER:
        if not nur or nur == k:
            erzeugen(k, k, s, box)
    for name, (k, box) in DETAILS.items():
        if not nur or nur == name:
            erzeugen(name, k, quellen[k], box)


DETAILS.update({
    'rheingold-d1': ('rheingold', (0.40, 0.20, 0.80, 1.00)),
    'rheingold-d2': ('rheingold', (0.00, 0.25, 0.42, 1.00)),
    'brunsvik-d1': ('brunsvik', (0.25, 0.28, 0.70, 0.88)),
    'brunsvik-d2': ('brunsvik', (0.55, 0.30, 1.00, 1.00)),
    'karussell-d1': ('karussell', (0.00, 0.45, 1.00, 0.88)),
    'karussell-d2': ('karussell', (0.08, 0.00, 0.92, 0.42)),
    'krokodil-d1': ('krokodil', (0.00, 0.05, 0.50, 1.00)),
    'krokodil-d2': ('krokodil', (0.52, 0.00, 1.00, 1.00)),
    'emily-d1': ('emily', (0.28, 0.20, 0.86, 0.96)),
    'leiterwagen-d1': ('leiterwagen', (0.00, 0.18, 0.46, 1.00)),
    'lok-usa-d1': ('lok-usa', (0.55, 0.00, 1.00, 1.00)),
    'lok-usa-d2': ('lok-usa', (0.18, 0.15, 0.60, 1.00)),
    'taxi-d1': ('taxi', (0.00, 0.25, 0.60, 1.00)),
    'feuerwehrauto-d1': ('feuerwehrauto', (0.28, 0.00, 0.76, 0.75)),
    'windmuehle-d1': ('windmuehle', (0.00, 0.00, 0.62, 0.70)),
    'bahnhofshalle-d1': ('bahnhofshalle', (0.25, 0.42, 0.78, 1.00)),
    'bahnhofshalle-d2': ('bahnhofshalle', (0.00, 0.25, 0.50, 1.00)),
    'motoryacht-d1': ('motoryacht', (0.28, 0.05, 0.80, 0.90)),
    'feuerspritze-d1': ('feuerspritze', (0.00, 0.00, 0.42, 1.00)),
    'strassenbahn-d1': ('strassenbahn', (0.08, 0.00, 0.72, 0.62)),
    'droschke-d1': ('droschke', (0.58, 0.00, 1.00, 1.00)),
    'eindecker-d1': ('eindecker', (0.00, 0.18, 0.42, 1.00)),
    'dampflok-d1': ('dampflok', (0.00, 0.00, 0.52, 1.00)),
    'dampflok-d2': ('dampflok', (0.22, 0.25, 0.74, 1.00)),
    'augusta-victoria-d1': ('augusta-victoria', (0.30, 0.00, 0.72, 0.80)),
    'dampfmaschinenfabrik-d1': ('dampfmaschinenfabrik', (0.35, 0.18, 1.00, 1.00)),
})

if __name__ == '__main__':
    main()
