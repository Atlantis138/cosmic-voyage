#!/bin/sh
# Download the dormant black holes of Gaia DR4 (table gaiadr4.bh_two_body_orbit, Gaia Collaboration 2026,
# "Gaia DR4: Dormant black holes discovered in binaries"): all 126 rows, every confidence level; build.py keeps the
# reliable ones.
# usage: sh fetch.sh <out bh.csv>
set -e
curl -sf --max-time 120 https://gea.esac.esa.int/tap-server/tap/sync \
  --data-urlencode REQUEST=doQuery --data-urlencode LANG=ADQL --data-urlencode FORMAT=csv \
  --data-urlencode "QUERY=SELECT source_id, gaia_black_hole_name, confidence_level, ra, dec, parallax, parallax_error, tentative_parallax_bias, m1, m2, m2_lower, m2_upper, period, eccentricity, phot_g_mean_mag, bp_rp FROM gaiadr4.bh_two_body_orbit" \
  -o "$1"
head -1 "$1"
