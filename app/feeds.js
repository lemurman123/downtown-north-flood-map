// Live height, flow, forecast and rain for the creek data page, and the sums that carry NOAA's forecast down to the bridges.
const NOAA = "https://api.water.noaa.gov/nwps/v1/gauges/", NWS = "https://api.weather.gov/gridpoints/", MAPS = "https://mapservices.weather.noaa.gov/raster/rest/services/obs/";
const H = 3600e3;
const get = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(30000), referrerPolicy: "no-referrer" }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };

export const SITES = [
  { id: "SHJC1", name: "Bear Creek", at: "Sand Hill Rd", unit: "cfs" }, { id: "SVHC1", name: "Searsville Lake", at: "outflow", unit: "cfs" }, { id: "LTQC1", name: "Los Trancos Creek", at: "Arastradero Rd", unit: "cfs" },
  { id: "SFCC1", name: "Stanford", at: "golf course", unit: "ft" }, { id: "WAVC1", name: "Waverley St", at: "beside Downtown North", unit: "ft" }, { id: "CHJC1", name: "Pope-Chaucer bridge", at: "Crescent Park", unit: "ft" },
  { id: "WBYC1", name: "West Bayshore", at: "near the Bay, tidal", unit: "ft" },
];

/* sums */
export function lerp(x, xs, ys) {
  if (x <= xs[0]) return ys[0]; const n = xs.length - 1; if (x >= xs[n]) return ys[n];
  let i = 1; while (xs[i] < x) i++; return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
}
export const heightAt = (q, c) => lerp(Math.log(Math.max(q, 1)), c.q.map(Math.log), c.h);

/** How far off past forecasts of this size were this many hours ahead: 8 in 10 landed between flow x low and flow x high. */
export function miss(q, lead, band) {
  const one = (t) => { const L = [0, ...band.leads], rows = t.map((r) => lerp(Math.max(lead, 0), L, [0, ...r.map(Math.log)])); return Math.exp(lerp(Math.log(Math.max(q, 1)), band.sizes.map(Math.log), rows)); };
  return [Math.min(one(band.low), 1), Math.max(one(band.high), 1)];
}

/** Sort, drop missing values, and drop single readings that jump away from their neighbors. */
export function clean(points, jump) {
  const p = points.filter((x) => x.v != null && x.v > -90 && x.t).sort((a, b) => a.t - b.t).filter((x, i, a) => !i || x.t !== a[i - 1].t);
  return p.filter((x, i) => { const near = p.slice(Math.max(i - 2, 0), i + 3).map((y) => y.v).sort((a, b) => a - b); return Math.abs(x.v - near[near.length >> 1]) < jump; });
}
const between = (t, s, k) => { // value at a time inside a series, or null outside it
  if (!s.length || t < s[0].t || t > s.at(-1).t) return null; let a = 0, b = s.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (s[m].t <= t) a = m; else b = m; }
  return s[a].t === s[b].t ? s[a][k] : s[a][k] + ((s[b][k] - s[a][k]) * (t - s[a].t)) / (s[b].t - s[a].t);
};

/** Projected height at one gauge: [{t, h, low, high, q}]. Stanford is NOAA's own; the gauges below follow it through the fitted curves. Near the Bay a high tide (K.tide) lifts the water too. */
export function project(id, sites, ahead, K, now = Date.now(), band = K.band, oldest = 36) {
  const sf = sites.SFCC1?.points || [], own = sites[id]?.points || [], last = own.at(-1), fresh = last && now - last.t < 3 * H;
  if (!ahead?.points.length || now - ahead.made > oldest * H) return [];
  const start = fresh ? last.t : now, out = fresh ? [{ t: last.t, h: last.v, low: last.v, high: last.v, q: last.q ?? null }] : [];
  if (id === "SFCC1") {
    for (const p of ahead.points) if (p.t > start) { const [a, b] = miss(p.q, (p.t - ahead.made) / H, band), c = heightAt(p.q, K.rating); out.push({ t: p.t, h: p.h, q: p.q, low: Math.max(p.h + heightAt(p.q * a, K.rating) - c, 0), high: p.h + heightAt(p.q * b, K.rating) - c }); }
    return out;
  }
  const c = K.curves[id]; if (!c || (c.tide_zero != null && !K.tide?.length)) return [];
  const rise = (q, t) => { const h = heightAt(q, c); if (c.tide_zero == null) return h; const s = between(t, K.tide, "v"); return s == null ? null : (h ** 4 + Math.max(s - c.tide_zero, 0) ** 4) ** 0.25; };
  const lag = c.lag_min * 60e3, seen = sf.filter((p) => p.q != null), flow = (t) => { const s = between(t, seen, "q"); return s != null ? [s, 0] : [between(t, ahead.points, "q"), Math.max((t - ahead.made) / H, 0)]; };
  const was = fresh ? flow(last.t - lag)[0] : null, then = was != null ? rise(was, last.t) : null, gap = then != null ? last.v - then : 0;
  for (let t = Math.ceil(start / H) * H; t <= ahead.points.at(-1).t + lag; t += H) {
    if (t <= start) continue; const [q, lead] = flow(t - lag), base = q == null ? null : rise(q, t); if (base == null) continue;
    const dt = (t - start) / H, h = Math.max(base + gap * Math.exp(-dt / c.fade_h), 0), [a, b] = lead ? miss(q, lead, band) : [1, 1];
    const e = c.miss[q < 1000 ? 0 : 1] * Math.min(dt / 2, 1);
    out.push({ t, h, q, low: Math.max(h - Math.hypot(base - rise(q * a, t), e), 0), high: h + Math.hypot(rise(q * b, t) - base, e) });
  }
  return out;
}

