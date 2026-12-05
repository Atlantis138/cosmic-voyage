#!/bin/sh
# Download the ATNF Pulsar Catalogue (Manchester et al. 2005) and keep its database file psrcat.db (plain text).
# usage: sh fetch.sh <out psrcat.db>
# The package always holds the latest release; the version is the "#CATALOGUE" line at the top of psrcat.db.
set -e
tmp=$(mktemp -d)
curl -sfL --max-time 300 -o "$tmp/psrcat_pkg.tar.gz" https://www.atnf.csiro.au/research/pulsar/psrcat/downloads/psrcat_pkg.tar.gz
tar xzf "$tmp/psrcat_pkg.tar.gz" -C "$tmp" psrcat_tar/psrcat.db
mv "$tmp/psrcat_tar/psrcat.db" "$1"
rm -rf "$tmp"
head -2 "$1"
