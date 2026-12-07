"""Build the star datasets: gaia-dr4-galaxy (the Milky Way's stars) and solar-neighbourhood (the 100 pc census and the
sky: constellation figures, bright and nearby stars), in one pass so that every star is written exactly once (D66).

usage: python build.py <work dir> <out root> [--sky-lines constellations.lines.json --sky-labels constellations.json]

<work dir> holds the downloads of fetch.py (bright/ census/ hot/ disk/ rr/ cep/ mc/), the globular-cluster members of
legacy/gc_members.py and gc_counts.py (gc/), ext/gc_orbits.txt and ext/mwgc.dat (see legacy/README.md), and
ext/hr23.tsv (the open-clusters download, for the Pleiades).  The constellation figures are d3-celestial's
(data/constellations.lines.json and constellations.json, BSD licence): their vertices are matched to Hipparcos stars.

One star, one record.  A star goes to the first class that claims it:
  1. RR Lyrae and Cepheids (layers rr, cep; period-Wesenheit distances);
  2. members of globular clusters (gc) and of the Magellanic Clouds (mc);
  3. its type on the HR diagram (ob, ms, md, gi, wd), in one of four roles (the part's "role"):
     bright  every star brighter than G = 7 (Gaia DR4 with Hipparcos; observed colour and brightness: the real sky);
     census  every star within 100 pc (solar-neighbourhood; quality cuts after the Gaia Catalogue of Nearby Stars);
     single  every other star hotter than 15 000 K with parallax S/N > 10 (complete, intrinsic colour and brightness);
     sample  random samples of the rest (each point stands for `weight` stars; the site cuts them out inside 100 pc).
The census and the bright stars are matched by Gaia source_id (and Hipparcos number); the samples leave out every
star that is in an earlier class.  Spurious parallaxes (crowded fields toward the Galactic centre) are removed with
gaia_source.unreliable_astrometry and checked by the symmetry test of pipeline/audit.py.

Positions: the common frame (cvlib, D65), split into distance shells (cvlib.shell_parts, D66) so that seen from the
Sun every star is within ~0.015 deg of its catalogue direction.  Labels (sky.json) take the decoded positions of the
points themselves, so names and constellation lines sit exactly on their stars.
"""
from __future__ import annotations

import argparse
import glob
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import cvlib  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("work", type=Path)
ap.add_argument("out", type=Path)
ap.add_argument("--sky-lines", type=Path)
ap.add_argument("--sky-labels", type=Path)
args = ap.parse_args()
W, OUT = args.work, args.out
rng = np.random.default_rng(20261207)

N_GAIA = 2_000_033_276                       # rows in gaiadr4.gaia_source
LAM = 1.90                                   # Wesenheit coefficient W = G - 1.90 (BP-RP)
MU_LMC, D_LMC, D_SMC = 18.477, 49_590.0, 62_440.0  # Pietrzynski+2019, Graczyk+2020 (pc)
AG_E = 1.90                                  # A_G / E(BP-RP)
E_BV_TO_BPRP = 1.339                         # E(BP-RP) / E(B-V) (Casagrande & VandenBerg 2018)
GSP_MAX = 4000.0                             # pc: beyond this GSP-Phot distances are biased short
G_BRIGHT = 7.0
CENSUS_R = 100.0
STAR_SHELLS = (0.0, 5.0, 30.0, 100.0, 200.0, 2000.0, 10_000.0, 50_000.0, np.inf)
POPS = ["ob", "ms", "md", "gi", "wd"]
info: dict = {}


def truthy(s):
    return s.astype(str).str.lower().isin(["true", "1", "t"])


def load(d, cols=None):
    fs = sorted(glob.glob(str(W / d / "part*.csv")))
    if not fs:
        raise FileNotFoundError(f"{W / d}: no downloads")
    if d in ("census", "hot", "disk", "rr", "cep", "mc") and not (W / d / "COMPLETE").exists():
        raise RuntimeError(f"{W / d}: download not complete (run fetch.py)")
    parts = [pd.read_csv(f, low_memory=False, usecols=cols) for f in fs]
    x = pd.concat([p for p in parts if len(p)] or parts[:1], ignore_index=True)   # empty ranges carry no dtypes
    if "source_id" in x and x.source_id.duplicated().any():
        raise ValueError(f"{d}: duplicate source_id")
    return x


def frame(l, b, dist_pc):
    return cvlib.galactic_to_frame(np.asarray(l, float), np.asarray(b, float), np.asarray(dist_pc, float))


def code_bprp(x):
    # bluer than the hottest stars means corrupted BP/RP photometry: a neutral, roughly solar colour instead
    x = np.asarray(x, dtype=float)
    x = np.where(x < -0.5, np.nan, x)
    return np.clip(np.round((np.nan_to_num(x, nan=0.8) + 0.6) / 5.1 * 255), 0, 255).astype(np.uint8)


def code_mag(M):
    return np.clip(np.round((16 - np.nan_to_num(np.asarray(M, float), nan=8.0)) / 26 * 255), 0, 255).astype(np.uint8)


def lmean(M):
    Mq = 16 - code_mag(M).astype(float) / 255 * 26
    return float(np.mean(10 ** (-0.4 * (Mq - 4.67))))


class Dataset:
    """Parts of one dataset version being written (staging folder, layers, counters for unique file names)."""

    def __init__(self, dataset_id):
        self.id = dataset_id
        self.st = cvlib.staging_dir(OUT, dataset_id)
        self.layers: dict = {}
        self.k = 0

    def add(self, layer, pos, c, M, weight, method, role=None, kind="measured", alt=None, meta=None):
        """Write one group of points (shells of its own); returns their decoded positions in input order."""
        pos = np.asarray(pos, float)
        if len(pos) == 0:
            return pos
        L = self.layers.setdefault(layer, {"parts": [], "meta": {}})
        if meta:
            L["meta"].update(meta)
        fields = {"weight": float(weight), "method": method, "kind": kind, "lmean": lmean(M)}
        if role:
            fields["role"] = role
        if alt:
            fields["alt"] = alt
        parts, dec = cvlib.shell_parts(self.st, f"{layer}{self.k}", pos, np.stack([code_bprp(c), code_mag(M)], 1),
                                       fields, STAR_SHELLS, rng)
        self.k += 1
        L["parts"] += parts
        print(f"  {self.id[:6]} {layer:4s} {method:9s} {role or '':7s} w={weight:7.1f} {len(pos):>9,d}", flush=True)
        return dec

    def publish(self, extras, source):
        cvlib.write_manifest(self.st, {
            "id": self.id,
            "record": {"stride": 8, "position": {"type": "int16", "offset": 0, "normalized": True},
                       "color": {"offset": 6, "quantity": "BP-RP (observed for the bright stars and the census, "
                                 "intrinsic otherwise)", "name": "bp_rp", "min": -0.6, "max": 4.5},
                       "mag": {"offset": 7, "quantity": "M_G", "name": "M_G", "at0": 16.0, "at1": -10.0}},
            "layers": self.layers, "extras": extras, "source": source})
        v = cvlib.publish(self.st, OUT, self.id)
        print(self.id, "version", v)
        return v