/* live readings */
const flowKind = (d) => /flow|discharge/i.test(d.primaryName);
function parse(d, unit) {
  const k = flowKind(d) ? 1000 : 1, p = clean((d.data || []).map((x) => ({ t: Date.parse(x.validTime), v: x.primary > -90 ? x.primary * k : null, q: x.secondary > -90 ? x.secondary * 1000 : null })), unit === "ft" ? 2.5 : 1e9);
  return p.map((x) => ({ ...x, v: Math.max(x.v, 0) }));
}
export async function readSite(s) { return { ...s, points: parse(await get(`${NOAA}${s.id}/stageflow/observed`), s.unit) }; }
/** Just the newest reading (a small file), for keeping an open page current. */
export async function latest(s) {
  const o = (await get(NOAA + s.id)).status.observed, k = s.unit === "cfs" ? 1000 : 1;
  return o.primary > -90 ? { t: Date.parse(o.validTime), v: Math.max(o.primary * k, 0), q: o.secondary > -90 ? o.secondary * 1000 : null } : null;
}
export async function readAhead() {
  const d = await get(`${NOAA}SFCC1/stageflow/forecast`);
  return { made: Date.parse(d.issuedTime), points: (d.data || []).map((p) => ({ t: Date.parse(p.validTime), h: p.primary, q: Math.round(p.secondary * 1000) })).filter((p) => p.h > -90 && p.q >= 0) };
}

