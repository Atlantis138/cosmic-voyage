SELECT m.source_id, m.probability_lmc, m.probability_smc, m.x_prime, m.y_prime, g.ra, g.dec, g.phot_g_mean_mag, g.bp_rp, g.pmra, g.pmdec, g.parallax, g.parallax_error, g.radial_velocity
FROM gaiadr4.lmc_smc_members AS m JOIN gaiadr4.gaia_source AS g ON g.source_id = m.source_id
WHERE g.random_index < 40000000