# ---------- population classes on the HR diagram ((BP-RP)0, M_G) ----------
_MS_C = np.array([-0.45, -0.35, -0.20, 0.00, 0.40, 0.82, 1.00, 1.50, 1.85, 2.20, 3.20, 4.50])
_MS_M = np.array([-5.0, -4.0, -1.3, 1.2, 2.8, 4.7, 5.6, 7.7, 8.9, 10.0, 12.5, 16.0])


def ms_mag(c0):
    return np.interp(c0, _MS_C, _MS_M)


def classify(c0, M):
    """ob: O/B stars on or above the upper main sequence; ms: A-K main sequence (and subgiants); md: M dwarfs;
    gi: giants (> 2.5 mag above the main sequence, redder than 0.6); wd: white dwarfs and hot subdwarfs."""
    c0 = np.nan_to_num(np.asarray(c0, float), nan=0.8)
    M = np.asarray(M, float)
    wd = (M > 9.0 + 3.0 * np.clip(c0, -0.5, 1.6)) & (c0 < 1.6) | ((c0 < -0.05) & (M > ms_mag(c0) + 3.0))
    gi = ~wd & (c0 > 0.6) & (M < ms_mag(c0) - 2.5)
    ob = ~wd & ~gi & (c0 < -0.05)
    md = ~wd & ~gi & (c0 >= 1.8)
    ms = ~wd & ~gi & ~ob & ~md
    return {"ob": ob, "ms": ms, "md": md, "gi": gi, "wd": wd}


def by_type(ds, pos, c_show, M_show, c_cls, M_cls, weight, method, role, kind="measured"):
    """Write a group of stars split into the type layers (classified on c_cls, M_cls; drawn with c_show, M_show).
    Returns the decoded positions (input order) and the type of every star."""
    cls = classify(c_cls, M_cls)
    if role == "bright":   # no white dwarf is brighter than G = 7: a poor temperature or parallax put it there
        hot = np.nan_to_num(np.asarray(c_cls, float), nan=0.8) < -0.05
        cls["ob"] = cls["ob"] | (cls["wd"] & hot)
        cls["ms"] = cls["ms"] | (cls["wd"] & ~hot)
        cls["wd"] = np.zeros(len(pos), bool)
    dec = np.full((len(pos), 3), np.nan)
    typ = np.empty(len(pos), dtype=object)
    for p in POPS:
        m = np.asarray(cls[p])
        if m.any():
            dec[m] = ds.add(p, np.asarray(pos)[m], np.asarray(c_show)[m], np.asarray(M_show)[m], weight, method, role, kind)
            typ[m] = p
    return dec, typ


def plx_corr(d):
    tpb = d.tentative_parallax_bias if "tentative_parallax_bias" in d else -0.05
    return d.parallax - pd.Series(tpb, index=d.index).fillna(-0.05)


_T = np.array([2600, 3000, 3550, 3850, 4440, 5280, 5770, 5920, 6510, 7220, 8100, 9700, 15700, 20600, 31400, 45000])
_C = np.array([4.30, 3.20, 2.20, 1.84, 1.47, 0.98, 0.82, 0.76, 0.59, 0.38, 0.15, 0.00, -0.13, -0.21, -0.35, -0.40])


def teff_bprp(t):
    return np.interp(np.log10(t), np.log10(_T), _C)


def sep_deg(ra, dec, ra0, de0):
    r = np.radians
    return np.degrees(np.arccos(np.clip(np.sin(r(dec)) * np.sin(r(de0)) + np.cos(r(dec)) * np.cos(r(de0)) * np.cos(r(ra - ra0)), -1, 1)))


def in_mc_field(l, b):
    """Sky areas of the LMC (12 deg) and SMC (6 deg), where GSP-Phot distances are meaningless."""
    def dl(l0):
        return ((np.asarray(l) - l0 + 180) % 360 - 180) * np.cos(np.radians(np.asarray(b)))
    return (np.hypot(dl(280.47), np.asarray(b) + 32.89) < 12) | (np.hypot(dl(302.80), np.asarray(b) + 44.30) < 6)


def lmc_geo(ra_deg, dec_deg):
    """Distance (pc) to the LMC disc plane along a line of sight: inclined disc of van der Marel & Cioni (2001)."""
    ra0, de0, inc, th = np.radians(81.28), np.radians(-69.78), np.radians(34.7), np.radians(122.5)
    ra, de = np.radians(np.asarray(ra_deg, float)), np.radians(np.asarray(dec_deg, float))
    rho = np.arccos(np.clip(np.cos(de) * np.cos(de0) * np.cos(ra - ra0) + np.sin(de) * np.sin(de0), -1, 1))
    phi = np.arctan2(np.cos(de) * np.sin(ra - ra0), np.sin(de) * np.cos(de0) - np.cos(de) * np.sin(de0) * np.cos(ra - ra0))
    return D_LMC * np.cos(inc) / (np.cos(inc) * np.cos(rho) - np.sin(inc) * np.sin(rho) * np.sin(phi - th))


def mc_settle(v, depth):
    """Magellanic Cloud variables: settle PL distances (pc) on the Clouds' geometry, keeping a soft-clipped residual
    scaled to the kept depth (pc) per Cloud (see legacy/build_galaxy.py)."""
    out = pd.Series(np.nan, index=v.index)
    mem = pd.Series(False, index=v.index)
    res_info = {}
    for name, ra0, de0, r, rc, pm, tol, D in (("LMC", 81.28, -69.78, 15, 8, (1.85, 0.30), 1.0, None),
                                              ("SMC", 13.19, -72.83, 8, 4, (0.72, -1.23), 0.8, D_SMC)):
        sep = sep_deg(v.ra, v.dec, ra0, de0)
        m = (sep < r) & ((np.hypot(v.pmra - pm[0], v.pmdec - pm[1]) < tol) | (sep < rc)) & (v.dist > 25e3) & (v.dist < 110e3) & ~mem
        if m.sum() < 10:
            continue
        dg = lmc_geo(v.ra[m], v.dec[m]) if D is None else np.full(m.sum(), D)
        res = v.dist[m].values - dg
        sig = 1.4826 * np.median(np.abs(res - np.median(res)))
        res = 2.5 * sig * np.tanh((res - np.median(res)) / (2.5 * sig))
        keep = depth[name]
        f = 1.0 if keep is None else min(1.0, keep / sig)
        out[m] = dg + np.median(v.dist[m].values - dg) + res * f
        mem |= m
        res_info[name] = dict(n=int(m.sum()), sigma_obs_pc=round(float(sig), 1), scale=round(float(f), 3))
    return mem, out, res_info


