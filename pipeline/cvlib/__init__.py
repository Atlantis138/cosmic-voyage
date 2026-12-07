"""Shared helpers of the Cosmic Voyage data pipeline.

Every dataset is published as an immutable folder  <out>/<dataset-id>/<version>/  holding a manifest.json and its data
files.  <version> is the build date plus a short hash of the folder's content, so a new build never overwrites files that
browsers may have cached (docs/ARCHITECTURE.md §5, docs/DATA-FORMAT.md).

Frame of every position: astropy Galactocentric (defaults: Sgr A* at the origin, the Sun 8.122 kpc from it and
z_sun = 20.8 pc above the plane) with the three.js axes (X, Z, -Y), so +y points to the Galactocentric north pole (0.147 deg
from the north Galactic pole).  Unit: parsec.  The browser uses the same two matrices (src/engine/core/frames.ts, D65).
"""
from __future__ import annotations

import datetime as _dt
import hashlib
import json
import os
import shutil
from pathlib import Path

import numpy as np

SCHEMA = "cosmic-voyage/points@2"
FRAME = "galactocentric"
UNIT = "pc"
KPC = 1_000.0
MPC = 1_000_000.0
AU_PC = 1.0 / 206_264.80624709636
SUN_PC = [-8121.973366122299, 20.8, 0.0]   # the Sun in the common frame (astropy Galactocentric defaults)
CHUNK, FIRST = 50_000, 10_000           # records per chunk (the first chunk is small so every layer shows up quickly)

# rotation ICRS (equatorial, unit vector) -> Galactic (unit vector), the IAU 1958 / Hipparcos matrix
R_EQ2GAL = np.array([
    [-0.0548755604162154, -0.8734370902348850, -0.4838350155487132],
    [0.4941094278755837, -0.4448296299600112, 0.7469822444972189],
    [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669],
])
# rotation heliocentric Galactic -> Galactocentric axes (the z_sun tilt and the direction of Sgr A*), from astropy 8:
# Galactic unit vectors transformed to Galactocentric() minus the Sun's position (check_frame() recomputes it)
R_GAL2GC = np.array([
    [0.9999967244375834, 9.339629006826232e-07, 0.0025595142571450194],
    [-9.302064200995175e-07, 0.9999999999984889, -1.4688441505796285e-06],
    [-0.002559514258513011, 1.4664584632171202e-06, 0.9999967244369408],
])
# Galactic -> three.js axes of the common frame (rows: x, y = Galactocentric z, z = -Galactocentric y)
_THREE = np.array([[1.0, 0, 0], [0, 0, 1.0], [0, -1.0, 0]])
R_GAL2FRAME = _THREE @ R_GAL2GC
R_EQ2FRAME = R_GAL2FRAME @ R_EQ2GAL


def scale(v, k):
    """Multiply a number or a (nested) list of numbers by k."""
    if v is None:
        return None
    if isinstance(v, (list, tuple)):
        return [scale(x, k) for x in v]
    return float(v) * k


def galactic_vec_to_frame(g):
    """Heliocentric Galactic Cartesian vectors (n, 3) (x to l = 0, y to l = 90, z to b = 90) -> common-frame axes, relative
    to the Sun (same unit)."""
    return np.asarray(g, dtype=float) @ R_GAL2FRAME.T


def heliocentric_to_frame(ra_deg, dec_deg, dist_pc):
    """ICRS direction + distance (pc) -> position in the common frame (pc), as an (n, 3) array."""
    return helio_offset_eq(ra_deg, dec_deg, dist_pc) + np.array(SUN_PC)


def helio_offset_eq(ra_deg, dec_deg, dist_pc):
    """ICRS direction + distance -> offset from the Sun in the common-frame axes (same unit as dist), (n, 3)."""
    ra, dec = np.radians(ra_deg), np.radians(dec_deg)
    e = np.stack([np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)], axis=1)
    return e @ R_EQ2FRAME.T * np.asarray(dist_pc, dtype=float).reshape(-1, 1)


def helio_offset_gal(l_deg, b_deg, dist_pc):
    """Galactic longitude / latitude + distance -> offset from the Sun in the common-frame axes (same unit), (n, 3)."""
    l, b = np.radians(l_deg), np.radians(b_deg)
    g = np.stack([np.cos(b) * np.cos(l), np.cos(b) * np.sin(l), np.sin(b)], axis=1)
    return galactic_vec_to_frame(g) * np.asarray(dist_pc, dtype=float).reshape(-1, 1)


def galactic_to_frame(l_deg, b_deg, dist_pc):
    """Galactic longitude / latitude + distance (pc) -> position in the common frame (pc), as an (n, 3) array."""
    return helio_offset_gal(l_deg, b_deg, dist_pc) + np.array(SUN_PC)


def check_frame():
    """Recompute R_GAL2GC and the Sun's position with astropy and compare (needs astropy; used by the audit)."""
    import astropy.units as u
    from astropy.coordinates import CartesianRepresentation, Galactic, Galactocentric

    e = np.vstack([np.zeros(3), np.eye(3)])
    c = Galactic(CartesianRepresentation(*(e.T * u.pc))).transform_to(Galactocentric()).cartesian
    p = np.stack([c.x.to_value(u.pc), c.y.to_value(u.pc), c.z.to_value(u.pc)], 1)
    r = (p[1:] - p[0]).T
    sun = _THREE @ p[0]
    return float(np.abs(r - R_GAL2GC).max()), float(np.abs(sun - SUN_PC).max())


