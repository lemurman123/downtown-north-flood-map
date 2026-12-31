// The station page: one map, one graph and one moment in time shared by both.
import { PT, cfs, clock } from "./creek.js";
import { heightAt } from "./feeds.js";
import * as D from "./stationdata.js";

const $ = (id) => document.getElementById(id), H = 3600e3, NS = "http://www.w3.org/2000/svg", INK = "#1a1a1a", BLUE = "#12509e", GRID = "#e3e8df", OVER = 6700;
const tag = (n, t, a = {}) => { const e = document.createElement(n); if (t != null) e.append(...[t].flat()); for (const k in a) k === "class" ? (e.className = a[k]) : e.setAttribute(k, a[k]); return e; };
const svgTag = (n, a = {}, t) => { const e = document.createElementNS(NS, n); for (const k in a) if (a[k] != null) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; return e; };
const when = (t, o) => new Date(t).toLocaleString("en-US", { ...PT, ...o }), stamp = (t) => when(t, { weekday: "short", hour: "numeric", minute: "2-digit" }), ptHour = (t) => +new Date(t).toLocaleString("en-US", { ...PT, hour: "numeric", hourCycle: "h23" });
const load = (f) => fetch(f, { cache: "no-cache", signal: AbortSignal.timeout(20000) }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });

const { WATER, RAIN } = D, ALL = Object.fromEntries([...WATER, ...RAIN].map((s) => [s.id, s]));
let S = null, K = null, A = null, hours = 48, span = 24, at = null, pick = null, gauge = "ENFC1", playing = 0, shownAt = 0;
const now = () => Date.now(), moment = () => at ?? now();
const val = (s, v) => (v == null ? "–" : s.unit === "ft" ? `${v.toFixed(1)} ft` : v < 1 ? "under 50 cfs" : `${cfs(v)} cfs`), inch = (v) => (v == null ? "–" : v < 0.005 ? "0" : v.toFixed(v < 0.995 ? 2 : 1));
const read = (s, t) => D.reading(S, s, t);

/* ---- the creek at four places ---- */
const PLACES = [
  { id: "SFCC1", shape: "bank", full: () => heightAt(OVER, K.rating), word: "flood level" },
  { id: "WAVC1", shape: "bank", full: () => heightAt(OVER, K.curves.WAVC1), word: "overflow" },
  { id: "CHJC1", shape: "arch", full: () => 24, word: "the road", arch: 16 },
  { id: "WBYC1", shape: "box", full: () => 12.8, word: "full" },
];
function channels() {
  $("channels").replaceChildren(...PLACES.map((p) => {
    const s = ALL[p.id], b = tag("button", [tag("strong", s.name), tag("b", "–"), tag("small", "")], { type: "button" }), svg = svgTag("svg", { viewBox: "0 0 240 132", "aria-hidden": "true" }), el = (n, a, t) => { const e = svgTag(n, a, t); svg.append(e); return e; };
    const full = p.full(), top = 22, bed = 126, y = (h) => bed - (h / full) * (bed - top), id = `cut-${p.id}`, box = p.shape === "box";
    const hole = box ? `M30 ${top}V${bed}H210V${top}Z` : `M14 ${top}C40 ${top + 30} 52 ${bed} 74 ${bed}H166C188 ${bed} 200 ${top + 30} 226 ${top}Z`;
    const clip = svgTag("clipPath", { id }); clip.append(svgTag("path", { d: hole })); svg.append(clip);
    el("path", { d: `M0 ${top}H240V132H0Z`, fill: "#c3ccbd" }); el("path", { d: hole, fill: "#fff" });
    const g = svgTag("g", { "clip-path": `url(#${id})` }); svg.append(g); const water = svgTag("rect", { x: 0, width: 240, y: bed, height: 0, fill: "#4a93e6" }), line = svgTag("path", { stroke: BLUE, "stroke-width": 3 }), high = svgTag("path", { stroke: INK, "stroke-width": 1.5, "stroke-dasharray": "2 4", "stroke-linecap": "round" });
    if (p.arch) { const a = y(p.arch); g.append(water, line, svgTag("path", { d: `M0 0H240V${bed}H164V${a + 38}C164 ${a - 12} 76 ${a - 12} 76 ${a + 38}V${bed}H0Z`, fill: "#dde2da", stroke: "#8a9583", "stroke-width": 1.5 }), high); } else g.append(water, line, high);
    el("path", { d: `M0 ${top}H240`, stroke: INK, "stroke-width": 1.5 }); el("text", { x: 2, y: 14 }, `${{ "the road": "Road", "flood level": "Floods" }[p.word] || p.word[0].toUpperCase() + p.word.slice(1)}, ${full.toFixed(1)} ft`);
    const note = el("text", { x: 238, y: 14, "text-anchor": "end" }); b.append(svg); p.button = b; b.onclick = () => choose(p.id);
    p.draw = () => {
      const v = read(s, moment()), m = D.highest(S, s, now() - hours * H, now()); b.children[1].textContent = val(s, v);
      b.children[2].textContent = v == null ? "No reading at this time" : `${Math.abs(full - v).toFixed(1)} ft ${v >= full ? "above" : "below"} ${p.word}`;
      water.setAttribute("y", y(v ?? 0)); water.setAttribute("height", Math.max(bed - y(v ?? 0), 0)); line.setAttribute("d", v == null ? "" : `M0 ${y(v)}H240`); high.setAttribute("d", m ? `M0 ${y(m.v)}H240` : ""); note.textContent = m ? `High ${m.v.toFixed(1)} ft` : "";
      b.setAttribute("aria-label", `${s.name}: ${val(s, v)}. ${b.children[2].textContent}.`);
    };
    return b;
  }));
}