def lmc_sel(d, ra0=81.28, de0=-69.78, pm=(1.85, 0.30), r=8, tol=0.6):
    return (sep_deg(d.ra, d.dec, ra0, de0) < r) & (np.hypot(d.pmra - pm[0], d.pmdec - pm[1]) < tol) & \
        (d.parallax < 3 * d.parallax_error + 0.02)


def smc_sel(d):
    return lmc_sel(d, 13.19, -72.83, (0.72, -1.23), 4, 0.5)


def pw_distances(d, classes):
    """Period-Wesenheit distances (pc): slope from the LMC, zero point re-anchored on DR4 parallaxes of Galactic stars."""
    d = d.copy()
    d["W"] = d.int_average_g - LAM * (d.int_average_bp - d.int_average_rp)
    d["P"] = d.pf.fillna(d.p1_o)
    d = d[d.W.notna() & (d.P > 0) & d.cls.isin(classes)].copy()
    lmc = lmc_sel(d)
    mcs_ = lmc | smc_sel(d)
    fit = {}
    for c, g in d.groupby("cls"):
        gl = g[lmc[g.index]]
        x = np.log10(gl.P.values)
        y = gl.W.values - MU_LMC
        m = np.ones(len(x), bool)
        for _ in range(6):
            a, b = np.polyfit(x[m], y[m], 1)
            r = y - (a * x + b)
            s = 1.4826 * np.median(np.abs(r[m]))
            m = np.abs(r) < 3 * s
        dist = 10 ** ((g.W - (a * np.log10(g.P) + b)) / 5 + 1)
        pc = g.parallax + 0.05
        near = (pc / g.parallax_error > 10) & (g.ruwe < 1.4) & ~mcs_[g.index]
        qv = (dist / 1000 * pc)[near]
        dzp = 5 * np.log10(np.median(qv)) if near.sum() >= 30 else 0.0
        fit[c] = dict(slope=round(float(a), 3), zp_lmc=round(float(b), 3), dzp_mw=round(float(dzp), 3),
                      sigma=round(float(s), 3), n_lmc=int(m.sum()), n_mw=int(near.sum()))
        d.loc[g.index, "dist"] = dist * 10 ** (-dzp / 5)
        d.loc[g.index[mcs_[g.index].values], "dist"] = dist[mcs_[g.index].values]
    d["mc"] = mcs_
    return d, fit


def colour0(d, fit):
    """Intrinsic BP-RP from an empirical period-colour relation per class (see legacy/build_galaxy.py)."""
    c = d.int_average_bp - d.int_average_rp
    x = np.log10(d.P)
    out = pd.Series(np.nan, index=d.index)
    for k, g in d.groupby("cls"):
        dc = k.startswith("DCEP")
        s = g[g.mc & lmc_sel(g)] if dc else g[(g.b.abs() > 45) & ~g.mc]
        E = 0.12 if dc else 0.03
        s = s[c[s.index].notna()]
        if len(s) < 20:
            s = d[d.cls.str.startswith("DCEP_FU") & d.mc]
            E = 0.12
        xs, ys = x[s.index].values, c[s.index].values
        m = np.ones(len(xs), bool)
        for _ in range(5):
            a, b = np.polyfit(xs[m], ys[m], 1)
            r = ys - (a * xs + b)
            m = np.abs(r) < 3 * 1.4826 * np.median(np.abs(r[m]))
        out[g.index] = np.clip(a * x[g.index] + b - E, 0.15, 1.6)
        fit.setdefault(k, {}).update(c0_slope=round(float(a), 3), c0_zp=round(float(b - E), 3))
    return out


gal = Dataset("gaia-dr4-galaxy")
nbd = Dataset("solar-neighbourhood")

# ================= 1. pulsating variables =================
rr = load("rr")
cep = load("cep")
rr["cls"] = rr.best_classification.replace({"aRRd59": "RRd", "aRRd68": "RRd"})
cep["cls"] = cep.type_best_classification + "_" + cep.mode_best_classification.str[:2]
rrd, fit_rr = pw_distances(rr, ["RRab", "RRc", "RRd"])
cpd, fit_cp = pw_distances(cep, ["DCEP_FU", "DCEP_FI", "DCEP_MU", "T2CEP_NO", "ACEP_FU", "ACEP_FI"])
rrd["c0"] = colour0(rrd, fit_rr)
cpd["c0"] = colour0(cpd, fit_cp)
for v in (rrd, cpd):
    v["MG0"] = v.W - 5 * np.log10(v.dist / 10) + LAM * v.c0
old = pd.concat([rrd, cpd[cpd.cls.str.startswith(("T2CEP", "ACEP"))]])
old = old[(old.dist > 50) & (old.dist < 150e3)]
dc = cpd[cpd.cls.str.startswith("DCEP") & (cpd.dist > 50) & (cpd.dist < 100e3)]
var_ids = set(rr.source_id) | set(cep.source_id)

# members of globular clusters and dwarf spheroidals, pulled to the system's distance ("sys") or as measured ("raw").
# Dwarf galaxies use their literature distance (McConnachie 2012, McConnachie & Venn 2021), shared with cosmic-web
# (decision of the owner, 2026-12-07): their RR Lyrae near Gaia's limit give distances that are too short.
DSPH = [  # name, ra, dec (deg), D (pc), r_h (arcmin), pmra, pmdec (mas/yr)
    ("Sculptor", 15.0392, -33.7092, 86e3, 11.3, 0.10, -0.16), ("Fornax", 39.9971, -34.4492, 147e3, 16.6, 0.38, -0.36),
    ("Draco", 260.0517, 57.9153, 76e3, 10.0, 0.04, -0.19), ("Ursa Minor", 227.2854, 67.2225, 76e3, 8.2, -0.12, 0.07),
    ("Carina", 100.4029, -50.9661, 105e3, 8.2, 0.53, 0.13), ("Sextans", 153.2625, -1.6147, 86e3, 27.8, -0.37, 0.02),
    ("Leo I", 152.1171, 12.3065, 254e3, 3.4, -0.05, -0.12), ("Leo II", 168.3700, 22.1517, 233e3, 2.6, -0.11, -0.15),
    ("Bootes I", 210.0250, 14.5000, 66e3, 12.6, -0.39, -1.06), ("CVn I", 202.0146, 33.5558, 218e3, 8.9, -0.10, -0.12)]
DWARF_NAMES = {d[0] for d in DSPH}
gcat = pd.read_csv(W / "ext/gc_orbits.txt", sep=r"\s+", comment="#", header=None, usecols=range(13))
gcat.columns = ["name", "ra", "dec", "l", "b", "R", "dR", "RGC", "RV", "eRV", "pmra", "dpm", "pmdec"]
gcat["R"] = gcat.R * 1000
systems = [(g["name"], g.ra, g.dec, g.R, np.degrees(40 / g.R) * 60, g.pmra, g.pmdec) for _, g in gcat.iterrows()] + \
          [(n, ra, de, D, 4 * rh, pa, pd_) for n, ra, de, D, rh, pa, pd_ in DSPH]
