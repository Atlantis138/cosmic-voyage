"""Run an ADQL template in source_id chunks. Template uses {lo} and {hi}.
usage: chunks2.py template.sql N outdir [workers]"""
import sys, os, time
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__)); import tap
tpl=open(sys.argv[1]).read().strip(); N=int(sys.argv[2]); outdir=sys.argv[3]; W=int(sys.argv[4]) if len(sys.argv)>4 else 3
os.makedirs(outdir, exist_ok=True)
MAX=6917528997577384320; edges=[MAX*i//N for i in range(N+1)]; edges[-1]=MAX+1
def job(i):
    out=f"{outdir}/part{i:03d}.csv"
    if os.path.exists(out) and os.path.getsize(out)>50: return
    q=tpl.replace("{lo}",str(edges[i])).replace("{hi}",str(edges[i+1]))
    for a in range(5):
        try: tap.run(q,out); return
        except SystemExit: print("retry",i,a,flush=True); time.sleep(20*(a+1))
        except Exception as e: print("exc",i,e,flush=True); time.sleep(20*(a+1))
    print("FAILED",i,flush=True)
with ThreadPoolExecutor(W) as ex: list(ex.map(job, range(N)))
print("ALLDONE",flush=True)
