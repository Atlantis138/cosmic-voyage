"""Download everything the star build (build.py) needs from the ESA Gaia archive, into a work folder.

usage: python fetch.py <work dir> [step ...]      (steps: see STEPS; default all, each skipped once complete)

The archive's anonymous asynchronous jobs stop at 50 000 rows and 60 s.  A result of exactly 50 000 rows is therefore
cut short, and a job that runs out of time says so: either way the source_id range is split in two and asked again,
until every piece comes back whole.  (Versions up to 2026-12-04 were built from downloads that hit this limit
unnoticed: see docs/research/2026-12-07-data-audit.md.)  Logged-in jobs have higher limits; this script works without.

Outputs (CSV, one file per source_id range, part_<lo>_<hi>.csv; a step is complete when the ranges tile the whole
source_id range, which is checked before COMPLETE is written):
  disk/    ordinary stars: two random samples (random_index < 3e7 with parallax S/N > 9; < 6e6 also with lower S/N or a
           GSP-Phot distance)
  hot/     every star with Teff > 10 000 K and parallax S/N > 5
  census/  every star with corrected parallax > ~9 mas (100 pc and a margin), G >= 7
  rr/ cep/ RR Lyrae and Cepheids with their gaia_source astrometry
  mc/      members of the Magellanic Clouds (2 % sample)
  bright/  gaia_bright.csv (G < 7.2), bsa.csv (bright_source_astrometry), hip_bright.csv (Hipparcos V < 7.5 linked to
           DR4 through gaiadr3.hipparcos2_best_neighbour and gaiadr4.dr3_neighbourhood), hip_all.csv (all of Hipparcos,
           for the constellation figures)
Globular-cluster members still come from legacy/gc_members.py and gc_counts.py (one cone per cluster).
"""
from __future__ import annotations

import io
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
import requests

TAP = "https://gea.esac.esa.int/tap-server/tap/async"
LIMIT = 50_000
MAX_ID = 6917528997577384320 + 1
HERE = Path(__file__).resolve().parent

COLS = ("source_id, ra, dec, l, b, parallax, parallax_error, tentative_parallax_bias, phot_g_mean_mag, bp_rp, ruwe, "
        "unreliable_astrometry")
RANGE_STEPS = {
    "census": (f"SELECT {COLS}, astrometric_excess_noise, visibility_periods_used, ipd_frac_multi_peak, pmra, pmdec "
               "FROM gaiadr4.gaia_source WHERE parallax > 9 AND parallax_over_error > 9 AND phot_g_mean_mag >= 7", 48),
    "hot": (f"SELECT {COLS}, teff, ebpminrp FROM gaiadr4.gaia_source "
            "WHERE teff > 10000 AND parallax_over_error > 5", 96),
    "disk": (f"SELECT {COLS}, random_index, teff, ebpminrp, distance_gspphot FROM gaiadr4.gaia_source "
             "WHERE random_index < 30000000 AND ((parallax_over_error > 9 AND ruwe < 1.4) OR "
             "(random_index < 6000000 AND (parallax_over_error > 4.5 OR distance_gspphot < 4000)))", 160),
    "rr": ("SELECT v.source_id, v.pf, v.p1_o, v.best_classification, v.int_average_g, v.int_average_bp, "
           "v.int_average_rp, v.metallicity, v.g_absorption, g.ra, g.dec, g.l, g.b, g.parallax, g.parallax_error, "
           "g.pmra, g.pmdec, g.ruwe FROM gaiadr4.vari_rrlyrae AS v JOIN gaiadr4.gaia_source AS g "
           "ON g.source_id = v.source_id WHERE 1 = 1", 12, "v.source_id"),
    "cep": ("SELECT v.source_id, v.pf, v.p1_o, v.type_best_classification, v.mode_best_classification, "
            "v.int_average_g, v.int_average_bp, v.int_average_rp, v.metallicity, g.ra, g.dec, g.l, g.b, g.parallax, "
            "g.parallax_error, g.pmra, g.pmdec, g.ruwe FROM gaiadr4.vari_cepheid AS v JOIN gaiadr4.gaia_source AS g "
            "ON g.source_id = v.source_id WHERE 1 = 1", 4, "v.source_id"),
    "mc": ("SELECT m.source_id, m.probability_lmc, m.probability_smc, g.ra, g.dec, g.phot_g_mean_mag, g.bp_rp, "
           "g.pmra, g.pmdec, g.parallax, g.parallax_error FROM gaiadr4.lmc_smc_members AS m "
           "JOIN gaiadr4.gaia_source AS g ON g.source_id = m.source_id WHERE g.random_index < 40000000", 24,
           "m.source_id"),
}


