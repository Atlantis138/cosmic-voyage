#!/bin/sh
# Download the best-fit model of the Radcliffe Wave of Konietzka et al. (2024): Harvard Dataverse
# doi:10.7910/DVN/F98QHY, file Radcliffe_Wave_best_fit_model_Konietzka2024.tab (47 kB, CC0).
# usage: sh fetch.sh <out.csv>   (format=original: the comma-separated file as deposited)
set -e
id=$(curl -sf --max-time 60 'https://dataverse.harvard.edu/api/datasets/:persistentId/?persistentId=doi:10.7910/DVN/F98QHY' \
  | python3 -c 'import json,sys;print(json.load(sys.stdin)["data"]["latestVersion"]["files"][0]["dataFile"]["id"])')
curl -sfL --max-time 300 -o "$1" "https://dataverse.harvard.edu/api/access/datafile/$id?format=original"
