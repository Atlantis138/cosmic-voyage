"""Query Gaia DR4 members of each globular cluster (Baumgardt & Vasiliev catalogue) by cone + proper motion.
usage: gc_members.py gc_orbits.txt outdir   (at most 3000 random members per cluster; see gc_counts.py for full counts)"""
import sys, os, time, io, requests, numpy as np, pandas as pd
cat=pd.read_csv(sys.argv[1],sep=r'\s+',comment='#',header=None,usecols=range(13))
cat.columns=['name','ra','dec','l','b','R','dR','RGC','RV','eRV','pmra','dpm','pmdec']
out=sys.argv[2]; os.makedirs(out,exist_ok=True)
SYNC="https://gea.esac.esa.int/tap-server/tap/sync"
for _,g in cat.iterrows():
    f=f"{out}/{g['name']}.csv"
    if os.path.exists(f): continue
    rad=np.clip(np.degrees(0.015/g.R),2/60,20/60)          # ~15 pc, clamped to 2'-20'
    tol=max(0.4, 2.5*10/(4.74*g.R))                         # PM tolerance (mas/yr): ~2.5x internal dispersion
    q=f"""SELECT TOP 3000 source_id, ra, dec, l, b, phot_g_mean_mag, bp_rp, pmra, pmdec, parallax, parallax_error
FROM gaiadr4.gaia_source
WHERE 1=CONTAINS(POINT('ICRS',ra,dec),CIRCLE('ICRS',{g.ra},{g.dec},{rad:.5f}))
AND phot_g_mean_mag < 20.5 AND pmra BETWEEN {g.pmra-tol:.4f} AND {g.pmra+tol:.4f} AND pmdec BETWEEN {g.pmdec-tol:.4f} AND {g.pmdec+tol:.4f}
AND parallax < 1.0/{g.R} + 0.05 + 3*parallax_error
ORDER BY random_index"""
    for a in range(4):
        try:
            r=requests.post(SYNC,data=dict(REQUEST="doQuery",LANG="ADQL",FORMAT="csv",QUERY=q),timeout=300)
            if r.status_code==200 and r.text.startswith('source_id'):
                open(f,'w').write(r.text); print(g['name'], r.text.count('\n')-1, flush=True); break
            print('bad',g['name'],r.status_code,r.text[:200].replace('\n',' '),flush=True)
        except Exception as e: print('exc',g['name'],e,flush=True)
        time.sleep(15*(a+1))
print("GCDONE",flush=True)
