"""Our creek model run forward from now: measured rain up to this moment, then NOAA's HRRR rain forecast.

Only sources that arrive within minutes are used (six hill gauges and radar), and past storms are replayed with this same code.
All times are PST. A 15-min step holds rain that fell up to its stamp.
"""
import functools
import json

import numpy as np
import pandas as pd

from . import aorc, storms, zonemodel as M, zonerain as Z

H, OUT = storms.H, Z.RAW.parent / "processed"
GAUGES = {"6148": "WNDC1", "6149": "WUNC1", "6150": "HUDC1", "6146": "LTPC1", "6142": "TTLC1", "6147": "WBXC1"}
AHEAD = 42  # hours: a 48 h rain forecast is 2-8 h old when used


@functools.cache
def scales():
    """What puts gauges and radar on the scale the model was trained on. Built once from the full record, then kept."""
    path = OUT / "live_scales.json"
    if not path.exists():
        rain, (_, _, normal) = Z.merged()["2020-10-15":], Z.corrected_grid()
        names = list(GAUGES.values())
        lat, lon = aorc.box_latlon()
        s = dict(clim=Z.normals_at(names, normal).tolist(), unit=(Z.zone_cells(lat, lon, aorc.STEP) * normal).sum(axis=(1, 2)).tolist(), weight=Z.gauge_weights(names).tolist(), gauge=1.0, radar=[1.0] * len(Z.UNITS))
        g, r = _gauge_rain(storms.load_rain(), s)[0]["2020-10-15":], Z.radar_zones()[0]
        a, b = (x.reindex(rain.index) for x in (g, r))
        s["gauge"] = float(rain.where(a.notna()).sum().sum() / a.sum().sum())
        s["radar"] = (rain.where(b.notna()).sum() / b.sum()).clip(0.5, 2.5).round(4).tolist()
        path.write_text(json.dumps(s))
    return {k: np.array(v) for k, v in json.loads(path.read_text()).items()}


def _gauge_rain(vw, s):
    g = vw.rename(columns=GAUGES)[list(GAUGES.values())]
    g, _ = Z.screen(g, np.array(s["clim"]))
    ok, W = g.notna().to_numpy(), np.array(s["weight"])
    total = ok @ W.T
    r = (np.nan_to_num(g.to_numpy()) / np.array(s["clim"])) @ W.T / np.maximum(total, 1e-9) * np.array(s["unit"]) * s["gauge"]
    return pd.DataFrame(r, g.index, Z.UNITS).where(total > 0.05), pd.DataFrame(total, g.index, Z.UNITS)


def mix(vw, radar):
    """15-min inches per area from the hill gauges and radar, weighted as in training. Steps with neither count as dry."""
    s = scales()
    g, w = _gauge_rain(vw, s)
    r = (radar * s["radar"]).reindex(g.index)
    a, b = 2 * w.clip(upper=1).where(g.notna(), 0), r.notna().astype(float)
    return ((g.fillna(0) * a + r.fillna(0) * b) / (a + b).where(a + b > 0)).fillna(0)


@functools.cache
def usual():
    """Each area's usual share of a watershed-average forecast."""
    u = np.array(json.loads((OUT / "live_scales.json").read_text())["unit"]) if (OUT / "live_scales.json").exists() else scales()["unit"]
    return u / (u @ Z.SHARE)


def members(folds=None):
    f = json.loads((OUT / "fits_zones_final.json").read_text())
    return np.array([p for k, v in f.items() if folds is None or int(k) in folds for p in np.atleast_2d(v)])


def flow(rain, p):
    """Stanford cfs every 15 min for one season, one row per trained model."""
    n = len(rain)
    start = np.zeros(n, bool)
    start[0] = True
    return np.array([M.run(rain, np.full(n, 0.25), np.arange(n) * 0.25, start, m) for m in p])


def middle(q):
    return np.exp(np.log(np.maximum(q, 0) + 1).mean(axis=0)) - 1


def ahead(rain, now, hourly, p, seen=None, fade=24.0, upstream=False):
    """Flow every 15 min from `now`: rain measured to `now`, then `hourly` (watershed inches in the hour ending at each stamp).

    seen: flow measured now. The gap between it and the model is added on, fading over about `fade` hours. In replays this
    beat scaling by the gap, which shrinks a coming peak when the creek is low; 12 to 48 h fades score alike.
    upstream: also return the three hill gauges from 6 h before `now`, straight from the model.
    """
    past = rain[:now]
    t = pd.date_range(past.index[0], now + pd.Timedelta(hours=AHEAD), freq="15min")
    x = past.reindex(t).to_numpy().copy()
    n = len(past)
    x[n:] = np.outer((hourly / 4).reindex(t[n:].ceil("h")).fillna(0).to_numpy(), usual())
    k, first = len(t), np.arange(len(t)) == 0
    runs = [M.run(np.nan_to_num(x), np.full(k, 0.25), np.arange(k) * 0.25, first, m, upstream) for m in p]
    q = pd.Series(middle(np.array([r[0] for r in runs] if upstream else runs)), t)[now:]
    if seen is not None and np.isfinite(seen):
        q = q + (seen - q.iloc[0]) * np.exp(-np.arange(len(q)) * 0.25 / fade)
    if not upstream:
        return q.clip(lower=0)
    return q.clip(lower=0), pd.DataFrame({g: middle(np.array([r[1][i] for r in runs])) for i, g in enumerate(M.GAUGES)}, t)[now - 6 * H:]

