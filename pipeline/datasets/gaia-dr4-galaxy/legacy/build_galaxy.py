"""Build the binary point layers for the Gaia DR4 3D galaxy page.

usage: python build_galaxy.py <workdir> <outdir>
workdir holds the downloaded CSV chunks (disk/, hot2/, rr/, cep/, gc/ + gc/counts.csv, mc_s.csv),
ext/gc_orbits.txt (Baumgardt & Vasiliev, https://people.smp.uq.edu.au/HolgerBaumgardt/globular/orbits_table.txt)
and ext/mwgc.dat (Harris 2010 edition, https://physics.mcmaster.ca/~harris/mwgc.dat; used for cluster reddening).

Every layer is written as shuffled chunks of 8-byte records:
    int16 x, y, z   position inside the layer's bounding box (quantised, kpc)
    uint8 c         intrinsic (dereddened) BP-RP, code_bprp()
    uint8 m         extinction-corrected absolute G magnitude, code_mag()
Layers are disjoint (no star appears twice), and each carries "weight" = real Gaia stars per point,
so that the viewer can show star counts (weight) or light (weight x luminosity) on one consistent scale.
Because rows are shuffled, any prefix of a layer is a uniform random subsample,
so the viewer can stream chunks progressively and stop at any point budget.
Galactocentric frame: astropy Galactocentric defaults (R0 = 8.122 kpc, z_sun = 20.8 pc).
Output axes are (X, Z, -Y) so that +y is the north Galactic pole in three.js.
"""
import sys, os, glob, json, numpy as np, pandas as pd
import astropy.units as u
from astropy.coordinates import SkyCoord, Galactocentric

W, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(20261202)
N_GAIA = 2_000_033_276                       # rows in gaiadr4.gaia_source
LAM = 1.90                                   # Wesenheit coefficient W = G - 1.90 (BP-RP)
MU_LMC, D_LMC, D_SMC = 18.477, 49.59, 62.44  # Pietrzynski+2019, Graczyk+2020 (kpc)
CHUNK = 50_000                               # points per data file (400 kB)
FIRST = 10_000                               # the first file of every part is small: quick first paint
AG_E = 1.90                                  # A_G / E(BP-RP), same coefficient as the Wesenheit index
E_BV_TO_BPRP = 1.339                         # E(BP-RP) / E(B-V) (Casagrande & VandenBerg 2018)
GSP_MAX = 4.0                                # kpc: beyond this GSP-Phot distances are biased short (checked against RR Lyrae)
summary = {"layers": {}}


def load(d):
    fs = sorted(glob.glob(f"{W}/{d}/part*.csv"))
    return pd.concat([pd.read_csv(f, low_memory=False) for f in fs], ignore_index=True)


def galcen(l, b, dist_kpc):
    c = SkyCoord(l=np.asarray(l) * u.deg, b=np.asarray(b) * u.deg, distance=np.asarray(dist_kpc) * u.kpc, frame="galactic")
    g = c.transform_to(Galactocentric())
    return np.stack([g.x.to_value(u.kpc), g.z.to_value(u.kpc), -g.y.to_value(u.kpc)], 1)


def code_bprp(x):  # BP-RP in [-0.6, 4.5] -> 0..255
    # bluer than the hottest stars ((BP-RP)0 ~ -0.4) means corrupted BP/RP photometry (crowding, blends):
    # treat as unknown and give it a neutral, roughly solar colour instead of the extreme blue end
    x = np.asarray(x, dtype=float)
    x = np.where(x < -0.5, np.nan, x)
    return np.clip(np.round((np.nan_to_num(x, nan=0.8) + 0.6) / 5.1 * 255), 0, 255).astype(np.uint8)


def code_mag(M):  # absolute mag in [-10, 16] -> 255..0 (brighter = larger)
    return np.clip(np.round((16 - np.nan_to_num(M, nan=8.0)) / 26 * 255), 0, 255).astype(np.uint8)


METHODS = ["parallax", "gspphot", "pl", "geometry", "cluster", "hip"]   # distance method of a part


def add_part(layer, xyz, c, m, weight, method, meta=None):
    """Write one part of a layer: points sharing a sampling weight and a distance method.
    Chunks: a small first one (fast first paint), then CHUNK-sized ones; rows shuffled so any prefix is a uniform subsample."""
    xyz, c, m = np.asarray(xyz, float), np.asarray(c, np.uint8), np.asarray(m, np.uint8)
    n = len(xyz)
    if n == 0: return
    p = rng.permutation(n); xyz, c, m = xyz[p], c[p], m[p]
    lo = xyz.min(0); hi = xyz.max(0); span = np.maximum(hi - lo, 1e-6)
    q = np.round((xyz - lo) / span * 65534 - 32767).astype(np.int16)
    rec = np.zeros(n, dtype=[("p", "<i2", 3), ("c", "u1"), ("m", "u1")])
    rec["p"] = q; rec["c"] = c; rec["m"] = m
    L = summary["layers"].setdefault(layer, {"parts": []})
    if meta: L.update(meta)
    pid = len(L["parts"]); files = []; k = 0
    while k < n:
        size = FIRST if k == 0 else CHUNK
        fn = f"{layer}{pid}_{len(files):02d}.bin"
        rec[k:k + size].tofile(f"{OUT}/{fn}"); files.append([fn, int(min(size, n - k))]); k += size
    Mq = 16 - m.astype(float) / 255 * 26
    L["parts"].append(dict(w=float(weight), method=method, count=int(n), lo=lo.round(5).tolist(), hi=hi.round(5).tolist(),
                           lmean=float(np.mean(10 ** (-0.4 * (Mq - 4.67)))), files=files))
    print(f"{layer:4s}/{method:9s} w={weight:7.1f} {n:>9,d} points  {len(files)} files", flush=True)


def write_layer(name, xyz, c, m, meta, method):
    meta = dict(meta); w = meta.pop("weight", 1.0)
    add_part(name, xyz, c, m, w, method, meta)


