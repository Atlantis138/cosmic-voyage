"""Download the solar-ephemeris inputs from JPL Horizons into <workdir> (one text file per request).

usage: python fetch.py <workdir>
"""
import sys
import time
from pathlib import Path

from horizons import (CHECK_HELIO, CHECK_MOON, FALLBACK_JD, HELIO, JD0, JD1, MOON_STEP, MOONS, query)

W = Path(sys.argv[1] if len(sys.argv) > 1 else "work")
W.mkdir(parents=True, exist_ok=True)


def save(name: str, **params):
    f = W / f"{name}.txt"
    if f.exists():
        return
    print(name, flush=True)
    f.write_text(query(**params))
    time.sleep(1)


for body, (cmd, step) in HELIO.items():
    stop = JD0 + -(-(JD1 - JD0) // step) * step  # the first node at or after JD1
    common = dict(COMMAND=cmd, CENTER="500@10", REF_PLANE="ECLIPTIC")
    save(f"{body}.elements", **common, EPHEM_TYPE="ELEMENTS", START_TIME=f"JD{JD0}", STOP_TIME=f"JD{stop}", STEP_SIZE=f"{step} d")
    save(f"{body}.check", **common, EPHEM_TYPE="VECTORS", VEC_TABLE="1", START_TIME=f"JD{JD0 + 3.3}", STOP_TIME=f"JD{JD1}", STEP_SIZE=CHECK_HELIO)
    save(f"{body}.fallback", **common, EPHEM_TYPE="ELEMENTS", TLIST=f"{FALLBACK_JD}")

for body, (cmd, centre) in MOONS.items():
    common = dict(COMMAND=cmd, CENTER=centre, REF_PLANE="FRAME")
    save(f"{body}.vectors", **common, EPHEM_TYPE="VECTORS", VEC_TABLE="2", START_TIME=f"JD{JD0}", STOP_TIME=f"JD{JD1}", STEP_SIZE=MOON_STEP)
    save(f"{body}.check", **common, EPHEM_TYPE="VECTORS", VEC_TABLE="1", START_TIME=f"JD{JD0 + 1.37}", STOP_TIME=f"JD{JD1}", STEP_SIZE=CHECK_MOON)
    save(f"{body}.fallback", **common, EPHEM_TYPE="ELEMENTS", TLIST=f"{FALLBACK_JD}")
