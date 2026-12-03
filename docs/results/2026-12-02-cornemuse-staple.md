# Cornemuse: a real reed staple instead of the lumped reed volume (experiment, 2026-12-02)

Script: `tune/cornemuse_staple.py`. Nothing published changed.

## Staple (Norm, from experience and his sketch of a low-pitch Irish reed on an Egan chanter)
Straight copper tube, 1/8" (3.2 mm) inside, 5/32" outside, flattened at the reed end; about 30 mm long,
bottom 1/2" (13 mm) deep in the socket; blades about 25 mm, 7/16" wide. On the Egan the bore at the socket
bottom is also 1/8", so the staple outlet matches the bore there. Modelled: flattened end 4.7 mm2 (the tube
pressed to ~1.2 mm inside, perimeter kept), round by 8 mm; then the 4.0 mm throat from the 13 mm socket down
to the published bore (which starts at 35 mm, a guess Norm thinks too long). Lumped volume = blades only.

## Impedance model (C pipe, published holes)
First peaks rise 5-30 c, unevenly (C +13, G/A about +27). Upper peaks get much stronger, with a new one near
1.25-1.3 kHz on most fingerings (the narrow staple + throat).

## Time-domain model (C pipe, bag 0.47; cents above C4; target = just)
| staple | blade vol | notes within 60 c | Bb3 C4 D E F G A Bb4 B C5 |
|---|---|---|---|
| published (35 mm socket, 0.8 cm3 lumped) | | 10 | -204 -1 201 384 495 704 882 994 1088 1197 |
| 30 mm | 0.17 | 4 | 961 -3 215 403 491 805 -232 -887 -46 1262 |
| 30 mm | 0.30 | 7 | -247 -43 146 347 430 731 918 -1506 1042 1110 |
| 30 mm | 0.45 | 1 (all in register, flat, octave 1024 c) | |
| 16 mm | 0.30 | 8 | -212 -4 211 389 479 801 933 -875 1107 1184 |
| 16 mm | 0.60 | 0 (all in register, flat) | |

With the blades alone (0.17 cm3) several notes leave their register (Bb3 up an octave; A, Bb4, B into a
rough lower tone, e.g. a third of the note). More effective volume (the blades' own motion adds some) brings
every note back but squeezes the scale; G runs about +100 c sharp wherever its third harmonic meets the
staple resonance. So the staple is not a few-cent realism fix: adopting it means choosing the reed (staple
length, effective volume) as part of the design and refitting the holes.
