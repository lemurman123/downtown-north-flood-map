// The stations, and reading values out of data/stations.json (written by scripts/update_stations.py). No page code here, so tests can run it.
const H = 3600e3;
export const WATER = [ // color = our creek, from the hills to the Bay; gray = the creeks next door and the tide
  { id: "SHJC1", name: "Bear Creek", at: "Sand Hill Rd, Woodside", unit: "cfs", lat: 37.4099, lon: -122.2418, color: "#257de0", name_at: "lt", slim_at: "l" },
  { id: "SVHC1", name: "Searsville Lake", short: "Searsville", at: "outflow, near Portola Valley", unit: "cfs", lat: 37.4072, lon: -122.2381, color: "#f47230", name_at: "r" },
  { id: "LTQC1", name: "Los Trancos Creek", short: "Los Trancos", at: "Arastradero Rd", unit: "cfs", lat: 37.3831, lon: -122.1929, color: "#00b894", name_at: "r" },
  { id: "SFCC1", name: "Stanford", at: "golf course", unit: "ft", lat: 37.4233, lon: -122.1894, color: "#f2a600", name_at: "l" },
  { id: "WAVC1", name: "Waverley St", short: "Waverley", at: "beside Downtown North", unit: "ft", lat: 37.4511, lon: -122.1669, color: "#ee7fac", name_at: "l" },
  { id: "CHJC1", name: "Pope-Chaucer bridge", short: "Chaucer", at: "Crescent Park", unit: "ft", lat: 37.4564, lon: -122.1536, color: "#008a17", name_at: "t" },
  { id: "WBYC1", name: "West Bayshore", short: "Bayshore", at: "near the Bay, tidal", unit: "ft", lat: 37.4525, lon: -122.1278, color: "#6a4ce2", name_at: "b" },
  { id: "MMVC1", name: "Matadero Creek", short: "Matadero", at: "Lambert Ave", unit: "ft", lat: 37.4222, lon: -122.1358, color: "#55605a", name_at: "r", slim_at: "b" },
  { id: "AFCC1", name: "Adobe Creek", short: "Adobe", at: "above Foothill College", unit: "ft", lat: 37.358, lon: -122.128, color: "#55605a", dash: "6 5", name_at: "t" },
  { id: "MFSC1", name: "Tide", at: "Mayfield Slough, Baylands", unit: "ft", lat: 37.4556, lon: -122.1008, color: "#1a1a1a", dash: "1 5", name_at: "t", tide: true },
];
export const RAIN = [
  { id: "6150", name: "Huddart Park", at: "Woodside hills", lat: 37.4397, lon: -122.289 }, { id: "6149", name: "Wunderlich", at: "Woodside hills", lat: 37.4022, lon: -122.242, name_at: "l", move: [-4, 8], slim_move: [-16, 15] },
  { id: "6148", name: "Windy Hill", at: "Portola Valley hills", lat: 37.358, lon: -122.24 }, { id: "6146", name: "Los Trancos", at: "top of Los Trancos Creek", lat: 37.3265, lon: -122.181 },
  { id: "6142", name: "Trappers Trail", at: "Foothills", lat: 37.3461, lon: -122.181 }, { id: "ENFC1", name: "Foothills Park", at: "Palo Alto hills", lat: 37.363, lon: -122.186 },
  { id: "6147", name: "Westwind", at: "Los Altos Hills", lat: 37.3657, lon: -122.159, slim_move: [6, -4] }, { id: "LOAC1", name: "Los Altos", at: "foothills", lat: 37.3539, lon: -122.1408, slim_move: [2, 16] },
  { id: "PAAC1", name: "Palo Alto", at: "Baylands side", lat: 37.4394, lon: -122.1072, slim_move: [6, 22] }, { id: "LAHC1", name: "La Honda", at: "ocean side of the ridge", lat: 37.3053, lon: -122.2547, name_at: "r" },
  { id: "PUGC1", name: "Pulgas", at: "near Crystal Springs", lat: 37.475, lon: -122.2981 }, { id: "RWCC1", name: "Redwood City", at: "downtown", lat: 37.4767, lon: -122.2386 },
];
export const TOWNS = [["Woodside", -122.262, 37.426], ["Portola Valley", -122.216, 37.374], ["Menlo Park", -122.212, 37.449], ["Los Altos Hills", -122.136, 37.3785], ["Bay", -122.112, 37.474]];

