"""Download the all-sky Gaia candidate query in bounded source_id slices."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import tempfile
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

TAP = "https://gea.esac.esa.int/tap-server/tap/sync"
ROW_LIMIT = 50_000
HEADER = b"source_id,"
# Gaia source IDs encode the level-12 HEALPix pixel in their high bits (12 base pixels).
SLICE_SIZE = 1 << 59
# In these base pixels an unsplit CSV returned fewer sources than the released census under the same cuts.
FINER_PIXELS = {3, 9, 10}


def download(query, lo, hi, folder):
    params = urlencode({
        "REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "MAXREC": ROW_LIMIT,
        "QUERY": f"{query} AND source_id >= {lo} AND source_id < {hi}",
    }).encode()
    for attempt in range(3):
        try:
            with urlopen(Request(TAP, params), timeout=60) as response:
                contents = response.read()
            if not contents.startswith(HEADER):
                raise ValueError("Unexpected Gaia TAP response")
            break
        except (OSError, ValueError):
            if attempt == 2:
                raise
            time.sleep(2 ** (attempt + 1))

    rows = contents.count(b"\n") - contents.endswith(b"\n")
    if rows >= ROW_LIMIT:
        mid = (lo + hi) // 2
        if mid == lo:
            raise ValueError("Cannot split the Gaia TAP slice further")
        return download(query, lo, mid, folder) + download(query, mid, hi, folder)

    path = folder / f"{lo}.csv"
    path.write_bytes(contents if contents.endswith(b"\n") else contents + b"\n")
    print(f"Gaia {lo}–{hi}: {rows:,} rows", flush=True)
    return [path]


def run(query, output):
    with tempfile.TemporaryDirectory(dir=output.parent) as temporary:
        folder = Path(temporary)
        slices = []
        for pixel in range(12):
            base = pixel * SLICE_SIZE
            if pixel == 7:
                # The Galactic centre lies in the first sixteenth of this base pixel.
                dense_end = base + SLICE_SIZE // 16
                middle = base + SLICE_SIZE // 2
                sections = [(base, dense_end, 64), (dense_end, middle, 16), (middle, base + SLICE_SIZE, 4)]
            else:
                sections = [(base, base + SLICE_SIZE, 16 if pixel in FINER_PIXELS else 1)]
            for start, end, subdivisions in sections:
                step = SLICE_SIZE // subdivisions
                slices.extend((lo, lo + step) for lo in range(start, end, step))
        with ThreadPoolExecutor(max_workers=4) as pool:
            futures = [pool.submit(download, query, lo, hi, folder) for lo, hi in slices]
            parts = [path for future in futures for path in future.result()]
        combined = folder / "combined.csv"
        with combined.open("wb") as target:
            for i, path in enumerate(parts):
                with path.open("rb") as part:
                    header = part.readline()
                    if i == 0:
                        target.write(header)
                    target.write(part.read())
        combined.replace(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("query", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    run(args.query.read_text().strip().rstrip(";"), args.output)
