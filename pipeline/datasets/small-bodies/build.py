"""Build the small-body dataset: osculating orbital elements, propagated (two-body Kepler) on the GPU.

usage: python build.py <workdir with main.json, outer.json> <out root>

Record (32 bytes, little-endian float32 x 8): a (AU), e, i, node, peri, M (deg) at the epoch, epoch (JD - 2451545),
group code.  Angles refer to the J2000 ecliptic.  Records are shuffled: any prefix is a uniform subsample.
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import cvlib  # noqa: E402

W, OUT = Path(sys.argv[1]), Path(sys.argv[2])
GROUPS = {  # JPL orbit class -> our group
    "APO": 0, "ATE": 0, "AMO": 0, "IEO": 0,            # near-Earth asteroids
    "MCA": 1, "HUN": 1, "IMB": 1,                       # Mars-crossers, Hungarias, inner main belt
    "MBA": 2, "OMB": 2, "AST": 2,                       # main belt
    "TJN": 3,                                           # Jupiter Trojans
    "CEN": 4,                                           # centaurs
    "TNO": 5,                                           # trans-Neptunian objects
}
NAMES = ["近地小行星", "火星穿越与内主带", "主带小行星", "木星特洛伊群", "半人马型小天体", "海王星外天体"]

rows, seen = [], set()
for f in ("main.json", "outer.json"):
    d = json.loads((W / f).read_text())
    for r in d["data"]:
        name = r[0].strip()
        if name in seen or None in r[1:9]:
            continue
        seen.add(name)
        g = GROUPS.get(r[9])
        if g is None:
            continue
        a, e = float(r[1]), float(r[2])
        if not (0 < e < 1 and a > 0):
            continue
        rows.append([a, e, float(r[3]), float(r[4]), float(r[5]), float(r[6]), float(r[7]) - 2451545.0, g])
arr = np.array(rows, dtype=np.float32)
arr = arr[np.random.default_rng(20261204).permutation(len(arr))]
st = cvlib.staging_dir(OUT, "small-bodies")
files, i, k = [], 0, 0
while i < len(arr):
    m = 20_000 if k == 0 else 50_000
    name = f"sb_{k:02d}.bin"
    arr[i:i + m].astype("<f4").tofile(st / name)
    files.append([name, int(min(m, len(arr) - i))])
    i += m
    k += 1
counts = np.bincount(arr[:, 7].astype(int), minlength=len(NAMES)).tolist()
cvlib.write_manifest(st, {
    "id": "small-bodies",
    "schema": "cosmic-voyage/orbits@1",
    "frame": "heliocentric-ecliptic-j2000",
    "unit": "AU",
    "record": {"stride": 32, "fields": ["a", "e", "i", "node", "peri", "M", "epoch_jd_minus_2451545", "group"]},
    "groups": [{"id": j, "name": n, "count": counts[j]} for j, n in enumerate(NAMES)],
    "count": len(arr),
    "files": files,
    "source": "JPL Small-Body Database query API (ssd-api.jpl.nasa.gov)",
})
print(cvlib.publish(st, OUT, "small-bodies"), len(arr), counts)
