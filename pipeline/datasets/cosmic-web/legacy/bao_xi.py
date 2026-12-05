"""Measure the two-point correlation function of DESI DR1 LRGs (NGC) and look for the baryon acoustic feature.

usage: python bao_xi.py <workdir> <outdir>   ->  <outdir>/bao.json (merged into manifest.json by build_cosmos.py)

Data:  desi/LRG_NGC.dat.fits, desi/LRG_NGC_0.ran.fits (DR1 LSS clustering catalogues, v1.5).
Distances: the cosmology of the map (flat LCDM, H0 = 70, Omega_m = 0.3), so the feature appears at the radius it has
in the map.  Estimator: Landy & Szalay (1993), weights WEIGHT x WEIGHT_FKP, monopole in 5 Mpc bins.
Random subsamples keep the run to a few minutes; the result is a demonstration, not a cosmological measurement
(DESI's own analysis: DESI Collaboration 2024, 2025).
"""
import sys, json, numpy as np
from astropy.io import fits
from scipy.spatial import cKDTree

W, OUT = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(1)
C, H0, OM = 299792.458, 70.0, 0.3
zz = np.linspace(0, 2, 20001); E = np.sqrt(OM * (1 + zz) ** 3 + 1 - OM)
dc = np.concatenate([[0], np.cumsum(np.diff(zz) * 0.5 * (1 / E[1:] + 1 / E[:-1]))]) * C / H0

def load(fn, nmax):
    t = fits.getdata(fn, 1)
    z = np.asarray(t['Z'], float); k = (z > 0.4) & (z < 1.1)
    ra, de, z = np.radians(np.asarray(t['RA'], float)[k]), np.radians(np.asarray(t['DEC'], float)[k]), z[k]
    w = (np.asarray(t['WEIGHT'], float) * np.asarray(t['WEIGHT_FKP'], float))[k]
    if len(z) > nmax:
        s = rng.choice(len(z), nmax, replace=False); ra, de, z, w = ra[s], de[s], z[s], w[s]
    r = np.interp(z, zz, dc)
    xyz = np.stack([r * np.cos(de) * np.cos(ra), r * np.cos(de) * np.sin(ra), r * np.sin(de)], 1)
    return xyz, w

ND, NR = int(sys.argv[3]) if len(sys.argv) > 3 else 600_000, int(sys.argv[4]) if len(sys.argv) > 4 else 1_500_000
D, wd = load(f"{W}/desi/LRG_NGC.dat.fits", ND)
R, wr = load(f"{W}/desi/LRG_NGC_0.ran.fits", NR)
edges = np.arange(20, 205, 5.0)
td, tr = cKDTree(D), cKDTree(R)
def cnt(a, b, wa, wb):
    c = a.count_neighbors(b, edges, weights=(wa, wb), cumulative=False)[1:]
    return c
dd = cnt(td, td, wd, wd) / 2; rr = cnt(tr, tr, wr, wr) / 2; dr = cnt(td, tr, wd, wr)
Wd, Wr = wd.sum(), wr.sum()
nDD = dd / (0.5 * (Wd ** 2 - np.sum(wd ** 2))); nRR = rr / (0.5 * (Wr ** 2 - np.sum(wr ** 2))); nDR = dr / (Wd * Wr)
xi = (nDD - 2 * nDR + nRR) / nRR
s = 0.5 * (edges[1:] + edges[:-1])
# peak: the local maximum of s^2 xi between 120 and 170 Mpc, refined with a parabola through the three bins around it
# (a bump-plus-broadband fit is pulled around by the noise of this subsampled, unreconstructed measurement)
y = s ** 2 * xi
def peak_of(s, y):
    k = np.where((s > 120) & (s < 170))[0]; i = k[np.argmax(y[k])]
    d = y[i - 1] - 2 * y[i] + y[i + 1]
    return float(s[i] + (0.5 * (y[i - 1] - y[i + 1]) / d * (s[1] - s[0]) if d < 0 else 0))
pk = peak_of(s, y)
out = {"s": s.round(1).tolist(), "xi": xi.round(6).tolist(), "s2xi": y.round(3).tolist(), "peak": round(pk, 1),
       "n_data": int(len(D)), "n_rand": int(len(R)), "zmin": 0.4, "zmax": 1.1, "sample": "DESI DR1 LRG NGC"}
json.dump(out, open(f"{OUT}/bao.json", 'w'))
print(json.dumps(out)[:600]); print("peak", pk)
