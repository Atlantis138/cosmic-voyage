"""Bodies of the solar-ephemeris dataset and a minimal client of the JPL Horizons API (https://ssd-api.jpl.nasa.gov/doc/horizons.html).

Only the bodies that astronomy-engine does not cover; ids are those of src/scales/solar/bodies.ts.
"""
from __future__ import annotations

import sys
import time
import urllib.parse
import urllib.request

API = "https://ssd.jpl.nasa.gov/api/horizons.api"

# Time span of the tables: 1900-01-01 .. 2100-01-01 TDB (outside it the viewer falls back to two-body motion)
JD0, JD1 = 2415020.5, 2488069.5

# heliocentric bodies: Horizons target, node spacing (days). Spacing chosen so that the interpolation error stays near
# 1 arcsec (main belt and Halley 40 d, Kuiper belt 160 d, Sedna 320 d); see build.py's audit.
HELIO = {
    "ceres": ("1;", 40),
    "pallas": ("2;", 40),
    "vesta": ("4;", 40),
    "halley": ("DES=1P;CAP;NOFRAG", 40),
    "haumea": ("136108;", 160),
    "makemake": ("136472;", 160),
    "eris": ("136199;", 160),
    "arrokoth": ("486958;", 160),
    "sedna": ("90377;", 320),
}

# moons: Horizons target and centre (the parent's body centre)
MOONS = {
    "phobos": ("401", "500@499"),
    "deimos": ("402", "500@499"),
    "enceladus": ("602", "500@699"),
    "titan": ("606", "500@699"),
    "titania": ("703", "500@799"),
    "oberon": ("704", "500@799"),
    "triton": ("801", "500@899"),
    "charon": ("901", "500@999"),
}
MOON_STEP = "79 h"        # samples for the fit (not commensurate with any of the periods)
CHECK_HELIO = "37 d"      # independent samples for the audit, offset from the nodes
CHECK_MOON = "211 h"

# epoch of the fallback elements written into src/scales/solar/bodies.ts (used until the dataset has loaded)
FALLBACK_JD = 2461406.5   # 2027-01-01 TDB

QUOTED = {"COMMAND", "CENTER", "START_TIME", "STOP_TIME", "STEP_SIZE"}


def query(**params) -> str:
    """One Horizons request; returns the text of the answer (raises if it holds no ephemeris)."""
    p = {"format": "text", "OBJ_DATA": "NO", "CSV_FORMAT": "YES", "OUT_UNITS": "AU-D", **params}
    url = API + "?" + urllib.parse.urlencode({k: (f"'{v}'" if k in QUOTED else v) for k, v in p.items()})
    for k in range(6):
        try:
            text = urllib.request.urlopen(url, timeout=180).read().decode()
            break
        except OSError as e:  # the service sometimes resets connections: wait and retry
            print("  retry:", e, file=sys.stderr)
            time.sleep(5 * (k + 1))
    else:
        raise RuntimeError(f"Horizons did not answer: {params}")
    if "$$SOE" not in text:
        raise RuntimeError(f"Horizons returned no ephemeris for {params}:\n{text[:2000]}")
    return text


def rows(text: str) -> list[list[str]]:
    """The CSV rows between $$SOE and $$EOE."""
    body = text.split("$$SOE")[1].split("$$EOE")[0].strip()
    return [[c.strip() for c in r.split(",")] for r in body.splitlines()]
