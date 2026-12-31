"""Load the raw records and pull out individual storms. All times are PST (UTC-8), no daylight saving."""
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.signal import find_peaks

from . import aorc
from .sites import CREEK_SENSORS, RAIN_GAUGES, RAIN_OUTAGES

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
H = pd.Timedelta(hours=1)


def _pst(idx):
    idx = pd.Index(idx)
    text = pd.api.types.is_string_dtype(idx) or idx.dtype == object
    t = pd.to_datetime(idx, utc=True, format="ISO8601") if text else pd.to_datetime(idx, utc=True)
    return pd.DatetimeIndex(t).tz_localize(None) - 8 * H


def load_flow():
    df = pd.concat([pd.read_csv(f, index_col=0) for f in sorted(RAW.glob("usgs_[12]*.csv"))])
    df.index = _pst(df.index)
    return df[~df.index.duplicated()].sort_index().resample("15min").max()


def load_creek():
    """Waverley and Pope-Chaucer stage. Single-sample spikes and dropouts are removed."""
    parts = [pd.read_csv(f) for f in sorted(RAW.glob("creek_*.csv"))]
    for f in sorted(RAW.glob("archive_*.csv")):
        d = pd.read_csv(f)
        parts.append(d[(d.kind == "HG") & d.station.isin(CREEK_SENSORS)])
    df = pd.concat(parts)
    df["t"] = _pst(df["utc_valid"])
    out = {}
    for k, g in df.groupby("station"):
        s = g.drop_duplicates("t").set_index("t")["value"].sort_index()
        s = s[(s > -1) & (s < CREEK_SENSORS[k]["full"] + 6)]
        flat = s.rolling("6h").max() - s.rolling("6h").min() == 0  # stuck sensor (Waverley, Jan 2023)
        s = s[~(flat & (s < 0.05))]
        med = s.rolling(5, center=True, min_periods=1).median()
        out[k] = s[(s - med).abs() < 2.5].resample("15min").mean()
    return pd.DataFrame(out)


def load_upstream():
    """Flow (cfs) at the Bear Creek, Searsville and Los Trancos gauges every 15 min since Oct 2022, without stray spikes."""
    a = pd.concat([pd.read_csv(f) for f in sorted(RAW.glob("archive_*.csv")) + sorted(RAW.glob("upstream_*.csv"))])
    out = {}
    for g in ("SHJC1", "SVHC1", "LTQC1"):
        d = a[(a.kind == "QR") & (a.station == g)]
        s = d.assign(t=_pst(d.utc_valid)).drop_duplicates("t").set_index("t").value.sort_index()["2022-10-01":]
        s = s[(s >= 0) & (s < 4000)]
        m = s.rolling(5, center=True, min_periods=1).median()
        out[g] = s[(s - m).abs() < np.maximum(60, 0.6 * m)].resample("15min").mean().interpolate(limit=8)
    return pd.DataFrame(out)


def load_rain():
    """15-min inches per gauge; NaN for a season in which the gauge has no record."""
    out = {}
    for g in RAIN_GAUGES:
        parts = []
        for f in sorted(RAW.glob(f"rain_{g}_*.csv")):
            d = pd.read_csv(f, index_col=0)
            if len(d):
                parts.append(pd.Series(d.rain_in.values, pd.to_datetime(d.time_local)))
        out[g] = pd.concat(parts).groupby(level=0).sum().resample("15min").sum()
    df = pd.DataFrame(out)
    df = df.asfreq("15min").fillna(0.0)
    df[df > 0.8] = 0.0  # more than 0.8 in in 15 min is not credible here
    wy = df.index.year + (df.index.month >= 10)
    for c in df:
        tot = df[c].groupby(wy).transform("sum")
        df.loc[tot < 2.0, c] = np.nan
    for g, a, b in RAIN_OUTAGES:
        df.loc[a:b, g] = np.nan
    return df


