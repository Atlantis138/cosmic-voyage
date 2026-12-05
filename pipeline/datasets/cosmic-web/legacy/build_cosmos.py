"""Build the binary point layers and overlays of the 3D cosmic map.

usage: python build_cosmos.py <workdir> <outdir>

<workdir> holds the downloaded catalogues (see README.md):
    vz/*.tsv            VizieR tables (fetch_vizier.sh)
    2mrs/2mrs_1175_done.dat   2MASS Redshift Survey v2.4 (morphological types for 2M++ galaxies)
    sdss/boss_*.csv, sdss/qso_*.csv   SDSS DR17 spectra (fetch_sdss.py)
    desi/bgs_groups.fits, desi/{LRG,ELG_LOPnotqso,QSO}_{NGC,SGC}.dat.fits, desi/DESIVAST_BGS_VOLLIM_VoidFinder_{NGC,SGC}.fits
The CMB texture and the BAO measurement are made by cmb_texture.py and bao_xi.py; their outputs are merged if present.

Frame.  Every position is put in one frame: Galactocentric Cartesian, in Mpc, with the three.js axes of the Gaia page
(x towards the Galactic centre as seen from the Sun, y towards the north Galactic pole, z = -y_Galactic), origin at the
centre of the Milky Way (the Sun sits 8.122 kpc from it, which matters only inside the Local Group).

Distances.  One flat LCDM cosmology for every redshift (H0 = 70 km/s/Mpc, Omega_m = 0.3): comoving distance of the
redshift in the CMB rest frame.  Catalogues built with other cosmologies (Tempel+ 2017: Planck; DESIVAST: h = 1,
Omega_m = 0.315) are converted back to redshift and then to this scale.  Close to us, where peculiar velocities are a
large fraction of the expansion velocity, redshift distances are corrected with Cosmicflows-4 group distances
(see local_fix) and the Local Group / Local Volume use measured (TRGB, Cepheid ...) distances directly.

Records.  Each layer is written in shuffled chunks of 8-byte records (as in gaia-dr4/galaxy3d):
    int16 x, y, z   position inside the part's bounding box
    uint8 c         colour: rest-frame g-r mapped from 0.1..1.1 to 0..255 (tracer layers: 128, coloured by layer)
    uint8 m         absolute magnitude M_r = -25 + m/10 (approximate r band for every survey)
"""
import sys, os, re, glob, json, numpy as np, pandas as pd
from scipy.spatial import cKDTree
from astropy.io import fits

W, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(20261204)
C = 299792.458
H0, OM = 70.0, 0.3
CHUNK, FIRST = 50_000, 10_000
SUN = np.array([-0.008122, 0.0000208, 0.0])        # three.js frame, Mpc
summary = {"layers": {}, "notes": {}}

# ---------------------------------------------------------------- cosmology
def dc_table(h0, om, zmax=1200.0):
    a = np.linspace(np.log(1), np.log(1 + zmax), 400001)        # integrate in ln(1+z): fine at low z, reaches z = 1100
    z = np.exp(a) - 1
    orad = 9.0e-5 * (70 / h0) ** 2                                 # radiation matters only near the CMB
    f = (1 + z) / np.sqrt(om * (1 + z) ** 3 + orad * (1 + z) ** 4 + (1 - om - orad))
    d = np.concatenate([[0], np.cumsum(np.diff(a) * 0.5 * (f[1:] + f[:-1]))]) * C / h0
    return z, d
ZT, DT = dc_table(H0, OM)
def dcom(z): return np.interp(z, ZT, DT)
def zof(d): return np.interp(d, DT, ZT)
ZP, DP = dc_table(67.8, 0.308)            # Tempel+ 2017 (Planck)
ZV, DV = dc_table(100.0, 0.315)           # DESIVAST (Mpc/h, h = 1)

# lookback time table for the manifest (Gyr), for the viewer's read-out
def lookback(zs):
    out = []
    for z in zs:
        zz = np.linspace(0, z, 20001)
        e = np.sqrt(OM * (1 + zz) ** 3 + 9e-5 * (1 + zz) ** 4 + 1 - OM - 9e-5)
        f = 1 / ((1 + zz) * e)
        out.append(float(np.sum(np.diff(zz) * 0.5 * (f[1:] + f[:-1])) * 977.79 / H0))
    return out

# ---------------------------------------------------------------- sky geometry
R_EQ2GAL = np.array([[-0.0548755604162154, -0.8734370902348850, -0.4838350155487132],
                     [0.4941094278755837, -0.4448296299600112, 0.7469822444972189],
                     [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669]])
def uvec_eq(ra, dec):
    ra, dec = np.radians(ra), np.radians(dec)
    return np.stack([np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)], 1)
def uvec_gal(l, b):
    l, b = np.radians(l), np.radians(b)
    return np.stack([np.cos(b) * np.cos(l), np.cos(b) * np.sin(l), np.sin(b)], 1)
def eq2gal(u): return u @ R_EQ2GAL.T
def gal_lb(ug):
    return np.degrees(np.arctan2(ug[:, 1], ug[:, 0])) % 360, np.degrees(np.arcsin(np.clip(ug[:, 2], -1, 1)))
def to3(ug, d):
    """Galactic unit vectors (heliocentric) and distances (Mpc) -> three.js Galactocentric frame."""
    x = ug * np.asarray(d)[:, None]
    return np.stack([x[:, 0], x[:, 2], -x[:, 1]], 1) + SUN
# CMB dipole (Planck 2018): 369.82 km/s towards (l, b) = (264.021, 48.253)
DIP = uvec_gal(np.array([264.021]), np.array([48.253]))[0]
def z_cmb(z_helio, ug):
    return (1 + z_helio) * (1 + 369.82 / C * (ug @ DIP)) - 1

