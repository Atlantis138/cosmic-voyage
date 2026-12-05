SELECT source_id, random_index, ra, dec, l, b, parallax, parallax_error, tentative_parallax_bias, ruwe, phot_g_mean_mag, bp_rp, ebpminrp, teff
FROM gaiadr4.gaia_source WHERE phot_g_mean_mag < 7.2