old = old.reset_index(drop=True)
sys_d = pd.Series(np.nan, index=old.index)
sys_of = pd.Series("", index=old.index)
sys_info = []
for n, ra, de, D, rmax, pa, pd_ in systems:
    sep = np.hypot((old.ra - ra) * np.cos(np.radians(de)), old.dec - de) * 60
    m = (sep < rmax) & (np.hypot(old.pmra - pa, old.pmdec - pd_) < 0.6 + (0.5 if D < 20e3 else 0)) & \
        (old.dist > 0.6 * D) & (old.dist < 1.6 * D) & ~old.mc & (sys_of == "")
    if m.sum() < 3:
        continue
    med = float(np.median(old.dist[m]))
    Ds = D if n in DWARF_NAMES else med
    s_obs = 1.4826 * float(np.median(np.abs(old.dist[m] - med))) + 1e-6
    s_proj = float(np.sqrt(np.mean((np.radians(sep[m] / 60) * Ds) ** 2)))
    f = min(1.0, s_proj / s_obs)
    sys_d[m] = Ds + (old.dist[m] - med) * f
    sys_of[m] = n
    sys_info.append([n, int(m.sum()), round(med), round(float(D)), round(f, 3)])
mem_c = sys_of != ""
mcm, mcd, mc_info = mc_settle(old.assign(dist=old.dist.where(~mem_c, -1)), {"LMC": 1000.0, "SMC": 2500.0})
sys_d[mcm] = mcd[mcm]
mem = mem_c | mcm
meta = dict(tracer=True, n_mc=int(old.mc.sum()), fits={**fit_rr, **{k: v for k, v in fit_cp.items() if not k.startswith("DCEP")}},
            systems=sys_info, mc_settle=mc_info)
f_ = old[~mem]
gal.add("rr", frame(f_.l, f_.b, f_.dist), f_.c0, f_.MG0, 1.0, "pl", meta=meta)
mm = old[mem]
gal.add("rr", frame(mm.l, mm.b, mm.dist), mm.c0, mm.MG0, 1.0, "pl", alt="raw")
M_sys = mm.W - 5 * np.log10(sys_d[mem] / 10) + LAM * mm.c0
gal.add("rr", frame(mm.l, mm.b, sys_d[mem]), mm.c0, M_sys, 1.0, "pl", alt="sys")
dc = dc.reset_index(drop=True)
cm_, cd_, cinfo = mc_settle(dc, {"LMC": 600.0, "SMC": 2500.0})
cmeta = dict(tracer=True, n_mc=int(dc.mc.sum()), fits={k: v for k, v in fit_cp.items() if k.startswith("DCEP")}, mc_settle=cinfo)
x = dc[~cm_]
gal.add("cep", frame(x.l, x.b, x.dist), x.c0, x.MG0, 1.0, "pl", meta=cmeta)
x = dc[cm_]
gal.add("cep", frame(x.l, x.b, x.dist), x.c0, x.MG0, 1.0, "pl", alt="raw")
Mx = x.W - 5 * np.log10(cd_[cm_] / 10) + LAM * x.c0
gal.add("cep", frame(x.l, x.b, cd_[cm_]), x.c0, Mx, 1.0, "pl", alt="sys")

# ================= 2a. globular clusters: DR4 proper-motion members at the catalogue distance =================
norm = lambda s: "".join(ch for ch in str(s).upper() if ch.isalnum())  # noqa: E731
ebv = {}
lines = open(W / "ext/mwgc.dat", encoding="latin-1").read().splitlines()
i2 = next(i for i, t in enumerate(lines) if "[Fe/H] wt  E(B-V)" in t)
for t in lines[i2 + 1:]:
    if "Part III" in t:
        break
    if len(t) > 30 and t[:12].strip():
        try:
            ebv[norm(t[:12])] = float(t[22:28])
        except ValueError:
            pass
alias = lambda n: norm(n.replace("Ter_", "Terzan").replace("Djor_", "Djorg").replace("2MASS-", "2MS-").replace("ESO_280-SC06", "ESO-SC06"))  # noqa: E731
counts = pd.read_csv(W / "gc/counts.csv").set_index("name").n_members.to_dict() if (W / "gc/counts.csv").exists() else {}
parts, n_true, no_ebv, dropped, missing = [], 0, [], [], []
for _, g in gcat.iterrows():
    f = W / f"gc/{g['name']}.csv"
    if not f.exists():
        missing.append(g["name"])
        continue
    x = pd.read_csv(f)
    if not len(x):
        continue
    e = ebv.get(alias(g["name"]))
    if e is None:
        e = max(0.0, float(np.nanpercentile(x.bp_rp, 5)) - 0.6) / E_BV_TO_BPRP if abs(g.b) < 15 else 0.03
        no_ebv.append([g["name"], round(e, 2)])
    if e > 1.5:
        dropped.append([g["name"], round(e, 2)])
        continue
    nt = max(len(x), int(counts.get(g["name"], len(x))))
    x["R"] = g.R
    x["E"] = e * E_BV_TO_BPRP
    x["w"] = nt / len(x)
    n_true += nt
    parts.append(x)
print("globular clusters without a member download:", len(missing), missing[:10])
gc = pd.concat(parts, ignore_index=True)
gc = gc[~gc.source_id.isin(var_ids)].drop_duplicates("source_id")
MG = gc.phot_g_mean_mag - AG_E * gc.E - 5 * np.log10(gc.R / 10)
gc = gc[MG > -4.0]
MG = MG[gc.index] - 2.5 * np.log10(gc.w)
gc_ids = set(gc.source_id)
gal.add("gc", frame(gc.l, gc.b, gc.R), gc.bp_rp - gc.E, MG, 1.0, "cluster",
        meta=dict(tracer=True, n_clusters=len(parts), n_members=int(n_true), reddening_estimated=no_ebv,
                  dropped_reddened=dropped, missing=missing))

# ================= 2b. Magellanic Clouds: DR4 membership, geometric distances =================
m = load("mc")
m = m[~m.source_id.isin(var_ids | gc_ids)]
L_ = m[m.probability_lmc > 0.9].copy()
S_ = m[m.probability_smc > 0.9].copy()
L_["dist"] = lmc_geo(L_.ra.values, L_.dec.values)
S_["dist"] = D_SMC
L_["E"] = 0.12
S_["E"] = 0.06
mc = pd.concat([L_, S_])
mc_ids = set(mc.source_id)
Mmc = mc.phot_g_mean_mag - AG_E * mc.E - 5 * np.log10(mc.dist / 10)
gal.add("mc", cvlib.heliocentric_to_frame(mc.ra.values, mc.dec.values, mc.dist.values), mc.bp_rp - mc.E, Mmc,
        N_GAIA / 40_000_000, "geometry", meta=dict(n_lmc=int(len(L_)), n_smc=int(len(S_))))
claimed = var_ids | gc_ids | mc_ids

