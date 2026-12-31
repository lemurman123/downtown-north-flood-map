// How it floods: travel time, who peaks first, the bank from the side, and the streets. One flow drives the last two.
import { PT, cfs, clock } from "./creek.js";
import * as F from "./feeds.js";
import * as R from "./risk.js";
import { makeMap } from "./map.js";
import { board, path, nice } from "./plots.js";
import { WATER } from "./stationdata.js";

const $ = (id) => document.getElementById(id), H = 3600e3, INK = "#1a1a1a", GRID = "#e3e8df", BLUE = "#12509e", OVER = 6700, still = matchMedia("(prefers-reduced-motion: reduce)");
const tag = (n, t, a = {}) => { const e = document.createElement(n); if (t != null) e.append(...[t].flat()); for (const k in a) k === "class" ? (e.className = a[k]) : e.setAttribute(k, a[k]); return e; };
const load = (n) => fetch(`data/${n}.json`, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`${n}: ${r.status}`); return r.json(); });
const when = (t, o) => new Date(t).toLocaleString("en-US", { ...PT, ...o }), ptHour = (t) => +when(t, { hour: "numeric", hourCycle: "h23" });
const span = (m) => (m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : m % 60 ? `${Math.floor(m / 60)} hour${m >= 120 ? "s" : ""} ${m % 60} minutes` : `${m / 60} hours`);

const [Q, A, K] = await Promise.all([load("how"), load("area"), load("creek")]).catch((e) => { $("travel-text").textContent = "This page didn't finish loading. Check your connection and reload."; throw e; });

