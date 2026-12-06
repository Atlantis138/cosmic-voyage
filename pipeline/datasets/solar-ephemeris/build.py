"""Build the solar-ephemeris dataset from the Horizons answers saved by fetch.py, and audit it against Horizons.

usage: python build.py <workdir> <out root>

Two kinds of entries (docs/DATA-FORMAT.md, cosmic-voyage/ephemeris@1):
- heliocentric bodies: osculating elements (J2000 ecliptic) at evenly spaced nodes 1900-2100. The viewer propagates
  two-body motion from the nodes on either side and blends the two positions linearly, so the drift of each cancels to
  first order.
- moons: a mean orbit fitted to 200 years of Horizons positions: an ellipse in a fixed plane (the plane the orbit
  precesses about), with linear precession of node and pericentre and a quadratic mean longitude (Phobos spirals in).

The audit compares both with Horizons positions at times that are not nodes or fit samples; the results go into the
manifest, and the build fails if any body is worse than the limits below.
Also writes <workdir>/fallback.txt: elements at one epoch for src/scales/solar/bodies.ts (used until this loads).
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import cvlib  # noqa: E402
from horizons import FALLBACK_JD, HELIO, JD0, JD1, MOONS, rows  # noqa: E402

W, OUT = Path(sys.argv[1]), Path(sys.argv[2])
D = np.pi / 180
J2000 = 2451545.0
LIMIT_HELIO_ARCSEC = 10.0
LIMIT_MOON_DEG = 1.0
PARENT = {"499": "mars", "699": "saturn", "799": "uranus", "899": "neptune", "999": "pluto"}


def read(name):
    return rows((W / f"{name}.txt").read_text())


# ---------------- two-body motion (the same as the viewer's src/scales/solar/kepler.ts) ----------------
def kepler(M, e):
    E = np.where(e < 0.8, M, np.pi)
    for _ in range(50):
        E = E - (E - e * np.sin(E) - M) / (1 - e * np.cos(E))
    return E


def orbit_point(a, e, i, node, peri, M):
    """position (n, 3) in the reference frame of the elements; angles in degrees"""
    E = kepler(np.mod(M * D, 2 * np.pi), e)
    qx, qy = a * (np.cos(E) - e), a * np.sqrt(1 - e * e) * np.sin(E)
    cw, sw, cn, sn = np.cos(peri * D), np.sin(peri * D), np.cos(node * D), np.sin(node * D)
    ci, si = np.cos(i * D), np.sin(i * D)
    x1, y1 = cw * qx - sw * qy, sw * qx + cw * qy
    return np.stack([cn * x1 - sn * ci * y1, sn * x1 + cn * ci * y1, si * y1], -1)


def angle_deg(p, q):
    c = (p * q).sum(1) / np.linalg.norm(p, axis=1) / np.linalg.norm(q, axis=1)
    return np.degrees(np.arccos(np.clip(c, -1, 1)))


# ---------------- heliocentric bodies: element nodes ----------------
def helio_nodes(body):
    """(t0, step, nodes (n, 7) float32: a e i node peri M n)"""
    r = np.array([[float(x) for x in [c[0]] + c[2:14]] for c in read(f"{body}.elements")])
    # columns: JD, EC, QR, IN, OM, W, Tp, N, MA, TA, A, AD, PR
    nodes = np.stack([r[:, 10], r[:, 1], r[:, 3], r[:, 4], r[:, 5], r[:, 8], r[:, 7]], 1).astype("<f4")
    step = HELIO[body][1]
    assert np.allclose(np.diff(r[:, 0]), step), body
    return float(r[0, 0]), step, nodes


def helio_position(t0, step, nodes, t):
    """the viewer's interpolation (src/scales/solar/ephemeris.ts)"""
    st = nodes.astype(np.float64)
    u = (t - t0) / step
    j = np.clip(np.floor(u).astype(int), 0, len(st) - 2)
    w = np.clip(u - j, 0, 1)

    def prop(k):
        s = st[k]
        return orbit_point(s[:, 0], s[:, 1], s[:, 2], s[:, 3], s[:, 4], s[:, 5] + s[:, 6] * (t - (t0 + k * step)))

    return (1 - w)[:, None] * prop(j) + w[:, None] * prop(j + 1)