/* ---- the map ---- */
const SHADES = [["#fff", INK], ["#dbe9fb", INK], ["#a9cdf5", INK], ["#6fabeb", INK], ["#2b6cbd", "#fff"], ["#12509e", "#fff"]], CUTS = { 1: [0.005, 0.05, 0.15, 0.3, 0.6], 24: [0.005, 0.25, 0.75, 1.5, 3] };
const marks = {};
function area() {
  const host = $("area"), W = Math.max(host.clientWidth, 280), k = W / A.size[0], T = Math.round(A.size[1] * k), slim = W < 480, svg = svgTag("svg", { viewBox: `0 0 ${W} ${T}`, role: "group", "aria-label": "Map of the stations" }), el = (n, a, t, to = svg) => { const e = svgTag(n, a, t); to.append(e); return e; };
  const d = (rows, close) => rows.map((r) => { let s = ""; for (let i = 0; i < r.length; i += 2) s += `${i ? "L" : "M"}${(r[i] * k).toFixed(1)} ${(r[i + 1] * k).toFixed(1)}`; return s + (close ? "Z" : ""); }).join(""), X = (lon) => (lon - A.origin[0]) * A.per_degree[0] * k, Y = (lat) => (A.origin[1] - lat) * A.per_degree[1] * k;
  el("path", { d: d(A.basin, true), fill: "#dfe6da" }); el("path", { d: d(A.bay, true), fill: "#a9cdf5" });
  el("path", { d: d([...A.roads, ...A.el_camino]), fill: "none", stroke: "#fff", "stroke-width": slim ? 2 : 3, "stroke-linejoin": "round" });
  el("path", { d: d(A.side), fill: "none", stroke: "#7f9fb8", "stroke-width": 1.25, "stroke-linejoin": "round" }); el("path", { d: d(A.creek), fill: "none", stroke: "#3d6f93", "stroke-width": slim ? 2.5 : 3.5, "stroke-linejoin": "round", "stroke-linecap": "round" });
  el("path", { d: d(A.hood, true), fill: "#ffc800", stroke: INK, "stroke-width": 1 });
  if (!slim) for (const [t, lon, lat] of D.TOWNS) el("text", { x: X(lon), y: Y(lat), class: "place", "text-anchor": "middle" }, t);
  const hood = [X(-122.161) + (slim ? 12 : 0), Y(37.4435)]; el("text", { x: hood[0], y: hood[1] + (slim ? 7 : 12), class: "strong", "text-anchor": slim ? "end" : "middle" }, "Downtown North");
  const group = (s, name) => { const g = el("g", { class: "station", tabindex: 0, role: "button" }); g.addEventListener("click", () => choose(s.id)); g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(s.id); } }); return g; };
  for (const s of RAIN) {
    const g = group(s), [mx, my] = (slim && s.slim_move) || s.move || [0, 0], x = Math.min(Math.max(X(s.lon) + mx, 21), W - 21), y = Math.max(Y(s.lat) + my, 12), ring = el("rect", { x: x - 21, y: y - 12, width: 42, height: 24, rx: 5, fill: "none", stroke: INK, "stroke-width": 2, class: "ring", visibility: "hidden" }, null, g), chip = el("rect", { x: x - 18, y: y - 9, width: 36, height: 18, rx: 3, stroke: "#6d8597", "stroke-width": 1 }, null, g), text = el("text", { x, y: y + 4.5, class: "chip", "text-anchor": "middle" }, "", g);
    if (!slim) el("text", { x: s.name_at === "l" ? x - 23 : s.name_at === "r" ? x + 23 : x, y: s.name_at ? y + 4 : y + 22, "text-anchor": s.name_at === "l" ? "end" : s.name_at === "r" ? "start" : "middle" }, s.name, g);
    marks[s.id] = { g, ring, set(t) { const v = D.fell(S, s.id, t - span * H, t), i = v == null ? 0 : CUTS[span].filter((c) => v >= c).length; chip.setAttribute("fill", SHADES[i][0]); text.style.fill = SHADES[i][1]; text.textContent = inch(v); g.setAttribute("aria-label", `${s.name} rain gauge: ${v == null ? "no data" : `${v.toFixed(2)} inches in the past ${span === 1 ? "hour" : "24 hours"}`}`); } };
  }
  for (const s of WATER) {
    const g = group(s), x = X(s.lon), y = Y(s.lat), side = (slim && s.slim_at) || s.name_at, dx = side.includes("l") ? -11 : side.includes("r") ? 11 : 0, up = side.includes("t"), down = side.includes("b"), anchor = dx < 0 ? "end" : dx ? "start" : "middle", ty = up ? y - 25 : down ? y + 22 : y - 3;
    el("circle", { cx: x, cy: y, r: 16, fill: "transparent" }, null, g); const ring = el("circle", { cx: x, cy: y, r: 11, fill: "none", stroke: INK, "stroke-width": 2, class: "ring", visibility: "hidden" }, null, g); el("circle", { cx: x, cy: y, r: 6.5, fill: s.color, stroke: "#fff", "stroke-width": 2 }, null, g);
    el("text", { x: x + dx, y: ty, class: "strong", "text-anchor": anchor }, slim ? s.short || s.name : s.name, g); const text = el("text", { x: x + dx, y: ty + 15, class: "value", "text-anchor": anchor }, "", g);
    marks[s.id] = { g, ring, set(t) { const v = read(s, t); text.textContent = val(s, v).replace("under 50 cfs", "low"); g.setAttribute("aria-label", `${s.name}: ${val(s, v)}`); } };
  }
  host.replaceChildren(svg);
}
const key = () => ($("key").textContent = `Blue boxes: inches of rain in the past ${span === 1 ? "hour" : "24 hours"}. Dots: water stations. Green: land that drains to the Stanford gauge. Yellow: Downtown North. Creeks, roads and Bay from the US Census.`);

