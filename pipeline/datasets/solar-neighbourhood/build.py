"""Build the solar-neighbourhood dataset: every Gaia DR4 star within 100 pc (G >= 7; brighter stars are in the naked-eye
layer of gaia-dr4-galaxy), in the points@2 format with the encodings of gaia-dr4-galaxy.

usage: python build.py <gaia100.csv> <out root> [<hip.csv> <constellations.json> <real_stars.json>] [--sky <sky.json>]

The optional files add sky.json: constellation lines between the true 3D positions of their stars (Hipparcos new
reduction parallaxes, van Leeuwen 2007; figures from d3-celestial, BSD licence, as used by the old Solar-System-Explorer)
and the names of the bright stars.  Positions in sky.json are relative to the Sun (pc, the axes of the common frame).

Cleaning (close to the Gaia Catalogue of Nearby Stars, Gaia Collaboration 2021): RUWE < 1.4, and either a BP-RP colour
or a parallax better than 5 %; the many faint sources without colours that remain otherwise are mostly spurious
parallaxes in crowded fields.  Stars without BP-RP get the colour of the main sequence at their absolute magnitude.
Distances are 1 / corrected parallax. The zero-point correction matches the ordinary galaxy layers.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import cvlib  # noqa: E402

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("input", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("sky_inputs", nargs="*", type=Path)
parser.add_argument("--sky", type=Path, help="reuse the sky.json from an existing release")
args = parser.parse_args()
if len(args.sky_inputs) not in (0, 3) or (args.sky_inputs and args.sky):
    parser.error("provide the three sky input files or --sky")
d = pd.read_csv(args.input).sort_values("source_id", ignore_index=True)
if d.source_id.duplicated().any():
    raise ValueError("The Gaia input contains duplicate source IDs")
# The DR4 correction is subtracted. Use the same fallback as the galaxy build when it is absent.
bias = d.tentative_parallax_bias.fillna(-0.05)
parallax = d.parallax - bias
poe = parallax / d.parallax_error
keep = (
    (parallax > 10) & (poe > 10) & (d.parallax_error > 0) & (d.phot_g_mean_mag >= 7)
    & (d.ruwe < 1.4) & (d.bp_rp.notna() | (poe > 20))
)
d = d.loc[keep].reset_index(drop=True)
parallax = parallax.loc[keep].to_numpy()
M = (d.phot_g_mean_mag + 5 * np.log10(parallax) - 10).to_numpy()
# main sequence: absolute G -> BP-RP (approximate, for stars without a measured colour)
MS_M = [-1, 0.6, 2, 3.5, 4.7, 6, 8, 10, 12, 14, 16, 20]
MS_C = [0.0, 0.1, 0.35, 0.6, 0.82, 1.1, 1.75, 2.5, 3.0, 3.6, 4.2, 4.5]
c = d.bp_rp.to_numpy().copy()
miss = np.isnan(c)
c[miss] = np.interp(M[miss], MS_M, MS_C)
pos = cvlib.heliocentric_to_frame(d.ra.to_numpy(), d.dec.to_numpy(), 1000.0 / parallax)

# same encodings as gaia-dr4-galaxy: colour BP-RP -0.6 .. 4.5, magnitude M_G 16 .. -10 (code 0 .. 1)
col = np.clip(np.round((c + 0.6) / 5.1 * 255), 0, 255).astype(np.uint8)
mag = np.clip(np.round((16 - M) / 26 * 255), 0, 255).astype(np.uint8)
q, lo, hi = cvlib.quantize(pos)
st = cvlib.staging_dir(args.output, "solar-neighbourhood")
files = cvlib.write_records(st, "nb", q, np.stack([col, mag], 1))
L = 10 ** (-0.4 * (M - 4.67))
extras = {"sun": cvlib.SUN_PC, "radius_pc": 100}
if args.sky_inputs:
    hip_csv, constellations_json, real_stars_json = args.sky_inputs
    hip = pd.read_csv(hip_csv).set_index("hip")
    sun = np.array(cvlib.SUN_PC)

    def rel(h):
        r = hip.loc[h]
        plx = float(r.plx)
        # stars with poor parallaxes are put at 1 kpc (they are far anyway; the figure still looks right from the Sun)
        dist = 1000.0 / plx if plx > 1 and r.e_plx < 0.5 * plx else 1000.0
        return (cvlib.heliocentric_to_frame([r.ra], [r.dec], [dist])[0] - sun).round(3).tolist()

    cons = []
    for k in json.loads(constellations_json.read_text()):
        segs, ds = [], []
        for a, b in k["lines"]:
            ha, hb = int(a[4:]), int(b[4:])
            if ha in hip.index and hb in hip.index:
                pa, pb = rel(ha), rel(hb)
                segs.append(pa + pb)
                ds += [float(np.linalg.norm(pa)), float(np.linalg.norm(pb))]
        if not segs:
            continue
        lab = k.get("labelPositions") or [[0, 0]]
        lp = (cvlib.heliocentric_to_frame([lab[0][0]], [lab[0][1]], [float(np.median(ds))])[0] - sun).round(2).tolist()
        cons.append({"id": k["id"], "name": k["name"].split(" (")[0], "lines": segs, "label": lp})
    named = []
    for r in json.loads(real_stars_json.read_text()):
        if r["id"].startswith("hip_") and int(r["id"][4:]) in hip.index:
            named.append([r["name"], *rel(int(r["id"][4:])), r["mag"]])
    sky = {"frame": "heliocentric, axes of the common frame", "unit": "pc", "constellations": cons, "stars": named}
    (st / "sky.json").write_text(json.dumps(sky, ensure_ascii=False, separators=(",", ":")))
    extras["sky"] = "sky.json"
elif args.sky:
    (st / "sky.json").write_bytes(args.sky.read_bytes())
    extras["sky"] = "sky.json"
cvlib.write_manifest(st, {
    "id": "solar-neighbourhood",
    "record": {"stride": 8, "color": {"name": "bp_rp", "min": -0.6, "max": 4.5}, "mag": {"name": "M_G", "at0": 16, "at1": -10}},
    "layers": {"nb": {"parts": [{
        "weight": 1.0, "count": int(len(d)), "lo": lo, "hi": hi, "files": files, "method": "parallax", "kind": "measured",
        "lmean": float(L.mean()),
    }], "meta": {"n_no_colour": int(miss.sum()), "g_min": 7, "parallax_min_mas": 10, "parallax_over_error_min": 10, "parallax_bias": "DR4 tentative_parallax_bias, fallback -0.05 mas"}}},
    "extras": extras,
    "source": "Gaia DR4 (gaiadr4.gaia_source), ESA/Gaia/DPAC",
})
print(len(d), "stars;", int(miss.sum()), "without colour; version", cvlib.publish(st, args.output, "solar-neighbourhood"))
