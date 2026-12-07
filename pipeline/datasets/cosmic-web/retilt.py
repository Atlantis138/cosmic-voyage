"""Move a published cosmic-web version into the tilted common frame (D65), without rebuilding it from the surveys.

usage: python datasets/cosmic-web/retilt.py <published version folder> <out root>

Versions up to 2026-12-04-62f01fc0 were built in an untilted frame: heliocentric Galactic axes (x, z, -y) with the
Sun at (-8122, 20.8, 0) pc.  The common frame is now astropy's Galactocentric frame (cvlib.SUN_PC, cvlib.R_GAL2GC).
Every position p is mapped to M (p - sun_old) + SUN_PC, where M = R_GAL2FRAME written in the old axes; directions
(disc axes of the sketched galaxies, the supergalactic basis) are rotated by M alone.  Points, filament segments and
iso-surface vertices are decoded, mapped and quantized again; survey points are split into distance shells with a box
each (SHELLS), so the new rounding stays far below the old one.  The record attributes and order (within a shell), the
faces of the meshes and every other field are copied unchanged.  cmb.jpg is copied: the site turns the
sphere it is drawn on (cosmic.ts).
"""
import json
import shutil
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import cvlib  # noqa: E402

SUN_OLD = np.array([-8122.0, 20.8, 0.0])
_T = np.array([[1.0, 0, 0], [0, 0, 1.0], [0, -1.0, 0]])
M = _T @ cvlib.R_GAL2GC @ _T.T
SUN = np.array(cvlib.SUN_PC)
REC = np.dtype([("p", "<i2", 3), ("a", "u1", 2)])
# distance shells (pc from the Sun) for the survey points: each gets its own box, so the new rounding stays below
# ~0.015 deg seen from the Sun (the rounding of the untilted version itself cannot be undone)
SHELLS = (0.0, 1e5, 1e6, 1e7, 1e8, 1e9, np.inf)


def move(p):
    return (np.atleast_2d(np.asarray(p, float)) - SUN_OLD) @ M.T + SUN


def turn(v):
    return np.atleast_2d(np.asarray(v, float)) @ M.T


def requantize(q16, lo, hi):
    pos = move(cvlib.dequantize(q16, lo, hi))
    return cvlib.quantize(pos)


def main(src: Path, out_root: Path):
    m = json.loads((src / "manifest.json").read_text())
    if np.abs(np.array(m["extras"]["sun"]) - SUN_OLD).max() > 1e-6:
        raise ValueError("not an untilted version (extras.sun differs)")
    st = cvlib.staging_dir(out_root, "cosmic-web")
    worst = 0.0
    for layer in m["layers"].values():
        parts = []
        for part in layer["parts"]:
            recs = np.concatenate([np.fromfile(src / f, dtype=REC) for f, _n in part["files"]])
            exact = move(cvlib.dequantize(recs["p"], part["lo"], part["hi"]))
            fields = {k: v for k, v in part.items() if k not in ("count", "lo", "hi", "files")}
            prefix = part["files"][0][0].rsplit("_", 1)[0]
            new, dec = cvlib.shell_parts(st, prefix, exact, recs["a"], fields, SHELLS, shuffle=False)
            err = np.linalg.norm(dec - exact, axis=1) / np.maximum(np.linalg.norm(exact - SUN, axis=1), 1)
            worst = max(worst, float(err.max()))
            parts += new
        layer["parts"] = parts
    ex = m["extras"]
    ex["sun"] = SUN.tolist()
    for row in ex["labels"]:
        row[1:4] = [round(float(v), 1) for v in move(row[1:4])[0]]
    for row in ex["galaxies"]:
        row[1:4] = [round(float(v), 1) for v in move(row[1:4])[0]]
        row[6:9] = [round(float(v), 5) for v in turn(row[6:9])[0]]
        row[9:12] = [round(float(v), 5) for v in turn(row[9:12])[0]]
    for k in ("x", "y", "z"):
        ex["sg"][k] = turn(ex["sg"][k])[0].tolist()
    fil = ex["filaments"]
    q = np.fromfile(src / fil["file"], dtype="<i2").reshape(-1, 3)
    q, fil["lo"], fil["hi"] = requantize(q, fil["lo"], fil["hi"])
    q.astype("<i2").tofile(st / fil["file"])
    for mesh in ex["iso"]["meshes"]:
        buf = (src / mesh["file"]).read_bytes()
        nv, nf = np.frombuffer(buf, "<u4", 2)
        q = np.frombuffer(buf, "<i2", nv * 3, 8).reshape(-1, 3)
        q, mesh["lo"], mesh["hi"] = requantize(q, mesh["lo"], mesh["hi"])
        head = 8 + nv * 6
        (st / mesh["file"]).write_bytes(buf[:8] + q.astype("<i2").tobytes() + buf[head:])
    shutil.copy(src / ex["cmb"]["file"], st / ex["cmb"]["file"])
    (st / "manifest.json").write_text(json.dumps(m, ensure_ascii=False, separators=(",", ":")))
    points = {f for layer in json.loads((src / "manifest.json").read_text())["layers"].values()
              for part in layer["parts"] for f, _n in part["files"]}
    left = {p.name for p in src.iterdir()} - points - {p.name for p in st.iterdir()}
    if left:
        raise ValueError(f"files not carried over: {sorted(left)}")
    print("largest extra rounding (fraction of distance)", f"{worst:.2e}")
    print("version", cvlib.publish(st, out_root, "cosmic-web"))


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
