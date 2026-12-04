import sys, time, requests, re
TAP="https://gea.esac.esa.int/tap-server/tap/async"
def run(query, out, fmt="csv", poll=10):
    r=requests.post(TAP, data=dict(REQUEST="doQuery",LANG="ADQL",FORMAT=fmt,PHASE="RUN",QUERY=query), allow_redirects=False, timeout=120)
    url=r.headers.get("Location")
    if not url: print(r.status_code, r.text[:2000]); sys.exit(1)
    print("job", url, flush=True)
    t0=time.time()
    while True:
        ph=requests.get(url+"/phase",timeout=60).text.strip()
        if ph in ("COMPLETED","ERROR","ABORTED"): break
        time.sleep(poll)
    print(ph, f"{time.time()-t0:.0f}s", flush=True)
    if ph!="COMPLETED":
        print(requests.get(url+"/error",timeout=60).text[:3000]); sys.exit(1)
    with requests.get(url+"/results/result",stream=True,timeout=600) as rr:
        with open(out,"wb") as f:
            for ch in rr.iter_content(1<<20): f.write(ch)
    print("saved", out)
if __name__=="__main__":
    run(open(sys.argv[1]).read(), sys.argv[2], *(sys.argv[3:]))
