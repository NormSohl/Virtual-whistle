"""App icon: a close-up of a recorder's window (windway exit above, sharp labium edge and its ramp below)
on warm boxwood. Drawn at 2x and shrunk for clean edges. python3 ios/tools/make_icon.py OUT.png"""
import sys
import numpy as np
from PIL import Image

S = 2048
y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
rng = np.random.default_rng(7)

# Boxwood: honey base, fine wavy grain running along the pipe (vertical), a few darker growth lines.
def smooth_noise(n, scale):
    a = rng.standard_normal(n)
    k = np.exp(-0.5 * (np.arange(-3 * scale, 3 * scale + 1) / scale) ** 2)
    return np.convolve(a, k / k.sum(), mode='same')

# Fibre profile across the pipe (fine streaks of random strength), sampled along gently drifting lines.
prof = smooth_noise(8192, 3) * 0.6 + smooth_noise(8192, 14) * 1.0 + smooth_noise(8192, 60) * 1.6
prof = (prof - prof.mean()) / prof.std()
drift = (0.012 * np.sin(y * 3.1 + 0.6) + 0.006 * np.sin(y * 7.3 + x * 4.0) + 0.0025 * np.sin(y * 17 + x * 9))
u = np.clip((x + drift) * 0.9 + 0.05, 0, 0.999)
GS = 0.28   # fraction of the fibre profile across the icon: coarser grain (Norm 2026-12-12)
grain = prof[(u * GS * 8191).astype(int)]
wood = np.array([0.62, 0.31, 0.21])[None, None, :] * (1 + 0.07 * grain[..., None])   # rosewood-tinted (Norm 2026-12-12)
wood = wood * (1 - 0.16 * np.clip(grain - 1.3, 0, None)[..., None])
# Relief (Norm 2026-12-12: deeper ripple): the grain shaded as a surface lit from the left, so the streaks
# read as ridges and furrows rather than flat colour.
gs = np.convolve(prof, np.ones(9) / 9, mode='same')
slope = np.gradient(gs)[(u * GS * 8191).astype(int)]
relief = np.clip(slope / (np.std(np.gradient(gs)) + 1e-9), -3, 3)
wood = wood * (1 - 0.075 * relief[..., None]) * (1 + 0.04 * grain[..., None])   # a few darker late-wood streaks

# The pipe: a cylinder a little wider than the icon, lit from the upper left.
cx, R = 0.5, 0.53
c = np.clip((x - cx) / R, -0.999, 0.999)
nz = np.sqrt(1 - c ** 2)
light = 0.14 + 1.05 * np.clip(nz * 1.0 - c * 0.25, 0, 1) ** 1.5
spec = np.exp(-((c + 0.30) / 0.08) ** 2) * 0.26
img = wood * light[..., None] + spec[..., None] * np.array([1.0, 0.80, 0.66])

# Window: x 0.33-0.67, from the windway exit (top) to the labium edge (bottom).
x0, x1, yt, yl = 0.27, 0.73, 0.17, 0.35   # labium edge raised 1/4 window (Norm 2026-12-12)
inwin = (x > x0) & (x < x1) & (y > yt) & (y < yl)
# Inside: the dark bore, a little light falling on its far wall toward the bottom.
t = (y - yt) / (yl - yt)
bore = np.array([0.10, 0.065, 0.04])[None, None, :] * (0.55 + 0.9 * t[..., None] ** 2) * (0.85 + 0.15 * light[..., None])
img = np.where(inwin[..., None], bore, img)
# Windway exit: the thin black slot at the top of the window, and the bevelled block end above it.
slot = (x > x0) & (x < x1) & (y >= yt) & (y < yt + 0.022)
img = np.where(slot[..., None], np.array([0.02, 0.012, 0.008]), img)
lip = (x > x0) & (x < x1) & (y >= yt - 0.018) & (y < yt)
img = np.where(lip[..., None], img * 1.18, img)

# Labium ramp below the edge: a flat cut, lighter (end grain), its lower edge curving down at the centre
# where the plane meets the round pipe.
cc = (x - 0.5) / 0.23
ramp_bottom = yl + 0.387 - 0.12 * (cc ** 2)   # ramp 1/3 longer (Norm 2026-12-12)
inramp = (x > x0) & (x < x1) & (y >= yl) & (y < ramp_bottom)
rt = np.clip((y - yl) / (ramp_bottom - yl), 0, 1)
ramp = wood * (1.05 + 0.10 * (1 - rt[..., None])) * (0.75 + 0.25 * light[..., None])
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
win_rows = (y >= yt - 0.018) & (y < yl)
img = np.where((win_rows & (x >= x0) & (x < x0 + wall))[..., None], wood * 0.40, img)
img = np.where((win_rows & (x <= x1) & (x > x1 - wall))[..., None], wood * 1.05, img)
# Shade the bore just inside the shaded wall.
inner = inwin & (x >= x0 + wall) & (x < x0 + wall + 0.03)
img = np.where(inner[..., None], img * (0.55 + 0.45 * ((x - x0 - wall) / 0.03))[..., None], img)
# Crisp outline where the cut meets the round outside of the pipe.
ol = ((np.abs(x - x0) < 0.0025) | (np.abs(x - x1) < 0.0025)) & (y > yt - 0.018) & (y < ramp_bottom)
img = np.where(ol[..., None], img * 0.8, img)

# Gentle vignette.
v = 1 - 0.25 * (((x - 0.5) ** 2 + (y - 0.45) ** 2) / 0.5)
img = np.clip(img * v[..., None], 0, 1)
im = Image.fromarray((img ** (1 / 1.05) * 255).astype(np.uint8), 'RGB').resize((1024, 1024), Image.LANCZOS)
im.save(sys.argv[1] if len(sys.argv) > 1 else 'AppIcon.png')