/* ---- the graph: rain, hill flow and water height on one clock ---- */
let hand = null;
const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return [5, 2, 1].map((k) => k * p).find((k) => k <= v); };
function trend() {
  const host = $("trend"), W = Math.max(host.clientWidth, 280), slim = W < 480, b = now(), a = b - hours * H, L = 38, x = (t) => L + ((t - a) / (b - a)) * (W - L), P = [{ h: 76 }, { h: slim ? 112 : 124 }, { h: slim ? 230 : 262 }], svg = svgTag("svg", { role: "img" }), el = (n, q, t) => { const e = svgTag(n, q, t); svg.append(e); return e; };
  let Y = 22; for (const p of P) { p.y0 = Y; p.y1 = Y + p.h; Y += p.h + 44; } const T = P[2].y1 + 24; svg.setAttribute("viewBox", `0 0 ${W} ${T}`);
  const each = hours > 72 ? 3 : 1, bars = D.hourly(S, gauge, a, b, each), most = Math.max(...bars.map((r) => r.v / each), 0.1) * 1.15, water = WATER.map((s) => ({ s, p: D.series(S, s, a, b) })), top = [most, ...["cfs", "ft"].map((u) => Math.max(...water.filter((w) => w.s.unit === u).flatMap((w) => w.p.map((q) => q.v)), u === "ft" ? 4 : 100) * 1.08)], low = [0, 0, Math.min(0, ...water.filter((w) => w.s.unit === "ft").flatMap((w) => w.p.map((q) => q.v)))];
  const y = (i, v) => P[i].y1 - ((v - low[i]) / (top[i] - low[i])) * P[i].h;
  [`Rain at ${ALL[gauge].name}, inches per hour`, slim ? "Flow in the hills, cfs" : "Flow in the hills, cubic feet per second (cfs)", "Water height, feet"].forEach((t, i) => {
    el("text", { x: 0, y: P[i].y0 - 9, class: "strong" }, t); const step = nice(top[i] / (i === 2 ? 3 : 1.6)); for (let v = Math.ceil(low[i] / step) * step; v <= top[i]; v += step) { el("path", { d: `M${L} ${y(i, v)}H${W}`, stroke: Math.abs(v) < 1e-9 ? "#aab5a3" : GRID }); el("text", { x: L - 6, y: y(i, v) + 4, "text-anchor": "end" }, i ? cfs(v).replace(/^-0$/, "0") : +v.toFixed(2)); }
  });
  for (let t = Math.ceil(a / H) * H, i = 0; t < b; t += H) { const h = ptHour(t), day = h === 0; if (hours <= 12 ? h % 3 === 0 : day || (hours <= 48 && h === 12)) { for (const p of P) el("path", { d: `M${x(t)} ${p.y0}V${p.y1}`, stroke: day ? "#c9d1c5" : GRID }); if (x(t) + 34 < W && !(hours > 72 && slim && i++ % 2)) el("text", { x: x(t) + 3, y: T - 6 }, day ? when(t, { weekday: "short" }) : hours <= 12 ? when(t, { hour: "numeric" }) : "noon"); } }
  for (const r of bars) if (r.v > 0) el("rect", { x: x(r.t) + 0.5, y: y(0, r.v / each), width: Math.max(x(r.t + each * H) - x(r.t) - 1, 1), height: Math.max(P[0].y1 - y(0, r.v / each), 1), fill: "#4a93e6" });
  if (!bars.some((r) => r.v > 0)) el("text", { x: L + 8, y: P[0].y0 + 40 }, bars.length ? "No rain in this window" : "No data from this gauge");
  const lines = water.map(({ s, p }) => { const i = s.unit === "ft" ? 2 : 1; let d = "", was = 0; for (const q of p) { d += `${was && q.t - was <= 2.5 * H ? "L" : "M"}${x(q.t).toFixed(1)} ${y(i, q.v).toFixed(1)}`; was = q.t; } return { s, i, e: el("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-dasharray": s.dash, "stroke-linejoin": "round", "stroke-linecap": "round" }) }; });
  const bar = el("path", { stroke: INK, "stroke-width": 1.25 }), dots = lines.map((l) => el("circle", { r: 4, fill: l.s.color, stroke: "#fff", "stroke-width": 1.5, visibility: "hidden" })), name = el("text", { class: "strong", visibility: "hidden" });
  const picked = lines.find((l) => l.s.id === pick);
  if (picked) { for (const l of lines) if (l.i === picked.i) l.e.setAttribute("opacity", l === picked ? 1 : 0.3); picked.e.setAttribute("stroke-width", 3.25); svg.insertBefore(picked.e, bar); const m = D.highest(S, picked.s, a, b); if (m) { const X = Math.min(Math.max(x(m.t), L + 60), W - 60); name.setAttribute("x", X); name.setAttribute("y", y(picked.i, m.v) - 7); name.setAttribute("text-anchor", "middle"); name.setAttribute("visibility", "visible"); name.textContent = `${picked.s.name}, high ${val(picked.s, m.v)}`; } }
  svg.setAttribute("aria-label", `Rain, flow and water height over the past ${hours <= 48 ? `${hours} hours` : "7 days"}. ${water.map(({ s }) => `${s.name}: ${val(s, read(s, now()))}`).join(". ")}`);
  hand = (t) => { const X = x(Math.min(Math.max(t, a), b)); bar.setAttribute("d", P.map((p) => `M${X} ${p.y0}V${p.y1}`).join("")); lines.forEach((l, j) => { const v = read(l.s, t); dots[j].setAttribute("visibility", v == null ? "hidden" : "visible"); if (v != null) { dots[j].setAttribute("cx", X); dots[j].setAttribute("cy", y(l.i, v)); } }); };
  const seek = (e) => { const r = svg.getBoundingClientRect(), X = ((e.clientX - r.left) / r.width) * W; if (X < L - 8) return; stop(); at = Math.min(Math.max(a + ((X - L) / (W - L)) * (b - a), a), b); show(); };
  svg.addEventListener("pointermove", seek); svg.addEventListener("pointerdown", seek); svg.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !playing) { at = null; show(); } });
  svg.addEventListener("click", (e) => { const r = svg.getBoundingClientRect(), V = ((e.clientY - r.top) / r.height) * T; let best = null; for (const l of lines) { const v = read(l.s, moment()); if (v == null) continue; const gap = Math.abs(y(l.i, v) - V); if (gap < 14 && (!best || gap < best[0])) best = [gap, l.s.id]; } if (best) choose(best[1]); });
  host.replaceChildren(svg);
}

