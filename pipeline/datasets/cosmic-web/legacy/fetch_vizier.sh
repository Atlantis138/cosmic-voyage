#!/bin/bash
# Download the VizieR catalogues used by build_cosmos.py into <workdir>/vz/ (tab-separated, VizieR ASU format).
# The CfA mirror is used; any VizieR mirror works (vizier.cds.unistra.fr, vizier.idia.ac.za ...).
set -e
W=${1:-work}; V=${VIZIER:-https://vizier.cfa.harvard.edu/viz-bin/asu-tsv}
mkdir -p "$W/vz"
get() { # get <file> <table> <columns>
  [ -s "$W/vz/$1" ] && return
  curl -sS --retry 4 -m 1800 -o "$W/vz/$1.part" "$V?-source=$2&-out.max=unlimited&-out=$3" && mv "$W/vz/$1.part" "$W/vz/$1"
  echo "$1: $(grep -vc '^#' "$W/vz/$1") lines"
}
# McConnachie (2012): Local Group and neighbours (with distances)
get lg.tsv J/AJ/144/4/catalog 'Name,MType,RAJ2000,DEJ2000,GLON,GLAT,D,HRV,VMag,SubG,D(MW)'
# Karachentsev+ (2013) Updated Nearby Galaxy Catalog, D < 11 Mpc
get ungc.tsv J/AJ/145/101/catalog 'Name,RAJ2000,DEJ2000,Kmag,TT,HRV,Dist,f_Dist,BMag,KLum,Vlg,MD'
# Cosmicflows-4 (Tully+ 2023): galaxy and group distances
get cf4_gal.tsv J/ApJ/944/94/table2 'PGC,1PGC,T17,Vcmb,DM,e_DM,RAJ2000,DEJ2000,GLON,GLAT'
get cf4_grp.tsv J/ApJ/944/94/groups '1PGC,Ngal,DMav,e_DMav,Vcmb,GLON,GLAT,Dist,Vpec,SGX,SGY,SGZ'
# 2M++ (Lavaux & Hudson 2011): all-sky K-band redshift catalogue and its groups
get 2mpp.tsv J/MNRAS/416/2840/catalog 'Name,Ksmag,HV,Vcmb,GID,c11.5,c12.5,Cln,_RA,_DE'
get 2mpp_grp.tsv J/MNRAS/416/2840/group 'GID,GLON,GLAT,K2mag,Rich,Vcmb,sigma'
# Tully (2015) 2MASS groups (nests), for morphology-free cross-checks
get t15_nests.tsv J/AJ/149/171/table3 'all'
# Tempel+ (2017) SDSS DR12 main sample with FoF groups (finger-of-God corrected distances)
get sdss_gal.tsv J/A+A/602/A100/table1 'GalID,GroupID,Ngal,Rank,Dist.g,zobs,zcmb,Dist,Distcor,RAJ2000,DEJ2000,GLON,GLAT,gMAG,rMAG,Lr,pE,pS0,pSa,pSc'
get sdss_grp.tsv J/A+A/602/A100/table2 'GroupID,Ngal,RAJ2000,DEJ2000,zcmb,Dist.c,sig.v,M200,Lrgroup'
# Tempel+ (2014) SDSS filament spines (Bisous model)
get fil.tsv J/MNRAS/438/3465/table1 'ID,Npts,Len,Ng.5,L0.5'
get filpts.tsv J/MNRAS/438/3465/table2 'ID,IDpt,x,y,z,D,dx,dy,dz,vmap,fden,fori'
