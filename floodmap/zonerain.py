"""One 15-min rain record per sub-basin, merged from every source.

Each source is divided by its own usual reading relative to NOAA's AORC grid at the same spot, so a gauge
in a wet place does not count as a wet storm. The hourly grid is first corrected to the daily gauges.
Then grid, sub-daily gauges and radar are averaged, nearer and finer sources counting more.
All times are PST. A step holds rain that fell in the 15 min up to its stamp.
"""
import functools
import hashlib
import inspect
from pathlib import Path

import numpy as np
import pandas as pd

from . import aorc, basins, mrms, storms
from .sites import DAILY_RAIN, HADS_RAIN, RAIN_GAUGES

RAW = storms.RAW
SPLIT_M = 250  # sub-basins are split into lower and upper ground here; 44% of the watershed is above it


def load_spots():
    """250 m spots with zone, elevation (m), travel distance, and unit (sub-basin, split by elevation)."""
    s = pd.read_csv(RAW.parent / "processed" / "spots.csv")
    s = s[s.creek_km > 0].reset_index(drop=True)  # the mapped outline runs past the gauge; rain there never reaches it
    s["unit"] = s.zone + np.where(s.elev > SPLIT_M, ", upper", ", lower")
    share = s.unit.value_counts(normalize=True)
    small = s.unit.map(share) < 0.03  # too small to stand alone: join the other half of its sub-basin
    s.loc[small, "unit"] = s.zone[small] + np.where(s.elev[small] > SPLIT_M, ", lower", ", upper")
    return s


SPOTS = load_spots()
UNITS = sorted(SPOTS.unit.unique())
SHARE = SPOTS.unit.value_counts(normalize=True).reindex(UNITS).to_numpy()
# spots of the gauges (lat, lon)
SPOT = {"6148": (37.358, -122.240), "6149": (37.402, -122.242), "6150": (37.439, -122.289), "6146": (37.326, -122.178),
        "6142": (37.346, -122.180), "6147": (37.366, -122.159),
        "HUDC1": (37.439, -122.289), "WNDC1": (37.358, -122.240), "WUNC1": (37.402, -122.242), "LTPC1": (37.326, -122.178),
        "TTLC1": (37.346, -122.180), "WBXC1": (37.366, -122.159), "LAHC1": (37.305, -122.255), "PUGC1": (37.475, -122.298),
        "LOAC1": (37.354, -122.141), "LALC1": (37.333, -122.081), "SSUC1": (37.261, -122.132), "DLRC1": (37.342, -122.174),
        "ENFC1": (37.363, -122.186), "FCMC1": (37.373, -122.251), "YKSC1": (37.504, -122.371), "PAAC1": (37.439, -122.107),
        "RWCC1": (37.477, -122.239), "CAXC1": (37.510, -122.374),
        "USC00049792": (37.4286, -122.2561), "USC00048273": (37.3133, -122.1850), "USC00047339": (37.4767, -122.2386),
        "USC00046646": (37.4436, -122.1403), "USC00040850": (37.3167, -122.1667), "USC00047807": (37.3117, -122.3617),
        "US1CASM0009": (37.3819, -122.1976), "US1CASM0022": (37.3754, -122.2637), "US1CASM0005": (37.4766, -122.1870),
        "US1CASM0025": (37.4744, -122.2337), "US1CASM0037": (37.4532, -122.3410), "US1CASM0045": (37.4803, -122.2099),
        "US1CASC0041": (37.3865, -122.1355), "US1CASC0028": (37.4098, -122.1348), "US1CASC0017": (37.4516, -122.1486),
        "US1CASC0014": (37.4190, -122.1214), "US1CASC0064": (37.3451, -122.0836)}


def km(a, b):
    return float(np.hypot((a[0] - b[0]) * basins.KM[1], (a[1] - b[1]) * basins.KM[0]))


def load_box():
    """AORC hourly inches for the box, PST, as (index, array[time, row, col])."""
    t, v = [], []
    for f in sorted(RAW.glob("aorcbox_*.npz")):
        y = int(f.stem.split("_")[1])
        a = np.load(f)["rain"].astype("float32")
        i = pd.date_range(f"{y}-01-01", periods=len(a), freq="h")
        ok = i.year == y  # the last stored block runs past New Year
        a[a < 0] = np.nan
        t.append(i[ok] - 8 * storms.H)
        v.append(a[ok] * 0.1 / 25.4)
    return t[0].append(t[1:]), np.concatenate(v)


