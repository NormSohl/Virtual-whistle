"""Make the instrument picker's pictures (img/) from the pictures published on sohl.com.

    python3 web/picker/make_pictures.py <sohl-com>/static/images/2026/12/vw      (needs Pillow, numpy, scipy)

Norm, 2026-12-30, on the first build: "Images are hard to distinguish, could be gradient, could be size. Could we
make them larger?" and later "in dark mode could the images work on black background? White is great in light." So
for the picker only: the published backdrop is taken out (the pictures are transparent; picker.css puts them on white
or black), the empty space between the views is taken out, and the family row gets its own copies without the
centimetre scale. The darkest instruments also get a lightened copy for black ("Or just lighten them"). The
instruments themselves are not redrawn, and the published pictures are not touched.

A picture that is not on sohl.com yet is made straight from its finished hero, and only that one is rebuilt:
    python3 web/picker/make_pictures.py <sohl-com>/static/images/2026/12/vw pipe-potter=<potter-hero-cm.png>
(pipe-potter: our own drawing of the Potter pipe, 2026-12-30.)
To rebuild only some published pictures, name them (cards and family tiles):
    python3 web/picker/make_pictures.py <sohl-com>/static/images/2026/12/vw shawm-treble shawm-family
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent / "img"
EXTRA = dict(arg.split("=", 1) for arg in sys.argv[2:] if "=" in arg)      # name=hero file, for unpublished pictures
ONLY = [arg for arg in sys.argv[2:] if "=" not in arg]
CARDS = ["whistle", "galoubet", "pipe-kennedy", "pipe-manning", "shawm-treble", "shawm-alto", "shawm-tenor",
         "shawm-bass", "cornemuse", "duduk", "willow"]
TILES = ["whistle", "galoubet", "shawm-family", "cornemuse", "duduk", "willow"]
CLOSEUPS = ["whistle-mark", "galoubet-mark"]
CARD_H, TILE_H = 1200, 1200                     # pixels: twice the size on an 11-inch iPad, rows 3/4 of its height
INK = (122, 118, 108)                           # the scale's ink: reads on white and on black
LIFT = {"willow": 0.55, "willow-tile": 0.55, "pipe-manning": 0.68}   # dark instruments: gamma for the copy on black
SCALE_FROM = {"cornemuse": 0.935, "shawm-treble": 0.885}               # the scale bar is right of this share of the width (else 0.865)


def load(name):
    im = Image.open(EXTRA.get(name) or SRC / f"{name}-large.jpg").convert("RGB")
    k = 1600 / im.height
    return np.array(im.resize((round(im.width * k), 1600), Image.LANCZOS), float)


def terms(h, w):
    """The published pictures' backdrop: a blend of two soft radial gradients (hero-images/source)."""
    y, x = np.mgrid[0:h, 0:w]
    g1 = np.clip(1 - np.sqrt(((x - w * 0.5) / (w * 0.75)) ** 2 + ((y - h * 0.22) / (h * 0.72)) ** 2), 0, 1)
    g1 = g1 * g1 * (3 - 2 * g1)
    g2 = np.clip(1 - np.sqrt(((x - w * 0.42) / w) ** 2 + ((y - h * 0.3) / h) ** 2) * 0.55, 0, 1)
    return np.stack([np.ones_like(g1), g1, g2, g2 * g2], -1)


def fit(a):
    """The backdrop's strengths in this picture, from its edges (robust to anything else there)."""
    h, w, _ = a.shape
    x = terms(h, w)
    edge = np.zeros((h, w), bool)
    edge[:, : int(w * 0.08)] = edge[:, int(w * 0.96):] = True
    edge[: int(h * 0.015)] = edge[-int(h * 0.02):] = True
    out = []
    for c in range(3):
        sel = edge.copy()
        for _ in range(6):
            coef = np.linalg.lstsq(x[sel][::11], a[..., c][sel][::11], rcond=None)[0]
            sel = np.abs(a[..., c] - x @ coef) < 4
        out.append(coef)
    return np.array(out)


def matte(a, coef, name):
    h, w, _ = a.shape
    bg = terms(h, w) @ coef.T
    alpha = np.clip((np.abs(a - bg).max(-1) - 5) / 10, 0, 1)
    solid = alpha > 0.5
    if name in ("pipe-manning", "whistle", "whistle-mark", "galoubet-mark"):
        # dark or grey instruments can match the backdrop inside their outline: close those up
        filled = ndimage.binary_fill_holes(ndimage.binary_closing(np.pad(solid, 40), iterations=9))[40:-40, 40:-40]
        if name.endswith("-mark"):              # a close-up runs off the bottom (and may off the top)
            for y in range(h):
                xs = np.nonzero(solid[y])[0]
                if len(xs) > w * 0.15:
                    filled[y, xs[0]:xs[-1] + 1] = True
        alpha = np.maximum(alpha, ndimage.binary_erosion(filled, iterations=1).astype(float))
    if name.startswith("shawm"):                # the shine (2026-12-30) can match the backdrop: close it up, not the drilled holes' edges
        filled = ndimage.binary_fill_holes(ndimage.binary_closing(np.pad(solid, 20), iterations=3))[20:-20, 20:-20]
        split = int(w * SCALE_FROM.get(name, 0.865))
        filled[:, split:] = False
        alpha = np.maximum(alpha, ndimage.binary_erosion(filled, iterations=1).astype(float))
    alpha[~ndimage.binary_dilation(alpha > 0.5, iterations=3)] = 0      # no specks in the backdrop
    return bg, alpha


