"""Convert the two earlier pages' data folders to the Cosmic Voyage format (docs/DATA-FORMAT.md).

usage: python convert_legacy.py <my-pages checkout> <out root>

The binary chunks are copied byte for byte (same 8-byte records); only the manifests are rewritten: every position,
bounding box and distance goes from kpc (Gaia page) or Mpc (cosmic-web page) to parsecs, and the record encodings
that were hard-coded in the old app.js files are written down explicitly.  The original build scripts that make these
folders from the Gaia archive and the survey catalogues stay in the my-pages repository
(gaia-dr4/galaxy3d/scripts/, cosmic-web/map3d/scripts/).
"""
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import cvlib  # noqa: E402

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
K, M = cvlib.KPC, cvlib.MPC
sc = cvlib.scale


def pos4(rows, k, i0=1):
    """[[name, x, y, z, ...], ...] with the coordinates scaled by k."""
    return [r[:i0] + sc(r[i0:i0 + 3], k) + r[i0 + 3:] for r in rows]


def copy_parts(layer, k, folder, src):
    parts = []
    for p in layer["parts"]:
        q = {"weight": p["w"], "count": p["count"], "lo": sc(p["lo"], k), "hi": sc(p["hi"], k), "files": p["files"]}
        for key in ("method", "kind", "lmean"):
            if p.get(key) is not None:
                q[key] = p[key]
        if p.get("alt"):
            q["alt"] = p["alt"]
        if p.get("rmax") is not None:
            q["rmax"] = p["rmax"] * k
        if p.get("sel") is not None:
            q["sel"] = p["sel"]
        for f, _ in p["files"]:
            shutil.copy2(src / f, folder / f)
        parts.append(q)
    return parts


# ---------------------------------------------------------------- Gaia DR4 galaxy
def galaxy():
    src = SRC / "gaia-dr4/galaxy3d/data"
    m = json.loads((src / "manifest.json").read_text())
    st = cvlib.staging_dir(OUT, "gaia-dr4-galaxy")
    layers = {}
    for lid, L in m["layers"].items():
        meta = {k: v for k, v in L.items() if k != "parts"}
        # meta["systems"]: [name, n members, median distance (kpc), literature distance (kpc), ...] - kept in kpc
        layers[lid] = {"parts": copy_parts(L, K, st, src), "meta": meta}
    shutil.copy2(src / m["hrd"]["img"], st / m["hrd"]["img"])
    extras = {
        "sun": sc(m["sun"], K),
        "places": {k: sc(v, K) for k, v in m["places"].items()},
        "stars": pos4(m["stars"], K),                                        # [name, x, y, z, V]
        "nebulae": [n[:1] + sc(n[1:4], K) + [n[4] * K] for n in m["nebulae"]],  # [name, x, y, z, diameter]
        "dwarfs": pos4(m["dwarfs"], K),                                      # [name, x, y, z, n_members]
        "gc_catalogue": pos4(m["gc_catalogue"], K),                          # [name, x, y, z]
        "hrd": m["hrd"],
    }
    cvlib.write_manifest(st, {
        "id": "gaia-dr4-galaxy",
        "record": {
            "stride": 8,
            "position": {"type": "int16", "offset": 0, "normalized": True},
            "color": {"offset": 6, "quantity": "BP-RP (intrinsic; observed for the naked-eye layer)", "min": -0.6, "max": 4.5},
            "mag": {"offset": 7, "quantity": "M_G", "at0": 16.0, "at1": -10.0},
        },
        "layers": layers,
        "extras": extras,
    })
    return cvlib.publish(st, OUT, "gaia-dr4-galaxy")


# ---------------------------------------------------------------- cosmic web
def cosmic():
    src = SRC / "cosmic-web/map3d/data"
    m = json.loads((src / "manifest.json").read_text())
    st = cvlib.staging_dir(OUT, "cosmic-web")
    layers = {lid: {"parts": copy_parts(L, M, st, src), "meta": {k: v for k, v in L.items() if k != "parts"}} for lid, L in m["layers"].items()}
    for f in ["filaments.bin", m["cmb"]["file"]] + [x["file"] for x in m["iso"]["meshes"]]:
        shutil.copy2(src / f, st / f)
    bao = dict(m["bao"])
    bao["peak_pc"] = bao["peak"] * M
    extras = {
        "sun": sc(m["sun"], M),
        "cosmology": {"H0": m["H0"], "Om": m["Om"]},
        # [name, x, y, z, fly-to distance, near, far, class]: positions and distances in pc
        "labels": [[l[0]] + sc(l[1:4], M) + [l[4] * M, l[5] * M, l[6] * M, l[7]] for l in m["labels"]],
        # [name, x, y, z, diameter, kind, major axis (3), normal (3)]
        "galaxies": [g[:1] + sc(g[1:4], M) + [g[4] * M] + g[5:] for g in m["galaxies"]],
        "filaments": {**m["filaments"], "lo": sc(m["filaments"]["lo"], M), "hi": sc(m["filaments"]["hi"], M)},
        "iso": {"meshes": [{**x, "lo": sc(x["lo"], M), "hi": sc(x["hi"], M)} for x in m["iso"]["meshes"]]},
        "sg": m["sg"],
        "cmb": {**m["cmb"], "r": m["cmb_r"] * M},
        "ztab": {**m["ztab"], "d": sc(m["ztab"]["d"], M)},   # redshift, comoving distance (pc), lookback time (Gyr)
        "bao": bao,                                          # s and peak in Mpc (for the plot), peak_pc in pc
    }
    cvlib.write_manifest(st, {
        "id": "cosmic-web",
        "record": {
            "stride": 8,
            "position": {"type": "int16", "offset": 0, "normalized": True},
            "color": {"offset": 6, "quantity": "rest-frame g-r", "min": 0.1, "max": 1.1},
            "mag": {"offset": 7, "quantity": "M_r (approximate)", "at0": -25.0, "at1": 0.5},
        },
        "layers": layers,
        "extras": extras,
    })
    return cvlib.publish(st, OUT, "cosmic-web")


if __name__ == "__main__":
    print("gaia-dr4-galaxy", galaxy())
    print("cosmic-web", cosmic())