def zone_cells(lat, lon, step):
    """Zone-by-cell weights for a regular grid, from the 250 m spots."""
    s = SPOTS
    W = np.zeros((len(UNITS), len(lat), len(lon)))
    i, j = np.rint((s.lat - lat[0]) / (lat[1] - lat[0])).astype(int), np.rint((s.lon - lon[0]) / step).astype(int)
    for z, a, b in zip(s.unit, i, j):
        W[UNITS.index(z), a, b] += 1
    return W / W.sum(axis=(1, 2), keepdims=True)


def gauge_weights(names):
    """Unit-by-gauge weights: near in distance (7 km) and in elevation (200 m), averaged over the unit's spots."""
    elev = _elevation([SPOT[g] for g in names])
    W = np.zeros((len(UNITS), len(names)))
    for u, (_, s) in enumerate(SPOTS.groupby("unit")):  # groupby sorts, like UNITS
        s = s.iloc[::3]
        for k, g in enumerate(names):
            d = np.hypot((s.lat - SPOT[g][0]) * basins.KM[1], (s.lon - SPOT[g][1]) * basins.KM[0])
            W[u, k] = np.mean(np.exp(-(d / 7) ** 2 - ((s.elev - elev[k]) / 200) ** 2))
    return W


def _elevation(spots):
    import rasterio
    with rasterio.open(RAW / "elevation.tif") as r:
        return np.array([float(x[0]) for x in r.sample([(lo, la) for la, lo in spots])])


def load_archive(kind):
    """One column per gauge from the Iowa State archive, PST."""
    parts = [pd.read_csv(f) for f in sorted(RAW.glob("archive_*.csv"))]
    d = pd.concat(parts, ignore_index=True)
    d = d[d.kind == kind]
    d["t"] = storms._pst(d.utc_valid)
    return {k: g.drop_duplicates("t").set_index("t")["value"].sort_index() for k, g in d.groupby("station")}


def accumulator_to_rain(s):
    """Rising rain counter to 15-min inches. NaN across gaps over 3 h; resets and jumps are dropped."""
    s = s[(s >= 0) & (s < 200)]
    for _ in range(3):  # drop readings that jump up and come straight back; a reset to zero is not one of these
        s = s[~((s.shift(-1) < s - 0.005) & (s.shift(-1) >= s.shift(1) - 0.005))]
    d = s.diff()
    gap = s.index.to_series().diff() / storms.H
    d[(d < 0) | (d > 0.9 * gap.clip(lower=1))] = 0.0
    grid = pd.date_range(s.index[0].floor("15min"), s.index[-1].ceil("15min"), freq="15min")
    g, x = gap.to_numpy(float), d.to_numpy(float)
    ok = np.isfinite(g) & (g <= 3.05)
    i = grid.get_indexer(s.index.ceil("15min"))[ok]
    a = np.maximum(0, i - np.clip(np.rint(g[ok] * 4), 1, 12).astype(int) + 1)
    # spread each reading evenly over the steps it covers: add at the first, take away after the last
    rate, seen = np.zeros(len(grid) + 1), np.zeros(len(grid) + 1)
    np.add.at(rate, a, x[ok] / (i + 1 - a))
    np.add.at(rate, i + 1, -x[ok] / (i + 1 - a))
    np.add.at(seen, a, 1)
    np.add.at(seen, i + 1, -1)
    out = pd.Series(np.cumsum(rate)[:-1].clip(min=0).round(6), grid)
    return out.where(np.cumsum(seen)[:-1] > 0)


def grid_at(v, spot):
    lat, lon = aorc.box_latlon()
    return v[:, round((spot[0] - lat[0]) / aorc.STEP), round((spot[1] - lon[0]) / aorc.STEP)]