# ---------- population classes on the HR diagram ((BP-RP)0, M_G) ----------
# dwarf (main) sequence, Pecaut & Mamajek (2013) table in Gaia colours
_MS_C = np.array([-0.45, -0.35, -0.20, 0.00, 0.40, 0.82, 1.00, 1.50, 1.85, 2.20, 3.20, 4.50])
_MS_M = np.array([-5.0, -4.0, -1.3, 1.2, 2.8, 4.7, 5.6, 7.7, 8.9, 10.0, 12.5, 16.0])
POPS = ["ob", "ms", "md", "gi", "wd"]


def ms_mag(c0):
    return np.interp(c0, _MS_C, _MS_M)


def classify(c0, M):
    """ob: O/B stars on or above the upper main sequence; ms: A-K main sequence (and subgiants);
    md: M dwarfs; gi: giants (> 2.5 mag above the main sequence, redder than 0.6); wd: white dwarfs and hot subdwarfs."""
    c0 = np.nan_to_num(np.asarray(c0, float), nan=0.8); M = np.asarray(M, float)
    wd = (M > 9.0 + 3.0 * np.clip(c0, -0.5, 1.6)) & (c0 < 1.6) | ((c0 < -0.05) & (M > ms_mag(c0) + 3.0))
    gi = ~wd & (c0 > 0.6) & (M < ms_mag(c0) - 2.5)
    ob = ~wd & ~gi & (c0 < -0.05)
    md = ~wd & ~gi & (c0 >= 1.8)
    ms = ~wd & ~gi & ~ob & ~md
    return {"ob": ob, "ms": ms, "md": md, "gi": gi, "wd": wd}


def plx_corr(d):
    tpb = d.tentative_parallax_bias if "tentative_parallax_bias" in d else -0.05
    return d.parallax - pd.Series(tpb, index=d.index).fillna(-0.05)


def num(d, cols):
    for c in cols: d[c] = pd.to_numeric(d[c], errors="coerce")
    return d


# Teff -> intrinsic BP-RP (dwarf sequence, Pecaut & Mamajek 2013 table, Gaia DR2/3 colours)
_T = np.array([2600, 3000, 3550, 3850, 4440, 5280, 5770, 5920, 6510, 7220, 8100, 9700, 15700, 20600, 31400, 45000])
_C = np.array([4.30, 3.20, 2.20, 1.84, 1.47, 0.98, 0.82, 0.76, 0.59, 0.38, 0.15, 0.00, -0.13, -0.21, -0.35, -0.40])


def teff_bprp(t):
    return np.interp(np.log10(t), np.log10(_T), _C)


def in_mc_field(l, b):
    """Sky areas of the LMC (12 deg) and SMC (6 deg), where GSP-Phot distances are meaningless."""
    dl = lambda l0: ((np.asarray(l) - l0 + 180) % 360 - 180) * np.cos(np.radians(np.asarray(b)))
    return (np.hypot(dl(280.47), np.asarray(b) + 32.89) < 12) | (np.hypot(dl(302.80), np.asarray(b) + 44.30) < 6)

def lmc_geo(ra_deg, dec_deg):
    """Distance (kpc) to the LMC disc plane along a line of sight: inclined disc of van der Marel & Cioni (2001),
    i = 34.7 deg, line-of-nodes PA = 122.5 deg, centre at D_LMC."""
    ra0, de0, inc, th = np.radians(81.28), np.radians(-69.78), np.radians(34.7), np.radians(122.5)
    ra, de = np.radians(np.asarray(ra_deg, float)), np.radians(np.asarray(dec_deg, float))
    rho = np.arccos(np.clip(np.cos(de) * np.cos(de0) * np.cos(ra - ra0) + np.sin(de) * np.sin(de0), -1, 1))
    phi = np.arctan2(np.cos(de) * np.sin(ra - ra0), np.sin(de) * np.cos(de0) - np.cos(de) * np.sin(de0) * np.cos(ra - ra0))
    return D_LMC * np.cos(inc) / (np.cos(inc) * np.cos(rho) - np.sin(inc) * np.sin(rho) * np.sin(phi - th))


def mc_settle(v, depth):
    """Magellanic Cloud variables: PL distances of single stars scatter by 5-10 % (crowding and blends in particular),
    which smears each Cloud into a beam along the line of sight. Returns a mask of (generously selected) members and their
    settled distances: geometric model (LMC disc / SMC mean) + residual soft-clipped (tanh) at 2.5 robust sigma and scaled to the
    kept depth (kpc) per Cloud and class ('rr' or 'cep')."""
    out = pd.Series(np.nan, index=v.index); mem = pd.Series(False, index=v.index); info = {}
    # inner field (rc): the Cloud outnumbers halo stars at 25-110 kpc so heavily that no proper-motion cut is needed
    # (faint members have poor proper motions and would otherwise stay as a thin beam)
    for name, ra0, de0, r, rc, pm, tol, D in (("LMC", 81.28, -69.78, 15, 8, (1.85, 0.30), 1.0, None), ("SMC", 13.19, -72.83, 8, 4, (0.72, -1.23), 0.8, D_SMC)):
        sep = np.degrees(np.arccos(np.clip(np.sin(np.radians(v.dec)) * np.sin(np.radians(de0)) +
                                           np.cos(np.radians(v.dec)) * np.cos(np.radians(de0)) * np.cos(np.radians(v.ra - ra0)), -1, 1)))
        m = (sep < r) & ((np.hypot(v.pmra - pm[0], v.pmdec - pm[1]) < tol) | (sep < rc)) & (v.dist > 25) & (v.dist < 110) & ~mem
        if m.sum() < 10: continue
        dg = lmc_geo(v.ra[m], v.dec[m]) if D is None else np.full(m.sum(), D)
        res = v.dist[m].values - dg
        sig = 1.4826 * np.median(np.abs(res - np.median(res)))
        res = 2.5 * sig * np.tanh((res - np.median(res)) / (2.5 * sig))   # soft clip at 2.5 sigma: no pile-up at a hard edge
        keep = depth[name]
        f = 1.0 if keep is None else min(1.0, keep / sig)
        out[m] = dg + np.median(v.dist[m].values - dg) + res * f; mem |= m
        info[name] = dict(n=int(m.sum()), sigma_obs=round(float(sig), 2), scale=round(float(f), 3))
    return mem, out, info


