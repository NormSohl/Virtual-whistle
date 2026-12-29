"""App icon: a close-up of a recorder's window (windway exit above, sharp labium edge and its ramp below)
on rosewood. Drawn at 2x and shrunk for clean edges. python3 ios/tools/make_icon.py OUT.png"""
import sys
import numpy as np
from PIL import Image

S = 2048
y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
rng = np.random.default_rng(7)

def smooth_noise(n, scale):
    a = rng.standard_normal(n)
    k = np.exp(-0.5 * (np.arange(-3 * scale, 3 * scale + 1) / scale) ** 2)
    return np.convolve(a, k / k.sum(), mode='same')

# The pipe: a cylinder a little wider than the icon, lit from the upper left.
cx, R = 0.5, 0.53
c = np.clip((x - cx) / R, -0.999, 0.999)
nz = np.sqrt(1 - c ** 2)
light = 0.14 + 1.05 * np.clip(nz * 1.0 - c * 0.25, 0, 1) ** 1.5
spec = np.exp(-((c + 0.30) / 0.08) ** 2) * 0.26

# Rosewood (Norm 2026-12-12). The blank is turned with its growth rings lying across the face (Norm: the wood
# is rotated 90 degrees about the axis to put the cross grain on the face), so the rings meet the round
# surface in broad bands down the middle that crowd together toward the sides, and wander into flame shapes
# along the pipe. The rings are a 3D field: the tree's centre lies behind the pipe, so anything cut deeper
# (the labium ramp) shows the rings shifted, as on a real instrument.
fib = smooth_noise(8192, 3) * 0.6 + smooth_noise(8192, 14) * 1.0
fib = (fib - fib.mean()) / fib.std()
ring_w = 1 + 0.35 * smooth_noise(4096, 2) / np.std(smooth_noise(4096, 2))      # uneven ring widths
ring_edge = np.concatenate([[0], np.cumsum(np.clip(ring_w, 0.4, 2.0))])
ring_dark = np.clip(0.6 + 0.4 * rng.standard_normal(len(ring_edge)), 0.15, 1.3)  # some late-wood lines darker
wob_y = np.interp(y[:, 0] * 600, np.arange(600), smooth_noise(600, 25))[:, None]
ZC, SPACING = -1.0, 0.0085

def wood_at(depth):
    zs = np.sqrt(np.clip(R ** 2 - (x - cx) ** 2, 0, None)) - depth
    r = np.sqrt((x - cx) ** 2 + (zs - ZC) ** 2)
    # Along the pipe the rings drift (the blank is never quite parallel to them), which draws the nested
    # arches down the face; a slower wander keeps them from being regular.
    r = r - 0.03 * y + 0.0035 * wob_y / np.std(wob_y) * (0.6 + 0.4 * np.cos((x - cx) * 6)) + 0.0025 * np.sin(y * 11 + x * 5)
    rc = (r - (R - ZC) + 0.2) / SPACING                     # ring coordinate, ~0.2/SPACING at the front
    k = np.clip(np.searchsorted(ring_edge, rc) - 1, 0, len(ring_edge) - 2)
    ph = (rc - ring_edge[k]) / (ring_edge[k + 1] - ring_edge[k])  # 0..1 through one year's ring
    late = np.clip((ph - 0.72) / 0.10, 0, 1) * np.clip((1.0 - ph) / 0.05, 0, 1)
    band = -late * ring_dark[k] + 0.25 * np.sin(ph * np.pi)   # dark late wood, lighter early wood
    f = fib[np.clip(((x + 0.004 * wob_y) * 0.28 * 8191).astype(int), 0, 8191)]   # fine fibres along the pipe
    # Relief: the ring edges read as ridges lit from the left.
    gx = np.gradient(band, axis=1) * S * 0.003
    w = np.array([0.62, 0.31, 0.21])[None, None, :] * (1 + 0.17 * band[..., None] + 0.035 * f[..., None])
    return w * (1 - 0.10 * np.clip(gx, -2, 2)[..., None])

wood = wood_at(0.0)
img = wood * light[..., None] + spec[..., None] * np.array([1.0, 0.80, 0.66])