class TimedOut(Exception):
    pass


def run(query: str) -> pd.DataFrame:
    """One asynchronous job; raises TimedOut when the archive stopped it at its time limit."""
    for attempt in range(8):
        try:
            r = requests.post(TAP, data=dict(REQUEST="doQuery", LANG="ADQL", FORMAT="csv", PHASE="RUN", QUERY=query),
                              allow_redirects=False, timeout=120)
            url = r.headers.get("Location")
            if not url:
                raise RuntimeError(f"no job ({r.status_code}): {r.text[:200]}")
            while True:
                ph = requests.get(url + "/phase", timeout=60).text.strip()
                if ph in ("COMPLETED", "ERROR", "ABORTED"):
                    break
                time.sleep(3)
            if ph != "COMPLETED":
                err = requests.get(url + "/error", timeout=60).text
                if "execution time" in err or "canceling statement" in err:
                    raise TimedOut()
                raise RuntimeError(err[:300])
            res = requests.get(url + "/results/result", timeout=600)
            res.raise_for_status()
            return pd.read_csv(io.StringIO(res.text), low_memory=False)
        except TimedOut:
            raise
        except Exception as e:  # queue full, network: wait and try again
            print("  retry", attempt, str(e)[:120], flush=True)
            time.sleep(15 * (attempt + 1))
    raise RuntimeError("gave up: " + query[:200])


