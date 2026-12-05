SELECT h.hip, h.vmag, h.b_v, h.v_i, h.sptype, h.ra AS hra, h.de AS hde, n.plx AS hplx, n.e_plx AS e_hplx,
  x.source_id AS dr3_id, x.angular_distance AS xm_dist, d.source_id AS dr4_id, d.probable_match, d.angular_distance AS d4_dist
FROM public.hipparcos AS h
LEFT OUTER JOIN public.hipparcos_newreduction AS n ON n.hip = h.hip
LEFT OUTER JOIN gaiadr3.hipparcos2_best_neighbour AS x ON x.original_ext_source_id = h.hip
LEFT OUTER JOIN gaiadr4.dr3_neighbourhood AS d ON d.dr3_source_id = x.source_id
WHERE h.vmag < 7.5