def sexa(s, hours):
    p = s.str.split(expand=True).astype(float)
    sg = np.where(s.str.strip().str.startswith('-'), -1, 1)
    v = (p[0].abs() + p[1] / 60 + p[2] / 3600) * sg
    return v * 15 if hours else v

def rd(name):
    """VizieR ASU tab-separated table -> DataFrame (strings)."""
    lines = [l.rstrip('\n') for l in open(f"{W}/vz/{name}") if not l.startswith('#') and l.strip()]
    hdr = lines[0].split('\t')
    return pd.DataFrame([l.split('\t') for l in lines[3:]], columns=hdr)
def num(s): return pd.to_numeric(s.str.strip() if s.dtype == object else s, errors='coerce').to_numpy(float)

def match(u_a, u_b, arcsec):
    """for each row of u_b: index of the nearest u_a within `arcsec` (or -1)"""
    t = cKDTree(u_a); d, i = t.query(u_b, distance_upper_bound=2 * np.sin(np.radians(arcsec / 3600) / 2))
    i[~np.isfinite(d)] = -1
    return i

# ---------------------------------------------------------------- colours and luminosities
def code_gr(gr): return np.clip(np.round((np.asarray(gr) - 0.1) / 1.0 * 255), 0, 255).astype(np.uint8)
def code_m(M): return np.clip(np.round((np.asarray(M) + 25) * 10), 0, 255).astype(np.uint8)
def gr_of_T(T):   # Hubble T-type -> typical rest-frame g-r (Fukugita et al. 1995 colours, rounded)
    T = np.asarray(T, float)
    return np.where(np.isnan(T), 0.62, np.interp(T, [-5, -2, 1, 3, 5, 7, 10], [0.78, 0.74, 0.68, 0.60, 0.50, 0.42, 0.36]))
R_MINUS_K = 2.65  # typical r - K of nearby galaxies (used to put K-band luminosities on the common r scale)

# ---------------------------------------------------------------- finger-of-God compression
def compress(u, d, gid):
    """Shrink each group's line-of-sight spread to what its spread on the sky implies (isotropy):
    LOS rms = transverse rms / sqrt(2).  u: unit vectors, d: redshift distances (already at the group mean
    redshift scale), gid: group ids (<0 = isolated).  Returns the new distances."""
    d = d.copy(); g = gid >= 0
    if not g.any(): return d
    ids, inv = np.unique(gid[g], return_inverse=True)
    n = np.bincount(inv).astype(float)
    uu = u[g]; dd = d[g]
    cu = np.stack([np.bincount(inv, uu[:, k]) for k in range(3)], 1); cu /= np.linalg.norm(cu, axis=1)[:, None]
    dg = np.bincount(inv, dd) / n
    ang2 = 2 * (1 - np.clip(np.sum(uu * cu[inv], 1), -1, 1))           # ~ angle^2
    rperp = np.sqrt(np.bincount(inv, ang2) / n) * dg
    dl = dd - dg[inv]
    slos = np.sqrt(np.bincount(inv, dl * dl) / n)
    f = np.where((n >= 2) & (slos > 0), np.minimum(1.0, (rperp / np.sqrt(2)) / np.maximum(slos, 1e-6)), 1.0)
    d[g] = dg[inv] + dl * f[inv]
    return d

# ---------------------------------------------------------------- local distances (Cosmicflows-4)
cf4g = rd('cf4_grp.tsv')
cg = pd.DataFrame({'pgc': num(cf4g['1PGC']), 'n': num(cf4g['Ngal']), 'e': num(cf4g['e_DMav']), 'v': num(cf4g['Vcmb']),
                   'l': num(cf4g['GLON']), 'b': num(cf4g['GLAT']), 'D': num(cf4g['Dist'])}).dropna()
# group directions from the member galaxies: in the VizieR edition of the groups table ~0.4 % of the rows carry
# the coordinates of another group (the Virgo cluster, 1PGC 41220, among them), while names, velocities and distances agree
c4m = rd('cf4_gal.tsv')
um = uvec_gal(num(c4m['GLON']), num(c4m['GLAT'])); pg = num(c4m['1PGC'])
okm = np.isfinite(pg) & np.isfinite(um).all(1)
gu = pd.DataFrame(um[okm], columns=['x', 'y', 'z']).groupby(pg[okm]).sum()
gu = gu.div(np.linalg.norm(gu.values, axis=1), axis=0)
cg = cg.join(gu, on='pgc', how='inner')
good = cg[(cg.v < 4500) & (cg.v > 150) & (cg.e < 0.3) & (cg.e > 0) & (cg.D > 0.5)]
ug_cf = good[['x', 'y', 'z']].values
x_cf = ug_cf * (good.v.values / H0)[:, None]                              # redshift-space positions (Mpc)
ratio_cf = good.D.values / (good.v.values / H0)
wt_cf = np.minimum(good.n.values, 30) ** 1.5 / np.maximum(good.e.values, 0.02) ** 2   # rich, precise groups dominate
tree_cf = cKDTree(x_cf)
def local_fix(ug, v):
    """Redshift distances v/H0 corrected inside ~ 3500 km/s with a smoothed field of Cosmicflows-4 group distance /
    redshift-distance ratios (Gaussian kernel, sigma = 1.5 + 0.04 d Mpc, in redshift space).  Blends back to the plain
    redshift distance between 2000 and 3500 km/s.  Returns the multiplicative factor."""
    v = np.asarray(v, float); fac = np.ones(len(v)); sel = v < 3500
    if not sel.any(): return fac
    x = ug[sel] * (np.maximum(v[sel], 50) / H0)[:, None]
    dz = np.maximum(v[sel], 50) / H0
    sig = 1.5 + 0.04 * dz
    num_ = np.zeros(sel.sum()); den = np.zeros(sel.sum())
    nb = tree_cf.query_ball_point(x, r=3.5 * sig)
    for k, js in enumerate(nb):
        if not js: continue
        js = np.asarray(js); r2 = np.sum((x_cf[js] - x[k]) ** 2, 1)
        w = wt_cf[js] * np.exp(-0.5 * r2 / sig[k] ** 2)
        num_[k] = np.sum(w * ratio_cf[js]); den[k] = np.sum(w)
    r = np.where(den > 0, num_ / np.maximum(den, 1e-12), 1.0)
    conf = den / (den + 40.0)                                              # few / poor groups nearby -> weak correction
    blend = np.clip((3500 - v[sel]) / 1500, 0, 1)
    blend = blend * blend * (3 - 2 * blend)
    fac[sel] = 1 + (r - 1) * conf * blend
    return fac