/* ---- travel time ---- */
const RAMP = ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"], T = Q.travel, FAR = Math.max(...T.cells.map((c) => c[2])) / T.per_hour;
const shade = (h) => { const p = Math.min(h / 4, 1) * (RAMP.length - 1), i = Math.min(Math.floor(p), RAMP.length - 2), at = (c, j) => parseInt(c.slice(j, j + 2), 16); return `rgb(${[1, 3, 5].map((j) => Math.round(at(RAMP[i], j) + (at(RAMP[i + 1], j) - at(RAMP[i], j)) * (p - i)))})`; };
$("hour").style.setProperty("--ramp", `linear-gradient(90deg, ${RAMP.join(", ")})`);
let bands = [], hour = 4, playing = 0;
function travel() {
  const host = $("travel"), W0 = Math.max(host.clientWidth, 260), k = W0 / A.size[0], { W, svg, el, show, at, hide } = board(host, Math.round(A.size[1] * k), "Map of the watershed, shaded by hours of creek travel to the Stanford gauge"), slim = W < 480;
  const X = (lon) => (lon - A.origin[0]) * A.per_degree[0] * k, Y = (lat) => (A.origin[1] - lat) * A.per_degree[1] * k, d = (rows, close) => rows.map((r) => { let s = ""; for (let i = 0; i < r.length; i += 2) s += `${i ? "L" : "M"}${(r[i] * k).toFixed(1)} ${(r[i + 1] * k).toFixed(1)}`; return s + (close ? "Z" : ""); }).join("");
  el("path", { d: d(A.bay, true), fill: "#a9cdf5" }); el("path", { d: d([...A.roads, ...A.el_camino]), fill: "none", stroke: "#fff", "stroke-width": slim ? 2 : 3 }); el("path", { d: d(A.basin, true), fill: "#d5dccf" });
  const clip = el("clipPath", { id: "shed" }), edge = el("path", { d: d(A.basin, true) }); clip.append(edge);
  const w = T.dx * A.per_degree[0] * k, h = T.dy * A.per_degree[1] * k, by = new Map(); for (const [i, j, t] of T.cells) by.set(t, (by.get(t) || "") + `M${(X(T.west + i * T.dx) - w / 2).toFixed(1)} ${(Y(T.south + j * T.dy) - h / 2).toFixed(1)}h${w.toFixed(1)}v${h.toFixed(1)}h${(-w).toFixed(1)}z`);
  const list = [...by].sort((a, b) => b[0] - a[0]), wide = el("g", { "clip-path": "url(#shed)" }), tight = el("g", { "clip-path": "url(#shed)" }); // a soft edge first, so squares fill out to the watershed's outline
  bands = list.flatMap(([t, p]) => { const c = shade(t / T.per_hour), a = el("path", { d: p, fill: c, stroke: c, "stroke-width": w * 2.4, "stroke-linejoin": "round" }), b = el("path", { d: p, fill: c, stroke: c, "stroke-width": 0.7 }); wide.append(a); tight.append(b); return [{ h: t / T.per_hour, a, b }]; });
  el("path", { d: d(A.side), fill: "none", stroke: "#fff", "stroke-width": slim ? 0.8 : 1.1, "stroke-linejoin": "round", opacity: 0.85 }); el("path", { d: d(A.creek), fill: "none", stroke: "#3d6f93", "stroke-width": slim ? 2.5 : 3.5, "stroke-linejoin": "round", "stroke-linecap": "round" });
  el("path", { d: d(A.hood, true), fill: "#ffc800", stroke: INK, "stroke-width": 1 });
  el("text", { x: X(-122.161) + (slim ? 14 : 0), y: Y(37.4435) + (slim ? 8 : 13), class: "strong", "text-anchor": slim ? "end" : "middle" }, "Downtown North"); el("text", { x: X(-122.112), y: Y(37.4745), "text-anchor": "middle" }, "Bay");
  const [gx, gy] = [X(-122.1894), Y(37.4233)]; el("circle", { cx: gx, cy: gy, r: 6, fill: INK, stroke: "#fff", "stroke-width": 2 }); el("text", { x: gx + 10, y: gy + 5, class: "strong" }, "Stanford gauge");
  const mid = T.names.map((n, z) => { const c = T.cells.filter((q) => q[3] === z), m = (i) => c.reduce((s, q) => s + q[i], 0) / c.length; return [n, T.west + m(0) * T.dx, T.south + m(1) * T.dy]; }), move = { "Corte Madera Creek": [-0.012, -0.006], "Los Trancos Creek": [0.028, 0], "Lower Bear Creek": [0.012, 0.004], "West Union Creek": [-0.004, 0.004], "Sausal Creek and Searsville": [-0.004, 0], "Valley floor": [-0.008, -0.009] };
  for (const [n, lon, lat] of mid) { if (slim && /Lower|Valley/.test(n)) continue; const [a, b] = move[n] || [0, 0], two = n.split(" and "); two.forEach((t, i) => el("text", { x: X(lon + a), y: Y(lat + b) + i * 14, class: "strong area-name", "text-anchor": "middle" }, slim ? t.replace(" Creek", "") : i ? `and ${t}` : t)); }
  const read = (e) => { const [x, y] = at(e), i = Math.round((x / k / A.per_degree[0] + A.origin[0] - T.west) / T.dx), j = Math.round((A.origin[1] - y / k / A.per_degree[1] - T.south) / T.dy), c = T.cells.find((q) => q[0] === i && q[1] === j); if (!c) return hide(); show(x, [T.names[c[3]], `${(c[2] / T.per_hour).toFixed(1)} hours to Stanford`]); };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read); svg.addEventListener("pointerleave", hide); after();
}
function after() {
  for (const b of bands) { const on = b.h <= hour + 1e-9 ? "visible" : "hidden"; b.a.setAttribute("visibility", on); b.b.setAttribute("visibility", on); }
  const got = T.cells.filter((c) => c[2] / T.per_hour <= hour).length / T.cells.length; $("hour").value = hour; $("hour").setAttribute("aria-valuetext", `${hour.toFixed(1)} hours`);
  $("travel-text").textContent = got >= 1 ? `Water from the farthest hills needs almost ${Math.ceil(FAR)} hours in the creek to reach the Stanford gauge. From there it takes about 45 minutes more to Middlefield Rd.` : got < 0.005 ? "Rain falls everywhere at once. None of it has reached the Stanford gauge yet." : `After ${hour.toFixed(1)} hours, water from the nearest ${Math.round(got * 100)}% of the watershed has reached the Stanford gauge.`;
}
function stop() { cancelAnimationFrame(playing); playing = 0; $("play").textContent = "Play"; }
$("hour").addEventListener("input", (e) => { stop(); hour = +e.target.value; after(); });
$("play").addEventListener("click", () => {
  if (playing) return stop(); if (hour >= FAR) hour = 0; const from = hour, t0 = performance.now(); $("play").textContent = "Pause";
  let told = 0; (function step(t) { const h = Math.min(from + (t - t0) / 1500, 4); if (h >= 4 || t - told > (still.matches ? 500 : 60)) { told = t; hour = h; after(); } if (h >= 4) return stop(); playing = requestAnimationFrame(step); })(t0);
});

