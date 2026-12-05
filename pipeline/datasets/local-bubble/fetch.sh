#!/bin/sh
# Download the fiducial Local Bubble shell table of O'Neill et al. (2024): Harvard Dataverse doi:10.7910/DVN/INB1RB,
# file ONeill2024_LocalBubble_ShellProperties_A0.5.fits (138 MB, CC0).
# usage: sh fetch.sh <out.fits>
set -e
curl -sfL --max-time 900 -o "$1" "https://dataverse.harvard.edu/api/access/datafile/8943783"
