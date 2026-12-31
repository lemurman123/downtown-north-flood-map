"""Creek model with 11 areas. Each has its own rain and soil; its runoff then travels its own distance to Stanford.

In each area: a soil store decides how much rain runs off (more when wet, more in a downpour), a hillside
store feeds the creek (faster when deep), some runoff goes straight to the creek, and the rest seeps out slowly.
Area flows are delayed by creek distance / water speed, added up, and smoothed by one channel store.
"""
import numpy as np
import pandas as pd
from numba import njit

from . import zonerain as Z

CFS = 37.4 * 640 * 1.008  # one inch per hour over the whole basin
NAMES = ["soil_in", "shape", "min_runoff", "downpour", "dry_per_day", "hill_h", "speedup", "direct", "slow_days", "seep",
         "speed_kmh", "channel_h", "upper_soil", "valley_runoff", "rain_scale", "bear_soil", "trancos_soil", "lake_h"]
LOW = np.array([2, 0.5, 0.0, 0.0, 0.003, 0.2, 1.0, 0.0, 0.5, 0.01, 2.0, 0.05, 0.25, 0.0, 1.0, 0.3, 0.3, 0.05])
HIGH = np.array([40, 25, 0.10, 0.8, 0.08, 60, 4.5, 0.9, 60, 1.0, 14, 3.0, 4.0, 0.50, 1.8, 3.0, 3.0, 8.0])
START = np.array([14, 8, 0.01, 0.1, 0.012, 15, 2.3, 0.2, 30, 0.05, 5, 0.4, 1.0, 0.2, 1.25, 0.9, 0.8, 2.5])

KM = Z.SPOTS.groupby("unit").creek_km.median().reindex(Z.UNITS).to_numpy()
UPPER = np.array([u.endswith("upper") for u in Z.UNITS])
BEAR = np.array(["Bear Creek" in u or "West Union" in u for u in Z.UNITS])
TRANCOS = np.array(["Los Trancos" in u for u in Z.UNITS])
LAKE = np.array(["Sausal" in u or "Corte Madera" in u for u in Z.UNITS])  # drains through Searsville Lake
VALLEY = np.array([u.startswith("Main valley") for u in Z.UNITS])
# upstream gauges: which areas drain through them, and their distance from Stanford (km of creek)
GAUGES = {"SHJC1": ("Bear Creek", "West Union"), "SVHC1": ("Sausal", "Corte Madera"), "LTQC1": ("Los Trancos",)}
MEMBER = np.array([[any(k in u for k in v) for u in Z.UNITS] for v in GAUGES.values()])
OUTLET_KM = np.array([7.4, 7.9, 5.6])


def steps(rain, busy=None):
    """Keep 15-min steps from 3 h before rain to 12 h after, and wherever `busy`; join the rest into 3 h steps.

    Returns the row that ends each step. Storm peaks move by at most 0.1% against keeping every step.
    """
    wet = pd.Series(rain.sum(axis=1).to_numpy() > 0.05)  # summed over 11 areas, so about 0.02 in/h
    near = wet[::-1].rolling(12, min_periods=1).max()[::-1].astype(bool) | wet.rolling(48, min_periods=1).max().astype(bool)
    if busy is not None:
        near |= pd.Series(np.asarray(busy))
    i = np.arange(len(rain))
    season_end = np.r_[np.diff(rain.index.asi8) > 100 * np.diff(rain.index.asi8).min(), True]
    return i[near.to_numpy() | (i % 12 == 11) | season_end]


