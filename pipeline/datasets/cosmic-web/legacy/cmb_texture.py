"""Planck 2018 SMICA CMB temperature map -> equirectangular texture in Galactic coordinates.

usage: python cmb_texture.py <workdir> <outdir>   ->  <outdir>/cmb.jpg, <outdir>/cmb.json
Input: cmb/smica.fits = COM_CMB_IQU-smica_2048_R3.00_full.fits (Planck Legacy Archive, mirrored by IRSA).
Texture layout matches three.js SphereGeometry in the map's frame (y = north Galactic pole): column u in [0, 1]
is Galactic longitude l = 180 deg + 360 deg * u, row 0 is b = +90 deg.
Colour scale: the Planck "parchment" map colours, -300 .. +300 microkelvin.
"""
import sys, json, numpy as np, healpy as hp
from PIL import Image
W, OUT = sys.argv[1], sys.argv[2]
m = hp.read_map(f"{W}/cmb/smica.fits", field=0, dtype=np.float64)
m = hp.ud_grade(m, 512)                                        # 7 arcmin pixels are plenty for a 2048 x 1024 texture
m = hp.smoothing(m, fwhm=np.radians(0.25))
NX, NY = 2048, 1024
u = (np.arange(NX) + 0.5) / NX; v = (np.arange(NY) + 0.5) / NY
l = (180 + 360 * u) % 360; b = 90 - 180 * v
L, B = np.meshgrid(l, b)
T = hp.get_interp_val(m, L, B, lonlat=True) * 1e6            # K -> microkelvin
stops = [(-300, (0, 0, 255)), (-200, (0, 112, 255)), (-100, (0, 221, 255)), (0, (255, 237, 217)),
         (100, (255, 180, 0)), (200, (255, 75, 0)), (300, (100, 0, 0))]
xs = np.array([s[0] for s in stops], float); cs = np.array([s[1] for s in stops], float)
t = np.clip(T, -300, 300)
rgb = np.stack([np.interp(t, xs, cs[:, k]) for k in range(3)], -1).astype(np.uint8)
Image.fromarray(rgb).save(f"{OUT}/cmb.jpg", quality=86, optimize=True, progressive=True)
json.dump({"file": "cmb.jpg", "tmin": -300, "tmax": 300, "rms": float(np.std(T)), "source": "Planck 2018 SMICA"},
          open(f"{OUT}/cmb.json", 'w'))
print("rms uK", np.std(T))