# ---------- pulsating variables: period-Wesenheit distances ----------
def lmc_sel(d, ra0=81.28, de0=-69.78, pm=(1.85, 0.30), r=8, tol=0.6):
    rr_ = np.radians
    s = np.degrees(np.arccos(np.clip(np.sin(rr_(d.dec)) * np.sin(rr_(de0)) + np.cos(rr_(d.dec)) * np.cos(rr_(de0)) * np.cos(rr_(d.ra - ra0)), -1, 1)))
    return (s < r) & (np.hypot(d.pmra - pm[0], d.pmdec - pm[1]) < tol) & (d.parallax < 3 * d.parallax_error + 0.02)


def smc_sel(d):
    return lmc_sel(d, 13.19, -72.83, (0.72, -1.23), 4, 0.5)


def pw_distances(d, classes):
    """slope from LMC (geometric distance), zero point re-anchored on zero-point-corrected DR4 parallaxes of Galactic stars."""
    d = d.copy()
    d["W"] = d.int_average_g - LAM * (d.int_average_bp - d.int_average_rp)
    d["P"] = d.pf.fillna(d.p1_o)
    d = d[d.W.notna() & (d.P > 0) & d.cls.isin(classes)].copy()
    lmc = lmc_sel(d)
    mcs_ = lmc | smc_sel(d)
    fit = {}
    for c, g in d.groupby("cls"):
        gl = g[lmc[g.index]]
        x = np.log10(gl.P.values); y = gl.W.values - MU_LMC; m = np.ones(len(x), bool)
        for _ in range(6):
            a, b = np.polyfit(x[m], y[m], 1); r = y - (a * x + b); s = 1.4826 * np.median(np.abs(r[m])); m = np.abs(r) < 3 * s
        dist = 10 ** ((g.W - (a * np.log10(g.P) + b)) / 5 + 1) / 1000
        pc = g.parallax + 0.05
        near = (pc / g.parallax_error > 10) & (g.ruwe < 1.4) & ~mcs_[g.index]
        qv = (dist * pc)[near]
        dzp = 5 * np.log10(np.median(qv)) if near.sum() >= 30 else 0.0
        fit[c] = dict(slope=round(float(a), 3), zp_lmc=round(float(b), 3), dzp_mw=round(float(dzp), 3), sigma=round(float(s), 3),
                      n_lmc=int(m.sum()), n_mw=int(near.sum()))
        d.loc[g.index, "dist"] = dist * 10 ** (-dzp / 5)
        # LMC / SMC members keep the pure LMC calibration (metal-poor regime like the calibrators)
        d.loc[g.index[mcs_[g.index].values], "dist"] = dist[mcs_[g.index].values]
    d["mc"] = mcs_
    return d, fit


def colour0(d, fit):
    """Intrinsic BP-RP from an empirical period-colour relation per class.
    RR Lyrae, anomalous and type II Cepheids: Galactic stars at |b| > 45 deg, E(BP-RP) = 0.03 assumed.
    Classical Cepheids: LMC members, E(BP-RP) = 0.12 assumed (too few unreddened Galactic ones)."""
    c = d.int_average_bp - d.int_average_rp; x = np.log10(d.P); out = pd.Series(np.nan, index=d.index)
    for k, g in d.groupby("cls"):
        dc = k.startswith("DCEP")
        s = g[g.mc & lmc_sel(g)] if dc else g[(g.b.abs() > 45) & ~g.mc]
        E = 0.12 if dc else 0.03
        s = s[c[s.index].notna()]
        if len(s) < 20: s = d[d.cls.str.startswith("DCEP_FU") & d.mc]; E = 0.12   # rare modes: fall back to fundamental-mode DCEP
        xs, ys = x[s.index].values, c[s.index].values; m = np.ones(len(xs), bool)
        for _ in range(5):
            a, b = np.polyfit(xs[m], ys[m], 1); r = ys - (a * xs + b); m = np.abs(r) < 3 * 1.4826 * np.median(np.abs(r[m]))
        out[g.index] = np.clip(a * x[g.index] + b - E, 0.15, 1.6)
        fit.setdefault(k, {}).update(c0_slope=round(float(a), 3), c0_zp=round(float(b - E), 3))
    return out


rr = load("rr"); cep = load("cep")
rr["cls"] = rr.best_classification.replace({"aRRd59": "RRd", "aRRd68": "RRd"})
cep["cls"] = cep.type_best_classification + "_" + cep.mode_best_classification.str[:2]
rrd, fit_rr = pw_distances(rr, ["RRab", "RRc", "RRd"])
cpd, fit_cp = pw_distances(cep, ["DCEP_FU", "DCEP_FI", "DCEP_MU", "T2CEP_NO", "ACEP_FU", "ACEP_FI"])
rrd["c0"] = colour0(rrd, fit_rr); cpd["c0"] = colour0(cpd, fit_cp)
for v in (rrd, cpd):  # absolute G from the Wesenheit absolute magnitude and the intrinsic colour
    v["MG0"] = v.W - 5 * np.log10(v.dist * 100) + LAM * v.c0
old = pd.concat([rrd, cpd[cpd.cls.str.startswith(("T2CEP", "ACEP"))]])
old = old[(old.dist > 0.05) & (old.dist < 150)]
dc = cpd[cpd.cls.str.startswith("DCEP") & (cpd.dist > 0.05) & (cpd.dist < 100)]
var_ids = set(rr.source_id) | set(cep.source_id)

