"""Cornemuse drones: a single beating reed on a cylindrical bore, rendered with the chanter's real-time model
(dsp/chanter.hpp with no holes and no staple pressure recovery: the clarinet's physics, the classic drone
model). Grand bourdon of the grande cornemuse, from Norm's 2005 measurements of the original
(sohl.com, "A French grand cornemuse"): three joints, from the stock (reed end) out:
    bottom joint 442 mm, bore 7.5 mm; middle joint 442 mm, bore 9.1; top joint 453 mm, bore 9.4.
The joints overlap at their tenons, so the sounding length is tuned (as a piper slides the tuning joint),
keeping the joints' proportions. No petit bourdon (the original has none).

Reed: an idioglot cane drone reed, not measured. A tongue resonance far above the drone (it should not pull
the pitch), well damped; its closing pressure set so the chanters' whole bag range (0.42-0.95 of the
chanter reed's 16.5 kPa, 6.9-15.7 kPa) lies inside the drone's playing range (a beating reed on a
cylinder sounds from about a third of its closing pressure until it nearly shuts).

    PYTHONPATH=. .venv/bin/python -m render.drone [c|g]     # tune and report
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

from render import cornemuse as cm

ROOT = Path(__file__).resolve().parent.parent
CHANTER_KH = 16.5e3          # chanter reed closing pressure, Pa (the page's bag pressure unit)
A4 = 440.0

JOINTS = [(442.0, 7.5), (442.0, 9.1), (453.0, 9.4)]     # (nominal length mm, bore mm), reed end first
REED = {                      # drone reed (estimates, see the docstring)
    "reed_opening_mm": 0.4, "reed_width_mm": 4.0, "reed_freq_hz": 1200.0, "reed_q": 5.0,
    "reed_stiffness": 19.0e3 / 0.4e-3,   # closing pressure 19 kPa
    "recovery": 0.0, "staple_area_mm2": 0.0, "reed_volume_cm3": 0.0,
}
REED_BODY = (45.0, 6.0)       # the reed's own tube (length, bore mm) above the bottom joint
DRONES = {                    # name: (note, Hz at A440, scale against the grand bourdon)
    "c": ("C2", A4 * 2 ** (-33 / 12), 1.0),          # grande cornemuse 23 pouces: two octaves below C4
    "g": ("G2", A4 * 2 ** (-26 / 12), 2.0 / 3.0),    # 16 pouces in G: two octaves below G4
}


def kh(scale: float = 1.0) -> float:
    return REED["reed_stiffness"] * REED["reed_opening_mm"] * 1e-3


def profile(total_mm: float, s: float) -> list[tuple[float, float]]:
    """Bore profile (x mm from the reed tip, diameter mm): reed body, then the three joints scaled to
    total_mm (the sounding length below the reed), 4 mm tapers at the joint steps."""
    rl, rd = REED_BODY[0] * s, REED_BODY[1] * s
    nominal = sum(L for L, _ in JOINTS)
    pts = [(0.0, rd), (rl, rd)]
    x = rl
    for i, (L, d) in enumerate(JOINTS):
        ln = L / nominal * total_mm
        pts += [(x + 4.0 * s, d * s), (x + ln, d * s)]
        x += ln
    return pts


def config(total_mm: float, s: float, sample_rate: int = 96000) -> dict:
    cfg = {"sample_rate": sample_rate, "temp_c": 20.0, "num_holes": 0, "normalize": 0, "output": 1,
           "max_step": 60.0}
    prof = profile(total_mm, s)
    cfg["prof_n"] = len(prof)
    for i, (x, d) in enumerate(prof, 1):
        cfg[f"prof{i}_x"], cfg[f"prof{i}_d"] = x, d
    r = dict(REED)
    r["reed_opening_mm"] *= s
    r["reed_width_mm"] *= s
    r["reed_freq_hz"] /= s
    cfg.update(r)
    return cfg


def render(cfg: dict, bag_fracs: list[float], hold: float = 2.0) -> list[float]:
    """Each bag pressure (fraction of the chanter's 16.5 kPa) held `hold` s after a squeeze start; pitch
    over the last 40 %."""
    rows, t = [], 0.0
    to_drone = CHANTER_KH / kh()
    for b in bag_fracs:
        bd = b * to_drone
        start = max(bd, cm.SQUEEZE * to_drone)
        rows += [[t, 0.0], [t + 0.05, start], [t + 0.2, start], [t + 0.4, bd], [t + hold - 0.001, bd]]
        t += hold
    x, sr = cm.render(cfg, rows, 0)
    out = []
    from analysis.pitch import pitch_track
    for k in range(len(bag_fracs)):
        seg = x[int((k * hold + 0.6 * hold) * sr):int((k + 1) * hold * sr - 0.02 * sr)]
        if np.std(seg) < 1e-6:
            out.append(float("nan"))
            continue
        f = pitch_track(seg, sr, fmin=30, fmax=800, frame_s=0.12).freqs
        out.append(float(np.nanmedian(f)) if np.any(~np.isnan(f)) else float("nan"))
    return out


def tune(name: str, bag: float = 0.47) -> float:
    note, f0, s = DRONES[name]
    L = 343.0 / (4 * f0) * 1000 - REED_BODY[0] * s       # quarter-wave first guess
    prev = None
    for _ in range(8):
        f = render(config(L, s), [bag])[0]
        err = 1200 * np.log2(f / f0)
        print(f"  length {L:7.1f} mm: {f:7.2f} Hz, {err:+6.1f} c", flush=True)
        if abs(err) < 0.5:
            break
        newL = L * 2 ** (err / 1200)
        prev, L = L, newL
    return L


def main() -> None:
    names = sys.argv[1:] or ["c", "g"]
    out = {}
    for name in names:
        note, f0, s = DRONES[name]
        print(f"\n{name}: {note} = {f0:.3f} Hz")
        L = tune(name)
        bags = [0.30, 0.36, 0.42, 0.47, 0.56, 0.65, 0.75, 0.85, 0.95]
        fs = render(config(L, s), bags)
        print("  bag   " + " ".join(f"{b:6.2f}" for b in bags))
        print("  cents " + " ".join(f"{1200 * np.log2(f / f0):+6.1f}" if f == f else "   ---" for f in fs))
        out[name] = {"note": note, "freq": f0, "length_mm": round(L, 2), "scale": s}
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