/** File -> { start, step, made, water: {id: [value or null]}, rain: {id: [inches per step or null]} } */
export function open(d) {
  const step = d.step_min * 60e3, scale = (a, k) => a.map((v) => (v == null || !Number.isFinite(v) ? null : v / k)); if (!(d.start > 0) || !(step > 0) || !d.water) throw new Error("bad station file");
  const water = {}, rain = {}; for (const s of WATER) water[s.id] = scale(d.water[s.id] || [], s.unit === "ft" ? 100 : 1); for (const s of RAIN) rain[s.id] = scale(d.rain?.[s.id] || [], 100);
  return { start: d.start, step, made: d.made, water, rain };
}
const at = (S, i) => S.start + i * S.step;

/** Newest value no more than an hour older than t (3 hours for the present moment, so one late report doesn't blank a station). */
export function reading(S, s, t, now = Date.now()) {
  const v = S.water[s.id], back = (now - t < 60e3 ? 3 : 1) * H; let i = Math.min(Math.floor((t - S.start) / S.step + 0.5), v.length - 1); for (; i >= 0 && t - at(S, i) <= back; i--) if (v[i] != null) return v[i]; return null;
}
export function series(S, s, a, b) { const v = S.water[s.id], out = []; for (let i = Math.max(Math.ceil((a - S.start) / S.step), 0); i < v.length && at(S, i) <= b; i++) if (v[i] != null) out.push({ t: at(S, i), v: v[i] }); return out; }
export function highest(S, s, a, b) { const p = series(S, s, a, b); return p.length ? p.reduce((x, y) => (y.v > x.v ? y : x)) : null; }
/** Change over the hours before the newest reading, or null. Measured from that reading, not from now, so a late report isn't compared with itself. */
export function change(S, s, h, now = Date.now()) { const l = last(S, s.id, "water"); if (!l || now - l > 3 * H) return null; const p = series(S, s, l - h * H - H / 2, l - h * H + H / 2); if (!p.length) return null; const was = p.reduce((x, y) => (Math.abs(y.t - l + h * H) < Math.abs(x.t - l + h * H) ? y : x)); return series(S, s, l, l)[0].v - was.v; }
/** Time of the newest value. */
export function last(S, id, kind) { const v = S[kind][id]; let i = v.length - 1; while (i >= 0 && v[i] == null) i--; return i < 0 ? 0 : at(S, i); }
/** Rain that fell between a and b, or null if the gauge has no data for most of that time. Each value covers the 15 minutes before its time. */
export function fell(S, id, a, b) {
  const v = S.rain[id], from = Math.floor((a - S.start) / S.step) + 1, to = Math.floor((b - S.start) / S.step); let sum = 0, n = 0; for (let i = Math.max(from, 0); i <= Math.min(to, v.length - 1); i++) if (v[i] != null) { sum += v[i]; n++; }
  return n >= 0.75 * Math.max(to - from + 1, 1) || (n && b - a <= H) ? sum : null;
}
/** Rain by the hour (or every few hours), each bar starting at t. */
export function hourly(S, id, a, b, each = 1) { const out = [], w = each * H; for (let t = Math.floor(a / w) * w; t < b; t += w) { const v = fell(S, id, Math.max(t, a), t + w > b ? b : t + w); if (v != null) out.push({ t: Math.max(t, a), v }); } return out; }