def range_step(work: Path, name: str, tpl: str, n: int, col: str = "source_id", workers: int = 3):
    out = work / name
    out.mkdir(parents=True, exist_ok=True)
    if (out / "COMPLETE").exists():
        return
    todo = [(MAX_ID * i // n, MAX_ID * (i + 1) // n) for i in range(n)]

    def covered():
        return sorted(tuple(int(x) for x in p.stem.split("_")[1:3]) for p in out.glob("part_*_*.csv"))

    done = covered()

    def job(rng):
        lo, hi = rng
        f = out / f"part_{lo:019d}_{hi:019d}.csv"
        if f.exists():
            return []
        inner = [(a, b) for a, b in done if lo <= a and b <= hi]
        if inner:  # split before an interruption: ask only for the gaps
            gaps, at = [], lo
            for a, b in inner:
                if a > at:
                    gaps.append((at, a))
                at = max(at, b)
            if at < hi:
                gaps.append((at, hi))
            return gaps
        q = f"{tpl} AND {col} >= {lo} AND {col} < {hi}"
        try:
            d = run(q)
        except TimedOut:
            d = None
        if d is None or len(d) >= LIMIT:
            mid = (lo + hi) // 2
            print(f"  {name}: split {lo}..{hi} ({'time' if d is None else 'rows'})", flush=True)
            return [(lo, mid), (mid, hi)]
        tmp = f.with_suffix(".tmp")
        d.to_csv(tmp, index=False)
        tmp.rename(f)
        return []

    with ThreadPoolExecutor(workers) as ex:
        while todo:
            todo = [r for more in ex.map(job, todo) for r in more]
    # every range must be covered exactly once
    rs = covered()
    at = 0
    for a, b in rs:
        if a != at:
            raise RuntimeError(f"{name}: ranges do not tile at {at} / {a}")
        at = b
    if at != MAX_ID:
        raise RuntimeError(f"{name}: ranges end at {at}")
    print(f"{name}: {len(rs)} pieces, {sum(len(pd.read_csv(p, usecols=[0])) for p in out.glob('part_*.csv')):,d} rows")
    (out / "COMPLETE").write_text("ok\n")


def bright_step(work: Path):
    out = work / "bright"
    out.mkdir(parents=True, exist_ok=True)
    if not (out / "gaia_bright.csv").exists():
        d = run(f"SELECT {COLS}, random_index, teff, ebpminrp FROM gaiadr4.gaia_source WHERE phot_g_mean_mag < 7.2")
        assert len(d) < LIMIT
        d.to_csv(out / "gaia_bright.csv", index=False)
    if not (out / "bsa.csv").exists():
        d = run("SELECT source_id, matched_source_id, ra, dec, l, b, parallax, parallax_error, ruwe, ref_epoch "
                "FROM gaiadr4.bright_source_astrometry")
        assert len(d) < LIMIT
        d.to_csv(out / "bsa.csv", index=False)
    if not (out / "hip_all.csv").exists():
        parts = [run("SELECT h.hip, h.vmag, h.b_v, h.v_i, h.sptype, h.ra AS hra, h.de AS hde FROM public.hipparcos AS h "
                     f"WHERE h.hip >= {lo} AND h.hip < {lo + 40000}") for lo in (0, 40000, 80000)]
        nr = [run(f"SELECT hip, plx AS hplx, e_plx AS e_hplx FROM public.hipparcos_newreduction WHERE hip >= {lo} "
                  f"AND hip < {lo + 40000}") for lo in (0, 40000, 80000)]
        h = pd.concat(parts).merge(pd.concat(nr), on="hip", how="left")
        h.to_csv(out / "hip_all.csv", index=False)
    if not (out / "hip_bright.csv").exists():
        h = pd.read_csv(out / "hip_all.csv")
        h = h[h.vmag < 7.5]
        bn = []
        for lo in range(0, MAX_ID, MAX_ID // 4 + 1):
            bn.append(run("SELECT source_id AS dr3_id, original_ext_source_id AS hip, angular_distance AS xm_dist "
                          f"FROM gaiadr3.hipparcos2_best_neighbour WHERE source_id >= {lo} AND source_id < {lo + MAX_ID // 4 + 1}"))
        assert all(len(x) < LIMIT for x in bn)
        bn = pd.concat(bn)
        bn["hip"] = pd.to_numeric(bn.hip, errors="coerce")
        h = h.merge(bn, on="hip", how="left")
        ids = h.dr3_id.dropna().astype("int64").unique().tolist()
        nb = []
        for i in range(0, len(ids), 800):
            q = ("SELECT dr3_source_id AS dr3_id, source_id AS dr4_id, probable_match, angular_distance AS d4_dist "
                 f"FROM gaiadr4.dr3_neighbourhood WHERE dr3_source_id IN ({','.join(map(str, ids[i:i + 800]))})")
            nb.append(run(q))
        nb = pd.concat(nb)
        h["dr3_id"] = h.dr3_id.astype("Int64")
        h = h.merge(nb.astype({"dr3_id": "Int64", "dr4_id": "Int64"}), on="dr3_id", how="left")
        h.to_csv(out / "hip_bright.csv", index=False)
    print("bright: done")


def main():
    work = Path(sys.argv[1])
    steps = sys.argv[2:] or ["bright", *RANGE_STEPS]
    os.environ.setdefault("REQUESTS_CA_BUNDLE", "/root/.ccr/ca-bundle.crt")
    for s in steps:
        print("==", s, flush=True)
        if s == "bright":
            bright_step(work)
        else:
            tpl, n, *col = RANGE_STEPS[s]
            range_step(work, s, tpl, n, *(col or ["source_id"]))
    print("FETCH_DONE")


if __name__ == "__main__":
    main()
