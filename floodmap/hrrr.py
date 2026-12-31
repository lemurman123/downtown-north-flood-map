"""NOAA HRRR rain forecasts, 3 km hourly, archived. Only the rain message of each file is fetched."""
import time

import numpy as np
import requests

BASE = "https://noaa-hrrr-bdp-pds.s3.amazonaws.com"


def _rain_message(run, f):
    """GRIB bytes for rain in forecast hour f alone (the message covering f-1 to f)."""
    url = f"{BASE}/hrrr.{run:%Y%m%d}/conus/hrrr.t{run:%H}z.wrfsfcf{f:02d}.grib2"
    for attempt in range(3):
        try:
            r = requests.get(url + ".idx", timeout=20)
            r.raise_for_status()
            lines = r.text.splitlines()
            k = next(i for i, l in enumerate(lines) if f":APCP:surface:{f-1}-{f} hour acc" in l)
            a = int(lines[k].split(":")[1])
            b = int(lines[k + 1].split(":")[1]) - 1 if k + 1 < len(lines) else ""
            r = requests.get(url, headers={"Range": f"bytes={a}-{b}"}, timeout=40)
            r.raise_for_status()
            return r.content
        except requests.RequestException:
            if attempt == 2:
                raise
            time.sleep(3)


def cells(poly, run):
    """Grid positions of the forecast cells centered inside the watershed."""
    import eccodes
    from shapely.geometry import Point
    from shapely.prepared import prep
    h = eccodes.codes_new_from_message(_rain_message(run, 1))
    lat, lon = eccodes.codes_get_array(h, "latitudes"), eccodes.codes_get_array(h, "longitudes") - 360
    eccodes.codes_release(h)
    x0, y0, x1, y1 = poly.bounds
    near = np.where((lat > y0) & (lat < y1) & (lon > x0) & (lon < x1))[0]
    inside = prep(poly)
    idx = np.array([i for i in near if inside.contains(Point(lon[i], lat[i]))])
    assert len(idx) >= 5, "watershed not found on the forecast grid"
    return idx


def rain_hour(run, f, idx):
    """Watershed-average inches forecast for hour f of a run."""
    import eccodes
    h = eccodes.codes_new_from_message(_rain_message(run, f))
    v = eccodes.codes_get_values(h)[idx]
    eccodes.codes_release(h)
    return float(v.mean() / 25.4)


ZARR = "https://hrrrzarr.s3.amazonaws.com/sfc"


def past_run(run, idx):
    """Inches in each forecast hour (1-48) and watershed cell for a past run, from the University of Utah archive. None if it is not there."""
    import numcodecs
    y, x = idx // 1799, idx % 1799
    assert len(set(y // 150)) == len(set(x // 150)) == 1
    url = f"{ZARR}/{run:%Y%m%d}/{run:%Y%m%d}_{run:%H}z_fcst.zarr/surface/APCP_1hr_acc_fcst/surface/APCP_1hr_acc_fcst/0.{y[0] // 150}.{x[0] // 150}"
    for attempt in range(3):
        try:
            r = requests.get(url, timeout=40)
            break
        except requests.RequestException:
            time.sleep(3)
    else:
        return None
    if r.status_code != 200:
        return None
    raw = numcodecs.Blosc().decode(r.content)
    v = np.frombuffer(raw, "<f4" if len(raw) == 48 * 150 * 150 * 4 else "<f2").reshape(-1, 150, 150)[:, y % 150, x % 150].astype(float)
    return np.where((v < 0) | (v > 300), np.nan, v) / 25.4
