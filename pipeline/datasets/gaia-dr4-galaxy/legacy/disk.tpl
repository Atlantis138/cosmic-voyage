SELECT source_id, random_index, l, b, parallax, parallax_error, tentative_parallax_bias, ruwe, phot_g_mean_mag, bp_rp, teff, ebpminrp, distance_gspphot
FROM gaiadr4.gaia_source
WHERE random_index < 30000000 AND ((parallax_over_error > 9 AND ruwe < 1.4) OR (random_index < 6000000 AND (parallax_over_error > 4.5 OR distance_gspphot < 4000)))
AND source_id >= {lo} AND source_id < {hi}
