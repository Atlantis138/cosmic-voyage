-- Every Gaia DR4 source within 100 pc (parallax > 10 mas) with a parallax measured to better than 10 %.
-- Stars brighter than G = 7 are left out: they are already in the naked-eye layer of the Gaia galaxy dataset.
SELECT source_id, ra, dec, parallax, parallax_error, phot_g_mean_mag, bp_rp, ruwe
FROM gaiadr4.gaia_source
WHERE parallax > 10 AND parallax_over_error > 10 AND phot_g_mean_mag >= 7
