"""Split the watershed above Stanford into sub-basins, and measure how far water travels from each spot."""
import json
from pathlib import Path

import numpy as np
import pandas as pd
import requests
from shapely.geometry import Point, shape
from shapely.ops import substring

from . import aorc

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
GAUGE = Point(-122.189409548307, 37.4232725715098)  # USGS 11164500
MAIN = 17693217  # NHDPlus reach through Stanford, Waverley and Pope-Chaucer
# zone: (name, outlet reach). Inner zones come first; a spot joins the first basin that holds it.
ZONES = [("West Union Creek", 17692941), ("Upper Bear Creek", 17692963), ("Lower Bear Creek", 17693215),
         ("Corte Madera Creek", 17693241), ("Sausal Creek and Searsville", 17693287), ("Los Trancos Creek", 17693239),
         ("Main valley", MAIN)]
KM = np.array([111.32 * np.cos(np.radians(37.4)), 110.99])  # km per degree lon, lat


def _get(name, url, **params):
    path = RAW / name
    if not path.exists():
        r = requests.get(url, params=dict(f="json", **params), timeout=60, headers={"User-Agent": "creek-response-study/0.1"})
        r.raise_for_status()
        path.write_text(r.text)
    return json.loads(path.read_text())["features"]


def _km(line):
    c = np.array(line.coords)[:, :2] * KM
    return np.hypot(*np.diff(c, axis=0).T).sum()


def reaches():
    f = _get("reaches.json", "https://api.water.usgs.gov/fabric/pygeoapi/collections/nhdflowline_network/items",
             bbox="-122.35,37.30,-122.11,37.47", limit=500)
    up = _get("reaches_up.json", f"https://api.water.usgs.gov/nldi/linked-data/comid/{MAIN}/navigation/UT/flowlines", distance=100)
    keep = {int(x["properties"]["nhdplus_comid"]) for x in up}
    return {x["properties"]["comid"]: (x["properties"], shape(x["geometry"])) for x in f if x["properties"]["comid"] in keep}


def _one_line(g):
    return g if g.geom_type == "LineString" else max(g.geoms, key=lambda x: x.length)


def main_stem_km(pts):
    """Distance along the main reach from its top (the Los Trancos confluence) to each point."""
    line = _one_line(reaches()[MAIN][1])
    top = Point(line.coords[0])
    if top.y < Point(line.coords[-1]).y and top.x > Point(line.coords[-1]).x:
        line = line.reverse()
    return [_km(substring(line, 0, line.project(p))) if line.project(p) > 0 else 0.0 for p in pts]


def spots(step=0.0025):
    """Points about 250 m apart with zone, km of creek to the Stanford gauge, and overland km to the nearest creek."""
    R = reaches()
    whole = aorc.basin_outline(RAW / "basin.json")
    polys = [(n, shape(_get(f"basin_{c}.json", f"https://api.water.usgs.gov/nldi/linked-data/comid/{c}/basin")[0]["geometry"]))
             for n, c in ZONES[:-1]]
    to_gauge = main_stem_km([GAUGE])[0]
    top = R[MAIN][0]["pathlength"] + R[MAIN][0]["lengthkm"]
    x0, y0, x1, y1 = whole.bounds
    rows = []
    for y in np.arange(y0, y1, step):
        for x in np.arange(x0, x1, step):
            p = Point(x, y)
            if not whole.contains(p):
                continue
            zone = next((n for n, g in polys if g.contains(p)), ZONES[-1][0])
            d, c = min((g.distance(p), c) for c, (q, g) in R.items())
            line = _one_line(R[c][1])
            s = line.project(p)
            if c == MAIN:
                creek = max(0.0, to_gauge - main_stem_km([p])[0])
            else:
                part = substring(line, s, line.length)
                creek = R[c][0]["pathlength"] - top + to_gauge + (_km(part) if part.geom_type == "LineString" else 0.0)
            near = np.array(line.interpolate(s).coords[0][:2])
            rows.append((x, y, zone, creek, np.hypot(*((np.array([x, y]) - near) * KM))))
    s = pd.DataFrame(rows, columns=["lon", "lat", "zone", "creek_km", "hill_km"])
    import rasterio
    with rasterio.open(RAW / "elevation.tif") as r:
        s["elev"] = [float(v[0]) for v in r.sample(list(zip(s.lon, s.lat)))]
    return s


if __name__ == "__main__":
    s = spots()
    s.to_csv(RAW.parent / "processed" / "spots.csv", index=False)
    print(s.groupby("zone").agg(share=("zone", lambda v: round(len(v) / len(s), 3)), near=("creek_km", lambda v: round(v.quantile(.05), 1)),
                                mid=("creek_km", lambda v: round(v.median(), 1)), far=("creek_km", lambda v: round(v.quantile(.95), 1)),
                                hill=("hill_km", lambda v: round(v.median(), 2))).to_string())
    a = main_stem_km([GAUGE, Point(-122.167, 37.451), Point(-122.154, 37.456)])
    print("km below the Los Trancos confluence: Stanford %.1f, Waverley %.1f, Pope-Chaucer %.1f" % tuple(a))