function chips() {
  $("chips").replaceChildren(...WATER.map((s) => { const i = svgTag("svg", { width: 22, height: 10, "aria-hidden": "true" }); i.append(svgTag("path", { d: "M2 5H20", stroke: s.color, "stroke-width": 3.5, "stroke-dasharray": s.dash, "stroke-linecap": "round" })); const b = tag("button", [i, innerWidth < 700 ? s.short || s.name : s.name, tag("b", "")], { type: "button", "aria-pressed": s.id === pick }); b.onclick = () => choose(s.id); s.chip = b; return b; }));
}

/* ---- everything that follows the shown moment ---- */
function show() {
  const t = moment(), b = now(), a = b - hours * H; for (const id in marks) { marks[id].set(t); marks[id].ring.setAttribute("visibility", id === pick || id === gauge ? "visible" : "hidden"); marks[id].g.setAttribute("aria-pressed", id === pick || id === gauge); }
  for (const p of PLACES) { p.draw(); p.button.setAttribute("aria-pressed", p.id === pick); } for (const s of WATER) s.chip.lastChild.textContent = val(s, read(s, t)); hand(t);
  $("slide").value = Math.round(((t - a) / (b - a)) * 1000); $("moment").textContent = at == null ? `Now, ${clock(b)}` : hours > 48 ? when(t, { weekday: "short", month: "short", day: "numeric", hour: "numeric" }) : stamp(t); $("slide").setAttribute("aria-valuetext", $("moment").textContent);
}
function say() {
  const live = WATER.filter((s) => read(s, now()) != null).length, wet = RAIN.filter((s) => D.last(S, s.id, "rain") > now() - 3 * H).length, e = $("say"), s = ALL[pick], dead = live < WATER.length / 2; e.className = "say" + (dead ? " alert" : "");
  if (dead) { e.textContent = `Only ${live} of ${WATER.length} water stations have a recent reading. Don't assume the creek is calm.`; return; }
  const rows = PLACES.map((p) => [ALL[p.id], D.change(S, ALL[p.id], 2)]).filter((r) => r[1] != null), up = rows.filter((r) => r[1] > 0.15), down = rows.filter((r) => r[1] < -0.15), list = (r) => r.map((q) => q[0].name).join(", ").replace(/, ([^,]*)$/, " and $1");
  const move = up.length ? `The water is rising at ${list(up)}.` : down.length === rows.length && rows.length ? "The water is falling all along the creek." : down.length ? `The water is falling at ${list(down)} and steady elsewhere.` : rows.length ? "The water is steady along the creek." : "";
  e.textContent = `${move} ${live} of ${WATER.length} water stations and ${wet} of ${RAIN.length} rain gauges are reporting.`;
}
function tables() {
  const t = now(), row = (s, cells) => tag("tr", [tag("td", [s.name, tag("small", s.at)]), ...cells.map((c) => tag("td", c))]), head = (n) => tag("thead", tag("tr", n.map((c) => tag("th", c, { scope: "col" })))), day = (x) => when(x, { weekday: "short", hour: "numeric" });
  $("water").replaceChildren(head(["Water", "Now", "Past hour", "High, 24 hours", "High, 7 days", "Read at"]), tag("tbody", WATER.map((s) => { const v = read(s, t), l = D.last(S, s.id, "water"), g = D.change(S, s, 1), still = s.unit === "ft" ? 0.05 : 5, hi = (d) => { const m = D.highest(S, s, t - d * 24 * H, t); return m ? [val(s, m.v), tag("small", day(m.t))] : "–"; };
    return row(s, [val(s, v), g == null ? "–" : Math.abs(g) < still ? "steady" : `${g > 0 ? "up" : "down"} ${val(s, Math.abs(g))}`, hi(1), hi(7), l ? (t - l > 3 * H ? [when(l, { weekday: "short", hour: "numeric", minute: "2-digit" }), tag("small", "old reading", { class: "old" })] : clock(l)) : "No data"]); })));
  $("rain").replaceChildren(head(["Rain, inches", "Past hour", "24 hours", "3 days", "7 days"]), tag("tbody", RAIN.map((s) => { const l = D.last(S, s.id, "rain"), f = (h) => { const v = D.fell(S, s.id, l - h * H, l); return v == null ? "–" : v.toFixed(2); }; return row(s, l ? [f(1), f(24), f(72), f(168)] : ["No data", "", "", ""]); })));
  const w = Math.max(...WATER.map((s) => D.last(S, s.id, "water") || 0)), r = Math.max(...RAIN.map((s) => D.last(S, s.id, "rain") || 0));
  $("note").textContent = `Newest water reading ${clock(w)}, newest rain ${clock(r)}. Water updates every 5 minutes while this page is open, and rain about every 20 minutes. Each station measures height from its own zero, so compare a station with itself. The three hill stations report flow, and read zero below about 50 cfs. ${gauge === "ENFC1" ? "Tap a rain gauge on the map to graph it." : ""}`;
}

