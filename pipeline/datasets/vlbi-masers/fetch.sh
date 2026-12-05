#!/bin/sh
# Fetch Reid et al. (2019), table 1, from the CDS VizieR mirror.
set -eu
curl -fLsS --retry 3 -G 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv' \
  --data-urlencode '-source=J/ApJ/885/131/table1' \
  --data-urlencode '-out=Name,RAJ2000,DEJ2000,plx,e_plx,Arm' \
  --data-urlencode '-out.max=unlimited' -o "$1"