/* ---- who peaks first ---- */
const LINES = [["SVHC1", 2.25], ["LTQC1", 2.25], ["SHJC1", 2.75], ["SFCC1", 3.25]].map(([id, w]) => ({ id, w, ...WATER.find((s) => s.id === id) })).map((s) => (s.id === "SFCC1" ? { ...s, ink: INK } : { ...s, ink: s.color }));
const top = (s, id) => { let b = null; s[id].forEach((v, i) => { if (v != null && (!b || v > b.v)) b = { v, t: s.start + i * H / 4 }; }); return b; };
const storms = [...Q.storms].sort((a, b) => b.peak - a.peak); let storm = storms.reduce((a, b) => (top(b, "SFCC1").v > top(a, "SFCC1").v ? b : a));
$("storm").append(...storms.map((s) => tag("option", `${when(s.peak, { month: "long", day: "numeric", year: "numeric" })}, ${cfs(top(s, "SFCC1").v)} cfs`, { value: s.peak })));
$("storm").value = storm.peak; $("storm").addEventListener("change", (e) => { storm = storms.find((s) => s.peak === +e.target.value); first(); });
{
  const lead = storms.map((s) => s.lead_min), share = storms.map((s) => s.share * 100), lake = storms.map((s) => s.lake_min).filter((v) => v != null);
  $("first-text").textContent = `In all ${storms.length} storms over 1,000 cfs we have readings for since 2023, Bear Creek peaked ${span(Math.min(...lead))} to ${span(Math.max(...lead))} before Stanford. It drains 31% of the watershed but supplied ${Math.round(Math.min(...share))}% to ${Math.round(Math.max(...share))}% of the water.`;
  $("first-note").textContent = `Flow in cubic feet per second (cfs). Searsville Lake holds its share back and peaks ${span(Math.min(...lake))} to ${span(Math.max(...lake))} after Stanford. Gaps are missing readings.`;
}
function first() {
  const host = $("first"), S = storm, pts = Object.fromEntries(LINES.map((l) => [l.id, S[l.id].map((v, i) => ({ v, t: S.start + i * H / 4 }))])), peak = Object.fromEntries(LINES.map((l) => [l.id, top(S, l.id)])), a = S.start, b = a + (S.SFCC1.length - 1) * H / 4, bear = S.peak - S.lead_min * 60e3, high = Math.max(...LINES.map((l) => peak[l.id]?.v || 0)) * 1.1;
  const tall = host.clientWidth < 480 ? 330 : 400, { W, svg, el, show, at, hide } = board(host, tall, `Flow in one storm. Stanford peaked at ${cfs(peak.SFCC1.v)} cfs at ${clock(S.peak)}, Bear Creek at ${cfs(peak.SHJC1.v)} cfs at ${clock(bear)}.`), m = { l: 42, t: 66, b: 24 }, x = (t) => m.l + ((t - a) / (b - a)) * (W - m.l), y = (v) => tall - m.b - (v / high) * (tall - m.t - m.b), step = nice(high / 2.5);
  let lx = 0, ly = 10; for (const l of [...LINES].reverse()) { const name = l.name, wide = 24 + name.length * 7.1 + 14; if (lx + wide > W) { lx = 0; ly += 18; } el("path", { d: `M${lx} ${ly}h16`, stroke: l.ink, "stroke-width": l.w, "stroke-linecap": "round" }); el("text", { x: lx + 22, y: ly + 4, class: "strong" }, name); lx += wide; }
  for (let v = 0; v < high; v += step) { el("path", { d: `M${m.l} ${y(v)}H${W}`, stroke: v ? GRID : "#c9d1c5" }); el("text", { x: 0, y: y(v) + 4 }, cfs(v)); }
  for (let t = Math.ceil(a / H) * H; t < b; t += H) if (ptHour(t) % 6 === 0) { el("path", { d: `M${x(t)} ${y(0)}v5`, stroke: "#55605a" }); if (x(t) + 34 < W) el("text", { x: x(t) + 3, y: tall - 6 }, when(t, { hour: "numeric" })); }
  el("path", { d: `M${x(bear)} ${m.t - 6}V${y(0)}`, stroke: LINES[2].ink, "stroke-dasharray": "3 4" }); el("path", { d: `M${x(S.peak)} ${m.t - 6}V${y(0)}`, stroke: INK, "stroke-dasharray": "3 4" });
  const lead = `Bear Creek ${span(S.lead_min)} earlier`; el("text", { x: Math.min(x(S.peak) + 4, W - lead.length * 6.8), y: m.t - 10, class: "strong" }, lead);
  for (const l of LINES) { let run = []; const draw = () => { if (run.length > 1) el("path", { d: path(run, (p) => x(p.t), (p) => y(p.v)), fill: "none", stroke: l.ink, "stroke-width": l.w, "stroke-linejoin": "round" }); run = []; }; for (const p of pts[l.id]) p.v == null ? draw() : run.push(p); draw(); }
  for (const [id, side] of [["SHJC1", -1], ["SFCC1", 1]]) { const p = id === "SHJC1" ? { t: bear, v: S.SHJC1[Math.round((bear - a) / (H / 4))] ?? peak.SHJC1.v } : peak.SFCC1, l = LINES.find((q) => q.id === id); el("circle", { cx: x(p.t), cy: y(p.v), r: 5, fill: l.ink, stroke: "#fff", "stroke-width": 2 }); const met = S.SFCC1.findIndex((v) => v >= p.v); el("text", { x: side < 0 ? Math.min(x(p.t), met < 0 ? W : x(a + met * H / 4)) - 9 : x(p.t) + 9, y: y(p.v) - 4, class: "strong", "text-anchor": side < 0 ? "end" : "start" }, cfs(p.v)); }
  const bar = el("path", { d: "", stroke: INK }), read = (e) => { const i = Math.round(((at(e)[0] - m.l) / (W - m.l)) * (S.SFCC1.length - 1)), t = a + i * H / 4; if (i < 0 || i >= S.SFCC1.length) return; bar.setAttribute("d", `M${x(t)} ${m.t}V${y(0)}`); show(x(t), [when(t, { weekday: "short", hour: "numeric", minute: "2-digit" }), ...[...LINES].reverse().map((l) => (S[l.id][i] == null ? null : `${l.name}: ${cfs(S[l.id][i])} cfs`)).filter(Boolean)]); };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read); svg.addEventListener("pointerleave", () => { hide(); bar.setAttribute("d", ""); });
}