def dist_from_z(zc, ug):
    d = dcom(zc); f = local_fix(ug, zc * C); return d * f

# ---------------------------------------------------------------- output
manifest = {"version": 1, "H0": H0, "Om": OM, "sun": SUN.tolist(), "layers": {}, "labels": [], "galaxies": []}
def write_layer(lid, parts):
    """parts: list of dicts {xyz, c, m, w, kind, ...}; writes shuffled chunks and the manifest entry"""
    out = []
    for pi, P in enumerate(parts):
        xyz = np.asarray(P['xyz'], float); n = len(xyz)
        if n == 0: continue
        o = rng.permutation(n); xyz = xyz[o]; c = np.asarray(P['c'])[o]; m = np.asarray(P['m'])[o]
        lo = xyz.min(0) - 1e-3; hi = xyz.max(0) + 1e-3
        q = np.round(((xyz - lo) / (hi - lo) - 0.5) * 2 * 32767).astype(np.int16)
        rec = np.zeros(n, dtype=[('x', '<i2'), ('y', '<i2'), ('z', '<i2'), ('c', 'u1'), ('m', 'u1')])
        rec['x'], rec['y'], rec['z'], rec['c'], rec['m'] = q[:, 0], q[:, 1], q[:, 2], c, m
        files = []; s = 0; k = 0
        while s < n:
            e = min(n, s + (FIRST if k == 0 else CHUNK))
            fn = f"{lid}{pi}_{k:02d}.bin"; rec[s:e].tofile(f"{OUT}/{fn}"); files.append([fn, e - s]); s = e; k += 1
        r = np.linalg.norm(xyz - SUN, axis=1)
        # selection table: relative number density vs distance (galaxies per unit volume, smoothed), for the
        # viewer's "distance compensation": weight = n(r_ref) / n(r), r_ref = where the sample is densest
        rmax = float(np.percentile(r, 99.9)) * 1.02
        nb = 64; hist = np.histogram(r, bins=nb, range=(0, rmax))[0].astype(float)
        edges = np.linspace(0, rmax, nb + 1); vol = (edges[1:] ** 3 - edges[:-1] ** 3)
        dens = hist / np.maximum(vol, 1e-9)
        k3 = np.array([0.25, 0.5, 0.25]); sm = dens.copy()
        for _ in range(3): sm = np.convolve(np.pad(sm, 1, mode='edge'), k3, 'valid')
        first = int(np.argmax(np.cumsum(hist) > 0.02 * n))                     # skip the near, noisy shells
        ref = np.max(sm[first:]) if P.get('selref') is None else P['selref']
        wsel = np.clip(ref / np.maximum(sm, ref / 200), 1, 200)
        wsel[:first] = 1
        out.append({"kind": P.get('kind', ''), "w": float(P.get('w', 1)), "count": int(n), "files": files, "lo": lo.tolist(), "hi": hi.tolist(),
                    "rmax": rmax, "sel": [round(float(x), 3) for x in wsel], "lmean": float(np.mean(10 ** (-0.4 * (-25 + m / 10 + 21.5)))),
                    "alt": P.get('alt')})
        summary['layers'].setdefault(lid, []).append({"kind": P.get('kind'), "n": int(n), "rmed": float(np.median(r)), "r99": float(np.percentile(r, 99))})
    manifest['layers'][lid] = {"parts": out}

def fogparts(xs, xr, gr, M, kind='z'):
    """galaxies whose position depends on the finger-of-God correction are stored twice (corrected 'sys' / raw 'raw');
    the others once, shared by both settings"""
    ch = np.linalg.norm(xs - xr, axis=1) > 0.25
    gr = np.asarray(gr); M = np.asarray(M)
    return [pack(xs[~ch], gr[~ch], M[~ch], kind=kind), pack(xs[ch], gr[ch], M[ch], kind=kind, alt='sys'),
            pack(xr[ch], gr[ch], M[ch], kind=kind, alt='raw')]

def pack(xyz, gr, M, **kw):
    d = {"xyz": xyz, "c": code_gr(gr) if gr is not None else np.full(len(xyz), 128, np.uint8),
         "m": code_m(M) if M is not None else np.full(len(xyz), code_m(-21.5), np.uint8)}
    d.update(kw); return d

# ================================================================= LOCAL GROUP (McConnachie 2012)
lg = rd('lg.tsv')
lg = lg[lg['Name'].str.strip() != 'The Galaxy'].copy()
lg_l, lg_b, lg_D = num(lg['GLON']), num(lg['GLAT']), num(lg['D']) / 1000
lg_V = num(lg['VMag']); mt = lg['MType'].str.strip()
ok = np.isfinite(lg_l) & np.isfinite(lg_D)
lg, lg_l, lg_b, lg_D, lg_V, mt = lg[ok], lg_l[ok], lg_b[ok], lg_D[ok], lg_V[ok], mt[ok]
ug_lg = uvec_gal(lg_l, lg_b)
xyz_lg = to3(ug_lg, lg_D)
T_lg = np.where(mt.str.contains('dSph|dE|E', regex=True), -3, np.where(mt.str.contains('Irr|Im|dIrr', regex=True), 9, np.where(mt.str.contains('S', regex=False), 4, 0)))
gr_lg = gr_of_T(T_lg)
M_lg = np.where(np.isfinite(lg_V), lg_V - 0.35, -8)                     # V -> r
lg_names = lg['Name'].str.strip().values
write_layer('lg', [pack(xyz_lg, gr_lg, M_lg, kind='measured')])
summary['notes']['lg'] = int(len(xyz_lg))

