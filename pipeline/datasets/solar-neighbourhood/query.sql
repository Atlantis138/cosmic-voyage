-- Fetch candidates on both sides of the final cut, which is applied to corrected parallaxes at build time.
SELECT source_id, ra, dec, parallax, parallax_error, tentative_parallax_bias, phot_g_mean_mag, bp_rp, ruwe
FROM gaiadr4.gaia_source
WHERE parallax > 9 AND parallax_over_error > 9 AND phot_g_mean_mag >= 7
  AND ruwe < 1.4 AND (bp_rp IS NOT NULL OR parallax_over_error > 18)