# ---------------- moons: fitted mean orbits ----------------
def plane_frame(p):
    """rows: x (ascending node of the plane on the ICRF equator), y, z = p; all in ICRF"""
    x = np.array([-p[1], p[0], 0.0])
    x /= np.linalg.norm(x)
    return np.stack([x, np.cross(p, x), p])


def osculating(r, v, gm):
    """a, e, i, node, longitude of pericentre, mean longitude (radians) from state vectors"""
    h = np.cross(r, v)
    hn, rn = np.linalg.norm(h, axis=1), np.linalg.norm(r, axis=1)
    ev = np.cross(v, h) / gm - r / rn[:, None]
    e = np.linalg.norm(ev, axis=1)
    a = 1 / (2 / rn - (v * v).sum(1) / gm)
    i = np.arccos(np.clip(h[:, 2] / hn, -1, 1))
    node = np.arctan2(h[:, 0], -h[:, 1])
    nv = np.stack([np.cos(node), np.sin(node), 0 * node], 1)
    u = np.arctan2((np.cross(nv, r) * h).sum(1) / hn, (nv * r).sum(1))  # argument of latitude
    w = np.arctan2((np.cross(nv, ev) * h).sum(1) / hn, (nv * ev).sum(1))  # argument of pericentre
    f = u - w
    E = 2 * np.arctan(np.sqrt((1 - e) / (1 + e)) * np.tan(f / 2))
    return a, e, i, node, node + w, node + w + E - e * np.sin(E)


def fit_moon(body):
    vec = np.array([[float(x) for x in [c[0]] + c[2:8]] for c in read(f"{body}.vectors")])
    t, r, v = vec[:, 0], vec[:, 1:4], vec[:, 4:7]
    fb = [float(x) for x in read(f"{body}.fallback")[0][2:14]]
    n0 = fb[6] * D  # mean motion (rad/day) and semi-major axis -> GM of parent + moon
    gm = n0 ** 2 * fb[9] ** 3
    # the plane the orbit precesses about: the axis of the cone traced by the orbit normal (or the mean normal when the
    # orbit hardly precesses)
    h = np.cross(r, v)
    h /= np.linalg.norm(h, axis=1)[:, None]
    hm = h.mean(0) / np.linalg.norm(h.mean(0))
    c = h - h.mean(0)
    if np.sqrt((c ** 2).sum(1).mean()) > 1e-3:
        p = np.linalg.svd(c, full_matrices=False)[2][-1]
        p = p if p @ hm > 0 else -p
    else:
        p = hm
    R = plane_frame(p)
    a, e, i, node, peri, lam = osculating(r @ R.T, v @ R.T, gm)
    # unwrap the mean longitude sample by sample (the samples are many revolutions apart)
    lu = np.empty_like(lam)
    lu[0] = lam[0]
    for k in range(1, len(lam)):
        pred = lu[k - 1] + n0 * (t[k] - t[k - 1])
        lu[k] = pred + np.mod(lam[k] - pred + np.pi, 2 * np.pi) - np.pi
    T = (t - J2000) / 36525.0
    cl = np.polyfit(T, lu, 2)
    cn = np.polyfit(T, np.unwrap(node), 1)
    cp = np.polyfit(T, np.unwrap(peri), 1)
    deg = lambda x: float(np.degrees(x))  # noqa: E731
    return {
        "parent": PARENT[MOONS[body][1].split("@")[1]],
        "pole": [float(x) for x in p],
        "a": float(a.mean()),
        "e": float(e.mean()),
        "i": deg(i.mean()),
        "node": [deg(cn[1]), deg(cn[0])],
        "peri": [deg(cp[1]), deg(cp[0])],
        "lam": [deg(cl[2]), deg(cl[1]), deg(cl[0])],
    }


