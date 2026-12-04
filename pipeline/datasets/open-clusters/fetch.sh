#!/bin/sh
# Download the Hunt & Reffert (2023) cluster catalogue (VizieR J/A+A/673/A114, table "clusters").
# usage: sh fetch.sh <out.tsv>   (the Harvard mirror of VizieR; any VizieR mirror serves the same table)
set -e
curl -sf --max-time 300 -o "$1" \
  "https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/A%2BA/673/A114/clusters&-out.max=unlimited&-out=Name,Type,N,GLON,GLAT,dist50,logAge50,r50pc,CMDCl50,AV50"
