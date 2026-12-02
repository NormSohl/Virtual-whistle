# Cornemuse in modern C

A playable design based on Norm's grand cornemuse chanter (`data/grand_cornemuse/`, 2005 measurements),
changed so the tonic is C4 at A440 (the reconstruction plays about 35 c sharp). Norm's brief (2026-12-02):

- Start from his chanter's 2005 measurements, not the copy.
- Stretch the length and the hole positions together until the tonic (hole 7 open, thumb + six fingers
  down) is C4 and the seven-finger note is the B♭ sub-tonic.
- The bore tapers straight from the start of the reamer cone up to the throat at the reed socket: no
  cylindrical section. The staple opening matches the throat.
- Then refit the holes, and find a simple B♭ fork (two or three fingers down).

Built by `tune/cornemuse_c_design.py` (stretch, throat, vents) and `tune/cornemuse_holes.py`
(`CORNEMUSE=cornemuse_c`). Results: `docs/results/2026-12-02-cornemuse-c.md`.