# ---------- members of globular clusters and dwarf spheroidals: undo the "fingers of God" ----------
# A cluster is a few to a few hundred pc deep, but single-star PL distances scatter by ~8 %: at 80 kpc its RR Lyrae
# smear into a needle several kpc long pointing at the Sun. Members (on the sky, in proper motion and roughly in distance)
# are written twice: as measured ("raw") and pulled to the system's own median PL distance ("sys"), keeping a depth
# equal to the members' projected spread. The viewer shows one or the other.
DSPH = [  # name, ra, dec (deg), D (kpc), r_h (arcmin), pmra, pmdec (mas/yr); McConnachie (2012), McConnachie & Venn (2021)
    ("Sculptor", 15.0392, -33.7092, 86, 11.3, 0.10, -0.16), ("Fornax", 39.9971, -34.4492, 147, 16.6, 0.38, -0.36),
    ("Draco", 260.0517, 57.9153, 76, 10.0, 0.04, -0.19), ("Ursa Minor", 227.2854, 67.2225, 76, 8.2, -0.12, 0.07),
    ("Carina", 100.4029, -50.9661, 105, 8.2, 0.53, 0.13), ("Sextans", 153.2625, -1.6147, 86, 27.8, -0.37, 0.02),
    ("Leo I", 152.1171, 12.3065, 254, 3.4, -0.05, -0.12), ("Leo II", 168.3700, 22.1517, 233, 2.6, -0.11, -0.15),
    ("Bootes I", 210.0250, 14.5000, 66, 12.6, -0.39, -1.06), ("CVn I", 202.0146, 33.5558, 218, 8.9, -0.10, -0.12)]
gcat = pd.read_csv(f"{W}/ext/gc_orbits.txt", sep=r"\s+", comment="#", header=None, usecols=range(13))
gcat.columns = ["name", "ra", "dec", "l", "b", "R", "dR", "RGC", "RV", "eRV", "pmra", "dpm", "pmdec"]
systems = [(g["name"], g.ra, g.dec, g.R, np.degrees(0.04 / g.R) * 60, g.pmra, g.pmdec) for _, g in gcat.iterrows()] + \
          [(n, ra, de, D, 4 * rh, pa, pd_) for n, ra, de, D, rh, pa, pd_ in DSPH]
old = old.reset_index(drop=True)
sys_d = pd.Series(np.nan, index=old.index); sys_of = pd.Series("", index=old.index); sys_info = []
cosd = np.cos(np.radians(old.dec))
for n, ra, de, D, rmax, pa, pd_ in systems:
    sep = np.hypot((old.ra - ra) * np.cos(np.radians(de)), old.dec - de) * 60   # arcmin (small-angle)
    m = (sep < rmax) & (np.hypot(old.pmra - pa, old.pmdec - pd_) < 0.6 + 0.02 * 4.74 * 0 + (0.5 if D < 20 else 0)) & \
        (old.dist > 0.6 * D) & (old.dist < 1.6 * D) & ~old.mc & (sys_of == "")
    if m.sum() < 3: continue
    Ds = float(np.median(old.dist[m]))
    s_obs = 1.4826 * float(np.median(np.abs(old.dist[m] - Ds))) + 1e-6
    s_proj = float(np.sqrt(np.mean((np.radians(sep[m] / 60) * Ds) ** 2)))
    f = min(1.0, s_proj / s_obs)
    sys_d[m] = Ds + (old.dist[m] - Ds) * f; sys_of[m] = n
    sys_info.append([n, int(m.sum()), round(Ds, 2), round(float(D), 2), round(f, 3)])
mem_c = sys_of != ""
print("systems with RR members:", len(sys_info), "members:", int(mem_c.sum()))
mcm, mcd, mc_info = mc_settle(old.assign(dist=old.dist.where(~mem_c, -1)), {"LMC": 1.0, "SMC": 2.5})
print("RR Magellanic settling:", mc_info)
sys_d[mcm] = mcd[mcm]; mem = mem_c | mcm
for r in sorted(sys_info, key=lambda r: -r[1])[:15]: print("  ", r)
meta = dict(weight=1.0, tracer=True, n_mc=int(old.mc.sum()), fits={**fit_rr, **{k: v for k, v in fit_cp.items() if not k.startswith("DCEP")}},
            systems=sys_info, mc_settle=mc_info)
f_ = old[~mem]
add_part("rr", galcen(f_.l, f_.b, f_.dist), code_bprp(f_.c0), code_mag(f_.MG0), 1.0, "pl", meta)
mm = old[mem]
add_part("rr", galcen(mm.l, mm.b, mm.dist), code_bprp(mm.c0), code_mag(mm.MG0), 1.0, "pl")
summary["layers"]["rr"]["parts"][-1]["alt"] = "raw"
M_sys = mm.W - 5 * np.log10(sys_d[mem] * 100) + LAM * mm.c0
add_part("rr", galcen(mm.l, mm.b, sys_d[mem]), code_bprp(mm.c0), code_mag(M_sys), 1.0, "pl")
summary["layers"]["rr"]["parts"][-1]["alt"] = "sys"
dw = [r for r in sys_info if r[0] in {d[0] for d in DSPH}]
if dw:
    rd = {d[0]: d for d in DSPH}
    cc = SkyCoord(ra=[rd[r[0]][1] for r in dw] * u.deg, dec=[rd[r[0]][2] for r in dw] * u.deg).galactic
    xyz = galcen(cc.l.deg, cc.b.deg, [r[2] for r in dw])
    summary["dwarfs"] = [[r[0], *p.round(3).tolist(), r[1]] for r, p in zip(dw, xyz)]
