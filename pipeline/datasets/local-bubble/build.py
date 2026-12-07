"""Build the `local-bubble` dataset: the dust-traced surface of the Local Bubble (O'Neill et al. 2024).

usage: python datasets/local-bubble/build.py <ONeill2024_LocalBubble_ShellProperties_A0.5.fits> <out dir>

The source table gives, for every HEALPix pixel (nside 256, RING, Galactic), the distance at which the shell's
differential extinction peaks (d) and the extinction through the shell (Ag), from the 3D dust map of Edenhofer et al.
(2024).  Both are smoothed to ~4 deg (the pixel-to-pixel scatter is noise at the scale we draw) and sampled on a
2 deg longitude/latitude grid, closed by one vertex at each Galactic pole.  The vertices are written as positions
relative to the Sun in the axes of the common frame (cvlib.galactic_vec_to_frame, D65); the grid itself stays in
heliocentric Galactic (l, b) (docs/DATA-FORMAT.md, `cosmic-voyage/shell@1`).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import healpy as hp
import numpy as np
from astropy.io import fits

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from cvlib import galactic_vec_to_frame, publish, staging_dir  # noqa: E402

DATASET = "local-bubble"
STEP = 2.0                  # grid step (deg)
FWHM = 4.0                  # smoothing (deg)
Q = 0.025                   # position quantum (pc): int16 covers +-819 pc
AG_LO, AG_HI = -3.0, 0.0    # wall code 0..255 linear in log10(Ag / mag) over this range


def fill_nan(m: np.ndarray, nside: int) -> np.ndarray:
    """Replace the few undefined pixels by the mean of their defined neighbours (repeat until none is left)."""
    m = m.copy()
    for _ in range(20):
        bad = np.where(~np.isfinite(m))[0]
        if not len(bad):
            return m
        nb = hp.get_all_neighbours(nside, bad)
        vals = np.where(nb >= 0, m[np.clip(nb, 0, None)], np.nan)
        m[bad] = np.nanmean(vals, axis=0)
    raise ValueError("undefined pixels left")


def main(src: str, out: str):
    t = fits.open(src)[1].data
    nside = hp.npix2nside(len(t))
    l0, b0 = hp.pix2ang(nside, np.arange(len(t)), lonlat=True)
    if np.abs(((l0 - t["l"] + 180) % 360) - 180).max() > 1e-3 or np.abs(b0 - t["b"]).max() > 1e-3:
        raise ValueError("the table is not in HEALPix RING order")
    d = fill_nan(np.asarray(t["d"], float), nside)
    lag = fill_nan(np.log10(np.asarray(t["Ag"], float)), nside)
    thick = fill_nan(np.asarray(t["thick"], float), nside)
    sm = lambda m: hp.smoothing(m, fwhm=np.radians(FWHM), use_pixel_weights=False, iter=1)  # noqa: E731
    d_s, lag_s, thick_s = sm(d), sm(lag), sm(thick)

    nl = int(round(360 / STEP))
    lat = np.arange(-90 + STEP, 90 - STEP / 2, STEP)            # rows from south to north, poles excluded
    L, B = np.meshgrid(np.arange(nl) * STEP, lat)
    lon = np.concatenate([[0.0], L.ravel(), [0.0]])
    la = np.concatenate([[-90.0], B.ravel(), [90.0]])
    sample = lambda m: hp.get_interp_val(m, lon, la, lonlat=True)  # noqa: E731
    r, w, th = sample(d_s), sample(lag_s), sample(thick_s)

    lr, br = np.radians(lon), np.radians(la)
    pos = galactic_vec_to_frame(np.stack([r * np.cos(br) * np.cos(lr), r * np.cos(br) * np.sin(lr), r * np.sin(br)], axis=1))
    rec = np.zeros(len(r), dtype=[("p", "<i2", 3), ("w", "u1"), ("t", "u1")])
    rec["p"] = np.round(pos / Q)
    rec["w"] = np.round(np.clip((w - AG_LO) / (AG_HI - AG_LO), 0, 1) * 255)
    rec["t"] = np.round(np.clip(th, 0, 255))

    root = Path(out)
    stage = staging_dir(root, DATASET)
    rec.tofile(stage / "shell.bin")
    manifest = {
        "schema": "cosmic-voyage/shell@1",
        "frame": "sun-relative",
        "unit": "pc",
        "id": DATASET,
        "kind": "derived",
        "grid": {"lon": nl, "lat": len(lat), "step": STEP, "poles": True},
        "record": {
            "stride": 8,
            "quantum": Q,
            "wall": {"name": "log10_Ag", "min": AG_LO, "max": AG_HI},
            "thick": {"name": "thickness_pc"},
        },
        "file": "shell.bin",
        "count": int(len(r)),
        "meta": {
            "source": "O'Neill et al. (2024), ApJ 973, 136; doi:10.7910/DVN/INB1RB, A'_0.5 shell table",
            "surface": "peak differential extinction distance d",
            "smoothing_fwhm_deg": FWHM,
            "r_pc": {"min": float(r.min()), "median": float(np.median(r)), "max": float(r.max())},
            "raw_d_pc": {"median": float(np.median(d)), "max": float(d.max())},
        },
    }
    (stage / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")))
    version = publish(stage, root, DATASET)
    print(version)
    print(json.dumps(manifest["meta"], indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:3])
