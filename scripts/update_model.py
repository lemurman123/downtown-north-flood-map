"""Bring live data up to date, run our creek model forward, and write app/data/model.json for the creek data page.

usage: python scripts/update_model.py            once (about 20 s; a few minutes after a long gap)
Keeps this winter's files in data/raw current. If a source fails, the rest still run and the page is told what is missing.
"""
import json, os, sys, time, warnings; sys.path[:0] = [".", "scripts"]; warnings.filterwarnings("ignore")
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from functools import partial
from pathlib import Path
import numpy as np, pandas as pd
from floodmap import aorc, fetch, hrrr, live as L, mrms, storms, zonerain as Z
import update_stations

RAW, H, LIVE = Z.RAW, L.H, Z.RAW.parent / "live"
HOUR, FIRST, QUARTER = "MultiSensor_QPE_01H_Pass2_00.00", "MultiSensor_QPE_01H_Pass1_00.00", "RadarOnly_QPE_15M_00.00"


def put(path, df):
    part = path.with_suffix(".part"); df.to_csv(part); part.replace(path)


def flow(now, wy):
    path = RAW / f"usgs_{wy}.csv"; start = f"{wy-1}-10-01"
    old = pd.read_csv(path, index_col=0) if path.exists() else None
    if old is not None and len(old): start = f"{pd.Timestamp(old.index[-1]) - 3 * pd.Timedelta(days=1):%Y-%m-%d}"
    new = fetch.usgs_iv(start, f"{now + pd.Timedelta(days=2):%Y-%m-%d}"); new.index = new.index.astype(str)
    if old is not None: old.index = pd.to_datetime(old.index, utc=True).astype(str); new.index = pd.to_datetime(new.index, utc=True).astype(str); new = pd.concat([old[~old.index.isin(new.index)], new]).sort_index()
    put(path, new)


def gauge(g, wy):
    path = RAW / f"rain_{g}_{wy}.csv"; new = fetch.valley_water_rain(g, f"{wy-1}-10-1", f"{wy}-6-1")
    if path.exists() and len(new) < 0.9 * len(pd.read_csv(path)): raise RuntimeError(f"gauge {g} came back short")
    put(path, new)


def cells(job):
    product, t, w = job
    try: return mrms.cell_values(t, product, w)
    except Exception: return None


def radar(now, vw):
    """Hourly gauge-and-radar rain for the last 8 h and every earlier hour a gauge saw rain; 15-min radar for the wet ones."""
    utc = now + 8 * H; w = mrms.cell_weights(aorc.basin_outline(RAW / "basin.json"))
    note = LIVE / "first_pass.json"; first = set(json.loads(note.read_text())) if note.exists() else set()
    def load(kind, day):
        p = RAW / f"radar_{kind}_{day:%Y%m%d}.csv"
        if not p.exists(): return None
        d = pd.read_csv(p, index_col=0); d.index = pd.to_datetime(d.index); return d
    def add(kind, got):
        for day, g in pd.Series(got).groupby(lambda t: t.floor("D")):
            d = pd.DataFrame({t: v for t, v in g.items()}).T.round(4); old = load(kind, day)
            if old is not None: d.columns = old.columns; d = pd.concat([old[~old.index.isin(d.index)], d]).sort_index()
            put(RAW / f"radar_{kind}_{day:%Y%m%d}.csv", d)
    have = {k: set().union(*[set(d.index) for i in range(12) if (d := load(k, utc.floor("D") - pd.Timedelta(days=i))) is not None]) for k in ("hour", "quarter")}
    wet = vw[now - pd.Timedelta(days=10):].max(axis=1).resample("1h", label="right", closed="right").sum()
    want = sorted(set(pd.date_range(utc.floor("h") - 7 * H, utc.floor("h"), freq="h")) | {t + 8 * H for t in wet.index[wet > 0] if t + 8 * H <= utc})
    todo = [t for t in want if t not in have["hour"] or str(t) in first]
    with ProcessPoolExecutor(3) as ex:
        a = dict(zip(todo, ex.map(cells, [(HOUR, t, w) for t in todo])))
        late = [t for t in todo if a[t] is None and t not in have["hour"]]
        b = dict(zip(late, ex.map(cells, [(FIRST, t, w) for t in late])))
        got = {t: v for t, v in {**a, **{t: v for t, v in b.items() if v is not None}}.items() if v is not None}
        if got: add("hour", got)
        first = (first - {str(t) for t in a if a[t] is not None}) | {str(t) for t in b if b[t] is not None}
        fine = [t - pd.Timedelta(minutes=m) for t, v in got.items() if np.nanmean(v) > 0.005 for m in (45, 30, 15, 0)]
        fine = [t for t in fine if t not in have["quarter"]]
        c = {t: v for t, v in zip(fine, ex.map(cells, [(QUARTER, t, w) for t in fine])) if v is not None}
        if c: add("quarter", c)
    note.write_text(json.dumps(sorted(first)))
    newest = max(set(got) | have["hour"])
    if utc - newest > 3 * H: raise RuntimeError(f"newest radar hour is {newest} UTC")