/* ---- the bank from the side ---- */
const B = Q.bank; let flow = 7200, live = null, map = null, D = null, mode = "water";
const levels = (q) => { const f = B.flows; if (q <= f[0]) return B.level[0]; const i = Math.max(f.findIndex((v) => v >= q), 1), w = (q - f[i - 1]) / (f[i] - f[i - 1]); return B.level[i].map((v, j) => B.level[i - 1][j] * (1 - w) + v * w); };
const low = B.level[B.flows.indexOf(OVER)].reduce((b, v, j) => (v - B.top[j] > b[0] ? [v - B.top[j], j] : b), [-99, 0])[1]; // the spot that overflows first
const SIZES = [["Now", () => live], ["Dec 2022", () => 5880], ["Feb 1998", () => 7200], ["100-year", () => 8800]];
$("sizes").append(...SIZES.map(([n, f]) => { const b = tag("button", n, { type: "button" }); b.onclick = () => { if (!f()) return; set(Math.min(Math.max(f(), 200), 9500), true); if (mode === "first") view("water"); }; return b; }));
$("flow").addEventListener("input", (e) => { set(+e.target.value); if (mode === "first") view("water"); });
let glide = 0;
function set(q, smooth) {
  cancelAnimationFrame(glide); if (!smooth || still.matches) { flow = q; return flowing(); }
  const from = flow, t0 = performance.now(); (function step(t) { const f = Math.min(Math.max(t - t0, 0) / 700, 1); flow = from + (q - from) * (1 - (1 - f) ** 3); flowing(); if (f < 1) glide = requestAnimationFrame(step); })(t0);
}
function side() {
  const z = levels(flow), host = $("bank"), tall = host.clientWidth < 600 ? 300 : 380, over = z.map((v, j) => v - B.top[j]), gap = over[low], { W, svg, el, show, at, hide } = board(host, tall, `Creek bank and water from Alma St to Middlefield Rd at ${cfs(flow)} cfs. At the lowest spot the water is ${Math.abs(gap).toFixed(1)} feet ${gap > 0 ? "over" : "below"} the bank.`);
  const m = { l: 28, t: 30, b: 40 }, far = B.x[0], x = (d) => m.l + ((far - d) / far) * (W - m.l), lo = Math.floor(Math.min(...B.bed)) - 1, hi = 78, y = (v) => tall - m.b - ((v - lo) / (hi - lo)) * (tall - m.t - m.b), line = (v) => path(v.map((h, i) => ({ h, d: B.x[i] })), (p) => x(p.d), (p) => y(p.h)), end = B.x.at(-1), slim = W < 560;
  for (let v = 40; v < hi; v += 10) { el("path", { d: `M${m.l} ${y(v)}H${W}`, stroke: GRID }); el("text", { x: 0, y: y(v) + 4 }, v); }
  const down = `L${x(end)} ${y(lo)}H${m.l}Z`; el("path", { d: line(B.top) + down, fill: "#dfe6da" }); el("path", { d: line(z.map((v, i) => Math.max(Math.min(v, B.top[i]), B.bed[i]))) + down, fill: "#4a93e6", opacity: 0.85 }); el("path", { d: line(B.bed) + down, fill: "#aab5a3" });
  if (Math.max(...over) > 0) { let d = ""; for (let i = 1; i < z.length; i++) { const a = over[i - 1], b = over[i]; if (a <= 0 && b <= 0) continue; const f = a / (a - b), cut = B.x[i - 1] + (B.x[i] - B.x[i - 1]) * f, h = z[i - 1] + (z[i] - z[i - 1]) * f, p = (u, v) => `${x(u).toFixed(1)} ${y(v).toFixed(1)}`; d += a > 0 && b > 0 ? `M${p(B.x[i - 1], z[i - 1])}L${p(B.x[i], z[i])}L${p(B.x[i], B.top[i])}L${p(B.x[i - 1], B.top[i - 1])}Z` : a > 0 ? `M${p(B.x[i - 1], z[i - 1])}L${p(cut, h)}L${p(B.x[i - 1], B.top[i - 1])}Z` : `M${p(cut, h)}L${p(B.x[i], z[i])}L${p(B.x[i], B.top[i])}Z`; } el("path", { d, fill: "#e5484d", stroke: "#e5484d", "stroke-width": 1 }); }
  el("path", { d: line(z.map((v, i) => Math.max(v, B.bed[i]))), fill: "none", stroke: BLUE, "stroke-width": 2 }); el("path", { d: line(B.top), fill: "none", stroke: INK, "stroke-width": 2.25, "stroke-linejoin": "round" });
  el("text", { x: x(far) + 8, y: y(B.top[0]) - 8, class: "strong" }, "Top of the Palo Alto bank");
  const X = x(B.waverley); el("path", { d: `M${X} ${m.t}V${tall - m.b + 4}`, stroke: "#55605a", "stroke-dasharray": "1 4" });
  for (const [d, t, a] of [[far, "Alma St", "start"], [B.waverley, slim ? "Waverley" : "Waverley gauge", "middle"], [end, slim ? "Middlefield" : "Middlefield bridge", "end"]]) el("text", { x: x(d), y: tall - 22, "text-anchor": a, class: "strong" }, t);
  el("text", { x: x(far), y: tall - 5 }, slim ? "Feet above sea level" : "Heights in feet above sea level. The creek flows left to right.");
  const lx = x(B.x[low]), wet = gap > 0.05, ty = m.t + 12; el("text", { x: lx, y: ty, class: "strong", "text-anchor": W - lx < 70 ? "end" : "middle" }, wet ? "Water gets out here" : "Lowest spot"); el("text", { x: lx, y: ty + 15, "text-anchor": W - lx < 70 ? "end" : "middle" }, `${Math.abs(gap).toFixed(1)} ft ${gap > 0 ? "over the bank" : "to go"}`); el("path", { d: `M${lx} ${ty + 22}V${y(Math.max(B.top[low], z[low])) - 5}m-4 -6l4 6l4 -6`, fill: "none", stroke: INK, "stroke-width": 1.5 });
  const bar = el("path", { d: "", stroke: INK }), read = (e) => { const d = far - ((at(e)[0] - m.l) / (W - m.l)) * far, i = B.x.reduce((a, v, j) => (Math.abs(v - d) < Math.abs(B.x[a] - d) ? j : a), 0); bar.setAttribute("d", `M${x(B.x[i])} ${m.t}V${tall - m.b}`); show(x(B.x[i]), [`${cfs(B.x[i])} ft before Middlefield`, `Water ${Math.abs(over[i]).toFixed(1)} ft ${over[i] > 0 ? "over" : "below"} the bank`]); };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read); svg.addEventListener("pointerleave", () => { hide(); bar.setAttribute("d", ""); });
}
const sizeOf = (q) => (live && Math.abs(q - live) < 26 ? ", the latest reading" : Math.abs(q - 5880) < 26 ? ", the size of December 2022" : Math.abs(q - 7200) < 26 ? ", the size of February 1998" : Math.abs(q - 8800) < 26 ? ", a 100-year flood" : "");
function flowing() {
  const gap = levels(flow)[low] - B.top[low], out = Math.abs(gap) < 0.15 ? "level with" : `${Math.abs(gap).toFixed(1)} ft ${gap > 0 ? "over" : "below"}`;
  $("flow").value = flow; $("flow").setAttribute("aria-valuetext", `${cfs(flow)} cubic feet per second`); $("flow-now").textContent = `${cfs(flow)} cfs`; [...$("sizes").children].forEach((b, i) => { const v = SIZES[i][1](); b.disabled = !v; b.setAttribute("aria-pressed", !!v && Math.abs(Math.min(Math.max(v, 200), 9500) - flow) < 26); });
  $("bank-text").textContent = `At ${cfs(flow)} cfs${sizeOf(flow)}, the water is ${out} the lowest part of the bank, about ${Math.round(B.x[low] / 100) * 100} ft before the Middlefield bridge. The Waverley St gauge would read about ${F.heightAt(flow, K.curves.WAVC1).toFixed(1)} ft.`; side(); streets();
}
const spots = [["Last 600 ft before Middlefield", 0, 600], ["600 to 1,200 ft before", 600, 1200], ["1,200 to 2,400 ft before", 1200, 2400], ["Farther up, to Alma St", 2400, 1e5]];
$("stretches").append(tag("thead", tag("tr", ["Stretch beside Downtown North", "Overflows at about"].map((t) => tag("th", t, { scope: "col" })))), tag("tbody", spots.map(([n, a, b]) => { let q = null; for (let f = 5000; f <= 9500 && q == null; f += 100) { const z = levels(f); if (B.x.some((d, j) => d >= a && d < b && z[j] > B.top[j] - 0.1)) q = f; } return tag("tr", [tag("td", n), tag("td", q ? `${cfs(q)} cfs` : "Not reached at 9,500 cfs")]); })));