/** Our own model's projection, written by scripts/update_model.py every 15 to 30 minutes. Not used once it is 3 hours old. */
export const MODEL_OLD = 3;
export function readModel(d, K) {
  const step = d.step_min * 60e3; if (!(d.start > 0) || !d.flow?.length || d.flow.some((q) => !Number.isFinite(q) || q < 0)) throw new Error("bad model file");
  const up = {}; for (const id in d.up || {}) if (Array.isArray(d.up[id]) && d.up.start > 0 && d.up[id].every((q) => Number.isFinite(q) && q >= 0)) up[id] = d.up[id].map((q, i) => ({ t: d.up.start + i * step, q }));
  return { made: d.start, up, run: d.forecast_run, missing: d.missing || [], points: d.flow.map((q, i) => ({ t: d.start + i * step, q, h: heightAt(q, K.rating) })) };
}
export const ours = (id, sites, mine, K, now = Date.now()) => (K.hills?.[id] ? hill(id, sites, mine, K, now) : project(id, sites, mine, K, now, K.ours, MODEL_OLD));
/** The three hill gauges, in cfs. Only our model covers them. They read 0 below `floor`, so a 0 means "that or less". */
function hill(id, sites, mine, K, now) {
  const u = mine?.up?.[id], c = K.hills[id], own = sites[id]?.points || [], last = own.at(-1), fresh = last && now - last.t < 3 * H; if (!u || now - mine.made > MODEL_OLD * H) return [];
  const start = fresh ? last.t : now, was = fresh ? between(last.t, u, "q") : null, gap = was == null ? 0 : last.v < 1 ? Math.min(c.floor - was, 0) : last.v - was, out = fresh ? [{ t: last.t, h: last.v, low: last.v, high: last.v, q: last.v }] : [];
  for (const p of u) if (p.t > start) { const q = Math.max(p.q + gap * Math.exp(-(p.t - start) / H / c.fade_h), 0), [a, b] = miss(q, Math.max((p.t - mine.made) / H, 0), c); out.push({ t: p.t, h: q, q, low: q * a <= c.floor ? 0 : q * a, high: Math.max(q * b, c.floor) }); } // under the floor the gauge could be anywhere from 0 to it
  return out;
}
/** Predicted tide at Redwood City, feet above NAVD88, from yesterday to five days out. Predictions never change, so the season's come with the site; NOAA's service is the backup. */
export async function readTide(now = Date.now()) {
  const from = now - 24 * H, to = now + 5 * 24 * H;
  try { const r = await fetch("data/tide.json", { signal: AbortSignal.timeout(15000) }); if (r.ok) { const a = tideFile(await r.json(), from, to); if (a.length && a.at(-1).t >= now + 48 * H) return a; } } catch { /* ask NOAA */ }
  const day = (t) => new Date(t).toISOString().slice(0, 10).replaceAll("-", ""), d = await get(`https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?${new URLSearchParams({ product: "predictions", station: "9414523", datum: "NAVD", units: "english", time_zone: "gmt", interval: "30", format: "json", begin_date: day(from), end_date: day(to) })}`);
  return d.predictions.map((p) => ({ t: Date.parse(p.t.replace(" ", "T") + "Z"), v: +p.v })).filter((p) => Number.isFinite(p.v));
}
export const tideFile = (d, from, to) => { const step = d.step_min * 60e3, a = Math.max(Math.ceil((from - d.start) / step), 0), b = Math.floor((to - d.start) / step); return d.hundredths.slice(a, Math.max(b + 1, 0)).map((v, i) => ({ t: d.start + (a + i) * step, v: v / 100 })).filter((p) => Number.isFinite(p.v)); };
export async function getModel(K) { const r = await fetch("data/model.json", { cache: "no-store", signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(r.status); return readModel(await r.json(), K); }

/* rain, in inches. A rain day runs from 12:00 to 12:00 UTC, which is 4 a.m. to 4 a.m. in winter. */
const DAY = 24 * H, LAYERS = [32, 36, 40, 44, 48, 52, 56];
export function rainDays(results) { // totals for the last 1 to 7 days -> each day's own amount, newest last
  const v = Object.fromEntries(results.map((r) => [r.layerId, r.attributes])), end = Date.parse((v[31]?.idp_issueddate || "") + " UTC"); if (!end) return [];
  const sum = LAYERS.map((l) => { const x = parseFloat(v[l]?.["Service Pixel Value"]); return x >= 0 && x < 100 ? x : null; });
  return sum.map((x, i) => ({ start: end - (i + 1) * DAY, v: x == null || (i && sum[i - 1] == null) ? null : Math.max(x - (i ? sum[i - 1] : 0), 0) })).reverse();
}
export function rainAhead(values, now = Date.now()) { // National Weather Service 6-hour amounts (mm) -> rain days
  const out = {};
  for (const x of values) {
    const [a, len] = x.validTime.split("/"), t = Date.parse(a), m = len.match(/P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/), n = (+(m[1] || 0) * 24 + +(m[2] || 0)) || 1;
    for (let h = 0; h < n; h++) { const u = t + h * H; if (u + H <= now) continue; const d = Math.floor((u - DAY / 2) / DAY) * DAY + DAY / 2; (out[d] ||= { v: 0, h: 0 }).v += x.value / 25.4 / n; out[d].h++; }
  }
  return Object.entries(out).map(([d, x]) => ({ start: +d, v: x.v, part: x.h < 24 })).filter((x) => !x.part || x.start < now).sort((a, b) => a.start - b.start);
}
export async function readRain(areas) {
  const safe = (p) => p.then((v) => v, () => null);
  const radar = safe(get(`${MAPS}mrms_qpe/ImageServer/getSamples?${new URLSearchParams({ geometry: JSON.stringify({ points: areas.map((a) => [a[3], a[2]]), spatialReference: { wkid: 4326 } }), geometryType: "esriGeometryMultipoint", returnFirstValueOnly: "false", outFields: "name,idp_validendtime", f: "json" })}`));
  const rows = await Promise.all(areas.map(async ([name, feeds, lat, lon, cell]) => {
    const e = 0.02, q = new URLSearchParams({ geometry: `${lon},${lat}`, geometryType: "esriGeometryPoint", sr: 4326, layers: "all:31," + LAYERS, tolerance: 1, mapExtent: [lon - e, lat - e, lon + e, lat + e].join(), imageDisplay: "50,50,96", returnGeometry: "false", f: "json" });
    const [past, next] = await Promise.all([safe(get(`${MAPS}rfc_qpe/MapServer/identify?${q}`).then((d) => rainDays(d.results))), safe(get(NWS + cell).then((d) => rainAhead(d.properties.quantitativePrecipitation.values)))]);
    return { name, feeds, past: past || [], next: next || [] };
  }));
  const r = await radar; for (const s of r?.samples || []) if (/^conus_QPE_24H/.test(s.attributes.name)) { const v = parseFloat(s.value) / 25.4; rows[s.locationId].radar = v >= 0 ? v : null; rows.radarEnd = s.attributes.idp_validendtime; }
  return rows;
}

/** The highest hour of one replayed line within 12 hours of the storm's peak, as [flow, hour]; null if the line has nothing there. */
export function crest(v, made, peak) {
  let best = null; v.forEach((q, i) => { if (q != null && Math.abs(made + i * H - peak) <= 12 * H && (!best || q > best[0])) best = [q, i]; }); return best;
}
export const peakTime = (r) => Date.parse(r.day.replace(" ", "T") + ":00-08:00");

/** The highest point of a flow forecast, and how high the upper end of its likely range goes. */
export function reach(a, band, now = Date.now()) {
  const next = a.points.filter((p) => p.t > now - H); if (!next.length) return null;
  const top = next.reduce((x, y) => (y.q > x.q ? y : x)); return { q: top.q, t: top.t, until: next.at(-1).t, high: Math.max(...next.map((p) => p.q * miss(p.q, (p.t - a.made) / H, band)[1])) };
}
