"""Build the open-clusters dataset: the star clusters of Hunt & Reffert (2023) found in Gaia DR3, one point each.

usage: python build.py <hr23.tsv from fetch.sh> <out root>

Kept: open clusters (Type o) with a reliable colour-magnitude diagram (CMDCl50 >= 0.5, the authors' recommended cut).
Two layers: young clusters (under 40 Myr, which still trace the gas they formed from: the spiral arms near the Sun, the
Radcliffe Wave, the Gould Belt) and the older ones, spread through the disc.
Encodings: colour = log10 age (6 .. 10.2, code 0 .. 1); magnitude = a rough integrated M_G from the number of members
(2 - 2.5 log10 N; it only ranks the clusters, the members are not summed). Distances: the catalogue's dist50.
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import cvlib  # noqa: E402

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
d = pd.read_csv(SRC, sep="\t", comment="#", skiprows=[1, 2], skipinitialspace=True)
d.columns = [c.strip() for c in d.columns]
d["Type"] = d["Type"].astype(str).str.strip()
for c in ["N", "GLON", "GLAT", "dist50", "logAge50", "r50pc", "CMDCl50"]:
    d[c] = pd.to_numeric(d[c], errors="coerce")
d = d[(d.Type == "o") & (d.CMDCl50 >= 0.5) & d.dist50.notna() & d.logAge50.notna()].reset_index(drop=True)
YOUNG = np.log10(4e7)

st = cvlib.staging_dir(OUT, "open-clusters")
layers = {}
for lid, sel in (("ocy", d.logAge50 < YOUNG), ("oco", d.logAge50 >= YOUNG)):
    x = d[sel]
    pos = cvlib.galactic_to_frame(x.GLON.to_numpy(), x.GLAT.to_numpy(), x.dist50.to_numpy())
    col = np.clip(np.round((x.logAge50.to_numpy() - 6) / 4.2 * 255), 0, 255).astype(np.uint8)
    M = 2 - 2.5 * np.log10(np.maximum(x.N.to_numpy(), 1))
    mag = np.clip(np.round((16 - M) / 26 * 255), 0, 255).astype(np.uint8)
    q, lo, hi = cvlib.quantize(pos)
    files = cvlib.write_records(st, lid, q, np.stack([col, mag], 1))
    L = 10 ** (-0.4 * (M - 4.67))
    layers[lid] = {"parts": [{
        "weight": 1.0, "count": int(len(x)), "lo": lo, "hi": hi, "files": files, "method": "cluster", "kind": "measured",
        "lmean": float(L.mean()),
    }], "meta": {"age_max_yr" if lid == "ocy" else "age_min_yr": 4e7}}
    print(lid, len(x))
cvlib.write_manifest(st, {
    "id": "open-clusters",
    "record": {"stride": 8, "color": {"name": "log_age", "min": 6, "max": 10.2}, "mag": {"name": "M_G", "at0": 16, "at1": -10}},
    "layers": layers,
    "source": "Hunt & Reffert (2023), A&A 673, A114 (VizieR J/A+A/673/A114)",
})
print("version", cvlib.publish(st, OUT, "open-clusters"))