dc = dc.reset_index(drop=True)
cm_, cd_, cinfo = mc_settle(dc, {"LMC": 0.6, "SMC": 2.5})   # the SMC's young population is reported ~10-20 kpc deep along the line of sight; shown compressed like its RR Lyrae
print("DCEP Magellanic settling:", cinfo)
cmeta = dict(weight=1.0, tracer=True, n_mc=int(dc.mc.sum()), fits={k: v for k, v in fit_cp.items() if k.startswith("DCEP")}, mc_settle=cinfo)
x = dc[~cm_]; add_part("cep", galcen(x.l, x.b, x.dist), code_bprp(x.c0), code_mag(x.MG0), 1.0, "pl", cmeta)
x = dc[cm_]; add_part("cep", galcen(x.l, x.b, x.dist), code_bprp(x.c0), code_mag(x.MG0), 1.0, "pl")
summary["layers"]["cep"]["parts"][-1]["alt"] = "raw"
Mx = x.W - 5 * np.log10(cd_[cm_] * 100) + LAM * x.c0
add_part("cep", galcen(x.l, x.b, cd_[cm_]), code_bprp(x.c0), code_mag(Mx), 1.0, "pl")
summary["layers"]["cep"]["parts"][-1]["alt"] = "sys"

# ---------- globular clusters: DR4 proper-motion members placed at the catalogue distance ----------
cat = pd.read_csv(f"{W}/ext/gc_orbits.txt", sep=r"\s+", comment="#", header=None, usecols=range(13))
cat.columns = ["name", "ra", "dec", "l", "b", "R", "dR", "RGC", "RV", "eRV", "pmra", "dpm", "pmdec"]
norm = lambda s: "".join(ch for ch in str(s).upper() if ch.isalnum())
ebv = {}
lines = open(f"{W}/ext/mwgc.dat", encoding="latin-1").read().splitlines()
i2 = next(i for i, t in enumerate(lines) if "[Fe/H] wt  E(B-V)" in t)
for t in lines[i2 + 1:]:
    if "Part III" in t: break
    if len(t) > 30 and t[:12].strip():
        try: ebv[norm(t[:12])] = float(t[22:28])
        except ValueError: pass
alias = lambda n: norm(n.replace("Ter_", "Terzan").replace("Djor_", "Djorg").replace("2MASS-", "2MS-").replace("ESO_280-SC06", "ESO-SC06"))
counts = pd.read_csv(f"{W}/gc/counts.csv").set_index("name").n_members.to_dict() if os.path.exists(f"{W}/gc/counts.csv") else {}
parts, n_true, no_ebv, dropped = [], 0, [], []
for _, g in cat.iterrows():
    f = f"{W}/gc/{g['name']}.csv"
    if not os.path.exists(f): continue
    x = pd.read_csv(f)
    if not len(x): continue
    e = ebv.get(alias(g["name"]))
    if e is None:  # not in Harris (2010): low-latitude clusters from the blue edge of the members' colours (intrinsic ~0.6)
        e = max(0.0, float(np.nanpercentile(x.bp_rp, 5)) - 0.6) / E_BV_TO_BPRP if abs(g.b) < 15 else 0.03
        no_ebv.append([g["name"], round(e, 2)])
    if e > 1.5:   # behind > 4.5 mag of dust (A_G): Gaia's "members" there are mostly foreground stars -- leave the cluster out
        dropped.append([g["name"], round(e, 2)]); continue
    nt = max(len(x), int(counts.get(g["name"], len(x))))
    x["R"] = g.R; x["E"] = e * E_BV_TO_BPRP; x["w"] = nt / len(x); n_true += nt
    parts.append(x)
gc = pd.concat(parts, ignore_index=True)
gc = gc[~gc.source_id.isin(var_ids)]
MG = gc.phot_g_mean_mag - AG_E * gc.E - 5 * np.log10(gc.R * 100)
gc = gc[MG > -4.0]; MG = MG[gc.index]   # brighter than the red-giant tip: foreground stars or blends
gc_ids = set(gc.source_id)
# a capped cluster's points stand for more stars: fold that factor into the light (brightness code).
# Check: summed light per cluster vs Harris (2010) M_V,t -- median 0.4 mag fainter (Gaia misses the faintest members).
MG = MG - 2.5 * np.log10(gc.w)
write_layer("gc", galcen(gc.l, gc.b, gc.R), code_bprp(gc.bp_rp - gc.E), code_mag(MG),
            dict(weight=1.0, tracer=True, n_clusters=len(parts), n_members=int(n_true), reddening_estimated=no_ebv, dropped_reddened=dropped), "cluster")

# ---------- ordinary stars: two uniform random samples + all hot O/B stars, split into HR-diagram populations ----------
# Each population layer holds parts that differ in sampling weight (stars per point) and distance method.
groups = []   # (label, l, b, dist_kpc, (BP-RP)0, M_G, weight, method)
# all O/B stars with Teff > 15 000 K and parallax S/N > 10 (complete, weight 1)
d = num(load("hot2"), ["l", "b", "parallax", "parallax_error", "tentative_parallax_bias", "phot_g_mean_mag", "teff", "ebpminrp", "ruwe"])
pc = plx_corr(d); d = d[(pc / d.parallax_error > 10) & (pc > 0) & (d.teff > 15000) & (d.ruwe < 1.4) & ~d.source_id.isin(var_ids | gc_ids)]; pc = pc[d.index]
E = d.ebpminrp.fillna(0).clip(lower=0)
groups.append(("hot", d.l, d.b, 1 / pc, teff_bprp(d.teff), d.phot_g_mean_mag - AG_E * E + 5 * np.log10(pc / 100), 1.0, "parallax"))
hot_ids = set(d.source_id)

# ---------- naked-eye stars: every star brighter than G = 7, one point each ----------
# Gaia DR4 (gaia_source, plus bright_source_astrometry for the very brightest), aligned with Hipparcos (new reduction, van Leeuwen 2007)
# through the official cross-matches (gaiadr3.hipparcos2_best_neighbour -> gaiadr4.dr3_neighbourhood). Each star takes the more precise
# of its Gaia and Hipparcos parallaxes; stars missing from Gaia (too bright) come from Hipparcos alone, with G and BP-RP from V and B-V.
# Observed magnitudes and colours are kept (no extinction correction), so that seen from the Sun the layer is the real night sky.
# The random samples below drop every star brighter than G_BRIGHT (they are all here), so layers stay disjoint.
G_BRIGHT = 7.0
gb = num(pd.read_csv(f"{W}/bright/gaia_bright.csv"), ["l", "b", "ra", "dec", "parallax", "parallax_error", "tentative_parallax_bias",
                                                      "ruwe", "phot_g_mean_mag", "bp_rp"])
