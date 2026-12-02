# Cornemuse in G (speculative)

Norm's grand cornemuse chanter (`data/grand_cornemuse/`, in C) scaled a fifth up: every length and
diameter × 2/3, so the chanter is 423 mm. That is close to the Met's pewter-inlaid cornemuse 89.4.859,
whose chanter is 420 mm, so pipes of this size existed alongside the big ones.

- **Bore, holes, vents:** the C chanter's (reamer bore, 2005 hole positions, copy hole sizes) × 2/3.
- **Chart:** the C chart a fifth up. All closed = F sub-tonic, G = hole 7 open (plein-jeu against G
  drones), one hole at a time, thumb = G′. Targets: just intervals from G.
- **Reed:** the C chanter's reed scaled with it (tip width and opening × 2/3, resonance × 3/2),
  reed volume 0.8 × (2/3)³ = 0.237 cm³. With the C chanter's reed unchanged, E jumps down an octave
  and the top notes play about 200 c flat.
- **Tools:** the same as the C chanter, with `CORNEMUSE=cornemuse_g` set, e.g.
  `CORNEMUSE=cornemuse_g PYTHONPATH=. .venv/bin/python tune/cornemuse_holes.py`.

Results: `docs/results/2026-12-02-cornemuse-g.md`.