def moon_position(m, t):
    T = (t - J2000) / 36525.0
    node = m["node"][0] + m["node"][1] * T
    peri = m["peri"][0] + m["peri"][1] * T
    lam = m["lam"][0] + m["lam"][1] * T + m["lam"][2] * T * T
    return orbit_point(m["a"], m["e"], m["i"], node, peri - node, lam - peri) @ plane_frame(np.array(m["pole"]))


def check(body):
    c = np.array([[float(x) for x in [r[0]] + r[2:5]] for r in read(f"{body}.check")])
    return c[:, 0], c[:, 1:4]


# ---------------- build ----------------
st = cvlib.staging_dir(OUT, "solar-ephemeris")
blocks, helio, moons, audit, fallback = [], {}, {}, {}, []
offset = 0
for body in HELIO:
    t0, step, nodes = helio_nodes(body)
    helio[body] = {"t0": t0, "step": step, "count": len(nodes), "offset": offset}
    blocks.append(nodes)
    offset += nodes.size
    t, ref = check(body)
    err = angle_deg(helio_position(t0, step, nodes, t), ref) * 3600
    audit[body] = {"samples": len(t), "max_arcsec": round(float(err.max()), 2), "rms_arcsec": round(float(np.sqrt((err ** 2).mean())), 2)}
    print(f"{body:10} {len(nodes):5} nodes  max {err.max():7.2f}\"  rms {np.sqrt((err ** 2).mean()):6.2f}\"")
    if err.max() > LIMIT_HELIO_ARCSEC:
        sys.exit(f"{body}: interpolation error {err.max():.1f} arcsec exceeds {LIMIT_HELIO_ARCSEC}")
    f = [float(x) for x in read(f"{body}.fallback")[0][2:14]]
    fallback.append(f"{body}: el: [{f[9]!r}, {f[0]!r}, {f[2]!r}, {f[3]!r}, {f[4]!r}, {f[7]!r}], epoch: {FALLBACK_JD}, periodDays: {360 / f[6]!r}")

for body in MOONS:
    m = fit_moon(body)
    moons[body] = m
    t, ref = check(body)
    err = angle_deg(moon_position(m, t), ref)
    audit[body] = {"samples": len(t), "max_deg": round(float(err.max()), 3), "rms_deg": round(float(np.sqrt((err ** 2).mean())), 3)}
    print(f"{body:10} fitted      max {err.max():7.3f} deg  rms {np.sqrt((err ** 2).mean()):6.3f} deg")
    if err.max() > LIMIT_MOON_DEG:
        sys.exit(f"{body}: fit error {err.max():.2f} deg exceeds {LIMIT_MOON_DEG}")
    f = [float(x) for x in read(f"{body}.fallback")[0][2:14]]
    fallback.append(f"{body}: el: [{f[9]!r}, {f[0]!r}, {f[2]!r}, {f[3]!r}, {f[4]!r}, {f[7]!r}], epoch: {FALLBACK_JD}, periodDays: {360 / f[6]!r}")

np.concatenate([b.ravel() for b in blocks]).astype("<f4").tofile(st / "nodes.bin")
cvlib.write_manifest(st, {
    "schema": "cosmic-voyage/ephemeris@1",
    "frame": "heliocentric-ecliptic-j2000; moons: parent-centred ICRF",
    "unit": "AU",
    "id": "solar-ephemeris",
    "kind": "measured",
    "time": "TDB",
    "range": [JD0, JD1],
    "file": "nodes.bin",
    "fields": ["a", "e", "i", "node", "peri", "M", "n"],
    "helio": helio,
    "moons": moons,
    "audit": audit,
    "source": "JPL Horizons (ssd.jpl.nasa.gov), planetary ephemeris DE441 and its satellite and small-body solutions",
})
(W / "fallback.txt").write_text("\n".join(fallback) + "\n")
print(cvlib.publish(st, OUT, "solar-ephemeris"))