hp = pd.read_csv(f"{W}/bright/hip_bright.csv", dtype={"dr3_id": "Int64", "dr4_id": "Int64"})   # exact 64-bit ids (floats would round them)
bsa = pd.read_csv(f"{W}/bright/bsa.csv", dtype={"matched_source_id": "Int64"})
hp["pm_ok"] = hp.probable_match.astype(str).str.lower().isin(["true", "1", "t"])
hu = hp.drop_duplicates("hip").dropna(subset=["hra", "hde", "vmag"]).copy()   # (a few Hipparcos entries have no position)
bv = hu.b_v.fillna(0.6)
hu["Gest"] = hu.vmag - 0.01760 - 0.006860 * bv - 0.1732 * bv ** 2           # Riello et al. (2021): Johnson V, B-V -> G
hu["Cest"] = np.interp(bv, [-0.35, 0.0, 0.5, 1.0, 1.5, 2.0], [-0.5, 0.0, 0.66, 1.25, 1.95, 2.75])
# 1) official cross-match; 2) for Hipparcos stars it misses (many of the brightest), the nearest Gaia star within 60" (proper motions
# over 26 years) of similar brightness; 3) Hipparcos stars with no Gaia counterpart at all are added from Hipparcos alone
xm = hp[hp.dr4_id.notna()].sort_values(["pm_ok", "d4_dist"], ascending=[False, True]).drop_duplicates("dr4_id").drop_duplicates("hip")
link = dict(zip(xm.hip, xm.dr4_id.astype("int64")))
rest = hu[~hu.hip.isin(link)]
c1 = SkyCoord(ra=rest.hra.values * u.deg, dec=rest.hde.values * u.deg); c2 = SkyCoord(ra=gb.ra.values * u.deg, dec=gb.dec.values * u.deg)
idx, sep, _ = c1.match_to_catalog_sky(c2)
pos = (sep.arcsec < 60) & (np.abs(gb.phot_g_mean_mag.values[idx] - rest.Gest.values) < 1.0)
taken = set(link.values())
for hip_, sid in zip(rest.hip.values[pos], gb.source_id.values[idx][pos]):
    if int(sid) not in taken: link[hip_] = int(sid); taken.add(int(sid))
n_pos = int(pos.sum())
hx = hu.set_index("hip")
inv = pd.DataFrame({"source_id": list(link.values()), "hip": list(link.keys())})
inv = inv.join(hx[["vmag", "hplx", "e_hplx"]], on="hip")
g = gb[(gb.phot_g_mean_mag < G_BRIGHT) & ~gb.source_id.isin(var_ids | gc_ids | hot_ids)].copy()
g = g.merge(inv, on="source_id", how="left")
g["plx"] = plx_corr(g); g["eplx"] = g.parallax_error
bs = bsa.dropna(subset=["matched_source_id", "parallax"]).drop_duplicates("matched_source_id").set_index("matched_source_id")
k = g.source_id.isin(bs.index)
if k.any():   # the dedicated bright-star astrometry, where it is more precise
    bp_, be_ = bs.parallax.reindex(g.source_id[k]).values, bs.parallax_error.reindex(g.source_id[k]).values
    better = np.isnan(g.loc[k, "eplx"].values) | (be_ < g.loc[k, "eplx"].values)
    ix = g.index[k.values][better]; g.loc[ix, "plx"] = bp_[better]; g.loc[ix, "eplx"] = be_[better]
fg = np.where(g.plx > 0, g.eplx / g.plx, np.inf); fh = np.where(g.hplx > 0, g.e_hplx / g.hplx, np.inf)
use_h = fh < fg
g["P"] = np.where(use_h, g.hplx, g.plx); g["eP"] = np.where(use_h, g.e_hplx, g.eplx); g["meth"] = np.where(use_h, "hip", "parallax")
g["G"] = g.phot_g_mean_mag; g["C"] = g.bp_rp
ho = hu[~hu.hip.isin(link) & (hu.Gest < G_BRIGHT)].copy()
hs = SkyCoord(ra=ho.hra.values * u.deg, dec=ho.hde.values * u.deg).galactic
ho["l"] = hs.l.deg; ho["b"] = hs.b.deg; ho["P"] = ho.hplx; ho["eP"] = ho.e_hplx; ho["meth"] = "hip"; ho["source_id"] = -ho.hip
ho["G"] = ho.Gest; ho["C"] = ho.Cest
cols = ["source_id", "hip", "l", "b", "P", "eP", "G", "C", "meth"]
br = pd.concat([g[cols], ho[cols]], ignore_index=True)
bad = ~(br.P > 0) | ~(br.eP > 0)
print(f"bright: {len(g):,d} Gaia stars (Hipparcos-linked {int(g.hip.notna().sum()):,d}, {n_pos} of them by position; Hipparcos parallax used for "
      f"{int(use_h.sum()):,d}) + {len(ho):,d} from Hipparcos alone; {int(bad.sum())} without any parallax dropped", flush=True)
br = br[~bad].reset_index(drop=True)
# distance: 1/parallax; a parallax that is not significant (S/N < 3) only bounds the distance from below -- use 1 / (3 sigma)
snr = br.P / br.eP
pmas = np.where(snr >= 3, br.P, 3 * br.eP)
br["d"] = np.clip(1 / np.maximum(pmas, 0.05), 0.0013, 20.0)         # kpc
br["M"] = br.G - 5 * np.log10(br.d * 100)
print(f"bright: {len(br):,d} stars, {int((snr < 3).sum())} with parallax S/N < 3", flush=True)
for meth in ("parallax", "hip"):
    x = br[br.meth == meth]
    add_part("br", galcen(x.l, x.b, x.d), code_bprp(x.C), code_mag(x.M), 1.0, meth, dict(g_limit=G_BRIGHT, n_gaia=int(len(g)), n_hip_only=int(len(ho))))