# ================================================================= LOCAL VOLUME (Karachentsev+ 2013, UNGC)
un = rd('ungc.tsv')
un_ra, un_de = sexa(un['RAJ2000'], True), sexa(un['DEJ2000'], False)
un_D = num(un['Dist']); un_T = num(un['TT']); un_KL = num(un['KLum']); un_B = num(un['BMag'])
ug_un = eq2gal(uvec_eq(un_ra.values, un_de.values))
# drop Local Group objects already in the McConnachie list (within 1 deg and 30 % in distance)
i = match(ug_lg, ug_un, 3600)
dup = (i >= 0) & (np.abs(un_D - np.where(i >= 0, lg_D[np.maximum(i, 0)], 0)) < 0.3 * un_D)
dup |= np.isin(un['Name'].str.strip().values, ['MESSIER031', 'MESSIER033', 'LMC', 'SMC', 'MilkyWay'])
M_un = np.where(np.isfinite(un_KL), 3.27 - 2.5 * un_KL + R_MINUS_K, np.where(np.isfinite(un_B), un_B - 1.0, -12))
keep = ~dup & np.isfinite(un_D)
xyz_un = to3(ug_un[keep], un_D[keep])
write_layer('lv', [pack(xyz_un, gr_of_T(un_T[keep]), M_un[keep], kind='measured')])
summary['notes']['lv'] = {'n': int(keep.sum()), 'dropped_as_LG': int(dup.sum())}
un_keep_u = ug_un[keep]; un_keep_D = un_D[keep]

# ================================================================= 2M++ (Lavaux & Hudson 2011)
mp = rd('2mpp.tsv')
mp_ra, mp_de = num(mp['_RA']), num(mp['_DE'])
ug_mp = eq2gal(uvec_eq(mp_ra, mp_de))
mp_K, mp_v = num(mp['Ksmag']), num(mp['Vcmb'])
mp_gid = pd.to_numeric(mp['GID'].str.strip(), errors='coerce').fillna(-1).astype(int).values
mg = rd('2mpp_grp.tsv')
grp_v = dict(zip(pd.to_numeric(mg['GID']).astype(int), num(mg['Vcmb'])))
# morphology from 2MRS (same 2MASS identifiers)
T2 = {}
for line in open(f"{W}/2mrs/2mrs_1175_done.dat"):
    if line.startswith('#'): continue
    p = line.split()
    mm = re.match(r'^(-?\d+)', p[22]); T2[p[0]] = float(mm.group(1)) if mm else np.nan
mp_T = np.array([T2.get(n.strip(), np.nan) for n in mp['Name']])
# group mean velocity -> FoG compression in redshift space, then the local correction on the group velocity
v_grp = np.array([grp_v.get(g, np.nan) if g >= 0 else np.nan for g in mp_gid])
v_ctr = np.where(np.isfinite(v_grp), v_grp, mp_v)
d_raw = dcom(np.maximum(mp_v, 30) / C)
d_ctr = dcom(np.maximum(v_ctr, 30) / C)
d_fog = compress(ug_mp, d_raw, np.where(np.isfinite(v_grp), mp_gid, -1))
fac = local_fix(ug_mp, v_ctr)
mp_d = d_fog * fac
mp_draw = d_raw * local_fix(ug_mp, np.maximum(mp_v, 30))             # uncorrected for FoG (alternative layer)
# duplicates of the Local Volume / Local Group lists: same galaxy within 2 arcmin (big nearby galaxies have offset centroids)
i_un = match(un_keep_u, ug_mp, 120); i_lg = match(ug_lg, ug_mp, 300)
dupl = (i_un >= 0) | ((i_lg >= 0) & (mp_v < 600))
# and anything the Local Volume catalogue covers: corrected distance < 9 Mpc
dupl |= mp_d < 9
dL = mp_d * (1 + mp_v / C)
M_mp = mp_K - 5 * np.log10(np.maximum(dL, 0.5) * 1e5) + R_MINUS_K
gr_mp = gr_of_T(mp_T)
k = ~dupl
write_layer('mpp', fogparts(to3(ug_mp[k], mp_d[k]), to3(ug_mp[k], mp_draw[k]), gr_mp[k], M_mp[k]))
summary['notes']['mpp'] = {'n': int(k.sum()), 'dupl': int(dupl.sum()), 'virgo_fac': float(np.median(fac[mp_gid == 1])) if (mp_gid == 1).any() else None}
mp_u_keep = ug_mp[k]; mp_v_keep = mp_v[k]

# ================================================================= Cosmicflows-4 (measured distances, for comparison)
c4 = rd('cf4_gal.tsv')
c4_l, c4_b, c4_DM, c4_e, c4_v = num(c4['GLON']), num(c4['GLAT']), num(c4['DM']), num(c4['e_DM']), num(c4['Vcmb'])
ok = np.isfinite(c4_DM)
c4_D = 10 ** ((c4_DM[ok] - 25) / 5)
write_layer('cf4', [pack(to3(uvec_gal(c4_l[ok], c4_b[ok]), c4_D), np.full(ok.sum(), 0.6), np.full(ok.sum(), -21.0), kind='measured')])
summary['notes']['cf4'] = int(ok.sum())