# ================= 3a. the bright stars (G < 7): Gaia DR4 + Hipparcos, one row each =================
gb = pd.read_csv(W / "bright/gaia_bright.csv")
hp = pd.read_csv(W / "bright/hip_bright.csv", dtype={"dr3_id": "Int64", "dr4_id": "Int64"})
hall = pd.read_csv(W / "bright/hip_all.csv")
bsa = pd.read_csv(W / "bright/bsa.csv", dtype={"matched_source_id": "Int64"})
hp["pm_ok"] = truthy(hp.probable_match)
hu = hp.drop_duplicates("hip").dropna(subset=["hra", "hde", "vmag"]).copy()
bv = hu.b_v.fillna(0.6)
hu["Gest"] = hu.vmag - 0.01760 - 0.006860 * bv - 0.1732 * bv ** 2           # Riello et al. (2021)
hu["Cest"] = np.interp(bv, [-0.35, 0.0, 0.5, 1.0, 1.5, 2.0], [-0.5, 0.0, 0.66, 1.25, 1.95, 2.75])
xm = hp[hp.dr4_id.notna()].sort_values(["pm_ok", "d4_dist"], ascending=[False, True]).drop_duplicates("dr4_id").drop_duplicates("hip")
link = dict(zip(xm.hip, xm.dr4_id.astype("int64")))
# Hipparcos stars the official cross-match misses: the nearest Gaia star within 60" of similar brightness
rest = hu[~hu.hip.isin(link)]
from astropy.coordinates import SkyCoord  # noqa: E402
import astropy.units as u  # noqa: E402
c1 = SkyCoord(ra=rest.hra.values * u.deg, dec=rest.hde.values * u.deg)
c2 = SkyCoord(ra=gb.ra.values * u.deg, dec=gb.dec.values * u.deg)
idx, sep, _ = c1.match_to_catalog_sky(c2)
pos_ok = (sep.arcsec < 60) & (np.abs(gb.phot_g_mean_mag.values[idx] - rest.Gest.values) < 1.0)
taken = set(link.values())
for hip_, sid in zip(rest.hip.values[pos_ok], gb.source_id.values[idx][pos_ok]):
    if int(sid) not in taken:
        link[hip_] = int(sid)
        taken.add(int(sid))
hx = hu.set_index("hip")
inv = pd.DataFrame({"source_id": list(link.values()), "hip": list(link.keys())}).join(hx[["vmag", "hplx", "e_hplx"]], on="hip")
g = gb[(gb.phot_g_mean_mag < G_BRIGHT) & ~gb.source_id.isin(claimed)].copy()
g = g.merge(inv, on="source_id", how="left")
g["plx"] = plx_corr(g)
g["eplx"] = g.parallax_error
bs = bsa.dropna(subset=["matched_source_id", "parallax"]).drop_duplicates("matched_source_id").set_index("matched_source_id")
k = g.source_id.isin(bs.index)
if k.any():   # the dedicated bright-star astrometry, where it is more precise
    bp_, be_ = bs.parallax.reindex(g.source_id[k]).values, bs.parallax_error.reindex(g.source_id[k]).values
    better = np.isnan(g.loc[k, "eplx"].values) | (be_ < g.loc[k, "eplx"].values)
    ix = g.index[k.values][better]
    g.loc[ix, "plx"] = bp_[better]
    g.loc[ix, "eplx"] = be_[better]
fg = np.where(g.plx > 0, g.eplx / g.plx, np.inf)
fh = np.where(g.hplx > 0, g.e_hplx / g.hplx, np.inf)
use_h = fh < fg
g["P"] = np.where(use_h, g.hplx, g.plx)
g["eP"] = np.where(use_h, g.e_hplx, g.eplx)
g["meth"] = np.where(use_h, "hip", "parallax")
g["G"] = g.phot_g_mean_mag
g["C"] = g.bp_rp
g["ra_"], g["de_"] = g.ra, g.dec
ho = hu[~hu.hip.isin(link) & (hu.Gest < G_BRIGHT)].copy()
ho["P"], ho["eP"], ho["meth"], ho["source_id"] = ho.hplx, ho.e_hplx, "hip", -ho.hip
ho["G"], ho["C"], ho["ra_"], ho["de_"] = ho.Gest, ho.Cest, ho.hra, ho.hde
ho["teff"] = np.nan
ho["ebpminrp"] = np.nan
cols = ["source_id", "hip", "ra_", "de_", "P", "eP", "G", "C", "meth", "teff", "ebpminrp"]
br = pd.concat([g[cols], ho[cols]], ignore_index=True)
bad = ~(br.P > 0) | ~(br.eP > 0)
br = br[~bad].reset_index(drop=True)
snr = br.P / br.eP
pmas = np.where(snr >= 3, br.P, 3 * br.eP)   # an insignificant parallax only bounds the distance from below
br["d"] = np.clip(1000 / np.maximum(pmas, 0.05), 1.3, 20_000.0)
br["M"] = br.G - 5 * np.log10(br.d / 10)
# classified like the other stars (hot stars by their temperature, others on observed values: the bright stars are
# mostly near), drawn with the observed colour and brightness: seen from the Sun, the real night sky
hot_b = br.teff > 15000
cls_c = np.where(hot_b, teff_bprp(br.teff.fillna(10000)), br.C)
cls_M = br.M - np.where(hot_b, AG_E * br.ebpminrp.fillna(0).clip(lower=0), 0)
br_pos = cvlib.heliocentric_to_frame(br.ra_.values, br.de_.values, br.d.values)
br["x"], br["y"], br["z"] = np.nan, np.nan, np.nan
br["type"] = ""
for meth in ("parallax", "hip"):
    s = (br.meth == meth).values
    dec_, typ = by_type(gal, br_pos[s], br.C[s], br.M[s], cls_c[s], cls_M[s], 1.0, meth, "bright")
    br.loc[s, ["x", "y", "z"]] = dec_
    br.loc[s, "type"] = typ
info["bright"] = dict(n=len(br), n_gaia=int((br.source_id > 0).sum()), n_hip_only=int((br.source_id < 0).sum()),
                      hipparcos_parallax=int((br.meth == "hip").sum()), dropped_no_parallax=int(bad.sum()))
print("bright:", info["bright"])
bright_ids = set(br.source_id[br.source_id > 0])
bright_hips = set(br.hip.dropna().astype(int))

# ================= 3b. the 100 pc census (G >= 7) =================
cz = load("census")
cz["plx"] = plx_corr(cz)
cz["poe"] = cz.plx / cz.parallax_error
cz["ua"] = truthy(cz.unreliable_astrometry)
# Gaia's own flag for spurious astrometry (crowding, blends) removes most false stars toward the Galactic centre (about
# 85 % of the candidates).  Brighter than G = 14 the flagged stars are as many toward the anticentre as toward the
# centre: real stars, mostly binaries whose orbits disturb the astrometry (UV Ceti B), so they are kept.  The sources
# without a standard five-parameter solution (no RUWE, no visibility periods) still crowd toward the centre when faint:
# they are kept only when brighter than G = 15 or with parallax S/N above 300, where they too are as many toward the
# anticentre (van Maanen's star is one).  A RUWE cut is not applied: it drops real binaries.  Checked by the symmetry
# test of pipeline/audit.py.
no5p = cz.ruwe.isna()
G_ = cz.phot_g_mean_mag
keep = (cz.plx > 1000 / CENSUS_R) & (cz.poe > 10) & (~cz.ua | (G_ < 14)) & (~no5p | (G_ < 15) | (cz.poe > 300)) & \
    (G_ >= G_BRIGHT) & ~cz.source_id.isin(claimed | bright_ids)
