"""Build the pulsars dataset: every pulsar of the ATNF Pulsar Catalogue with a distance, one point each.

usage: python build.py <psrcat.db from fetch.sh> <out root>

Distance of each pulsar, in this order (the catalogue's own preference):
  1. DIST_A, a distance independent of the dispersion measure (parallax, association with a cluster, a supernova
     remnant or a galaxy, H I absorption) -> part "indep";
  2. 1 / PX, a timing or VLBI parallax measured at 3 sigma or better -> part "indep";
  3. DIST_DM, from the dispersion measure and the YMW16 model of the Galaxy's free electrons -> part "dm";
     where YMW16 gives up (it returns its 25 kpc ceiling), the NE2001 distance DIST_DM1 if it stays below that.
Pulsars with none of these are left out (they are counted in the manifest).
Position: RAJ / DECJ, or ELONG / ELAT (ecliptic J2000) where the catalogue gives only those.
Encodings: colour = log10 spin period (-3 .. 1, code 0 .. 255: millisecond pulsars at the low end); magnitude = one
fixed marker value for all (pulsars are drawn as markers: almost none is seen in visible light).
"""
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import cvlib  # noqa: E402

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
CAP_KPC = 24.99  # the models' ceiling: a distance at it means the model could not place the pulsar
MARKER_M = -3.0
EPS = np.radians(84381.4059 / 3600)  # obliquity of the ecliptic, J2000 (IERS 2003)

version, recs, cur = "", [], {}
for line in SRC.read_text(encoding="latin-1").splitlines():
    if line.startswith("#CATALOGUE"):
        version = line.split()[1]
    if line.startswith("#"):
        continue
    if line.startswith("@"):
        if cur:
            recs.append(cur)
        cur = {}
        continue
    p = line.split()
    if len(p) >= 2:
        cur[p[0]] = p[1:]
if cur:
    recs.append(cur)


def num(r, k):
    try:
        return float(r[k][0])
    except (KeyError, ValueError, IndexError):
        return None


def err(r, k):
    """Uncertainty of a value: the catalogue writes it in units of the value's last digit."""
    try:
        v, e = r[k][0], r[k][1]
        e = float(e)
    except (KeyError, ValueError, IndexError):
        return None
    m = re.match(r"^[-+]?\d*(?:\.(\d*))?(?:[eE]([-+]?\d+))?$", v)
    if not m:
        return None
    dec = len(m.group(1) or "")
    ex = int(m.group(2) or 0)
    return e * 10.0 ** (ex - dec)


def sexa(s, hours):
    parts = [float(x) for x in s.split(":")]
    v = abs(parts[0]) + sum(x / 60 ** (i + 1) for i, x in enumerate(parts[1:]))
    v = -v if s.strip().startswith("-") else v
    return v * 15 if hours else v


def radec(r):
    if "RAJ" in r and "DECJ" in r:
        return sexa(r["RAJ"][0], True), sexa(r["DECJ"][0], False)
    lon, lat = num(r, "ELONG"), num(r, "ELAT")
    if lon is None or lat is None:
        return None
    lo, la = np.radians(lon), np.radians(lat)
    x, y, z = np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)
    ye, ze = np.cos(EPS) * y - np.sin(EPS) * z, np.sin(EPS) * y + np.cos(EPS) * z
    return float(np.degrees(np.arctan2(ye, x)) % 360), float(np.degrees(np.arcsin(ze)))


rows, skipped = {"indep": [], "dm": []}, {"no_position": 0, "no_distance": 0}
for r in recs:
    pos = radec(r)
    if pos is None:
        skipped["no_position"] += 1
        continue
    d, part = num(r, "DIST_A"), "indep"
    if d is None:
        px, pe = num(r, "PX"), err(r, "PX")
        if px and pe and px > 0 and px / pe >= 3:
            d = 1 / px
    if d is None:
        part = "dm"
        for k in ("DIST_DM", "DIST_DM1"):
            v = num(r, k)
            if v and 0 < v < CAP_KPC:
                d = v
                break
    if d is None or d <= 0:
        skipped["no_distance"] += 1
        continue
    f0, p0 = num(r, "F0"), num(r, "P0")
    period = p0 or (1 / f0 if f0 else 1.0)
    rows[part].append((pos[0], pos[1], d * 1000, period))

st = cvlib.staging_dir(OUT, "pulsars")
parts = []
for method, rs in rows.items():
    a = np.array(rs, dtype=float)
    xyz = cvlib.heliocentric_to_frame(a[:, 0], a[:, 1], a[:, 2])
    col = np.clip(np.round((np.log10(a[:, 3]) + 3) / 4 * 255), 0, 255).astype(np.uint8)
    mag = np.full(len(a), int(round((16 - MARKER_M) / 26 * 255)), np.uint8)
    q, lo, hi = cvlib.quantize(xyz)
    files = cvlib.write_records(st, f"psr_{method}", q, np.stack([col, mag], 1))
    parts.append({
        "weight": 1.0, "count": len(a), "lo": lo, "hi": hi, "files": files, "method": method,
        "kind": "measured" if method == "indep" else "derived", "lmean": float(10 ** (-0.4 * (MARKER_M - 4.67))),
    })
    print(method, len(a))
cvlib.write_manifest(st, {
    "id": "pulsars",
    "record": {"stride": 8, "color": {"name": "log10_P0_s", "min": -3, "max": 1},
               "mag": {"name": "marker", "at0": 16, "at1": -10}},
    "layers": {"psr": {"parts": parts, "meta": {"catalogue_version": version, "pulsars_in_catalogue": len(recs),
                                                  "left_out": skipped, "dm_model": "YMW16, NE2001 where YMW16 hits 25 kpc"}}},
    "source": f"ATNF Pulsar Catalogue v{version} (Manchester et al. 2005, AJ 129, 1993)",
})
print("catalogue", version, "pulsars", len(recs), "left out", skipped)
print("version", cvlib.publish(st, OUT, "pulsars"))