br_ids = set(br.source_id)
# names of the brightest stars, placed where the layer puts them
STARS = {32349: "天狼星", 30438: "老人星", 71683: "南门二", 69673: "大角星", 91262: "织女星", 24608: "五车二", 24436: "参宿七", 37279: "南河三",
         7588: "水委一", 27989: "参宿四", 68702: "马腹一", 97649: "牛郎星", 60718: "十字架二", 21421: "毕宿五", 65474: "角宿一", 80763: "心宿二",
         37826: "北河三", 113368: "北落师门", 102098: "天津四", 49669: "轩辕十四", 11767: "北极星"}
hv = hx
summary["stars"] = []
for hip, name in STARS.items():
    r = br[br.hip == hip]
    if len(r): l_, b_, d_ = r.l.iloc[0], r.b.iloc[0], r.d.iloc[0]
    elif hip in hv.index and hv.hplx[hip] > 0:
        s_ = SkyCoord(ra=hv.hra[hip] * u.deg, dec=hv.hde[hip] * u.deg).galactic; l_, b_, d_ = s_.l.deg, s_.b.deg, 1 / hv.hplx[hip]
    else: print("no position for", name); continue
    summary["stars"].append([name, *galcen([l_], [b_], [d_])[0].round(5).tolist(), round(float(hv.vmag[hip]), 2) if hip in hv.index else 1.0])
print("named stars:", len(summary["stars"]), flush=True)

d = num(load("disk"), ["random_index", "l", "b", "parallax", "parallax_error", "tentative_parallax_bias", "ruwe",
                       "phot_g_mean_mag", "bp_rp", "teff", "ebpminrp", "distance_gspphot"])
d = d[d.parallax.notna() | d.distance_gspphot.notna()]
d = d[~d.source_id.isin(var_ids | gc_ids | hot_ids | br_ids) & ~(d.phot_g_mean_mag < G_BRIGHT)]
pc = plx_corr(d); poe = pc / d.parallax_error
E = d.ebpminrp.fillna(0).clip(lower=0)
good = (poe > 10) & (d.ruwe < 1.4) & (pc > 0)
# (a) 1.5 % sample (random_index < 3e7) with parallax S/N > 10 -> 1/parallax
a = d[good & (d.random_index < 30_000_000)]
dist = 1 / pc[a.index]
groups.append(("nb", a.l, a.b, dist, a.bp_rp - E[a.index], a.phot_g_mean_mag - AG_E * E[a.index] - 5 * np.log10(dist * 100),
               N_GAIA / 30_000_000, "parallax"))
hrd_c, hrd_M = (a.bp_rp - E[a.index]).values, groups[-1][5].values
# (b) the rest of a 0.3 % sample (random_index < 6e6): GSP-Phot distance (<= 4 kpc), else parallax if S/N > 5
b = d[~good & (d.random_index < 6_000_000)].copy()
gsp = b.distance_gspphot / 1000
use_gsp = gsp.notna() & (gsp <= GSP_MAX) & ~in_mc_field(b.l, b.b)
use_plx = ~use_gsp & (poe[b.index] > 5) & (pc[b.index] > 0)
for sel, method in ((use_gsp, "gspphot"), (use_plx, "parallax")):
    x = b[sel]; dd = (gsp[x.index] if method == "gspphot" else 1 / pc[x.index]).values
    Ex = E[x.index]
    groups.append(("smp", x.l, x.b, dd, x.bp_rp - Ex, x.phot_g_mean_mag - AG_E * Ex - 5 * np.log10(dd * 100), N_GAIA / 6_000_000, method))

pop_meta = {"ob": dict(n_complete_hot=int(len(hot_ids)))}
for pop in POPS:
    for label, l, bb, dist, c0, M, w, method in groups:
        # white dwarfs only from the S/N > 10 parallax samples: below the main sequence, low-S/N parallaxes
        # are dominated by overestimated parallaxes, and GSP-Phot has no white-dwarf models
        if pop == "wd" and label == "smp": continue
        cls = classify(c0, M)[pop]
        if cls.sum() == 0: continue
        l_, b_, d_, c_, M_ = (np.asarray(v)[cls] for v in (l, bb, dist, c0, M))
        add_part(pop, galcen(l_, b_, d_), code_bprp(c_), code_mag(M_), w, method, pop_meta.get(pop))

# small HR diagram for the legend: density of the 1.5 % parallax sample, coloured like the HR-diagram page
import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt; from matplotlib import colors as mcolors
XR, YR = (-0.6, 3.6), (-7.0, 16.0)
anch = [(-0.6, "#8fb0ff"), (-0.2, "#a4beff"), (0.0, "#c3d4ff"), (0.35, "#eef0ff"), (0.65, "#fffaf2"), (0.85, "#fff1dc"), (1.05, "#ffe0b5"),
        (1.45, "#ffc98a"), (1.85, "#ffb466"), (2.5, "#ff9a4a"), (3.2, "#ff7f38"), (4.0, "#ff662c")]
H, xe, ye = np.histogram2d(hrd_c, hrd_M, bins=[210, 230], range=[XR, YR]); H = H.T
v = np.clip(np.log10(1 + H) / np.log10(1 + H.max()), 0, 1) ** 0.8
xc = 0.5 * (xe[1:] + xe[:-1]); rgb = np.array([mcolors.to_rgb(c) for _, c in anch])
col = np.stack([np.interp(xc, [x for x, _ in anch], rgb[:, k]) for k in range(3)], -1)
img = np.zeros(H.shape + (4,)); img[..., :3] = col[None]; img[..., 3] = np.clip(v * 1.5, 0, 1)
fig = plt.figure(figsize=(4.2, 4.6), dpi=100); ax = fig.add_axes([0, 0, 1, 1]); ax.axis("off")
ax.imshow(img, extent=[XR[0], XR[1], YR[1], YR[0]], aspect="auto", interpolation="bilinear")
ax.set_xlim(XR); ax.set_ylim(YR[1], YR[0])
fig.savefig(f"{OUT}/hrd_legend.png", transparent=True); plt.close(fig)
cg = np.linspace(-0.6, 3.6, 85)
def poly(cs, top, bot):
    cs = np.asarray(cs); return [[round(float(c), 3), round(float(t), 2)] for c, t in zip(cs, top)] + [[round(float(c), 3), round(float(t), 2)] for c, t in zip(cs[::-1], bot[::-1])]
