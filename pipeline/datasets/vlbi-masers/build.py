"""Build the VLBI parallax overlay from Reid et al. (2019), table 1.

Usage: python build.py <vizier.tsv> <output-directory>
"""
import csv
import sys
from pathlib import Path

import numpy as np
from astropy import units as u
from astropy.coordinates import Galactocentric, SkyCoord

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import cvlib  # noqa: E402


def degrees(sexagesimal, scale=1.0):
    first, minutes, seconds = map(float, sexagesimal.split())
    angle = abs(first) + minutes / 60 + seconds / 3600
    return (-angle if sexagesimal.strip().startswith("-") else angle) * scale


src, out = map(Path, sys.argv[1:])
lines = [line for line in src.read_text().splitlines() if line.strip() and not line.startswith("#")]
rows = list(csv.DictReader([lines[0], *lines[3:]], delimiter="\t"))
if len(rows) != 199 or len({(row["RAJ2000"], row["DEJ2000"]) for row in rows}) != len(rows):
    raise ValueError("Expected all 199 distinct sources in Reid et al. (2019), table 1")

minimum_snr = 5
frame = Galactocentric(galcen_distance=-cvlib.SUN_PC[0] * u.pc, z_sun=cvlib.SUN_PC[1] * u.pc)
points = []
for row in rows:
    p, sigma = float(row["plx"]), float(row["e_plx"])
    if not np.isfinite([p, sigma]).all() or sigma <= 0:
        raise ValueError(f"Invalid parallax for {row['Name']}")
    if p < minimum_snr * sigma:
        continue
    ra = degrees(row["RAJ2000"], 15)
    dec = degrees(row["DEJ2000"])
    # Invert both parallax limits separately: the distance error is asymmetric.
    source = SkyCoord(
        ra=ra * u.deg, dec=dec * u.deg, frame="fk5", equinox="J2000",
        distance=[1000 / p, 1000 / (p + sigma), 1000 / (p - sigma)] * u.pc,
    )
    g = source.transform_to(frame).cartesian.xyz.to_value(u.pc)
    position, near, far = np.stack([g[0], g[2], -g[1]], axis=1).round(2).tolist()
    points.append({
        "name": row["Name"].strip(), "arm": row["Arm"].strip(),
        "parallax_mas": p, "parallax_error_mas": sigma,
        "position": position, "near": near, "far": far,
    })

dataset = "vlbi-masers"
staging = cvlib.staging_dir(out, dataset)
cvlib.write_manifest(staging, {
    "schema": "cosmic-voyage/masers@1", "id": dataset, "kind": "measured",
    "source": "Reid et al. (2019), ApJ 885, 131, Table 1 (VizieR J/ApJ/885/131/table1)",
    "selection": {"min_parallax_snr": minimum_snr, "catalogue_count": len(rows)},
    "points": points,
})
print(len(points), "of", len(rows), "sources;", cvlib.publish(staging, out, dataset))