# ================================================================= SDSS main sample (Tempel+ 2017 groups)
sg = rd('sdss_gal.tsv')
s_ra, s_de = num(sg['RAJ2000']), num(sg['DEJ2000'])
ug_s = eq2gal(uvec_eq(s_ra, s_de))
s_z, s_cor, s_dist = num(sg['zcmb']), num(sg['Distcor']), num(sg['Dist'])
z_cor = np.interp(s_cor, DP, ZP)                     # back to an (FoG-corrected) redshift, then our distance scale
s_d = dcom(z_cor) * local_fix(ug_s, z_cor * C)
s_draw = dcom(s_z) * local_fix(ug_s, s_z * C)
s_gr = num(sg['gMAG']) - num(sg['rMAG'])
s_M = num(sg['rMAG']) - 5 * np.log10(0.678 / 0.70)
# remove galaxies already in the local layers (2M++ within 5 arcsec)
dup = match(mp_u_keep, ug_s, 5) >= 0

# ================================================================= DESI DR1 BGS (with the DR1 group catalogue)
g = fits.getdata(f"{W}/desi/bgs_groups.fits", 'GALAXIES')
d_ra, d_de = np.asarray(g['RA'], float), np.asarray(g['DEC'], float)
ug_d = eq2gal(uvec_eq(d_ra, d_de))
d_z = z_cmb(np.asarray(g['Z'], float), ug_d)
igrp = np.asarray(g['IGRP']); lgal = np.asarray(g['L_GAL'], float)
ids, inv = np.unique(igrp, return_inverse=True)
nmem = np.bincount(inv)
zg = (np.bincount(inv, lgal * d_z) / np.bincount(inv, lgal))
d_dd = dcom(d_z); d_dg = dcom(zg)[inv]
gid = np.where(nmem[inv] >= 2, inv, -1)
d_fogd = compress(ug_d, d_dd, gid)
d_fogd = d_fogd * local_fix(ug_d, zg[inv] * C)
d_rawd = d_dd * local_fix(ug_d, d_z * C)
q = np.asarray(g['QUIESCENT'], float)
d_gr = np.asarray(g['G_R'], float) - np.asarray(g['Z'], float) * np.where(q > 0.5, 1.25, 0.55)   # rough k-correction
d_M = np.asarray(g['ABS_MAG_R'], float) - 5 * np.log10(1 / 0.70)                                   # h = 1 -> h = 0.7
dupd = match(mp_u_keep, ug_d, 5) >= 0
# SDSS galaxies also in DESI (2 arcsec, |dz| < 0.003) are kept only in the DESI layer
i_sd = match(ug_d, ug_s, 2)
dup |= (i_sd >= 0) & (np.abs(s_z - np.where(i_sd >= 0, d_z[np.maximum(i_sd, 0)], 0)) < 0.003)
k = ~dup
write_layer('sdss', fogparts(to3(ug_s[k], s_d[k]), to3(ug_s[k], s_draw[k]), s_gr[k], s_M[k]))
summary['notes']['sdss'] = {'n': int(k.sum()), 'dup_2mpp_or_desi': int(dup.sum())}
k = ~dupd
write_layer('desi', fogparts(to3(ug_d[k], d_fogd[k]), to3(ug_d[k], d_rawd[k]), d_gr[k], d_M[k]))
summary['notes']['desi'] = {'n': int(k.sum()), 'dup_2mpp': int(dupd.sum()), 'groups>=2': int((nmem >= 2).sum())}
# Keep the raw flags: the release documentation describes both neighbour and photometric assignments.
if 'Z_ASSIGNED_FLAG' in g.dtype.names:
    flags, counts = np.unique(g['Z_ASSIGNED_FLAG'][k], return_counts=True)
    provenance = {str(int(flag)): int(count) for flag, count in zip(flags, counts)}
    manifest['layers']['desi']['z_assigned_flag_counts'] = provenance
    summary['notes']['desi']['z_assigned_flag_counts'] = provenance
u_bgs = ug_d

# ================================================================= deep tracers
def desi_tr(name):
    us, zs = [], []
    for cap in ['NGC', 'SGC']:
        t = fits.getdata(f"{W}/desi/{name}_{cap}.dat.fits", 1)
        u = eq2gal(uvec_eq(np.asarray(t['RA'], float), np.asarray(t['DEC'], float)))
        us.append(u); zs.append(z_cmb(np.asarray(t['Z'], float), u))
    return np.concatenate(us), np.concatenate(zs)
u_lrg, z_lrg = desi_tr('LRG'); u_elg, z_elg = desi_tr('ELG_LOPnotqso'); u_qd, z_qd = desi_tr('QSO')
def rcsv(pat):
    t = pd.concat([d for d in (pd.read_csv(f) for f in sorted(glob.glob(pat))) if len(d)], ignore_index=True)
    return t.astype({'ra': float, 'dec': float, 'z': float})
boss = rcsv(f"{W}/sdss/boss_*.csv"); qs = rcsv(f"{W}/sdss/qso_*.csv")
u_b = eq2gal(uvec_eq(boss.ra.values, boss.dec.values)); z_b = z_cmb(boss.z.values, u_b)
u_qs = eq2gal(uvec_eq(qs.ra.values, qs.dec.values)); z_qs = z_cmb(qs.z.values, u_qs)
# BOSS/eBOSS galaxies: drop those observed again by DESI (any tracer, 2 arcsec) or in the SDSS main / BGS layers
u_desi_all = np.concatenate([u_lrg, u_elg, u_bgs])
db = (match(u_desi_all, u_b, 2) >= 0) | (match(ug_s, u_b, 2) >= 0)
db |= z_b < 0.12
# quasars: one list (DESI QSO clustering sample + all SDSS quasars, DESI preferred)
dq = match(u_qd, u_qs, 2) >= 0
u_q = np.concatenate([u_qd, u_qs[~dq]]); z_q = np.concatenate([z_qd, z_qs[~dq]])
def sub(u, z, nmax):
    n = len(z)
    if n <= nmax: return u, z, 1.0
    s = rng.choice(n, nmax, replace=False); return u[s], z[s], n / nmax