def load_grid_rain():
    """Watershed-average AORC rain, 1987-2025, as 15-min inches (each hour spread evenly)."""
    w = aorc.cell_weights(aorc.basin_outline(RAW / "basin.json"))
    w = w["w"].to_numpy()
    parts = []
    for f in sorted(RAW.glob("aorc_*.csv.gz")):
        d = pd.read_csv(f, index_col=0)
        v = d.to_numpy(float)
        ok = np.isfinite(v)
        with np.errstate(invalid="ignore"):
            m = np.where(ok.any(axis=1), np.nansum(v * w, axis=1) / (ok * w).sum(axis=1), np.nan)
        parts.append(pd.Series(m, _pst(d.index)))
    h = pd.concat(parts).sort_index()
    # stamps are the end of the hour, so an hour covers its own stamp and the three quarters before it
    return (h / 4).resample("15min").asfreq().bfill(limit=3)


def basin_rain(df):
    """Mean of working gauges, each scaled to its usual share so gaps do not bias the mean."""
    g = df[list(RAIN_GAUGES)]
    wy = g.index.year + (g.index.month >= 10)
    tot = g.groupby(wy).sum(min_count=1)
    full = tot.dropna()
    ratio = (full.div(full.mean(axis=1), axis=0)).median()
    # Drop a gauge for any wet day it logs under 30% of the others. On days over 1 in, working
    # gauges sit above ~40% of the median; the failed ones (Nov-Dec 2022) sit below 25%.
    day = g.div(ratio).rolling(96, center=True, min_periods=1).sum()
    med = day.median(axis=1)
    bad = day.lt(0.30 * med, axis=0) & (med > 0.5).values[:, None]
    use = g.div(ratio).mask(bad)
    return use.mean(axis=1), use.notna().sum(axis=1), ratio


GAUGE_TO_GRID = 1.2  # gauges read about 20% above the grid, water years 2018-2025


def long_rain(source="blend", grid_delay=0):
    """Basin rain from 1987 on, and the gauge count. "grid" is AORC, with gauges only after it ends.

    "blend" averages AORC with the gauges once at least three work (late 2016 on).
    grid_delay=3 holds the hourly grid back 45 min, so no step holds rain that has not fallen yet.
    """
    grid = load_grid_rain().shift(grid_delay)
    g, n, _ = basin_rain(load_rain())
    g = g / GAUGE_TO_GRID
    idx = grid.index.union(g.index)
    grid, g, n = grid.reindex(idx), g.reindex(idx), n.reindex(idx).fillna(0)
    if source == "blend":
        both = grid.notna() & g.notna() & (n >= 3)
        grid = grid.where(~both, (grid + g) / 2)
    return grid.fillna(g), n


def find_storms(flow, min_cfs=300, gap_h=12):
    q = flow["flow_cfs"].interpolate(limit=8).fillna(0)
    i, _ = find_peaks(q.values, height=min_cfs, prominence=0.35 * min_cfs, distance=gap_h * 4)
    keep = [q.index[k] for k in i if q.iloc[k] >= 0.999 * q.iloc[max(0, k - 48):k + 49].max()]
    return pd.DatetimeIndex(keep)


def storm_table(flow, rain, n, creek):
    rows = []
    h1 = rain.rolling(4).sum()
    for t in find_storms(flow):
        if t < rain.index[0] + 30 * 24 * H or t > rain.index[-1]:
            continue
        w = lambda a, b=0: rain[t - a * H:t - b * H].sum()
        near = h1[t - 12 * H:t]
        r = dict(peak=t, cfs=flow.flow_cfs[t], ft=flow.stage_ft[t], r3=w(3), r6=w(6), r12=w(12), r24=w(24),
                 prior30=w(720, 24), wettest1h=near.max(), rain_to_peak_h=(t - near.idxmax()) / H,
                 cfs_24h_before=flow.flow_cfs.asof(t - 24 * H), gauges=int(n[t]))
        for k in CREEK_SENSORS:
            z = creek[k][t - 1 * H:t + 4 * H].dropna() if k in creek else []
            if len(z) >= 12:
                r[k] = z.max()
                r[k + "_after_min"] = (z.idxmax() - t) / H * 60
        rows.append(r)
    return pd.DataFrame(rows).set_index("peak")
