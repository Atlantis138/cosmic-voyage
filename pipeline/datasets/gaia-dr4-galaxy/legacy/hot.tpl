SELECT source_id, l, b, parallax, parallax_error, tentative_parallax_bias, phot_g_mean_mag, bp_rp, teff, ebpminrp, ruwe
FROM gaiadr4.gaia_source
WHERE teff > 10000 AND parallax_over_error > 5 AND ruwe < 1.4
AND source_id >= {lo} AND source_id < {hi}
