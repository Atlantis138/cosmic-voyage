"""Check the published datasets against each other (the data audit of 2026-12-07, made repeatable; D66).

usage: python pipeline/audit.py <data root> [<id>=<version> ...]

<data root> holds <id>/<version>/ folders (a checkout of the data branch, or a build's output root). Versions default to
the ones the site uses (src/content/datasets/<id>.md); give <id>=<version> to check a new build before switching.
Prints a report and exits with 1 if a check fails:

  frame        cvlib's matrices agree with astropy; every manifest's Sun is cvlib.SUN_PC
  precision    seen from the Sun, the int16 step of every part of single objects stays below 0.02 deg
  duplicates   no star twice: no two single stars (roles bright / census / single) of different parts' roles or
               datasets at the same place with the same brightness (within a role the build keeps source_ids unique;
               resolved binaries of one role are real pairs)
  labels       sky.json's stars, figure vertices and nearby stars sit on a point of the star datasets; the Pleiades of
               gaia-dr4-galaxy on their open-clusters point; dwarf galaxies at the same place in gaia-dr4-galaxy and
               cosmic-web
  symmetry     the census within 25, 50 and 100 pc has as many stars toward the Galactic centre as toward the
               anticentre (spurious parallaxes crowd toward the centre; a deficit there means real stars were lost).
               The Hyades, a real cluster in the anticentre cone, and the same volume mirrored through the Sun are left
               out
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cvlib  # noqa: E402

REPO = Path(__file__).resolve().parents[1]
SUN = np.array(cvlib.SUN_PC)
fails: list[str] = []
POINT_SETS = ["gaia-dr4-galaxy", "solar-neighbourhood", "open-clusters", "pulsars", "black-holes", "cosmic-web"]


def check(ok: bool, what: str):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        fails.append(what)


def registry_versions() -> dict[str, str]:
    out = {}
    for p in (REPO / "src/content/datasets").glob("*.md"):
        m = re.search(r"data:\s*\{\s*version:\s*([0-9a-f-]+)", p.read_text())
        if m:
            out[p.stem] = m.group(1)
    return out


def main():
    root = Path(sys.argv[1])
    ver = registry_versions()
    for a in sys.argv[2:]:
        k, v = a.split("=", 1)
        ver[k] = v
    man, folder = {}, {}
    for ds in POINT_SETS:
        f = root / ds / ver.get(ds, "?")
        if (f / "manifest.json").exists():
            man[ds] = json.loads((f / "manifest.json").read_text())
            folder[ds] = f
        else:
            print(f"(missing {ds} {ver.get(ds)})")

    print("frame")
    d_mat, d_pos = cvlib.check_frame()
    check(d_mat < 1e-9 and d_pos < 1e-6, f"cvlib matrices vs astropy: {d_mat:.1e}, positions {d_pos:.1e} pc")
    for ds, m in man.items():
        s = (m.get("extras") or {}).get("sun")
        if s is not None:
            check(np.abs(np.array(s) - SUN).max() < 1e-6, f"{ds}: extras.sun = {s}")

    print("precision (direction error bound seen from the Sun, single objects)")
    singles = {}   # ds -> (positions, mags, part tags) of single-object parts
    for ds, m in man.items():
        worst = (0.0, "")
        for lid, L in m["layers"].items():
            for i, p in enumerate(L["parts"]):
                lo, hi = np.array(p["lo"]), np.array(p["hi"])
                step = np.linalg.norm((hi - lo) / 65534) / 2
                rmin = max(float(np.linalg.norm(np.clip(SUN, lo, hi) - SUN)), 1e-3)
                single = p.get("weight", 1) <= 1.5 and p.get("alt") != "raw"
                if single:
                    ang = float(np.degrees(step / rmin))
                    # the nearest box can hold the Sun: then bound by the nearest decoded point
                    if rmin < 1e-2:
                        pos, _ = cvlib.decode(folder[ds], p)
                        ang = float(np.degrees(step / np.linalg.norm(pos - SUN, axis=1).min()))
                    if ang > worst[0]:
                        worst = (ang, f"{lid}[{i}]")
        limit = 0.02 if ds != "cosmic-web" else 1.0   # cosmic-web keeps the rounding of its untilted release
        check(worst[0] < limit, f"{ds}: worst {worst[0]:.4f} deg ({worst[1]})")

    print("duplicates")
    for ds in ("gaia-dr4-galaxy", "solar-neighbourhood"):
        if ds not in man:
            continue
        P, A, T = [], [], []
        for lid, L in man[ds]["layers"].items():
            for i, p in enumerate(L["parts"]):
                if p.get("role") in ("bright", "census", "single"):
                    pos, att = cvlib.decode(folder[ds], p)
                    P.append(pos)
                    A.append(att[:, 1])
                    T += [f"{lid}:{p['role']}"] * len(pos)
        if P:
            singles[ds] = (np.vstack(P), np.concatenate(A), np.array(T))
    if singles:
        P = np.vstack([v[0] for v in singles.values()])
        T = np.concatenate([np.char.add(f"{ds} ", v[2]) for ds, v in singles.items()])
        mag = np.concatenate([v[1] for v in singles.values()]).astype(float)
        rel = P - SUN
        r = np.linalg.norm(rel, axis=1)
        near = r < 300
        tree = cKDTree(rel[near])
        idx = np.flatnonzero(near)
        # one star twice: within 2 mpc (400 AU), the same brightness (3 codes = 0.3 mag), different roles or datasets
        pairs = tree.query_pairs(0.002)
        role = np.array([t.split(":")[-1] + " " + t.split(" ")[0] for t in T])
        dup = [(idx[a], idx[b]) for a, b in pairs
               if abs(mag[idx[a]] - mag[idx[b]]) <= 3 and role[idx[a]] != role[idx[b]]]
        for a, b in dup[:5]:
            print(f"        {T[a]} / {T[b]} at {r[a]:.2f} pc, mag codes {mag[a]:.0f} {mag[b]:.0f}")
        check(len(dup) == 0, f"stars of different roles or datasets within 300 pc, closer than 0.002 pc, same brightness: {len(dup)}")

    print("labels")
    if "solar-neighbourhood" in man and "sky" in man["solar-neighbourhood"].get("extras", {}):
        sky = json.loads((folder["solar-neighbourhood"] / "sky.json").read_text())
        allp = np.vstack([v[0] for v in singles.values()]) - SUN if singles else np.zeros((1, 3))
        tree = cKDTree(allp)
        for what, pts in (("named stars", [s[1:4] for s in sky.get("stars", [])]),
                          ("nearby stars", [s[1:4] for s in sky.get("near", [])])):
            if pts:
                d, _ = tree.query(np.array(pts, float))
                check(d.max() < 1e-3, f"sky.json {what} on their points: {len(pts)}, worst {d.max():.2e} pc")
        verts = np.array([seg[k:k + 3] for c in sky.get("constellations", []) for seg in c["lines"] for k in (0, 3)], float)
        if len(verts):
            d, _ = tree.query(verts)
            off = int((d > 1e-3).sum())
            print(f"        figure vertices without a point (faint or off-catalogue stars, Hipparcos position): {off} of {len(verts)}")
            check(off < 0.03 * len(verts), "constellation vertices on points (97 % or more)")
    g = man.get("gaia-dr4-galaxy", {}).get("extras", {})
    if "open-clusters" in man and g.get("places", {}).get("pleiades"):
        oc = np.vstack([cvlib.decode(folder["open-clusters"], p)[0] for L in man["open-clusters"]["layers"].values() for p in L["parts"]])
        pl = np.array(g["places"]["pleiades"])
        d = np.linalg.norm(oc - pl, axis=1).min()
        ang = np.degrees(d / np.linalg.norm(pl - SUN))
        check(ang < 0.02, f"Pleiades label on its open-clusters point: {ang:.4f} deg")
    if g.get("dwarfs") and "cosmic-web" in man and "lg" in man["cosmic-web"]["layers"]:
        lg = np.vstack([cvlib.decode(folder["cosmic-web"], p)[0] for p in man["cosmic-web"]["layers"]["lg"]["parts"]])
        worst = 0.0
        for n, x, y, z, _k in g["dwarfs"]:
            pg = np.array([x, y, z])
            j = int(np.argmin(np.linalg.norm(lg - pg, axis=1)))
            dr = abs(np.linalg.norm(lg[j] - SUN) / np.linalg.norm(pg - SUN) - 1)
            ang = np.degrees(np.arccos(np.clip(np.dot(lg[j] - SUN, pg - SUN) / np.linalg.norm(lg[j] - SUN) / np.linalg.norm(pg - SUN), -1, 1)))
            worst = max(worst, dr)
            print(f"        {n:11s} cosmic-web lg point: {ang:.3f} deg away, distance differs by {dr * 100:.1f} %")
        check(worst < 0.05, "dwarf galaxies: gaia-dr4-galaxy and cosmic-web agree on the distance (within 5 %)")
    cw = man.get("cosmic-web", {}).get("extras", {})
    for key, name in (("lmc", "大麦哲伦云"), ("smc", "小麦哲伦云")):
        lab = [lb for lb in cw.get("labels", []) if lb[0] == name]
        if lab and g.get("places", {}).get(key):
            pg, pc_ = np.array(g["places"][key]), np.array(lab[0][1:4])
            dr = abs(np.linalg.norm(pc_ - SUN) / np.linalg.norm(pg - SUN) - 1)
            check(dr < 0.02, f"{name}: gaia-dr4-galaxy and cosmic-web distances within 2 % ({dr * 100:.1f} %)")

    print("symmetry (census: stars toward the Galactic centre / anticentre, 30 deg cones)")
    if "solar-neighbourhood" in singles:
        P = singles["solar-neighbourhood"][0] - SUN
        gdir = np.array(cvlib.galactic_vec_to_frame([[1.0, 0, 0]]))[0]
        r = np.linalg.norm(P, axis=1)
        cosang = P @ gdir / np.maximum(r, 1e-9)
        hy = np.array(cvlib.galactic_vec_to_frame([[np.cos(np.radians(-22.3)) * np.cos(np.radians(180.06)),
                                                    np.cos(np.radians(-22.3)) * np.sin(np.radians(180.06)),
                                                    np.sin(np.radians(-22.3))]]))[0] * 47.5
        out = (np.linalg.norm(P - hy, axis=1) > 10) & (np.linalg.norm(P + hy, axis=1) > 10)
        for R in (25, 50, 100):
            s = (r < R) & out
            n_gc = int((s & (cosang > np.cos(np.radians(30)))).sum())
            n_ac = int((s & (cosang < -np.cos(np.radians(30)))).sum())
            ratio = n_gc / max(n_ac, 1)
            sig = ratio * np.sqrt(1 / max(n_gc, 1) + 1 / max(n_ac, 1))
            check(abs(ratio - 1) < max(0.15, 3 * sig), f"within {R} pc: {n_gc} / {n_ac} = {ratio:.2f} (±{sig:.2f})")

    print()
    print("FAILED: " + "; ".join(fails) if fails else "all checks passed")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