def daily_factors(idx, v):
    """Hourly log correction for each daily gauge: how much more (or less) it caught than the grid at its spot.

    Uses three-day sums, so a report filed on the wrong day does little harm. Gauges that do not follow the
    grid (correlation under 0.7 at every reading hour) are left out for that six-year period.
    """
    out = {}
    for s in DAILY_RAIN:
        d = pd.read_csv(RAW / f"daily_{s}.csv", index_col=0, parse_dates=["date"])
        o = pd.Series(d.rain_in.to_numpy(), pd.DatetimeIndex(d.date))
        o = o[~o.index.duplicated()]
        r24 = pd.Series(grid_at(v, SPOT[s]), idx).rolling(24).sum()
        f = pd.Series(np.nan, idx)
        for y0 in range(1987, 2027, 6):
            z = o[str(y0):str(y0 + 5)]
            best = (0.7, None)
            for hr in range(-24, 28, 3):
                a = r24.reindex(z.index + pd.Timedelta(hours=hr)).to_numpy()
                m = np.isfinite(a) & ((z.to_numpy() > 0.1) | (a > 0.1))
                if m.sum() > 30:
                    c = np.corrcoef(z.to_numpy()[m], a[m])[0, 1]
                    if c > best[0]:
                        best = (c, hr)
            if best[1] is None:
                continue
            hr = pd.Timedelta(hours=best[1])
            a = pd.Series(r24.reindex(z.index + hr).to_numpy(), z.index)
            m = a.notna()
            bias = z[m].sum() / a[m].sum()
            g3 = z.asfreq("D").rolling(3, center=True, min_periods=3).sum()
            a3 = a.asfreq("D").rolling(3, center=True, min_periods=3).sum()
            g3 = g3.where(~((a3 > 0.6) & (g3 / bias < 0.35 * a3)))  # false zeros and unread days
            k = np.log((g3 / bias + 0.25) / (a3 + 0.25)).dropna().clip(-0.8, 1.1)
            for day, x in k.items():
                f.loc[day + hr - pd.Timedelta(hours=23):day + hr] = x
        out[s] = f
    return pd.DataFrame(out)


def _grid_tables(lean=0.15):
    """The slow part: reads the whole 39-year grid (about 2 GB). Returns good, raw, normals, and the grid at each gauge.

    lean: how strongly to keep the raw grid; it only matters where no gauge is near in distance and elevation.
    """
    idx, v = load_box()
    lat, lon = aorc.box_latlon()
    W = zone_cells(lat, lon, aorc.STEP)
    raw = pd.DataFrame(np.tensordot(np.nan_to_num(v), W, axes=([1, 2], [1, 2])), idx, UNITS)
    raw[np.isnan(v[:, 17, 20])] = np.nan
    F = daily_factors(idx, v)
    G, ok = gauge_weights(list(F)), F.notna().to_numpy()
    X = np.where(ok, F.fillna(0).to_numpy(), 0)
    good = raw * np.exp((X @ G.T) / (ok @ G.T + lean))
    spots = pd.DataFrame({k: grid_at(v, SPOT[k]) for k in SPOT}, idx)
    return good, raw, np.nansum(v, axis=0) / (len(idx) / 8766), spots


@functools.cache
def grid_tables():
    """_grid_tables, saved to disk and rebuilt when the areas, gauges or grid files change."""
    files = sorted(RAW.glob("aorcbox_*.npz")) + sorted(RAW.glob("daily_*.csv"))
    key = hashlib.md5(repr((UNITS, SHARE.tolist(), SPOT, [(f.name, f.stat().st_size, f.stat().st_mtime) for f in files],
                            inspect.getsource(_grid_tables), inspect.getsource(daily_factors), inspect.getsource(gauge_weights))).encode()).hexdigest()
    path = RAW.parent / "processed" / "grid_tables.pkl"
    if path.exists():
        old, tables = pd.read_pickle(path)
        if old == key:
            return tables
    tables = _grid_tables()
    pd.to_pickle((key, tables), path)
    return tables


def corrected_grid():
    """Hourly unit rain from the grid, pulled toward the daily gauges; the raw grid; and yearly normals."""
    return grid_tables()[:3]


def fix_units(rain, grid):
    """Some gauges reach the archive at exactly 0.254 of the true depth (a unit slip that comes and goes).

    Each month's total is compared with a trusted copy or the grid at the same spot, and scaled back when it fits
    the slip clearly better than the plain reading.
    """
    k = lambda x: x.index.year * 12 + x.index.month
    known = rain.notna()
    hourly = known.resample("1h", label="right", closed="right").mean() > 0.9
    g = grid.resample("1h", label="right", closed="right").sum(min_count=1).reindex(hourly.index)
    r = rain.resample("1h", label="right", closed="right").sum()
    ok = hourly & g.notna()
    a, b = r[ok].groupby(k(r[ok])).sum(), g[ok].groupby(k(g[ok])).sum()
    ratio = (a / b)[b > 0.8]
    slip = ratio[(np.log(ratio.clip(lower=1e-3)) - np.log(0.254)).abs() < (np.log(ratio.clip(lower=1e-3))).abs()].index
    votes = pd.Series(np.where(ratio.index.isin(slip), 1.0, 0.0), ratio.index)
    if votes.empty:
        return rain, ratio
    m = pd.Series(k(rain), rain.index)
    near = votes.reindex(range(m.min(), m.max() + 1)).interpolate("nearest").ffill().bfill()  # dry months follow their neighbors
    return rain * np.where(m.map(near).to_numpy() > 0.5, 1 / 0.254, 1.0), ratio