def rain_forecast(now):
    """Watershed inches per hour from the newest 48-hour HRRR run that has arrived; each is kept once fetched."""
    k = (now + 8 * H - 1.7 * H).floor("6h")
    idx = np.load(RAW / "hrrr_past.npz")["cells"]
    for r in [k - 6 * i * H for i in range(3)]:
        p = LIVE / f"hrrr_{r:%Y%m%d_%H}.csv"
        if not p.exists():
            try:
                with ProcessPoolExecutor(4) as ex: v = list(ex.map(partial(hrrr.rain_hour, r, idx=idx), range(1, 49)))
            except Exception: continue
            put(p, pd.DataFrame({"rain_in": v}, index=r + np.arange(1, 49) * H))
        d = pd.read_csv(p, index_col=0)
        return r, pd.Series(d.rain_in.to_numpy(), pd.to_datetime(d.index) - 8 * H)
    raise RuntimeError("no rain forecast")


def stations(fresh):
    try: update_stations.main(fresh)
    except Exception as e: print("station file not updated:", type(e).__name__, str(e)[:120], flush=True)


def main():
    LIVE.mkdir(exist_ok=True); began = time.time(); now = (pd.Timestamp.now("UTC").tz_localize(None) - 8 * H).floor("15min"); wy = now.year + (now.month >= 10); missing = []
    def attempt(name, job):
        try: return job()
        except Exception as e: missing.append(name); print("MISSING", name, type(e).__name__, str(e)[:120], flush=True)
    with ThreadPoolExecutor(4) as ex:
        jobs = [ex.submit(attempt, "creek flow", lambda: flow(now, wy))] + [ex.submit(attempt, "hill gauges", partial(gauge, g, wy)) for g in storms.RAIN_GAUGES]
        [j.result() for j in jobs]
    side = ThreadPoolExecutor(1).submit(stations, missing.count("hill gauges") < 3)  # alongside, so a slow station source never holds up the model
    vw = storms.load_rain()
    if missing.count("hill gauges") < 3: vw = vw.reindex(pd.date_range(vw.index[0], max(now, vw.index[-1]), freq="15min")).fillna({c: 0 for c in vw})  # the service leaves zeros out
    missing = sorted(set(missing)); attempt("radar", lambda: radar(now, vw))
    fc = attempt("rain forecast", lambda: rain_forecast(now))
    if fc is None: raise SystemExit("no rain forecast, so nothing new was written")
    rain = L.mix(vw[f"{wy-1}-10-01":], Z.radar_zones()[0]); rain = rain.reindex(pd.date_range(rain.index[0], now, freq="15min")).fillna(0)
    q = storms.load_flow().flow_cfs.astype(float).dropna(); seen, at = q.iloc[-1], q.index[-1]
    fresh = now - at <= 2 * H
    p = L.members(); out, up = L.ahead(rain, now, fc[1], p, seen if fresh else None, upstream=True)
    ms = lambda t: int(pd.Timestamp(t).value // 10**6 + 8 * 3600e3); hourly = out[::2]
    past = (rain @ Z.SHARE)
    data = dict(made=int(time.time() * 1000), start=ms(now), step_min=30, flow=hourly.round(0).astype(int).tolist(), seen=[ms(at), round(float(seen))] if fresh else None, forecast_run=ms(fc[0] - 8 * H), missing=missing,
                up=dict(start=ms(up.index[0]), **{g: up[g][::2].round(0).astype(int).tolist() for g in up}),
                rain=dict(day=round(float(past[now - 24 * H:].sum()), 2), season=round(float(past.sum()), 1), next=round(float(fc[1][now:now + 24 * H].sum()), 2)))
    path = Path("app/data/model.json"); part = path.with_suffix(".part"); part.write_text(json.dumps(data, separators=(",", ":"))); part.replace(path)
    print(f"{now} PST: now {seen:.0f} cfs, highest expected {hourly.max():.0f} at {hourly.idxmax()}; rain {data['rain']}; missing {missing}; {time.time()-began:.0f} s", flush=True)
    side.result(); return data


if __name__ == "__main__": main()
