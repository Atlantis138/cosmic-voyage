SELECT v.source_id, v.pf, v.p1_o, v.type_best_classification, v.mode_best_classification, v.int_average_g, v.int_average_bp, v.int_average_rp, v.metallicity,
g.ra, g.dec, g.l, g.b, g.parallax, g.parallax_error, g.pmra, g.pmdec, g.ruwe
FROM gaiadr4.vari_cepheid AS v JOIN gaiadr4.gaia_source AS g ON g.source_id = v.source_id
WHERE v.source_id >= {lo} AND v.source_id < {hi}