/** Put a reading in its 15-minute slot, growing the record if it is newer than the file. */
export function add(S, id, t, v) { const a = S.water[id], i = Math.round((t - S.start) / S.step); if (i < 0 || i > a.length + 2000) return; while (a.length <= i) a.push(null); a[i] = v; }
/** Newest readings straight from NOAA: every station in one small request. */
export async function latest(S, now = Date.now()) {
  const r = await fetch("https://api.water.noaa.gov/nwps/v1/gauges?bbox.xmin=-122.26&bbox.ymin=37.35&bbox.xmax=-122.09&bbox.ymax=37.46&srid=EPSG_4326", { signal: AbortSignal.timeout(20000), referrerPolicy: "no-referrer" }); if (!r.ok) throw new Error(r.status); take(S, (await r.json()).gauges, now);
}
export function take(S, gauges, now = Date.now()) {
  for (const s of WATER) { const o = gauges.find((g) => g.lid === s.id)?.status?.observed, t = Date.parse(o?.validTime); if (!(o?.primary > -90) || !(t > last(S, s.id, "water")) || t > now + H) continue; const v = o.primary * (/kcfs/i.test(o.primaryUnit) ? 1000 : 1); add(S, s.id, t, s.tide ? v : Math.max(v, 0)); }
}
const SHARED = RAIN.filter((s) => !/^\d/.test(s.id)).map((s) => s.id); let asked = 0;
/** Rain gauges that come from Iowa State's archive: if the site's copy is old, this page asks for the missing hours itself, at most every 20 minutes. */
export async function lateRain(S, now = Date.now()) {
  const newest = Math.max(...SHARED.map((id) => last(S, id, "rain") || 0)), from = Math.max(newest - 3 * H, now - 8 * 24 * H); if (now - newest < 0.75 * H || now - asked < H / 3) return; asked = now; // 3 h back, since some gauges report hourly
  const iso = (t) => new Date(t).toISOString().slice(0, 16) + "Z", q = new URLSearchParams([...SHARED.map((g) => ["stations", g]), ["sts", iso(from - 2 * H)], ["ets", iso(now + H)], ["what", "txt"]]);
  const r = await fetch(`https://mesonet.agron.iastate.edu/cgi-bin/request/hads.py?${q}`, { signal: AbortSignal.timeout(25000), referrerPolicy: "no-referrer" }); if (!r.ok) throw new Error(r.status); addRain(S, await r.text());
}
/** Running totals -> rain in each quarter hour, added after each gauge's last value. Resets, glitches and impossible jumps count as nothing. */
export function addRain(S, text) {
  const rows = text.trim().split("\n").map((l) => l.split(",")), head = rows.shift() || [], cols = head.map((c, i) => (/^PC/.test(c) ? i : -1)).filter((i) => i > 0); if (head[0] !== "station") return;
  for (const id of SHARED) {
    const mine = rows.filter((r) => r[0] === id), c = cols.find((i) => mine.filter((r) => r[i]).length > 1), done = last(S, id, "rain"); if (c == null) continue;
    let p = mine.filter((r) => r[c]).map((r) => ({ t: Date.parse(r[1].replace(" ", "T") + "Z"), v: +r[c] })).filter((x) => x.v >= 0 && x.t).sort((a, b) => a.t - b.t); p = p.filter((x, i) => !(i && i < p.length - 1 && x.v < p[i - 1].v && p[i + 1].v >= p[i - 1].v));
    const a = S.rain[id], end = Math.ceil((p.at(-1).t - S.start) / S.step); for (let i = a.length; i <= end; i++) a.push(null); for (let i = Math.max(Math.round((done - S.start) / S.step) + 1, 0); i <= end; i++) if (at(S, i) > p[0].t) a[i] = 0;
    p.forEach((x, i) => { const d = i ? x.v - p[i - 1].v : 0, k = Math.ceil((x.t - S.start) / S.step); if (d > 0 && d <= 1.5 && at(S, k) > done && a[k] != null) a[k] += d; });
  }
}
/** A newer file replaces the old one, keeping live readings that came in after it. */
export function carry(old, S) { for (const s of WATER) { const from = last(S, s.id, "water"); for (const p of series(old, s, from + 1, Infinity)) add(S, s.id, p.t, p.v); }
  for (const id of SHARED) { const from = Math.round((last(S, id, "rain") - S.start) / S.step) + 1, move = Math.round((S.start - old.start) / S.step), b = old.rain[id]; for (let i = Math.max(from, 0); i + move < b.length; i++) if (b[i + move] != null) { while (S.rain[id].length <= i) S.rain[id].push(null); S.rain[id][i] = b[i + move]; } }
  return S;
}
export function table(S) {
  const out = [["time_utc", ...WATER.map((s) => `${s.name} (${s.unit})`), ...RAIN.map((s) => `${s.name} rain (in per 15 min)`)]], n = Math.max(...WATER.map((s) => S.water[s.id].length));
  for (let i = 0; i < n; i++) out.push([new Date(at(S, i)).toISOString(), ...WATER.map((s) => S.water[s.id][i] ?? ""), ...RAIN.map((s) => S.rain[s.id][i] ?? "")]); return out;
}