# Window: x 0.33-0.67, from the windway exit (top) to the labium edge (bottom).
x0, x1, yt, yl = 0.27, 0.73, 0.17, 0.35   # labium edge raised 1/4 window (Norm 2026-12-12)
inwin = (x > x0) & (x < x1) & (y > yt) & (y < yl)
# Inside: the dark bore, a little light falling on its far wall toward the bottom.
t = (y - yt) / (yl - yt)
bore = np.array([0.10, 0.065, 0.04])[None, None, :] * (0.55 + 0.9 * t[..., None] ** 2) * (0.85 + 0.15 * light[..., None])
img = np.where(inwin[..., None], bore, img)
# Windway exit: the thin black slot at the top of the window, and the bevelled block end above it.
slot = (x > x0) & (x < x1) & (y >= yt) & (y < yt + 0.010)
img = np.where(slot[..., None], np.array([0.02, 0.012, 0.008]), img)
# Just for fun (Norm 2026-12-12): a green oscilloscope trace in the window, a reedy wave with a few harmonics.
# Drawn as a line, with a blurred copy for the phosphor glow.
from PIL import ImageDraw, ImageFilter
wy0, wy1 = yt + 0.012, yl - 0.008
xs = np.linspace(x0, x1, 1200)
ph = (xs - x0) / (x1 - x0) * 2 * np.pi * 2.5
wave = np.sin(ph) + 0.45 * np.sin(2 * ph + 0.6) + 0.22 * np.sin(3 * ph + 1.4) + 0.10 * np.sin(5 * ph + 0.3)
ys = (wy0 + wy1) / 2 - (wy1 - wy0) * 0.36 / 1.6 * wave
layer = Image.new('L', (S, S), 0)
ImageDraw.Draw(layer).line(list(zip(xs * S, ys * S)), fill=255, width=int(0.006 * S), joint='curve')
core = np.asarray(layer.filter(ImageFilter.GaussianBlur(2)), dtype=np.float32) / 255
glow = np.asarray(layer.filter(ImageFilter.GaussianBlur(0.012 * S)), dtype=np.float32) / 255
tr = np.clip(core + 1.8 * glow, 0, 1.3) * (inwin & (y > yt + 0.010))
img = img + tr[..., None] * np.array([0.25, 1.0, 0.40])

# The block ends flush with the window's top edge (Norm 2026-12-12: it must not protrude): just a crisp
# lit edge on the pipe's surface there.
lip = (x > x0) & (x < x1) & (y >= yt - 0.003) & (y < yt)
img = np.where(lip[..., None], img * 1.25, img)

# Labium ramp below the edge: a flat cut, lighter (end grain), its lower edge curving down at the centre
# where the plane meets the round pipe.
cc = (x - 0.5) / 0.23
ramp_bottom = yl + 0.387 - 0.12 * (cc ** 2)   # ramp 1/3 longer (Norm 2026-12-12)
inramp = (x > x0) & (x < x1) & (y >= yl) & (y < ramp_bottom)
rt = np.clip((y - yl) / (ramp_bottom - yl), 0, 1)
ramp = wood_at(0.07 * (1 - rt)) * (1.05 + 0.10 * (1 - rt[..., None])) * (0.75 + 0.25 * light[..., None])
ramp = ramp * np.array([1.04, 1.0, 0.94])
img = np.where(inramp[..., None], ramp, img)
# A soft shadow line where the ramp meets the pipe, and the bright knife edge itself.
rb = np.abs(y - ramp_bottom) < 0.0025
img = np.where((rb & (x > x0) & (x < x1))[..., None], img * 0.80, img)
edge = (x > x0) & (x < x1) & (y >= yl - 0.003) & (y < yl + 0.004)
img = np.where(edge[..., None], np.array([1.0, 0.86, 0.62]), img)
# Cut walls. Beside the ramp they are deepest at the labium edge and run out to nothing where the ramp
# meets the pipe: wedges. Light from the upper left: the left wall (facing right) is in shade, the right lit.
# Beside the window and above it (the block end) the pipe wall shows its thickness.
wall = 0.016
ramp_rows = (y >= yl) & (y < ramp_bottom)
wl = wall * (1 - rt)
left = ramp_rows & (x >= x0) & (x < x0 + wl)
right = ramp_rows & (x <= x1) & (x > x1 - wl)
img = np.where(left[..., None], wood * 0.42, img)
img = np.where(right[..., None], wood * 1.12, img)
win_rows = (y >= yt) & (y < yl)
img = np.where((win_rows & (x >= x0) & (x < x0 + wall))[..., None], wood * 0.40, img)
img = np.where((win_rows & (x <= x1) & (x > x1 - wall))[..., None], wood * 1.05, img)
# Shade the bore just inside the shaded wall.
inner = inwin & (x >= x0 + wall) & (x < x0 + wall + 0.03)
img = np.where(inner[..., None], img * (0.55 + 0.45 * ((x - x0 - wall) / 0.03))[..., None], img)
# Crisp outline where the cut meets the round outside of the pipe.
ol = ((np.abs(x - x0) < 0.0025) | (np.abs(x - x1) < 0.0025)) & (y > yt) & (y < ramp_bottom)
img = np.where(ol[..., None], img * 0.8, img)

# Gentle vignette.
v = 1 - 0.25 * (((x - 0.5) ** 2 + (y - 0.45) ** 2) / 0.5)
img = np.clip(img * v[..., None], 0, 1)
# Crop the sides and bottom (Norm 2026-12-12) so the window fills more of the icon; top stays.
CL, CT, CS = 0.09, 0.0, 0.82
img = img[int(CT * S):int((CT + CS) * S), int(CL * S):int((CL + CS) * S)]
im = Image.fromarray((img ** (1 / 1.05) * 255).astype(np.uint8), 'RGB').resize((1024, 1024), Image.LANCZOS)
im.save(sys.argv[1] if len(sys.argv) > 1 else 'AppIcon.png')