base = (cz.plx > 10) & (cz.poe > 10)
info["census_cut"] = dict(candidates=int(base.sum()), unreliable_dropped=int((base & cz.ua & (G_ >= 14)).sum()),
                          unreliable_kept=int((base & cz.ua & (G_ < 14)).sum()),
                          faint_without_5p=int((base & ~cz.ua & no5p & (G_ >= 15) & (cz.poe <= 300)).sum()))
cz = cz[keep].reset_index(drop=True)
# a Hipparcos-only bright star whose Gaia counterpart is fainter than G = 7 (so in the census): one record, the bright one
ho_b = br[br.source_id < 0]
if len(ho_b) and len(cz):
    _i, _s, _ = SkyCoord(ra=ho_b.ra_.values * u.deg, dec=ho_b.de_.values * u.deg).match_to_catalog_sky(
        SkyCoord(ra=cz.ra.values * u.deg, dec=cz.dec.values * u.deg))
    twin = (_s.arcsec < 60) & (np.abs(cz.phot_g_mean_mag.values[_i] - ho_b.G.values) < 1.0) & \
        (np.abs(1000 / cz.plx.values[_i] / ho_b.d.values - 1) < 0.3)
    info["census_twins_of_hipparcos_only"] = int(twin.sum())
    cz = cz.drop(index=np.unique(_i[twin])).reset_index(drop=True)
cM = cz.phot_g_mean_mag + 5 * np.log10(cz.plx / 100)
MS_M = [-1, 0.6, 2, 3.5, 4.7, 6, 8, 10, 12, 14, 16, 20]
MS_C = [0.0, 0.1, 0.35, 0.6, 0.82, 1.1, 1.75, 2.5, 3.0, 3.6, 4.2, 4.5]
cc = cz.bp_rp.to_numpy().copy()
miss = np.isnan(cc)
cc[miss] = np.interp(cM[miss], MS_M, MS_C)
cz_pos = cvlib.heliocentric_to_frame(cz.ra.values, cz.dec.values, 1000 / cz.plx.values)
cz_dec, cz_typ = by_type(nbd, cz_pos, cc, cM, cc, cM, 1.0, "parallax", "census")
cz["type"] = cz_typ
info["census"] = dict(n=len(cz), no_colour=int(miss.sum()), **{t: int((cz_typ == t).sum()) for t in POPS})
print("census:", info["census"])
census_ids = set(cz.source_id)

# ================= 3c. hot stars: complete above 15 000 K =================
d = load("hot")
pc = plx_corr(d)
d = d[(pc / d.parallax_error > 10) & (pc > 0) & (d.teff > 15000) & (d.ruwe < 1.4) & ~truthy(d.unreliable_astrometry)
      & ~(d.phot_g_mean_mag < G_BRIGHT) & ~d.source_id.isin(claimed | bright_ids | census_ids)]
pc = pc[d.index]
E = d.ebpminrp.fillna(0).clip(lower=0)
c0 = teff_bprp(d.teff)
M0 = d.phot_g_mean_mag - AG_E * E + 5 * np.log10(pc / 100)
by_type(gal, frame(d.l, d.b, 1000 / pc), c0, M0, c0, M0, 1.0, "parallax", "single")
hot_ids = set(d.source_id)
info["hot"] = len(d)

# ================= 3d. samples of the ordinary stars =================
d = load("disk")
d = d[d.parallax.notna() | d.distance_gspphot.notna()]
d = d[~d.source_id.isin(claimed | bright_ids | census_ids | hot_ids) & ~(d.phot_g_mean_mag < G_BRIGHT)]
pc = plx_corr(d)
poe = pc / d.parallax_error
E = d.ebpminrp.fillna(0).clip(lower=0)
ua = truthy(d.unreliable_astrometry)
good = (poe > 10) & (d.ruwe < 1.4) & (pc > 0) & ~ua
a = d[good & (d.random_index < 30_000_000)]
dist = 1000 / pc[a.index]
ca, Ma = a.bp_rp - E[a.index], a.phot_g_mean_mag - AG_E * E[a.index] - 5 * np.log10(dist / 10)
by_type(gal, frame(a.l, a.b, dist), ca, Ma, ca, Ma, N_GAIA / 30_000_000, "parallax", "sample")
hrd_c, hrd_M = ca.values, Ma.values
# the rest of the 0.3 % sample: GSP-Phot distance where it agrees with the parallax, else parallax S/N > 5.
# A GSP-Phot distance far from 1/parallax (beyond 3 sigma) marks a star whose astrometry or photometry is spoiled by
# crowding: those made a false ray toward the Galactic centre (audit 2026-12-07, finding 3)
b = d[~good & (d.random_index < 6_000_000) & ~ua].copy()
gsp = b.distance_gspphot
plx_b, e_b = pc[b.index], d.parallax_error[b.index]
agree = np.abs(1000 / gsp - plx_b) < 3 * e_b
use_gsp = gsp.notna() & (gsp <= GSP_MAX) & ~in_mc_field(b.l, b.b) & agree & (d.ruwe[b.index] < 1.4)
use_plx = ~use_gsp & (poe[b.index] > 5) & (plx_b > 0) & (d.ruwe[b.index] < 1.4)
info["samples"] = dict(parallax_10=int(len(a)), gspphot=int(use_gsp.sum()), parallax_5=int(use_plx.sum()),
                       gsp_disagree=int((gsp.notna() & ~agree).sum()))
for sel, method in ((use_gsp, "gspphot"), (use_plx, "parallax")):
    x = b[sel]
    dd = (gsp[x.index] if method == "gspphot" else 1000 / pc[x.index]).values
    Ex = E[x.index]
    cx, Mx_ = x.bp_rp - Ex, x.phot_g_mean_mag - Ex * AG_E - 5 * np.log10(dd / 10)
    cls = classify(cx, Mx_)
    keepx = ~np.asarray(cls["wd"])   # white dwarfs only from the S/N > 10 sample
    by_type(gal, frame(x.l[keepx], x.b[keepx], dd[keepx]), cx[keepx], Mx_[keepx], cx[keepx], Mx_[keepx],
            N_GAIA / 6_000_000, method, "sample", "derived" if method == "gspphot" else "measured")
print("samples:", info["samples"])