NMAX = {'boss': 1_000_000, 'lrg': 1_200_000, 'elg': 800_000, 'qso': 700_000}
for lid, (u, z) in {'boss': (u_b[~db], z_b[~db]), 'lrg': (u_lrg, z_lrg), 'elg': (u_elg, z_elg), 'qso': (u_q, z_q)}.items():
    u2, z2, w = sub(u, z, NMAX[lid])
    write_layer(lid, [pack(to3(u2, dcom(z2)), None, None, kind='z', w=w)])
    summary['notes'][lid] = {'n_all': int(len(z)), 'n': int(len(z2)), 'w': w, 'zmed': float(np.median(z2)), 'zmax': float(z2.max())}

# ================================================================= voids (DESIVAST VoidFinder, holes) -> haze points
vpts = []; vmax = []
for cap in ['NGC', 'SGC']:
    h = fits.open(f"{W}/desi/DESIVAST_BGS_VOLLIM_VoidFinder_{cap}.fits")
    H = h['HOLES'].data
    x = np.stack([H['X'], H['Y'], H['Z']], 1).astype(float)              # equatorial Cartesian, Mpc/h (h = 1)
    r = np.linalg.norm(x, axis=1); ue = x / r[:, None]
    zc = np.interp(r, DV, ZV); ug = eq2gal(ue); zc = z_cmb(zc, ug)
    scale = dcom(zc) / r                                                  # local stretch to our distance scale
    cen = to3(ug, dcom(zc)); rad = H['RADIUS'].astype(float) * scale
    # points uniform inside the union of the hole spheres: Poisson numbers per hole (density RHO), each point kept
    # with probability 1 / (number of holes that contain it)
    RHO = 1 / 1400.0                                                       # points per Mpc^3
    npt = rng.poisson(RHO * 4 / 3 * np.pi * rad ** 3)
    rep = np.repeat(np.arange(len(rad)), npt)
    v = rng.normal(size=(len(rep), 3)); v /= np.linalg.norm(v, axis=1)[:, None]
    p = cen[rep] + v * (rad[rep] * rng.random(len(rep)) ** (1 / 3))[:, None]
    tr = cKDTree(cen); dd, ii = tr.query(p, k=48)
    cnt = np.sum(dd < rad[np.minimum(ii, len(rad) - 1)], 1)
    vpts.append(p[rng.random(len(p)) * np.maximum(cnt, 1) < 1])
    M = h['MAXIMALS'].data
    mu = eq2gal(uvec_eq(np.asarray(M['RA'], float), np.asarray(M['DEC'], float)))
    mz = z_cmb(np.interp(np.asarray(M['R'], float), DV, ZV), mu)
    vmax.append(np.column_stack([to3(mu, dcom(mz)), np.asarray(M['R_EFF'], float) * dcom(mz) / np.asarray(M['R'], float)]))
vp = np.concatenate(vpts)
write_layer('void', [pack(vp, None, None, kind='void')])
vmax = np.concatenate(vmax)
summary['notes']['void'] = {'holes_pts': int(len(vp)), 'voids': int(len(vmax)), 'reff_med': float(np.median(vmax[:, 3]))}

# ================================================================= filaments (Tempel+ 2014, Bisous spines in SDSS)
fp = rd('filpts.tsv')
fx, fy, fz, fD = num(fp['x']), num(fp['y']), num(fp['z']), num(fp['D'])
fid = num(fp['ID']).astype(int); fpt = num(fp['IDpt']).astype(int)
lam = np.arcsin(np.clip(-fx / fD, -1, 1)); eta = np.arctan2(fz, fy) + np.radians(32.5)
ue = np.stack([-np.sin(lam), np.cos(lam) * np.cos(eta), np.cos(lam) * np.sin(eta)], 1)   # (x, y, z) with RA measured from 95 deg
ra = (np.degrees(np.arctan2(ue[:, 1], ue[:, 0])) + 95) % 360; de = np.degrees(np.arcsin(ue[:, 2]))
ugf = eq2gal(uvec_eq(ra, de))
FIL_SCALE = os.environ.get('FIL_SCALE', 'h')                               # D in Mpc/h (Omega_m = 0.27): see README
if FIL_SCALE == 'h':
    zf, df = dc_table(100.0, 0.27); zfil = np.interp(fD, df, zf)
else:
    zfil = zof(fD)