c1 = cg[(cg >= -0.6) & (cg <= -0.05)]; c2 = cg[(cg >= -0.05) & (cg <= 1.8)]; c3 = cg[cg >= 1.8]; c4 = cg[cg >= 0.6]; c5 = cg[cg <= 1.6]
wdtop = lambda c: np.where(c < -0.05, np.minimum(ms_mag(c) + 3.0, 9 + 3 * c), 9 + 3 * c)
summary["hrd"] = dict(xr=XR, yr=YR, img="hrd_legend.png", regions={
    "ob": poly(c1, np.full(len(c1), YR[0]), np.minimum(ms_mag(c1) + 3.0, 9 + 3 * c1)),
    "ms": poly(c2, np.where(c2 < 0.6, YR[0], ms_mag(c2) - 2.5), np.where(c2 <= 1.6, 9 + 3 * np.minimum(c2, 1.6), YR[1])),
    "md": poly(c3, ms_mag(c3) - 2.5, np.full(len(c3), YR[1])),
    "gi": poly(c4, np.full(len(c4), YR[0]), ms_mag(c4) - 2.5),
    "wd": poly(c5, wdtop(c5), np.full(len(c5), YR[1])),
    "rr": [[0.25, 0.0], [0.75, 0.0], [0.75, 1.3], [0.25, 1.3]],
    "cep": [[0.45, -6.5], [1.1, -6.5], [1.1, -2.2], [0.45, -2.2]]})

# ---------- Magellanic Clouds: DR4 membership, geometric distances ----------
m = pd.read_csv(f"{W}/mc_s.csv")
m = m[~m.source_id.isin(var_ids)]
L = m[m.probability_lmc > 0.9].copy(); S = m[m.probability_smc > 0.9].copy()
# LMC as an inclined disc (van der Marel & Cioni 2001: i = 34.7 deg, line-of-nodes PA = 122.5 deg)
L["dist"] = lmc_geo(L.ra.values, L.dec.values)
S["dist"] = D_SMC
L["E"] = 0.12; S["E"] = 0.06          # mean reddening E(BP-RP) of the LMC / SMC (E(B-V) ~ 0.09 / 0.045)
mc = pd.concat([L, S])
mcs = SkyCoord(ra=mc.ra.values * u.deg, dec=mc.dec.values * u.deg).galactic
M = mc.phot_g_mean_mag - AG_E * mc.E - 5 * np.log10(mc.dist * 100)
write_layer("mc", galcen(mcs.l.deg, mcs.b.deg, mc.dist), code_bprp(mc.bp_rp - mc.E), code_mag(M),
            dict(weight=N_GAIA / 40_000_000, n_lmc=int(len(L)), n_smc=int(len(S))), "geometry")

gxyz = galcen(cat.l, cat.b, cat.R)
summary["gc_catalogue"] = [[n, *map(lambda v: round(float(v), 3), p)] for n, p in zip(cat.name, gxyz)]
summary["sun"] = galcen([0], [0], [1e-6])[0].round(4).tolist()
# label anchors (galactic l, b in deg, distance in kpc)
_pl = {"lmc": SkyCoord(ra=81.28 * u.deg, dec=-69.78 * u.deg).galactic, "smc": SkyCoord(ra=13.19 * u.deg, dec=-72.83 * u.deg).galactic}
places = {"lmc": (_pl["lmc"].l.deg, _pl["lmc"].b.deg, D_LMC), "smc": (_pl["smc"].l.deg, _pl["smc"].b.deg, D_SMC),
          "orion": (206.0, -17.0, 0.40), "carina": (287.6, -0.6, 2.35), "cygnus": (80.2, 0.8, 1.70), "scocen": (330.0, 15.0, 0.13),
          "pleiades": (166.57, -23.52, 0.1358)}
summary["places"] = {k: galcen([v[0]], [v[1]], [v[2]])[0].round(4).tolist() for k, v in places.items()}
# well-known H II regions for the optional pink sketch (l, b in deg, distance and rough diameter in kpc; literature values)
NEB = [("猎户座大星云", 209.01, -19.38, 0.39, 0.012), ("船底座星云", 287.6, -0.65, 2.35, 0.06), ("礁湖星云", 6.05, -1.33, 1.25, 0.03),
       ("鹰状星云", 16.95, 0.79, 1.74, 0.025), ("欧米伽星云", 15.06, -0.67, 1.98, 0.02), ("北美洲星云", 85.6, -0.75, 0.795, 0.03),
       ("玫瑰星云", 206.3, -2.07, 1.5, 0.035), ("加利福尼亚星云", 160.6, -12.4, 0.45, 0.02), ("心脏星云", 134.7, 0.9, 2.1, 0.05),
       ("蜘蛛星云", 279.47, -31.67, 49.6, 0.25)]
summary["nebulae"] = [[n, *galcen([l], [b], [dd])[0].round(4).tolist(), sz] for n, l, b, dd, sz in NEB]

json.dump(summary, open(f"{OUT}/manifest.json", "w"), ensure_ascii=False, separators=(",", ":"))
print(json.dumps({k: v.get("fits") for k, v in summary["layers"].items() if "fits" in v}, indent=1))
print("GC reddening estimated from member colours (E(B-V)):", no_ebv)
print("GC left out (E(B-V) > 1.5):", dropped)
