"""Shared helpers of the Cosmic Voyage data pipeline.

Every dataset is published as an immutable folder  <out>/<dataset-id>/<version>/  holding a manifest.json and its data
files.  <version> is the build date plus a short hash of the folder's content, so a new build never overwrites files that
browsers may have cached (docs/ARCHITECTURE.md §5, docs/DATA-FORMAT.md).

Frame of every position: astropy Galactocentric (R0 = 8.122 kpc, z_sun = 20.8 pc) with the three.js axes (X, Z, -Y),
so +y points to the north Galactic pole.  Unit: parsec.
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
SUN_PC = [-8122.0, 20.8, 0.0]          # the Sun in the common frame (astropy Galactocentric defaults)
CHUNK, FIRST = 50_000, 10_000           # records per chunk (the first chunk is small so every layer shows up quickly)

# rotation ICRS (equatorial, unit vector) -> Galactic (unit vector), the IAU 1958 / Hipparcos matrix
R_EQ2GAL = np.array([
    [-0.0548755604162154, -0.8734370902348850, -0.4838350155487132],
    [0.4941094278755837, -0.4448296299600112, 0.7469822444972189],
    [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669],
])


def scale(v, k):
    """Multiply a number or a (nested) list of numbers by k."""
    if v is None:
        return None
    if isinstance(v, (list, tuple)):
        return [scale(x, k) for x in v]
    return float(v) * k


def heliocentric_to_frame(ra_deg, dec_deg, dist_pc):
    """ICRS direction + distance (pc) -> position in the common frame (pc), as an (n, 3) array.

    Heliocentric Galactic Cartesian (x to l = 0, y to l = 90, z to b = 90) is turned into the three.js axes
    (x, z, -y) and shifted by the Sun's position.  The 0.15 deg tilt of the Galactocentric plane (z_sun) is
    below the resolution of everything we draw near the Sun and is ignored here.
    """
    ra, dec = np.radians(ra_deg), np.radians(dec_deg)
    e = np.stack([np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)])
    g = R_EQ2GAL @ e
    d = np.asarray(dist_pc, dtype=float)
    out = np.stack([g[0] * d, g[2] * d, -g[1] * d], axis=1)
    return out + np.array(SUN_PC)


def galactic_to_frame(l_deg, b_deg, dist_pc):
    """Galactic longitude / latitude + distance (pc) -> position in the common frame (pc), as an (n, 3) array."""
    l, b = np.radians(l_deg), np.radians(b_deg)
    d = np.asarray(dist_pc, dtype=float)
    x, y, z = np.cos(b) * np.cos(l) * d, np.cos(b) * np.sin(l) * d, np.sin(b) * d
    return np.stack([x, z, -y], axis=1) + np.array(SUN_PC)


def quantize(pos, lo=None, hi=None):
    """Positions (n, 3) -> int16 codes inside the bounding box [lo, hi] (code -32767 .. 32767)."""
    pos = np.asarray(pos, dtype=float)
    lo = pos.min(0) if lo is None else np.asarray(lo, float)
    hi = pos.max(0) if hi is None else np.asarray(hi, float)
    span = np.where(hi > lo, hi - lo, 1.0)
    q = np.round(((pos - lo) / span * 2.0 - 1.0) * 32767).astype(np.int16)
    return q, lo.tolist(), hi.tolist()


def write_records(folder: Path, prefix: str, q16, attr_u8, rng=None):
    """Write shuffled 8-byte records (int16 x3 + two uint8) in chunks; returns the file list [[name, count], ...]."""
    n = len(q16)
    order = (rng or np.random.default_rng(20261204)).permutation(n)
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