fxyz = to3(ugf, dcom(zfil) * local_fix(ugf, zfil * C))
o = np.lexsort((fpt, fid)); fxyz, fid = fxyz[o], fid[o]
same = fid[1:] == fid[:-1]
seg = np.stack([fxyz[:-1][same], fxyz[1:][same]], 1).reshape(-1, 3)
lo, hi = seg.min(0) - 1e-3, seg.max(0) + 1e-3
qq = np.round(((seg - lo) / (hi - lo) - 0.5) * 2 * 32767).astype('<i2')
qq.tofile(f"{OUT}/filaments.bin")
manifest['filaments'] = {"file": "filaments.bin", "count": int(len(seg) // 2), "lo": lo.tolist(), "hi": hi.tolist()}
np.save(f"{W}/fil_xyz.npy", fxyz)

# ================================================================= labels
# name, RA, Dec, heliocentric cz (km/s) or measured distance (Mpc, d=...), viewing distance when clicked, near/far
# zoom bounds (Mpc, distance from the camera to its target), class
LAB = [
    # Local Group and Local Volume (measured distances)
    ('仙女座星系 M31', 10.6847, 41.2690, None, 0.765, 0.25, 0.05, 6, 'gal'),
    ('三角座星系 M33', 23.4621, 30.6599, None, 0.84, 0.12, 0.05, 3, 'gal'),
    ('大麦哲伦云', 80.894, -69.756, None, 0.0496, 0.04, 0.02, 1.2, 'gal'),
    ('小麦哲伦云', 13.187, -72.829, None, 0.0624, 0.04, 0.02, 0.8, 'gal'),
    ('半人马座 A', 201.365, -43.019, None, 3.68, 0.6, 0.3, 25, 'gal'),
    ('M81 星系群', 148.888, 69.065, None, 3.63, 0.8, 0.5, 25, 'grp'),
    ('玉夫座星系群', 11.888, -25.288, None, 3.5, 0.8, 0.5, 25, 'grp'),
    ('马菲 / IC 342 星系群', 47.0, 63.0, None, 3.3, 0.8, 0.5, 25, 'grp'),
    ('M83 · 南风车星系', 204.254, -29.866, None, 4.9, 0.6, 0.5, 25, 'gal'),
    ('风车星系 M101', 210.802, 54.349, None, 6.9, 0.6, 0.8, 25, 'gal'),
    ('狮子 I 星系群', 161.69, 11.82, None, 10.7, 1.5, 1.5, 40, 'grp'),
    # Local Supercluster and around (redshift space, corrected locally with Cosmicflows-4)
    ('室女座星系团', 187.706, 12.391, 1079, None, 8, 4, 150, 'big'),
    ('天炉座星系团', 54.621, -35.450, 1425, None, 6, 4, 120, 'cl'),
    ('波江座星系群', 54.0, -21.0, 1600, None, 6, 4, 120, 'grp'),
    ('大熊座星系团', 178.0, 49.0, 950, None, 6, 4, 120, 'cl'),
    ('本地空洞', 279.5, 18.0, 1100, None, 10, 6, 120, 'void'),
    ('半人马座星系团', 192.204, -41.311, 3418, None, 15, 20, 500, 'cl'),
    ('长蛇座星系团', 159.178, -27.528, 3777, None, 15, 20, 500, 'cl'),
    ('矩尺座星系团', 243.593, -60.872, 4871, None, 15, 20, 500, 'cl'),
    ('巨引源', 230.0, -58.0, 4600, None, 40, 40, 900, 'big'),
    ('孔雀–印第安超星系团', 304.8, -70.9, 4000, None, 25, 40, 600, 'sc'),
    ('英仙座星系团', 49.951, 41.512, 5366, None, 20, 25, 700, 'cl'),
    ('英仙–双鱼超星系团', 25.0, 33.0, 5000, None, 60, 60, 900, 'sc'),
    ('后发座星系团', 194.953, 27.981, 6925, None, 25, 25, 1200, 'big'),
    ('狮子座星系团', 176.151, 19.764, 6595, None, 20, 25, 700, 'cl'),
    ('CfA2 长城', 215.0, 29.0, 7900, None, 80, 70, 1200, 'sc'),
    ('武仙座超星系团', 241.15, 17.72, 10970, None, 60, 70, 1500, 'sc'),
    ('沙普利超星系团', 201.987, -31.496, 14390, None, 80, 70, 2000, 'big'),
    ('时钟–网罟超星系团', 67.8, -61.4, 17800, None, 80, 100, 2000, 'sc'),
    ('牧夫座空洞', 218.0, 46.0, 15600, None, 80, 100, 2000, 'void'),
    ('北冕座超星系团', 230.6, 27.7, 21600, None, 80, 120, 2500, 'sc'),
    ('斯隆长城', 195.0, 1.0, 23400, None, 150, 150, 3500, 'big'),
]
for nm, ra_, de_, cz, D, go, near, far, cls in LAB:
    ug = eq2gal(uvec_eq(np.array([ra_]), np.array([de_])))
    if D is not None: d = np.array([D])
    else:
        zc = z_cmb(np.array([cz / C]), ug); d = dcom(zc) * local_fix(ug, zc * C)
    p = to3(ug, d)[0]
    manifest['labels'].append([nm, *[round(float(v), 4) for v in p], go, near, far, cls])
# a supercluster-scale label for Laniakea (centred between the Great Attractor and the Local Group, as in Tully+ 2014)
ga = np.array(manifest['labels'][[l[0] for l in manifest['labels']].index('巨引源')][1:4])
manifest['labels'].append(['拉尼亚凯亚超星系团', *[round(float(v), 3) for v in ga * 0.55], 160, 120, 3000, 'huge'])
summary['labels'] = {l[0]: [round(np.linalg.norm(np.array(l[1:4]) - SUN), 1)] for l in manifest['labels']}

# ================================================================= large nearby galaxies drawn as discs
# name, RA, Dec, distance (Mpc), diameter (kpc), position angle of the major axis (deg E of N), inclination (deg), kind
BIG = [('M31', 10.6847, 41.2690, 0.765, 46, 38, 77, 'sb'), ('M33', 23.4621, 30.6599, 0.84, 18, 23, 55, 'sc'),
       ('LMC', 80.894, -69.756, 0.0496, 9, 122.5, 34.7, 'irr'), ('SMC', 13.187, -72.829, 0.0624, 5, 45, 60, 'irr'),
       ('M81', 148.888, 69.065, 3.63, 30, 157, 59, 'sb'), ('M101', 210.802, 54.349, 6.9, 52, 39, 18, 'sc'),
       ('M83', 204.254, -29.866, 4.9, 25, 44, 24, 'sb'), ('NGC 253', 11.888, -25.288, 3.5, 28, 52, 78, 'sc'),
       ('Cen A', 201.365, -43.019, 3.68, 30, 35, 70, 'e'), ('IC 342', 56.702, 68.096, 3.3, 30, 0, 31, 'sc'),
       ('M82', 148.968, 69.680, 3.6, 12, 65, 80, 'irr')]
for nm, ra_, de_, D, dia, pa, inc, kind in BIG:
    s = uvec_eq(np.array([ra_]), np.array([de_]))[0]
    e_n = np.array([-np.sin(np.radians(de_)) * np.cos(np.radians(ra_)), -np.sin(np.radians(de_)) * np.sin(np.radians(ra_)), np.cos(np.radians(de_))])
    e_e = np.array([-np.sin(np.radians(ra_)), np.cos(np.radians(ra_)), 0.0])
    major = np.cos(np.radians(pa)) * e_n + np.sin(np.radians(pa)) * e_e
    minor = -np.sin(np.radians(pa)) * e_n + np.cos(np.radians(pa)) * e_e
    nrm = -np.cos(np.radians(inc)) * s + np.sin(np.radians(inc)) * minor
    g3 = lambda v: (R_EQ2GAL @ v)
    pos = to3(eq2gal(s[None]), np.array([D]))[0]
    mj, nr = g3(major), g3(nrm)
    manifest['galaxies'].append([nm, *[round(float(v), 5) for v in pos], dia / 1000, kind,
                                 *[round(float(v), 5) for v in [mj[0], mj[2], -mj[1], nr[0], nr[2], -nr[1]]]])

# ================================================================= reference geometry
SGZ = uvec_gal(np.array([47.37]), np.array([6.32]))[0]; SGX = uvec_gal(np.array([137.37]), np.array([0.0]))[0]
SGY = np.cross(SGZ, SGX)
t3 = lambda v: [float(v[0]), float(v[2]), float(-v[1])]
manifest['sg'] = {"x": t3(SGX), "y": t3(SGY), "z": t3(SGZ)}               # supergalactic axes in the three.js frame
manifest['cmb_r'] = float(dcom(1089.9))
zs = [0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 1, 1.5, 2, 3, 4, 5, 7, 10, 20, 50, 100, 300, 1089.9]
manifest['ztab'] = {"z": zs, "d": [float(dcom(z)) for z in zs], "t": lookback(zs)}

# ================================================================= 2M++ density field -> supercluster isosurfaces
from scipy.ndimage import gaussian_filter
from scipy.special import gammaincc
from skimage.measure import marching_cubes
Kstar, alpha = -23.39 + 5 * np.log10(0.70), -1.09              # Kochanek+ 2001 K-band luminosity function (h = 0.7)
def lumfrac(dl, klim):
    Mlim = klim - 5 * np.log10(np.maximum(dl, 1) * 1e5)
    x = 10 ** (-0.4 * (Mlim - Kstar))
    return gammaincc(alpha + 2, x)
c125 = num(mp['c12.5'])
klim = np.where(c125 > 0, 12.5, 11.5)
pos = to3(ug_mp, mp_d)[~dupl]; dl = (mp_d * (1 + mp_v / C))[~dupl]
L = 10 ** (-0.4 * (M_mp[~dupl] - R_MINUS_K - Kstar))
f = np.maximum(lumfrac(dl, klim[~dupl]), 1 / 40)
wts = L / f
from skimage.measure import label as cc_label
B, h = 264.0, 4.0
nbin = int(2 * B / h)
rho, _ = np.histogramdd(pos, bins=nbin, range=[(-B, B)] * 3, weights=wts)
gb = (np.arange(nbin) + 0.5) * h - B
GX, GY, GZ = np.meshgrid(gb, gb, gb, indexing='ij')
Rg = np.sqrt(GX ** 2 + GY ** 2 + GZ ** 2)
bg = np.degrees(np.arcsin(np.clip(GY / np.maximum(Rg, 1e-6), -1, 1)))
valid = (Rg < 220) & (np.abs(bg) > 8) & (Rg > 8)
SIG = 5.0
rs = gaussian_filter(rho, SIG / h)
mean = rs[valid].mean()
delta = rs / mean - 1
taper = np.clip((250 - Rg) / 30, 0, 1)                         # fade out beyond the reliable depth of 2M++
delta = (delta + 1) * taper - 1
meshes = []
for lev, vmin in [(1.5, 40), (4.0, 6)]:
    m = delta > lev
    lab = cc_label(m, connectivity=1); sizes = np.bincount(lab.ravel())
    small = sizes < vmin; small[0] = False
    dd = np.where(small[lab], np.minimum(delta, lev - 1e-3), delta)
    v, fc, nrm, _ = marching_cubes(dd, level=lev, spacing=(h, h, h))
    v = v - B + h / 2
    lo, hi = v.min(0) - 1e-3, v.max(0) + 1e-3
    qv = np.round(((v - lo) / (hi - lo) - 0.5) * 2 * 32767).astype('<i2')
    fn = f"iso_{str(lev).replace('.', 'p')}.bin"
    with open(f"{OUT}/{fn}", 'wb') as fh:
        fh.write(np.array([len(v), len(fc)], '<u4').tobytes()); fh.write(qv.tobytes())
        if qv.nbytes % 4: fh.write(b'\0\0')               # faces start 4-byte aligned (Uint32Array view)
        fh.write(fc.astype('<u4').tobytes())
    meshes.append({"file": fn, "level": lev, "nv": int(len(v)), "nf": int(len(fc)), "lo": lo.tolist(), "hi": hi.tolist()})
np.save(f"{W}/delta2mpp.npy", delta.astype(np.float32))
manifest['iso'] = {"meshes": meshes, "smooth": SIG, "rmax": 220, "note": "2M++ K-band luminosity density, selection-corrected"}
summary['notes']['iso'] = [(m['level'], m['nf']) for m in meshes]

# ================================================================= extras produced by other scripts
for extra in ['bao.json', 'cmb.json']:
    pth = f"{OUT}/{extra}"
    if os.path.exists(pth): manifest[extra[:-5]] = json.load(open(pth))
json.dump(manifest, open(f"{OUT}/manifest.json", 'w'), ensure_ascii=False, separators=(',', ':'))
json.dump(summary, open(f"{W}/summary.json", 'w'), ensure_ascii=False, indent=1)
print(json.dumps(summary['notes'], ensure_ascii=False, indent=1))
tot = sum(os.path.getsize(f) for f in glob.glob(f"{OUT}/*.bin"))
print("binary total MB", tot / 1e6)
