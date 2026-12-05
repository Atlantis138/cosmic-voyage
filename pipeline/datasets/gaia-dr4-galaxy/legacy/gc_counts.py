"""Full DR4 member counts for globular clusters whose member sample (gc_members.py) hit the 3000-row cap.
usage: gc_counts.py gc_orbits.txt gcdir   -> writes gcdir/counts.csv (name,n_members)"""
import sys, os, time, requests, numpy as np, pandas as pd
cat = pd.read_csv(sys.argv[1], sep=r'\s+', comment='#', header=None, usecols=range(13))
cat.columns = ['name', 'ra', 'dec', 'l', 'b', 'R', 'dR', 'RGC', 'RV', 'eRV', 'pmra', 'dpm', 'pmdec']
gdir = sys.argv[2]; out = f"{gdir}/counts.csv"
done = pd.read_csv(out) if os.path.exists(out) else pd.DataFrame(columns=['name', 'n_members'])
SYNC = "https://gea.esac.esa.int/tap-server/tap/sync"
rows = done.values.tolist()
for _, g in cat.iterrows():
    f = f"{gdir}/{g['name']}.csv"
    if not os.path.exists(f) or g['name'] in set(done.name): continue
    n = sum(1 for _ in open(f)) - 1
    if n < 3000: rows.append([g['name'], n]); continue
    rad = np.clip(np.degrees(0.015 / g.R), 2 / 60, 20 / 60); tol = max(0.4, 2.5 * 10 / (4.74 * g.R))
    q = f"""SELECT COUNT(*) AS n FROM gaiadr4.gaia_source
WHERE 1=CONTAINS(POINT('ICRS',ra,dec),CIRCLE('ICRS',{g.ra},{g.dec},{rad:.5f}))
AND phot_g_mean_mag < 20.5 AND pmra BETWEEN {g.pmra-tol:.4f} AND {g.pmra+tol:.4f} AND pmdec BETWEEN {g.pmdec-tol:.4f} AND {g.pmdec+tol:.4f}
AND parallax < 1.0/{g.R} + 0.05 + 3*parallax_error"""
    for a in range(4):
        try:
            r = requests.post(SYNC, data=dict(REQUEST="doQuery", LANG="ADQL", FORMAT="csv", QUERY=q), timeout=600)
            if r.status_code == 200 and r.text.startswith('n'):
                rows.append([g['name'], int(r.text.split()[1])]); print(g['name'], rows[-1][1], flush=True); break
            print('bad', g['name'], r.status_code, r.text[:200].replace('\n', ' '), flush=True)
        except Exception as e: print('exc', g['name'], e, flush=True)
        time.sleep(15 * (a + 1))
    pd.DataFrame(rows, columns=['name', 'n_members']).to_csv(out, index=False)
pd.DataFrame(rows, columns=['name', 'n_members']).to_csv(out, index=False)
print("COUNTDONE", flush=True)