def spans(cols, join):
    """Runs of True columns; runs closer than `join` count as one."""
    out = []
    for x in np.nonzero(cols)[0]:
        if out and x - out[-1][1] <= join:
            out[-1][1] = x + 1
        else:
            out.append([x, x + 1])
    return out


def make(name, height, scale_bar, coef=None):
    a = load(name)
    h, w, _ = a.shape
    bg, alpha = matte(a, fit(a) if coef is None else coef, name)
    closeup = name.endswith("-mark")
    split = w if closeup else int(w * SCALE_FROM.get(name.removesuffix("-tile"), 0.865))
    labels, n = ndimage.label(alpha > 0.5)                              # drop stray dots left of the scale
    for i, box in enumerate(ndimage.find_objects(labels), 1):
        if box[1].stop <= split and (labels[box] == i).sum() < 40:
            alpha[box][labels[box] == i] = 0
    body = alpha.copy()
    body[:, split:] = 0
    rows = np.nonzero((body > 0.5).any(1))[0]
    pad = int(h * 0.025)
    y0, y1 = max(0, rows[0] - pad), min(h, rows[-1] + 1 + pad)
    parts = []                                                          # (x0, x1) of each view
    for x0, x1 in spans((body > 0.5).sum(0) > 2, join=int(w * 0.012)):
        parts.append((max(0, x0 - 3), min(w, x1 + 3)))
    ruler = None
    if scale_bar and not closeup and (alpha[:, split:] > 0.5).any():
        xs = np.nonzero((alpha[:, split:] > 0.5).any(0))[0]
        axis = xs[np.argmax((alpha[:, split:] > 0.5).sum(0)[xs] > 0.6 * (rows[-1] - rows[0]))]  # its upright line
        ruler = (split + max(0, axis - 3), split + min(w - split, xs[-1] + 4))
        ys = np.nonzero((alpha[:, split:] > 0.5).any(1))[0]
        y0, y1 = max(0, min(y0, ys[0] - 6)), min(h, max(y1, ys[-1] + 7))
    gap, side = int((y1 - y0) * 0.035), int((y1 - y0) * 0.045)
    width = sum(x1 - x0 for x0, x1 in parts) + gap * (len(parts) - 1) + 2 * side
    if ruler:
        width += gap + ruler[1] - ruler[0]
    least = int((y1 - y0) * (0.42 if not closeup else 0.3))             # a single thin view still needs some frame
    x = side + max(0, (least - width) // 2)
    width = max(width, least)
    rgb = np.full((y1 - y0, width, 3), 128.0)                           # transparent except where drawn
    opacity = np.zeros((y1 - y0, width))
    for x0, x1 in parts:
        al = alpha[y0:y1, x0:x1]
        here = al > 0
        own = al[here, None]                                            # the instrument's own colour, backdrop removed
        rgb[:, x:x + x1 - x0][here] = np.clip((a[y0:y1, x0:x1][here] - (1 - own) * bg[y0:y1, x0:x1][here])
                                              / np.maximum(own, 0.05), 0, 255)
        opacity[:, x:x + x1 - x0] = al
        x += x1 - x0 + gap
    if ruler:                                                           # the scale, redrawn in mid-grey ink
        x0, x1 = ruler
        rgb[:, x:x + x1 - x0] = INK
        opacity[:, x:x + x1 - x0] = np.clip((a[y0:y1, x0:x1] - bg[y0:y1, x0:x1]).mean(-1) / 90, 0, 1)
    im = Image.fromarray(np.dstack([rgb, opacity * 255]).round().astype(np.uint8), "RGBA")
    return im.resize((round(im.width * height / im.height), height), Image.LANCZOS)


def lighten(im, gamma):
    px = np.array(im, float)
    px[..., :3] = 255 * (px[..., :3] / 255) ** gamma
    ink = np.abs(px[..., :3] - 255 * (np.array(INK) / 255) ** gamma).max(-1) < 6
    px[..., :3][ink] = INK                                              # keep the scale's ink as it is
    return Image.fromarray(px.round().astype(np.uint8), "RGBA")


def main():
    OUT.mkdir(exist_ok=True)
    def save(im, name):
        im.save(OUT / f"{name}.webp", quality=86, method=6)
        if name in LIFT:
            lighten(im, LIFT[name]).save(OUT / f"{name}-dark.webp", quality=86, method=6)
    if EXTRA:
        for n in EXTRA:
            save(make(n, CARD_H, True), n)
        return
    for n in CARDS:
        if not ONLY or n in ONLY:
            save(make(n, CARD_H, True), n)
    for n in TILES:
        if not ONLY or n in ONLY:
            save(make(n, TILE_H, False), n + "-tile")
    if ONLY:
        return
    studio = fit(load("galoubet"))              # close-ups fill their frame, so borrow the backdrop's strengths
    for n in CLOSEUPS:
        save(make(n, CARD_H, False, studio), n)


main()
