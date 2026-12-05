"""Download SDSS DR17 spectroscopic galaxies (BOSS/eBOSS, z > 0.1) and quasars through the SkyServer SQL service.
usage: python fetch_sdss.py <workdir>          -> <workdir>/sdss/{boss,qso}_<ra>.csv
The main (Legacy) galaxy sample is taken from Tempel et al. (2017) instead (fetch_vizier.sh), which adds FoF groups.
Queries are split into RA slices so that each stays well below the service's row limit.
"""
import sys, os, time, urllib.parse, urllib.request
W = sys.argv[1]; os.makedirs(f"{W}/sdss", exist_ok=True)
URL = "https://skyserver.sdss.org/dr17/SkyServerWS/SearchTools/SqlSearch?format=csv&cmd="
Q = {
    # BOSS (LOWZ, CMASS ...) and eBOSS (LRG, ELG) galaxies
    "boss": "select ra, dec, z, survey from SpecObj where class='GALAXY' and zwarning=0 and sciencePrimary=1 "
            "and survey in ('boss','eboss') and z between 0.1 and 1.2 and ra >= {a} and ra < {b}",
    # all quasars, every survey
    "qso": "select ra, dec, z from SpecObj where class='QSO' and zwarning=0 and sciencePrimary=1 "
           "and z between 0.1 and 5.5 and ra >= {a} and ra < {b}",
}
for name, sql in Q.items():
    step = 10 if name == "boss" else 30
    for a in range(0, 360, step):
        out = f"{W}/sdss/{name}_{a:03d}.csv"
        if os.path.exists(out): continue
        for attempt in range(5):
            try:
                txt = urllib.request.urlopen(URL + urllib.parse.quote(sql.format(a=a, b=a + step)), timeout=600).read().decode()
                if not txt.startswith("#Table1"): raise RuntimeError(txt[:200])
                n = txt.count("\n") - 2
                if n >= 499_000: raise RuntimeError("row limit reached")
                open(out, "w").write(txt.split("\n", 1)[1]); print(name, a, n, flush=True); break
            except Exception as e:
                print("retry", name, a, e, flush=True); time.sleep(10 * (attempt + 1))
