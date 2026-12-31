"""Download creek and rain records from public, no-login sources."""
import io
import time

import pandas as pd
import requests

from .sites import USGS_SITE

S = requests.Session()
S.headers["User-Agent"] = "creek-response-study/0.1"


USGS = "https://api.waterdata.usgs.gov/ogcapi/v0/collections"


def _usgs_items(collection, **params):
    """All rows from a USGS Water Data collection, following its paging links."""
    url, rows = f"{USGS}/{collection}/items", []
    params = dict(f="json", limit=20000, skipGeometry="true", **params)
    while url:
        for attempt in range(4):
            r = S.get(url, params=params, timeout=60)
            if r.status_code not in (429, 500, 502, 503, 504):
                break
            time.sleep(5 * 2 ** attempt)
        r.raise_for_status()
        d = r.json()
        rows += [f["properties"] for f in d["features"]]
        url = next((l["href"] for l in d.get("links", []) if l["rel"] == "next"), None)
        params = None  # the next link already carries them
    return rows


def usgs_iv(start, end, site=USGS_SITE, codes=("00060", "00065")):
    """15-min flow (cfs) and stage (ft), indexed in UTC. Provisional values included. Dates are Pacific standard."""
    span = f"{start}T08:00:00Z/{(pd.Timestamp(end) + pd.Timedelta(days=1)).date()}T07:59:00Z"
    out = {}
    for code in codes:
        name = {"00060": "flow_cfs", "00065": "stage_ft"}[code]
        rows = _usgs_items("continuous", monitoring_location_id=f"USGS-{site}", parameter_code=code, time=span,
                           properties="time,value")
        if rows:
            s = pd.Series(pd.to_numeric([r["value"] for r in rows], errors="coerce"),
                          index=pd.to_datetime([r["time"] for r in rows], utc=True))
            s[s < -100] = float("nan")
            out[name] = s[~s.index.duplicated()]
    return pd.DataFrame(out).sort_index()


def usgs_peaks(site=USGS_SITE):
    """Annual peak flow (00060) and stage (00065) records."""
    return pd.DataFrame(_usgs_items("peaks", monitoring_location_id=f"USGS-{site}"))


def valley_water_rain(gage, start, end, wait=45):
    """15-min rain increments (inches). Zero readings are omitted by the service."""
    base = "https://alertdata.valleywater.org/sensorData"
    r = S.get(f"{base}/{gage}/download/{start}/{end}", timeout=30,
              params=dict(includeRating="true", skipZeroValues="true", format="csv"))
    r.raise_for_status()
    key = r.json()["downloadKey"]
    deadline = time.time() + wait
    while time.time() < deadline:
        status = S.get(f"{base}/CheckDownload/{key}", timeout=15).json()["status"]
        if status == "Ready":
            text = S.get(f"{base}/file/{key}", timeout=30).text
            df = pd.read_csv(io.StringIO(text))
            df.columns = ["time_local", "rain_in"]
            return df
        if status == "NoDataFound":
            return pd.DataFrame(columns=["time_local", "rain_in"])
        if status != "Downloading":
            raise RuntimeError(f"Valley Water gauge {gage}: {status}")
        time.sleep(1.5)
    raise TimeoutError(f"Valley Water gauge {gage} {start}..{end}")


def noaa_stage(lid, kind="observed"):
    """Recent observed (~30 days) or forecast stage from NOAA NWPS."""
    r = S.get(f"https://api.water.noaa.gov/nwps/v1/gauges/{lid}/stageflow/{kind}", timeout=30)
    r.raise_for_status()
    d = r.json()
    names = {"ft": "stage_ft", "kcfs": "flow_kcfs"}  # upstream gauges report flow first, the others stage first
    cols = {k: names[d[k + "Units"]] for k in ("primary", "secondary")}
    df = pd.DataFrame(d["data"])
    if df.empty:
        return df
    df.index = pd.to_datetime(df["validTime"], utc=True)
    df = df[["primary", "secondary"]].rename(columns=cols)
    return df.where(df > -100)


def iem_hads(stations, start, end, prefixes=("HG", "QR", "PC")):
    """Archived gauge reports from Iowa State HADS, UTC, one row per reading.

    HG creek stage (ft), QR creek flow (cfs), PC rain accumulator (inches, resets now and then).
    The server drops connections after about five requests in a minute, so ask for many gauges at once and pause.
    """
    r = S.get("https://mesonet.agron.iastate.edu/cgi-bin/request/hads.py", timeout=(10, 240), params=dict(
        network="CA_DCP", stations=stations, sts=f"{start}T00:00Z", ets=f"{end}T00:00Z", what="txt", delim="comma"))
    r.raise_for_status()
    if "no results found" in r.text[:200]:
        return pd.DataFrame(columns=["station", "utc_valid", "kind", "value"])
    df = pd.read_csv(io.StringIO(r.text), low_memory=False)
    out = []
    for k in prefixes:
        cols = [c for c in df.columns if c.startswith(k)]
        if cols:
            v = pd.to_numeric(df[cols].bfill(axis=1).iloc[:, 0], errors="coerce")
            out.append(df.loc[v.notna(), ["station", "utc_valid"]].assign(kind=k, value=v[v.notna()]))
    return pd.concat(out, ignore_index=True)


def ghcn_daily(station):
    """Daily rain (inches) and the hour the gauge is read, from NOAA NCEI. Flagged values are dropped."""
    r = S.get(f"https://www.ncei.noaa.gov/pub/data/ghcn/daily/by_station/{station}.csv.gz", timeout=60)
    r.raise_for_status()
    d = pd.read_csv(io.BytesIO(r.content), compression="gzip", header=None, dtype=str,
                    names=["id", "date", "element", "value", "m", "q", "s", "read_at"])
    d = d[(d.element == "PRCP") & d.q.isna() & (d.date >= "19870901")]
    return pd.DataFrame({"date": pd.to_datetime(d.date), "rain_in": d.value.astype(float) / 254, "read_at": d.read_at})