def quantize(pos, lo=None, hi=None):
    """Positions (n, 3) -> int16 codes inside the bounding box [lo, hi] (code -32767 .. 32767)."""
    pos = np.asarray(pos, dtype=float)
    lo = pos.min(0) if lo is None else np.asarray(lo, float)
    hi = pos.max(0) if hi is None else np.asarray(hi, float)
    span = np.where(hi > lo, hi - lo, 1.0)
    q = np.round(((pos - lo) / span * 2.0 - 1.0) * 32767).astype(np.int16)
    return q, lo.tolist(), hi.tolist()


def write_records(folder: Path, prefix: str, q16, attr_u8, rng=None, shuffle=True):
    """Write 8-byte records (int16 x3 + two uint8) in chunks, shuffled unless the input already is; returns the file list
    [[name, count], ...]."""
    n = len(q16)
    order = (rng or np.random.default_rng(20261204)).permutation(n) if shuffle else np.arange(n)
    rec = np.zeros(n, dtype=[("p", "<i2", 3), ("a", "u1", 2)])
    rec["p"] = q16[order]
    rec["a"] = attr_u8[order]
    files, i, k = [], 0, 0
    while i < n:
        m = FIRST if k == 0 else CHUNK
        name = f"{prefix}_{k:02d}.bin"
        rec[i:i + m].tofile(folder / name)
        files.append([name, int(min(m, n - i))])
        i += m
        k += 1
    return files


# Distance shells (pc from the Sun) for shell_parts: each shell gets its own bounding box, so the int16 step stays a
# small fraction of the distance (direction error <= ~0.015 deg seen from the Sun, D66).
SHELLS = (0.0, 5.0, 30.0, 200.0, 2000.0, np.inf)


def shell_parts(folder: Path, prefix: str, pos, attr_u8, fields: dict, shells=SHELLS, rng=None, shuffle=True):
    """Split common-frame positions (n, 3) by distance from the Sun into shells, quantize each in its own box and write
    its records. Returns (parts, decoded): the part dicts (count, lo, hi, files, **fields), nearest shell first, empty
    shells left out; and the positions as the site will decode them, in input order, for labels that must sit exactly
    on their points."""
    pos = np.asarray(pos, dtype=float)
    attr_u8 = np.asarray(attr_u8)
    r = np.linalg.norm(pos - np.array(SUN_PC), axis=1)
    decoded = np.empty_like(pos)
    parts = []
    for k in range(len(shells) - 1):
        sel = (r >= shells[k]) & (r < shells[k + 1])
        if not sel.any():
            continue
        q, lo, hi = quantize(pos[sel])
        decoded[sel] = dequantize(q, lo, hi)
        name = prefix if k == 0 and sel.all() else f"{prefix}_s{k}"
        files = write_records(folder, name, q, attr_u8[sel], rng, shuffle)
        top = None if np.isinf(shells[k + 1]) else float(shells[k + 1])
        parts.append({**fields, "count": int(sel.sum()), "lo": lo, "hi": hi, "files": files,
                      "shell": [float(shells[k]), top]})
    return parts, decoded


def dequantize(q16, lo, hi):
    """int16 codes -> positions, exactly as the site decodes them (docs/DATA-FORMAT.md)."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    return lo + (np.asarray(q16, float) / 32767 * 0.5 + 0.5) * (hi - lo)


def decode(folder: Path, part: dict):
    """Positions (n, 3) and attributes (n, 2) of a part as the site decodes them (for checks and label tables)."""
    out_p, out_a = [], []
    for f, _n in part["files"]:
        rec = np.fromfile(Path(folder) / f, dtype=[("p", "<i2", 3), ("a", "u1", 2)])
        out_p.append(dequantize(rec["p"], part["lo"], part["hi"]))
        out_a.append(rec["a"])
    return np.vstack(out_p), np.vstack(out_a)


def publish(staging: Path, out_root: Path, dataset_id: str) -> str:
    """Move a finished staging folder to <out_root>/<id>/<date>-<hash>/ and return the version string."""
    h = hashlib.sha256()
    for p in sorted(staging.rglob("*")):
        if p.is_file():
            h.update(p.relative_to(staging).as_posix().encode())
            h.update(p.read_bytes())
    version = f"{_dt.date.today().isoformat()}-{h.hexdigest()[:8]}"
    dest = out_root / dataset_id / version
    if dest.exists():
        shutil.rmtree(staging)
        return version
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(staging), dest)
    return version


def write_manifest(folder: Path, manifest: dict):
    manifest = {"schema": SCHEMA, "frame": FRAME, "unit": UNIT, **manifest}
    (folder / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")))


def staging_dir(out_root: Path, dataset_id: str) -> Path:
    d = out_root / f".staging-{dataset_id}-{os.getpid()}"
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True)
    return d