def gauge_series(live=False):
    """15-min inches for every sub-daily gauge. live: hold hourly gauges back until their hour has ended."""
    out, vw = {}, storms.load_rain()
    same = {"6148": "WNDC1", "6149": "WUNC1", "6150": "HUDC1", "6146": "LTPC1", "6142": "TTLC1", "6147": "WBXC1"}
    if list(RAW.glob("archive_*.csv")):
        at = grid_tables()[3]
        idx = at.index
        trusted = vw.mean(axis=1)  # the water district's own copies carry the right units; used after the grid ends
        ref_late = trusted[trusted.index > idx[-1]].resample("1h", label="right", closed="right").sum()
        usual = lambda n: at[n].sum()
        base = np.mean([usual(x) for x in same])
        for g, s in load_archive("PC").items():
            if g in HADS_RAIN and len(s) > 500:
                r = accumulator_to_rain(s)
                grid = at[g]
                ref = pd.concat([grid, ref_late * usual(g) / base])  # scaled to what is normal at this spot
                out[g], _ = fix_units(r, ref)
                if live and s.index.to_series().diff().median() > 0.5 * storms.H:
                    out[g] = out[g].shift(3)
    for g in RAIN_GAUGES:  # the water district's own copy wins where both exist
        a, b = vw[g], out.get(same[g])
        out[same[g]] = a if b is None else a.combine_first(b)
    df = pd.DataFrame(out).sort_index()
    df = df[df.index >= "2010-12-01"]
    return df.where(df <= 0.8)


def normals_at(names, normal):
    """Usual yearly rain on the grid at each gauge."""
    lat, lon = aorc.box_latlon()
    return np.array([normal[round((SPOT[k][0] - lat[0]) / aorc.STEP), round((SPOT[k][1] - lon[0]) / aorc.STEP)] for k in names])


def from_gauges(g, normal):
    """Unit rain from sub-daily gauges alone, and the total gauge weight behind each step."""
    names = list(g)
    lat, lon = aorc.box_latlon()
    clim = normals_at(names, normal)
    W = gauge_weights(names)
    unit_normal = (zone_cells(lat, lon, aorc.STEP) * normal).sum(axis=(1, 2))
    ok = g.notna().to_numpy()
    total = ok @ W.T
    r = (np.nan_to_num(g.to_numpy()) / clim) @ W.T / np.maximum(total, 1e-9) * unit_normal
    return pd.DataFrame(r, g.index, UNITS).where(total > 0.05), pd.DataFrame(total, g.index, UNITS)


def screen(g, clim):
    """Blank a gauge on wet days when it logs under 30% or over 350% of its neighbors (each scaled to its usual catch)."""
    n = g / clim
    day = n.rolling(96, center=True, min_periods=48).sum()
    med = day.median(axis=1)
    lots = (day.notna().sum(axis=1) >= 3) & (med > 0.4 / clim.mean())
    bad = (day.lt(0.30 * med, axis=0) | day.gt(3.5 * med, axis=0)) & lots.to_numpy()[:, None]
    return g.mask(bad), bad


def radar_zones():
    """15-min zone rain from radar: the 15-min pattern scaled to the gauge-corrected hour. Also the raw cells' usual bias."""
    w = mrms.cell_weights(aorc.basin_outline(RAW / "basin.json"))
    s = SPOTS
    C = w[["lat", "lon"]].to_numpy()
    near = np.array([np.argmin(((C - p) ** 2).sum(axis=1)) for p in s[["lat", "lon"]].to_numpy()])
    W = np.zeros((len(UNITS), len(C)))
    for z, c in zip(s.unit, near):
        W[UNITS.index(z), c] += 1
    W /= W.sum(axis=1, keepdims=True)

    def read(kind):
        f = sorted(RAW.glob(f"radar_{kind}_*.csv"))
        d = pd.concat([pd.read_csv(x, index_col=0) for x in f])
        d.index = storms._pst(d.index)
        d = d[~d.index.duplicated()].sort_index()
        v = d.to_numpy(float)
        ok = np.isfinite(v).mean(axis=1) > 0.8
        return pd.DataFrame(np.where(ok[:, None], np.nan_to_num(v) @ W.T, np.nan), d.index, UNITS)

    hour, q = read("hour"), read("quarter")
    t = pd.date_range(hour.index[0] - pd.Timedelta(minutes=45), hour.index[-1], freq="15min")
    end = t.ceil("h")
    H = hour.reindex(end).set_axis(t)
    Q = q.reindex(t)
    full = Q.notna().all(axis=1).groupby(end).transform("sum") == 4
    tot = Q.groupby(end).transform("sum")
    share = pd.DataFrame(np.where((tot > 0.004).to_numpy() & full.to_numpy()[:, None], Q / tot, 0.25), t, UNITS)
    return H * share, hour