/* ---- the streets ---- */
const FIRST = [[7200, "#0b3a78", "Up to 7,200 cfs, like 1998"], [8000, "#2f78cf", "Up to 8,000 cfs"], [8800, "#7db0ec", "Up to 8,800 cfs, the 100-year flood"], [9500, "#c5dcf7", "Up to 9,500 cfs"]];
let chosen = null;
function streets() {
  if (!map) return; map.setFlow(flow); const n = (v) => D.rows.filter((r) => R.depth(D, r, flow, v) >= D.wet).length, mid = n("mid"), t = $("streets-text"), r = chosen;
  if (r) { const q = r.first.mid; t.textContent = `${r.name}: ${q == null ? "water doesn't reach this building at any flow up to 9,500 cfs in the middle estimate." : `water first reaches 3 inches here at about ${cfs(Math.round(q / 100) * 100)} cfs in the middle estimate${mode === "water" ? `, and is ${R.depth(D, r, flow) < D.wet ? "under 3 inches" : `about ${Math.round(R.depth(D, r, flow) * 12)} inches deep`} at ${cfs(flow)} cfs` : ""}.`}`; return; }
  t.textContent = mode === "first" ? "Buildings nearest the low bank flood first. Colors show the smallest peak flow that brings 3 inches of water against each building. Tap a building for its number." : flow < D.dry.high && !n("high") ? `At ${cfs(flow)} cfs the creek stays in its banks beside Downtown North. The first water gets out at about ${cfs(OVER)} cfs.` : `At ${cfs(flow)} cfs, about ${mid} of ${cfs(D.rows.length)} addresses would have 3 inches or more of water against the building. Low and high estimates: ${n("low")} to ${n("high")}. Tap a building for its number.`;
}
const paint = (r) => { const q = r?.first.mid; return q == null ? "#c9d0c4" : (FIRST.find(([v]) => q <= v + 1) || [0, "#c9d0c4"])[1]; };
function legend() {
  const sw = (c, t, line) => { const i = tag("i", null, line ? { class: "line" } : {}); i.style.setProperty("--c", c); return tag("li", [i, t]); };
  $("swatches").replaceChildren(...(mode === "first" ? [...FIRST.map(([, c, t]) => sw(c, t)), sw("#c9d0c4", "Not reached")] : [sw("#a9cdf5", "2 to 6 in."), sw("#4a93e6", "6 to 12 in."), sw("#12509e", "Over 12 in.")]), sw("#c2255c", "Feb 1998 flood, City map", true));
}
$("show").addEventListener("click", (e) => { if (e.target.dataset.show) view(e.target.dataset.show); });
function view(m) { mode = m; for (const b of $("show").children) b.setAttribute("aria-pressed", b.dataset.show === m); map?.setPaint(m === "first" ? paint : null); legend(); streets(); }
async function openMap() {
  try { const [d, M] = await Promise.all([load("addresses"), load("map")]); D = R.load(d); map = await makeMap($("streets"), D, M, { still: true, outline: Q.flood98, onPick: (rows) => { chosen = rows?.[0] || null; streets(); } }); if (mode === "first") map.setPaint(paint); streets(); }
  catch (e) { $("streets-text").textContent = "The street map didn't load. Check your connection and reload the page."; throw e; }
}
new IntersectionObserver((s, o) => { if (s.some((v) => v.isIntersecting)) { o.disconnect(); openMap(); } }, { rootMargin: "1200px" }).observe($("streets"));

/* ---- start ---- */
legend(); travel(); first(); flowing();
F.latest(F.SITES.find((s) => s.id === "SFCC1")).then((p) => { if (p?.q != null && Date.now() - p.t < 3 * H) { live = p.q; flowing(); } }, () => {});
let w = innerWidth; addEventListener("resize", () => { if (innerWidth === w) return; w = innerWidth; travel(); first(); side(); });