/* ---- controls ---- */
function choose(id) { const s = ALL[id]; if (s.unit) pick = pick === id ? null : id; else gauge = id; const f = document.activeElement?.closest?.(".station"); chips(); trend(); tables(); show(); if (f) marks[id]?.g.focus({ preventScroll: true }); }
function stop() { if (!playing) return; cancelAnimationFrame(playing); playing = 0; $("play").textContent = "Play"; }
$("play").onclick = () => {
  if (playing) return stop(); const b = now(), a = b - hours * H, from = at == null || at > b - 0.02 * (b - a) ? a : at, T = 16000 * ((b - from) / (b - a)), t0 = performance.now(); $("play").textContent = "Pause";
  (function step(t) { const f = Math.min(Math.max(t - t0, 0) / T, 1); playing = f < 1 ? requestAnimationFrame(step) : 0; if (f < 1 && t - shownAt < 40) return; shownAt = t; at = f < 1 ? from + f * (b - from) : null; show(); if (f === 1) $("play").textContent = "Play"; })(t0);
};
$("slide").max = 1000; $("slide").oninput = (e) => { stop(); const b = now(), v = +e.target.value; at = v >= 1000 ? null : b - hours * H * (1 - v / 1000); show(); };
const press = () => { document.querySelectorAll("#back button").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.hours === hours)); document.querySelectorAll("#rainspan button").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.span === span)); };
$("back").onclick = (e) => { if (e.target.dataset.hours) { stop(); at = null; hours = +e.target.dataset.hours; press(); trend(); show(); } }; $("rainspan").onclick = (e) => { if (e.target.dataset.span) { span = +e.target.dataset.span; press(); key(); show(); } };
$("save").onclick = () => { const rows = D.table(S), a = tag("a", "", { href: URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" })), download: "stations.csv" }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

/* ---- start ---- */
const all = () => { trend(); say(); tables(); show(); };
try { [S, K, A] = await Promise.all([load("data/stations.json").then(D.open), load("data/creek.json"), load("data/area.json")]); }
catch (e) { $("say").className = "say alert"; $("say").textContent = "The stations didn't load. Don't assume the creek is calm. Check your connection and reload."; throw e; }
press(); channels(); area(); key(); chips(); all();
async function fresh(file) {
  if (file) await load("data/stations.json").then((d) => { const n = D.open(d); if (n.made > S.made) S = D.carry(S, n); }).catch(() => {});
  await D.latest(S).catch(() => {}); if (!playing) all();
  D.lateRain(S).then(() => playing || all(), () => {});
}
fresh(false); let round = 0; setInterval(() => document.hidden || fresh(++round % 2 === 0), 5 * 60e3); let hid = 0; document.addEventListener("visibilitychange", () => { if (document.hidden) hid = now(); else if (now() - hid > 5 * 60e3) fresh(true); });
let w = innerWidth; addEventListener("resize", () => { if (innerWidth !== w) { w = innerWidth; area(); chips(); trend(); show(); } });