def old_radar():
    """15-min inches per area from raw radar scans around the big storms of 1995-2020. Radar's own scale."""
    parts = []
    for f in sorted(RAW.glob("oldradar_*.csv")):
        d = pd.read_csv(f, index_col=0)
        d.index = storms._pst(d.index)
        fine = d.reindex(d.index.union(pd.date_range(d.index[0].ceil("5min"), d.index[-1], freq="5min"))).interpolate("time", limit=8)
        fine = fine[fine.index == fine.index.floor("5min")]
        parts.append((fine.resample("15min", label="right", closed="right").mean() * 0.25)[UNITS])
    if not parts:
        return None
    d = pd.concat(parts)
    return d[~d.index.duplicated()].sort_index()


def merged(use=("grid", "gauges", "radar"), grid_delay=0):
    """The training record: 15-min inches per unit, on the grid's overall scale."""
    good, raw, normal = corrected_grid()
    parts, weights = [], []
    q = (good / 4).resample("15min").asfreq().bfill(limit=3).shift(grid_delay)  # 3 = no step sees rain yet to fall
    g = gauge_series(live=grid_delay > 0) if "gauges" in use else None
    if g is not None:
        g, _ = screen(g, normals_at(list(g), normal))
        r, w = from_gauges(g, normal)
        q = q.reindex(q.index.union(r.index))
        r, w = r.reindex(q.index), w.reindex(q.index).fillna(0)
        both = r.notna() & q.notna()
        r = r * (q.where(both).sum().sum() / r.where(both).sum().sum())  # one scale for the whole record
        parts.append(r)
        weights.append(2 * w.clip(upper=1))
    if "radar" in use and list(RAW.glob("radar_quarter_*.csv")):
        r, hour = radar_zones()
        r = r.shift(grid_delay)
        ref = parts[0] if parts else q
        r = r.reindex(q.index)
        both = r.notna() & ref.notna()
        r = r * (ref.where(both).sum() / r.where(both).sum()).clip(0.5, 2.5)  # per unit: hills hide some rain from radar
        parts.append(r)
        weights.append(pd.DataFrame(1.0, q.index, UNITS))
    if "radar" in use and old_radar() is not None:
        r = old_radar().reindex(q.index)
        # radar sets the timing within a storm; the gauge-corrected grid sets the amount over the whole storm
        on = r.notna().any(axis=1)
        run = (on != on.shift()).cumsum()
        so_far = grid_delay > 0  # a live forecast can only scale by the rain up to now
        total = lambda x: (lambda g: g.cumsum() if so_far else g.transform("sum"))(x.where(r.notna()).groupby(run))
        k = (total(q) / total(r)).where(total(r) > 0.05).clip(0.2, 6)
        # judged by local hourly gauges in 2012-2017: the grid's timing is a little better when the two agree,
        # but when they disagree (Feb 20, 2017) the radar was right and the grid wrong
        x, y = ((z.where(on) @ SHARE).rolling(4).sum() for z in (r, q))
        match = pd.concat([x, y, run], axis=1, keys=("x", "y", "run"))[on]
        match = run.map(match.groupby("run")[["x", "y"]].apply(lambda d: d.x.corr(d.y)))
        parts.append(r * k)
        weights.append(pd.DataFrame(np.outer(np.full(len(q), 1.0) if so_far else np.where(match < 0.6, 2.0, 0.4), np.ones(len(UNITS))), q.index, UNITS))
    parts.append(q)
    weights.append(pd.DataFrame(0.5, q.index, UNITS))
    top = sum((x * w).fillna(0) for x, w in zip(parts, weights))
    bot = sum(w.where(x.notna(), 0) for x, w in zip(parts, weights))
    return (top / bot.where(bot > 0)).fillna(0)
