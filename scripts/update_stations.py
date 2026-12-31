"""Every station's last eight days in one small file for the station page: app/data/stations.json. update_model.py runs this on each pass.

Water: NOAA's gauges. Rain: Valley Water's own gauges, and the rest from Iowa State's archive in a single request (it refuses several at once).
Five Valley Water gauges read about a quarter of their real rain in that archive, so never take those from it.
"""
import io, json, sys, time; sys.path[:0] = [".", "scripts"]
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np, pandas as pd
from floodmap import fetch, storms

WATER = "SHJC1 SVHC1 LTQC1 SFCC1 WAVC1 CHJC1 WBYC1 MMVC1 AFCC1 MFSC1".split(); FLOW = WATER[:3]
OTHER = "ENFC1 LAHC1 LOAC1 PUGC1 PAAC1 RWCC1".split(); DAYS, STEP, OUT = 8, pd.Timedelta(minutes=15), Path("app/data/stations.json")


def water(g):
    """Readings on the 15-minute grid (UTC), without bad values or lone jumps."""
    for n in range(3):
        r = fetch.S.get(f"https://api.water.noaa.gov/nwps/v1/gauges/{g}/stageflow/observed", timeout=30)
        if r.ok: break
        time.sleep(3)
    r.raise_for_status(); d = [x for x in r.json()["data"] if x["primary"] > -90]
    s = pd.Series([x["primary"] * (1000 if g in FLOW else 1) for x in d], pd.to_datetime([x["validTime"] for x in d]).tz_localize(None), dtype=float).sort_index(); s = s[~s.index.duplicated()]
    if g not in FLOW: s = s[(s - s.rolling(5, center=True, min_periods=1).median()).abs() < 2.5]
    if g != "MFSC1": s = s.clip(lower=0)
    return s.groupby(s.index.round("15min")).last()


def rises(s):
    """Rain in each quarter hour from a running total. Resets and glitches count as nothing; a total that jumps back up isn't new rain."""
    s = s[s >= 0]; s = s[~((s < s.shift()) & (s.shift(-1) >= s.shift()))]; d = s.diff(); d[(d < 0) | (d > 1.5)] = 0
    return d.iloc[1:].groupby(d.index[1:].ceil("15min")).sum()


def archive(now, since):
    q = [("stations", g) for g in OTHER] + [("sts", f"{since:%Y-%m-%dT%H:%MZ}"), ("ets", f"{now + pd.Timedelta(hours=1):%Y-%m-%dT%H:%MZ}"), ("what", "txt")]
    why = ""
    for n in range(2):
        try:
            r = fetch.S.get("https://mesonet.agron.iastate.edu/cgi-bin/request/hads.py", params=q, timeout=(6, 25))
            if r.ok and r.text.startswith("station"): break
            why = f"{r.status_code} {r.text[:60]!r}"
        except Exception as e: why = type(e).__name__
        time.sleep(12)
    else: raise RuntimeError(f"rain archive: {why}")
    d = pd.read_csv(io.StringIO(r.text)); d["t"] = pd.to_datetime(d.utc_valid); out = {}
    for g, x in d.groupby("station"):
        c = [k for k in x if k.startswith("PC") and x[k].notna().sum() > 3]
        if c: s = x.set_index("t")[c[0]].dropna().sort_index(); s = s[~s.index.duplicated()]; out[g] = (rises(s), s.index[-1])
    return out


def main(fresh_rain=True):
    """fresh_rain: Valley Water's files were just updated, so a gap in them means no rain rather than no data."""
    began = time.time(); now = pd.Timestamp.now("UTC").tz_localize(None).floor("15min"); grid = pd.date_range(now - pd.Timedelta(days=DAYS), now, freq=STEP); bad = []
    old = json.loads(OUT.read_text()) if OUT.exists() else {}; old = old if old.get("step_min") == 15 else {}; k = int((grid[0].value // 10**6 - old.get("start", 0)) // 900000)
    kept = {kind: {g: ((v[max(k, 0):]) + [None] * len(grid))[:len(grid)] for g, v in old.get(kind, {}).items()} for kind in ("water", "rain")}  # the last file, on the new clock
    ends = [max((i for i, v in enumerate(kept["rain"].get(g, [])) if v is not None), default=-1) for g in OTHER]; since = grid[max(min(ends) - 24, 0)] if min(ends) > 96 else grid[0] - pd.Timedelta(hours=3)  # the archive limits how often and how much, so ask only for what is new
    def safe(f, *a):
        try: return f(*a)
        except Exception as e: bad.append(f"{a[0]}" if isinstance(a[0], str) else "rain archive"); print("MISSING station", a[0], type(e).__name__, str(e)[:90], flush=True)
    with ThreadPoolExecutor(5) as ex: arc = ex.submit(safe, archive, now, since); W = dict(zip(WATER, ex.map(lambda g: safe(water, g), WATER))); arc = arc.result() or {}
    whole = lambda s, k: [None if not np.isfinite(v) else int(round(v * k)) for v in s]
    data = dict(made=int(time.time() * 1000), start=int(grid[0].value // 10**6), step_min=15, water={g: whole(s.reindex(grid), 1 if g in FLOW else 100) for g, s in W.items() if s is not None and len(s)}, rain={})
    for g, (s, last) in arc.items(): s = s.reindex(grid); s[(grid > since + STEP) & (grid <= last.ceil("15min")) & s.isna()] = 0; new = whole(s, 100); was = kept["rain"].get(g, [None] * len(grid)); data["rain"][g] = [b if t <= since + pd.Timedelta(hours=2) and b is not None else a for t, a, b in zip(grid, new, was)]
    if fresh_rain:
        vw = storms.load_rain(); vw.index = vw.index + pd.Timedelta(hours=8)
        for g in vw: data["rain"][g] = whole(vw[g].reindex(grid).fillna(0), 100)
    for kind, want in (("water", WATER), ("rain", [*OTHER, *storms.RAIN_GAUGES])):  # a source that is down keeps its last readings
        for g in want:
            if g not in data[kind] and g in kept[kind]: data[kind][g] = kept[kind][g]
    if not data["water"]: raise RuntimeError("no water stations")
    part = OUT.with_suffix(".part"); part.write_text(json.dumps(data, separators=(",", ":"))); part.replace(OUT)
    print(f"stations: {len(data['water'])} water, {len(data['rain'])} rain; {OUT.stat().st_size // 1000} KB; {time.time() - began:.0f} s", flush=True); return data


if __name__ == "__main__": main()
