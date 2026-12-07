"""Build the `radcliffe-wave` dataset: the best-fit model of the Radcliffe Wave (Konietzka et al. 2024).

usage: python datasets/radcliffe-wave/build.py <Radcliffe_Wave_best_fit_model_Konietzka2024 (csv)> <out dir>

The source is 1500 points along the fitted wave in heliocentric Galactic Cartesian coordinates (x to the Galactic
centre, y to l = 90, z to the north Galactic pole; pc) with the model's present vertical velocity vz (km/s).  Every
fifth point is kept (the curve is smooth on that scale) and written relative to the Sun in the axes of the common
frame (cvlib.galactic_vec_to_frame, D65), like the shell of `local-bubble` (docs/DATA-FORMAT.md, `cosmic-voyage/curve@1`).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from cvlib import galactic_vec_to_frame, publish, staging_dir  # noqa: E402

DATASET = "radcliffe-wave"
EVERY = 5


def main(src: str, out: str):
    t = pd.read_csv(src, sep=None, engine="python")
    if list(t.columns[:4]) != ["x", "y", "z", "vz"]:
        raise ValueError(f"unexpected columns {list(t.columns)}")
    idx = np.unique(np.r_[np.arange(0, len(t), EVERY), len(t) - 1])
    t = t.iloc[idx]
    xyz = galactic_vec_to_frame(np.stack([t["x"], t["y"], t["z"]], axis=1))
    pts = np.column_stack([xyz, t["vz"]])
    seg = np.linalg.norm(np.diff(pts[:, :3], axis=0), axis=1)
    d = np.linalg.norm(pts[:, :3], axis=1)
    root = Path(out)
    stage = staging_dir(root, DATASET)
    manifest = {
        "schema": "cosmic-voyage/curve@1",
        "frame": "sun-relative",
        "unit": "pc",
        "id": DATASET,
        "kind": "derived",
        "columns": ["x", "y", "z", "vz_kms"],
        "points": [[round(float(v), 1) for v in p] for p in pts],
        "meta": {
            "source": "Konietzka et al. (2024), Nature 628, 62; doi:10.7910/DVN/F98QHY, best-fit model",
            "kept": f"every {EVERY}th of 1500 model points",
            "length_pc": round(float(seg.sum()), 1),
            "dist_pc": [round(float(d.min()), 1), round(float(d.max()), 1)],
            "height_pc": [round(float(pts[:, 1].min()), 1), round(float(pts[:, 1].max()), 1)],
        },
    }
    (stage / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")))
    version = publish(stage, root, DATASET)
    print(version)
    print(json.dumps(manifest["meta"], indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:3])