# ================= HR diagram legend =================
import matplotlib  # noqa: E402
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib import colors as mcolors  # noqa: E402
XR, YR = (-0.6, 3.6), (-7.0, 16.0)
anch = [(-0.6, "#8fb0ff"), (-0.2, "#a4beff"), (0.0, "#c3d4ff"), (0.35, "#eef0ff"), (0.65, "#fffaf2"), (0.85, "#fff1dc"), (1.05, "#ffe0b5"),
        (1.45, "#ffc98a"), (1.85, "#ffb466"), (2.5, "#ff9a4a"), (3.2, "#ff7f38"), (4.0, "#ff662c")]
H, xe, ye = np.histogram2d(hrd_c, hrd_M, bins=[210, 230], range=[XR, YR])
H = H.T
v = np.clip(np.log10(1 + H) / np.log10(1 + H.max()), 0, 1) ** 0.8
xc = 0.5 * (xe[1:] + xe[:-1])
rgb = np.array([mcolors.to_rgb(c) for _, c in anch])
col = np.stack([np.interp(xc, [x for x, _ in anch], rgb[:, k]) for k in range(3)], -1)
img = np.zeros(H.shape + (4,))
img[..., :3] = col[None]
img[..., 3] = np.clip(v * 1.5, 0, 1)
fig = plt.figure(figsize=(4.2, 4.6), dpi=100)
ax = fig.add_axes([0, 0, 1, 1])
ax.axis("off")
ax.imshow(img, extent=[XR[0], XR[1], YR[1], YR[0]], aspect="auto", interpolation="bilinear")
ax.set_xlim(XR)
ax.set_ylim(YR[1], YR[0])
fig.savefig(gal.st / "hrd_legend.png", transparent=True)
plt.close(fig)
cg = np.linspace(-0.6, 3.6, 85)


def poly(cs, top, bot):
    cs = np.asarray(cs)
    return [[round(float(c), 3), round(float(t), 2)] for c, t in zip(cs, top)] + \
        [[round(float(c), 3), round(float(t), 2)] for c, t in zip(cs[::-1], bot[::-1])]


c1_ = cg[(cg >= -0.6) & (cg <= -0.05)]
c2_ = cg[(cg >= -0.05) & (cg <= 1.8)]
c3_ = cg[cg >= 1.8]
c4_ = cg[cg >= 0.6]
c5_ = cg[cg <= 1.6]
wdtop = lambda c: np.where(c < -0.05, np.minimum(ms_mag(c) + 3.0, 9 + 3 * c), 9 + 3 * c)  # noqa: E731
hrd = dict(xr=XR, yr=YR, img="hrd_legend.png", regions={
    "ob": poly(c1_, np.full(len(c1_), YR[0]), np.minimum(ms_mag(c1_) + 3.0, 9 + 3 * c1_)),
    "ms": poly(c2_, np.where(c2_ < 0.6, YR[0], ms_mag(c2_) - 2.5), np.where(c2_ <= 1.6, 9 + 3 * np.minimum(c2_, 1.6), YR[1])),
    "md": poly(c3_, ms_mag(c3_) - 2.5, np.full(len(c3_), YR[1])),
    "gi": poly(c4_, np.full(len(c4_), YR[0]), ms_mag(c4_) - 2.5),
    "wd": poly(c5_, wdtop(c5_), np.full(len(c5_), YR[1])),
    "rr": [[0.25, 0.0], [0.75, 0.0], [0.75, 1.3], [0.25, 1.3]],
    "cep": [[0.45, -6.5], [1.1, -6.5], [1.1, -2.2], [0.45, -2.2]]})

# ================= extras of the galaxy =================
def gal1(l, b, d_pc):
    return [round(float(v), 3) for v in frame([l], [b], [d_pc])[0]]


def eq1(ra, de, d_pc):
    return [round(float(v), 3) for v in cvlib.heliocentric_to_frame([ra], [de], [d_pc])[0]]


hr = pd.read_csv(W / "ext/hr23.tsv", sep="\t", comment="#", skiprows=[1, 2], skipinitialspace=True)
hr.columns = [c.strip() for c in hr.columns]
ple = hr[hr.Name.astype(str).str.strip() == "Melotte_22"].iloc[0]
places = {"lmc": eq1(81.28, -69.78, D_LMC), "smc": eq1(13.19, -72.83, D_SMC),
          "orion": gal1(206.0, -17.0, 400), "carina": gal1(287.6, -0.6, 2350), "cygnus": gal1(80.2, 0.8, 1700),
          "scocen": gal1(330.0, 15.0, 130),
          # the Pleiades where open-clusters puts them (Hunt & Reffert 2023, Melotte 22)
          "pleiades": gal1(float(ple.GLON), float(ple.GLAT), float(ple.dist50))}
NEB = [("猎户座大星云", 209.01, -19.38, 390, 12), ("船底座星云", 287.6, -0.65, 2350, 60), ("礁湖星云", 6.05, -1.33, 1250, 30),
       ("鹰状星云", 16.95, 0.79, 1740, 25), ("欧米伽星云", 15.06, -0.67, 1980, 20), ("北美洲星云", 85.6, -0.75, 795, 30),
       ("玫瑰星云", 206.3, -2.07, 1500, 35), ("加利福尼亚星云", 160.6, -12.4, 450, 20), ("心脏星云", 134.7, 0.9, 2100, 50),
       ("蜘蛛星云", 279.47, -31.67, 49600, 250)]
rd = {d_[0]: d_ for d_ in DSPH}
counted = {r[0]: r[1] for r in sys_info}
gal_extras = {
    "sun": cvlib.SUN_PC,
    "places": places,
    "nebulae": [[n, *gal1(l, b, dd), sz] for n, l, b, dd, sz in NEB],
    # dwarf galaxies at their literature distance (shared with cosmic-web), with the number of RR Lyrae members
    "dwarfs": [[n, *eq1(rd[n][1], rd[n][2], rd[n][3]), counted.get(n, 0)] for n in rd],
    "gc_catalogue": [[n, *gal1(l, b, R)] for n, l, b, R in zip(gcat.name, gcat.l, gcat.b, gcat.R)],
    "hrd": hrd,
    "summary": info,
}
gal.publish(gal_extras, "Gaia DR4 (gaiadr4.gaia_source, vari_rrlyrae, vari_cepheid, lmc_smc_members, bright_source_astrometry), "
            "Hipparcos (ESA 1997; van Leeuwen 2007), ESA/Gaia/DPAC")

# ================= sky.json: constellations, bright and nearby stars, on the points themselves =================
sun = np.array(cvlib.SUN_PC)
# a few Hipparcos entries have no position (multiple systems, e.g. xi UMa): their Gaia counterpart's, where linked
gpos = br[br.hip.notna() & (br.source_id > 0)].assign(h=lambda t: t.hip.astype(int)).drop_duplicates("h").set_index("h")
nopos = hall.hra.isna() & hall.hip.isin(gpos.index)
hall.loc[nopos, "hra"] = gpos.ra_.reindex(hall.hip[nopos]).values
hall.loc[nopos, "hde"] = gpos.de_.reindex(hall.hip[nopos]).values
info["hipparcos_position_from_gaia"] = int(nopos.sum())
hvmag = hall.set_index("hip").vmag
hall = hall.dropna(subset=["hra", "hde"]).reset_index(drop=True)
hall_pos = {}
on_dot = {}
for r in br[br.hip.notna()].itertuples():
    on_dot[int(r.hip)] = np.array([r.x, r.y, r.z])
