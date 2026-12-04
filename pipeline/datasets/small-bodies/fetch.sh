#!/bin/sh
# Download osculating orbital elements from the JPL Small-Body Database query API into <workdir>.
# usage: sh fetch.sh <workdir>
set -e
W=${1:-work}; mkdir -p "$W"
B="https://ssd-api.jpl.nasa.gov/sbdb_query.api"; F="full_name,a,e,i,om,w,ma,epoch,H,class"
# numbered asteroids brighter than H = 15.5 (roughly larger than 3-6 km)
curl -s -G "$B" --data-urlencode "fields=$F" --data-urlencode "sb-kind=a" --data-urlencode "sb-ns=n" \
  --data-urlencode 'sb-cdata={"AND":["H|LT|15.5"]}' -o "$W/main.json"
# every Jupiter Trojan, centaur and trans-Neptunian object, numbered or not
curl -s -G "$B" --data-urlencode "fields=$F" --data-urlencode "sb-kind=a" --data-urlencode "sb-class=TNO,CEN,TJN" -o "$W/outer.json"
