"""Build the black-holes dataset: the dormant black holes Gaia DR4 found in binaries, one point each.

usage: python build.py <bh.csv from fetch.sh> <out root>

Kept: confidence level 1, the 26 systems the Gaia DR4 paper lists as solid (Gaia BH1 .. BH26); levels 2 and 3 are
uncertain, unreliable or refuted candidates. Each point is the binary's position: the black hole and its visible
companion are a few AU apart. Distance: 1 / parallax of the orbital solution, corrected by its
tentative_parallax_bias (fallback -0.05 mas, as the other Gaia DR4 layers, docs/ARCHITECTURE.md D52).
Encodings: colour = black hole mass (0 .. 50 solar masses, code 0 .. 255); magnitude = one fixed marker value (a black
hole gives no light of its own; what Gaia saw is its companion star).
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import cvlib  # noqa: E402

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
MARKER_M = -3.0
d = pd.read_csv(SRC)
d = d[(d.confidence_level == 1) & (d.parallax > 0)].reset_index(drop=True)
bias = d.tentative_parallax_bias.fillna(-0.05)
dist = 1000 / (d.parallax - bias)

st = cvlib.staging_dir(OUT, "black-holes")
xyz = cvlib.heliocentric_to_frame(d.ra.to_numpy(), d.dec.to_numpy(), dist.to_numpy())
col = np.clip(np.round(d.m2.to_numpy() / 50 * 255), 0, 255).astype(np.uint8)
mag = np.full(len(d), int(round((16 - MARKER_M) / 26 * 255)), np.uint8)
q, lo, hi = cvlib.quantize(xyz)
files = cvlib.write_records(st, "bh", q, np.stack([col, mag], 1))
cvlib.write_manifest(st, {
    "id": "black-holes",
    "record": {"stride": 8, "color": {"name": "m_bh_solar", "min": 0, "max": 50},
               "mag": {"name": "marker", "at0": 16, "at1": -10}},
    "layers": {"bh": {"parts": [{
        "weight": 1.0, "count": int(len(d)), "lo": lo, "hi": hi, "files": files, "method": "parallax", "kind": "measured",
        "lmean": float(10 ** (-0.4 * (MARKER_M - 4.67))),
    }], "meta": {"confidence_level": 1, "parallax_bias": "DR4 tentative_parallax_bias, fallback -0.05 mas"}}},
    # named table: the Gaia name, position (pc, common frame), distance (pc), black hole mass, orbital period (days)
    "extras": {"systems": [[str(r.gaia_black_hole_name), *[round(float(v), 2) for v in p], round(float(ds), 1),
                            round(float(r.m2), 2), round(float(r.period), 1)]
                           for r, p, ds in zip(d.itertuples(), xyz, dist)]},
    "source": "Gaia Collaboration (2026), Gaia DR4: Dormant black holes discovered in binaries (gaiadr4.bh_two_body_orbit)",
})
for r, ds in sorted(zip(d.gaia_black_hole_name, dist), key=lambda x: x[1])[:5]:
    print(r, round(ds))
print("black holes", len(d))
print("version", cvlib.publish(st, OUT, "black-holes"))