@njit(cache=True, fastmath=True)
def _areas(rain, dt, start, p, smax, cmin, share):
    """Flow leaving each area (cfs) at each step, before travel."""
    shape, burst, dry, kh, m, direct, ks, seep = p
    n, nu = rain.shape
    out = np.zeros((n, nu))
    for u in range(nu):
        sm, cm = smax[u], cmin[u]
        s, a, g = 0.1 * sm, 0.0, 0.0
        last, fdry, fslow = -1.0, 0.0, 0.0
        for i in range(n):
            h = dt[i]
            if h != last:  # nearly every step has the same length, so these rarely change
                last, fdry, fslow = h, 1 - np.exp(-dry * h / 24), 1 - np.exp(-h / (24 * ks))
            if start[i]:
                s, a, g = 0.1 * sm, 0.0, 0.0
            r = rain[i, u]
            run = 0.0
            if r > 0:
                f = max(cm, (s / sm) ** shape) + burst * r / h
                run = r * min(1.0, f)
                s += r - run
                if s > sm:
                    run += s - sm
                    s = sm
            e = s * fdry
            s -= e
            quick = run * direct
            a += run - quick
            o = quick
            if a > 1e-5:
                x = a * (1 - np.exp(-h / kh * (a / 0.5) ** (m - 1)))
                a -= x
                o += x
            g += e * seep
            b = g * fslow
            g -= b
            out[i, u] = (o + b) / h * CFS * share[u]
    return out


@njit(cache=True, fastmath=True)
def _travel(out, t, lag, use):
    """Add up area flows, each read `lag` hours earlier."""
    n = len(t)
    q = np.zeros(n)
    for u in range(out.shape[1]):
        if not use[u]:
            continue
        j = 0
        for i in range(n):
            x = t[i] - lag[u]
            while j < n - 1 and t[j + 1] <= x:
                j += 1
            if j >= n - 1 or t[j] > x:
                q[i] += out[min(j, n - 1), u]
            else:
                w = (x - t[j]) / (t[j + 1] - t[j])
                q[i] += out[j, u] * (1 - w) + out[j + 1, u] * w
    return q


@njit(cache=True, fastmath=True)
def _smooth(q, dt, k):
    out, s, last, f = np.zeros(len(q)), q[0], -1.0, 0.0
    for i in range(len(q)):
        if dt[i] != last:
            last, f = dt[i], 1 - np.exp(-dt[i] / k)
        s += (q[i] - s) * f
        out[i] = s
    return out


def area_flows(rain, dt, start, p):
    """Flow leaving each area, cfs, with the Searsville Lake delay already applied."""
    soil = p[0] * np.where(UPPER, p[12], 1.0) * np.where(BEAR, p[15], 1.0) * np.where(TRANCOS, p[16], 1.0)
    a = _areas(rain * p[14], dt, start, p[[1, 3, 4, 5, 6, 7, 8, 9]], soil, np.where(VALLEY, p[13], p[2]), Z.SHARE)
    for u in np.where(LAKE)[0]:
        a[:, u] = _smooth(a[:, u].copy(), dt, p[17])
    return a


def run(rain, dt, t, start, p, upstream=False):
    """rain: inches per step per area, scaled up by rain_scale (local gauges read about 20% above the grid). Returns Stanford cfs (and the upstream gauges)."""
    p = np.asarray(p, float)
    a = area_flows(rain, dt, start, p)
    q = _smooth(_travel(a, t, KM / p[10], np.ones(len(KM), np.bool_)), dt, p[11])
    if not upstream:
        return q
    up = [_smooth(_travel(a, t, np.maximum(KM - o, 0.3) / p[10], m), dt, p[11]) for o, m in zip(OUTLET_KM, MEMBER)]
    return q, np.array(up)


def on_the_way(rain, dt, t, start, p, hours):
    """Stanford flow `hours` ahead using only rain that has already fallen.

    Water that has left an area but not yet arrived is known exactly. Areas closer than that are assumed
    to keep draining at the hillside rate. Returns one column per lead time.
    """
    p = np.asarray(p, float)
    a = area_flows(rain, dt, start, p)
    lag = KM / p[10]
    out = np.zeros((len(t), len(hours)))
    for c, h in enumerate(hours):
        for u in range(len(lag)):
            one = np.zeros(len(lag), np.bool_)
            one[u] = True
            wait = lag[u] - h
            v = _travel(a, t, np.maximum(lag - h, 0.0), one)
            out[:, c] += v * (np.exp(wait / max(p[5], 1.0)) if wait < 0 else 1.0)
    return out
