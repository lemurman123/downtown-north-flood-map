"""NOAA MRMS hourly rain (radar plus gauges), 1 km, archived since Oct 2020 and updated live."""
import gzip

import numpy as np
import pandas as pd
import requests

BASE = "https://noaa-mrms-pds.s3.amazonaws.com/CONUS"
PRODUCT = "MultiSensor_QPE_01H_Pass2_00.00"
LAT_TOP, LON_LEFT, STEP, NX = 54.995, -129.995, 0.01, 7000


def cell_weights(poly):
    """Flat grid index and area share of each cell touching the watershed."""
    from shapely.geometry import box
    x0, y0, x1, y1 = poly.bounds
    out = []
    for i in range(int((LAT_TOP - y1) / STEP) - 1, int((LAT_TOP - y0) / STEP) + 3):
        for j in range(int((x0 - LON_LEFT) / STEP) - 1, int((x1 - LON_LEFT) / STEP) + 3):
            lat, lon = LAT_TOP - i * STEP, LON_LEFT + j * STEP
            a = poly.intersection(box(lon - STEP / 2, lat - STEP / 2, lon + STEP / 2, lat + STEP / 2)).area
            if a > 0:
                out.append((i * NX + j, lat, lon, a))
    w = pd.DataFrame(out, columns=["idx", "lat", "lon", "w"])
    w["w"] /= w["w"].sum()
    return w


def basin_hour(t, w, product=PRODUCT):
    """Basin-average inches in the hour ending at t (UTC). NaN if the file is missing or flagged no-data."""
    import eccodes
    r = requests.get(f"{BASE}/{product}/{t:%Y%m%d}/MRMS_{product}_{t:%Y%m%d-%H%M%S}.grib2.gz", timeout=40)
    if r.status_code != 200:
        return float("nan")
    h = eccodes.codes_new_from_message(gzip.decompress(r.content))
    try:
        assert abs(eccodes.codes_get(h, "latitudeOfFirstGridPointInDegrees") - LAT_TOP) < 0.001
        assert eccodes.codes_get(h, "Ni") == NX
        v = eccodes.codes_get_values(h)[w["idx"].to_numpy()]
    finally:
        eccodes.codes_release(h)
    v = np.where(v < 0, np.nan, v)  # -1 missing, -3 no coverage
    ok = np.isfinite(v)
    if ok.mean() < 0.8:
        return float("nan")
    return float((v[ok] * w["w"].to_numpy()[ok]).sum() / w["w"].to_numpy()[ok].sum() / 25.4)


def cell_values(t, product, w):
    """Inches in each watershed cell for the file stamped t (UTC). None if the file is missing."""
    import eccodes
    r = requests.get(f"{BASE}/{product}/{t:%Y%m%d}/MRMS_{product}_{t:%Y%m%d-%H%M%S}.grib2.gz", timeout=40)
    if r.status_code != 200:
        return None
    h = eccodes.codes_new_from_message(gzip.decompress(r.content))
    try:
        assert eccodes.codes_get(h, "Ni") == NX
        v = eccodes.codes_get_values(h)[w["idx"].to_numpy()]
    finally:
        eccodes.codes_release(h)
    return np.where(v < 0, np.nan, v) / 25.4
