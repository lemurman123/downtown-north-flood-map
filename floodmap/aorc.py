"""NOAA AORC v1.1 hourly rain over the watershed, about 1 km cells, 1979 on."""
import json
from pathlib import Path

import numpy as np
import pandas as pd
import requests
import zstandard

from .sites import USGS_SITE

BASE = "https://noaa-nws-aorc-v1-1-1km.s3.amazonaws.com"
LAT0, LON0, STEP = 20.0, -130.0, 1 / 120
NT, NY, NX = 144, 128, 256       # stored block size: hours, rows, columns
CY, CX = 16, 3                   # the one tile holding the whole watershed
S = requests.Session()
S.headers["User-Agent"] = "creek-response-study/0.1"


def basin_outline(cache):
    """Watershed above the Stanford gauge, lon/lat, from the USGS NLDI."""
    cache = Path(cache)
    if not cache.exists():
        r = S.get(f"https://api.water.usgs.gov/nldi/linked-data/nwissite/USGS-{USGS_SITE}/basin", params={"f": "json"}, timeout=30)
        r.raise_for_status()
        cache.write_text(r.text)
    from shapely.geometry import shape
    return shape(json.loads(cache.read_text())["features"][0]["geometry"])


def cell_weights(poly):
    """Tile rows, columns, centers and area share of each cell touching the watershed."""
    from shapely.geometry import box
    x0, y0, x1, y1 = poly.bounds
    out = []
    for i in range(int((y0 - LAT0) / STEP) - 1, int((y1 - LAT0) / STEP) + 3):
        for j in range(int((x0 - LON0) / STEP) - 1, int((x1 - LON0) / STEP) + 3):
            lat, lon = LAT0 + i * STEP, LON0 + j * STEP
            a = poly.intersection(box(lon - STEP / 2, lat - STEP / 2, lon + STEP / 2, lat + STEP / 2)).area
            if a > 0:
                out.append((i - CY * NY, j - CX * NX, lat, lon, a))
    w = pd.DataFrame(out, columns=["row", "col", "lat", "lon", "w"])
    assert w.row.between(0, NY - 1).all() and w.col.between(0, NX - 1).all()
    w["w"] /= w["w"].sum()
    return w


BOX = (slice(21, 55), slice(144, 185))  # tile rows and columns covering 37.24-37.52 N, 122.40-122.07 W


def box_latlon():
    lat = LAT0 + (CY * NY + np.arange(BOX[0].start, BOX[0].stop)) * STEP
    lon = LON0 + (CX * NX + np.arange(BOX[1].start, BOX[1].stop)) * STEP
    return lat, lon


def box_block(year, k):
    """Raw 0.1 mm hourly rain for the box around the watershed, one 144-hour block. -32767 is missing."""
    for attempt in range(3):
        r = S.get(f"{BASE}/{year}.zarr/APCP_surface/{k}.{CY}.{CX}", timeout=60)
        if r.status_code == 200:
            break
    r.raise_for_status()
    raw = zstandard.ZstdDecompressor().decompress(r.content, max_output_size=NT * NY * NX * 2)
    return np.frombuffer(raw, "<i2").reshape(NT, NY, NX)[:, BOX[0], BOX[1]].copy()


def rain_block(year, k, w):
    """Inches per hour for one 144-hour block, one column per cell. Stamps are the end of the hour, UTC."""
    r = S.get(f"{BASE}/{year}.zarr/APCP_surface/{k}.{CY}.{CX}", timeout=60)
    r.raise_for_status()
    raw = zstandard.ZstdDecompressor().decompress(r.content, max_output_size=NT * NY * NX * 2)
    a = np.frombuffer(raw, "<i2").reshape(NT, NY, NX)[:, w.row, w.col].astype("float32")
    a[a == -32767] = np.nan
    t = pd.date_range(f"{year}-01-01", periods=NT, freq="h", tz="UTC") + pd.Timedelta(hours=k * NT)
    df = pd.DataFrame(a * 0.1 / 25.4, index=t)
    return df[df.index.year == year]