for r in hall.itertuples():
    plx = r.hplx
    dist = 1000.0 / plx if plx > 1 and r.e_hplx < 0.5 * plx else 1000.0
    hall_pos[int(r.hip)] = (r.hra, r.hde, dist)


def rel_hip(h):
    """A Hipparcos star relative to the Sun: its point if it has one, else Hipparcos (poor parallax: at 1 kpc)."""
    if h in on_dot:
        return on_dot[h] - sun, True
    ra, de, dist = hall_pos[h]
    return cvlib.heliocentric_to_frame([ra], [de], [dist])[0] - sun, False


sky = {"frame": "heliocentric, axes of the common frame (D65); positions of the points themselves (D66)", "unit": "pc"}
if args.sky_lines and args.sky_labels:
    from scipy.spatial import cKDTree  # noqa: E402
    ra_, de_ = np.radians(hall.hra.values), np.radians(hall.hde.values)
    tree = cKDTree(np.stack([np.cos(de_) * np.cos(ra_), np.cos(de_) * np.sin(ra_), np.sin(de_)], 1))
    gb_dot = br[br.source_id > 0].reset_index(drop=True)
    ra_, de_ = np.radians(gb_dot.ra_.values), np.radians(gb_dot.de_.values)
    gtree = cKDTree(np.stack([np.cos(de_) * np.cos(ra_), np.cos(de_) * np.sin(ra_), np.sin(de_)], 1))

    def hip_at(ra, de):
        """The Hipparcos star at a figure vertex (d3-celestial, J2000): the brightest within 3'."""
        ra, de = np.radians(ra % 360), np.radians(de)
        js = tree.query_ball_point([np.cos(de) * np.cos(ra), np.cos(de) * np.sin(ra), np.sin(de)], np.radians(3 / 60))
        if js:
            return int(hall.hip.values[js[int(np.argmin(hall.vmag.values[js]))]])
        # a Hipparcos entry without a position (e.g. xi UMa, xi Sco): the brightest Gaia bright star there
        js = gtree.query_ball_point([np.cos(de) * np.cos(ra), np.cos(de) * np.sin(ra), np.sin(de)], np.radians(3 / 60))
        if not js:
            raise ValueError(f"no Hipparcos or Gaia bright star at {np.degrees(ra):.3f} {np.degrees(de):.3f}")
        r = gb_dot.iloc[js[int(np.argmin(gb_dot.G.values[js]))]]
        key = f"gaia:{int(r.source_id)}"
        on_dot[key] = np.array([r.x, r.y, r.z])
        return key

    labels = {f["id"]: f["geometry"]["coordinates"] for f in json.loads(args.sky_labels.read_text())["features"]}
    cons, off_dot = [], set()
    for f in json.loads(args.sky_lines.read_text())["features"]:
        segs, hips, ds = [], [], []
        for line in f["geometry"]["coordinates"]:
            hs = [hip_at(ra, de) for ra, de in line]
            for a_, b_ in zip(hs[:-1], hs[1:]):
                pa, oa = rel_hip(a_)
                pb, ob = rel_hip(b_)
                off_dot |= {h for h, o in ((a_, oa), (b_, ob)) if not o}
                segs.append([round(float(v), 4) for v in (*pa, *pb)])
                hips.append([a_, b_])
                ds += [float(np.linalg.norm(pa)), float(np.linalg.norm(pb))]
        lab = labels.get(f["id"], f["geometry"]["coordinates"][0][0])
        lp = cvlib.heliocentric_to_frame([lab[0] % 360], [lab[1]], [float(np.median(ds))])[0] - sun
        same = [c for c in cons if c["id"] == f["id"]]   # Serpens comes in two halves
        if same:
            same[0]["lines"] += segs
            same[0]["hips"] += hips
        else:
            cons.append({"id": f["id"], "lines": segs, "hips": hips, "label": [round(float(v), 2) for v in lp]})
    sky["constellations"] = cons
    info["sky"] = dict(constellations=len(cons), segments=sum(len(c["lines"]) for c in cons),
                       vertices_without_point=sorted(off_dot))
    print("sky:", info["sky"])
# stars that may be named: every bright star with a Hipparcos number (V from Hipparcos)
named = br[br.hip.notna()].copy()
named["V"] = named.hip.map(hvmag)
named = named[named.V <= 6.5]
sky["stars"] = [[int(r.hip), *[round(float(v), 4) for v in np.array([r.x, r.y, r.z]) - sun], round(float(r.V), 2)]
                for r in named.itertuples()]
# nearby stars (within 20 pc), whatever their brightness: census and bright stars, keyed by Gaia DR4 source_id
# (Hipparcos-only stars by "hip:<number>")
near = []
for t in (br, cz.assign(x=cz_dec[:, 0], y=cz_dec[:, 1], z=cz_dec[:, 2], G=cz.phot_g_mean_mag, hip=np.nan)):
    rel = t[["x", "y", "z"]].to_numpy() - sun
    s = np.linalg.norm(rel, axis=1) < 20
    for r, p in zip(t[s].itertuples(), rel[s]):
        key = str(int(r.source_id)) if r.source_id > 0 else f"hip:{int(-r.source_id)}"
        near.append([key, *[round(float(v), 4) for v in p], round(float(r.G), 2)])
sky["near"] = near
# open clusters within 500 pc by their Hunt & Reffert (2023) name, where open-clusters puts them (same catalogue values)
for c in ("GLON", "GLAT", "dist50", "CMDCl50"):
    hr[c] = pd.to_numeric(hr[c], errors="coerce")
hc = hr[(hr.Type.astype(str).str.strip() == "o") & (hr.CMDCl50 >= 0.5) & (hr.dist50 < 500)]
hpos = frame(hc.GLON, hc.GLAT, hc.dist50) - sun
sky["clusters"] = [[str(n).strip(), *[round(float(v), 4) for v in p]] for n, p in zip(hc.Name, hpos)]
(nbd.st / "sky.json").write_text(json.dumps(sky, ensure_ascii=False, separators=(",", ":")))
nbd.publish({"sun": cvlib.SUN_PC, "radius_pc": CENSUS_R, "sky": "sky.json", "summary": info},
            "Gaia DR4 (gaiadr4.gaia_source), ESA/Gaia/DPAC; Hipparcos (van Leeuwen 2007); figures: d3-celestial (O. Frohn, BSD)")
json.dump(info, open(OUT / "star_build_summary.json", "w"), ensure_ascii=False, indent=1, default=str)
