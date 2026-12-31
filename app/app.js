import * as R from "./risk.js";
import { makeMap } from "./map.js";
import { makeGauge } from "./gauge.js";
import { readCreek, chart, clock, day, cfs } from "./creek.js";
import { getModel, reach, MODEL_OLD } from "./feeds.js";

const $ = (id) => document.getElementById(id), OVER = 6700, still = matchMedia("(prefers-reduced-motion: reduce)");
const inches = (ft) => { const n = Math.round(ft * 12); return n >= 24 ? `${(n / 12).toFixed(1).replace(".0", "")} ft` : `${n} in.`; };
const keep = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const text = (tag, s, cls) => { const e = document.createElement(tag); e.textContent = s; if (cls) e.className = cls; return e; };
const link = (href, s) => { const a = text("a", s); a.href = href; return a; };

let ask = null, asked = false; // the address box has no name, so the browser can never put it in a link; an early press waits for the data
$("find").addEventListener("submit", (e) => { e.preventDefault(); if (ask) return ask(); asked = true; $("find-note").textContent = "Loading the flood map. Your address stays on this device."; });
const failed = (e) => {
  $("find-note").className = "hint problem"; $("find-note").textContent = "The flood map didn't load. Check your connection and reload the page.";
  $("status").className = "status alert"; $("status").textContent = "This page didn't finish loading. Don't assume the creek is calm."; throw e;
};
const first = readCreek(); // start this while the map loads
const K = fetch("data/creek.json").then((r) => (r.ok ? r.json() : null)).catch(() => null); // how far off past forecasts were
const [D, M] = await Promise.all(["addresses", "map"].map((n) => fetch(`data/${n}.json`).then((r) => { if (!r.ok) throw new Error(`${n}.json: ${r.status}`); return r.json(); }))).catch(failed);
Object.assign(D, R.load(D));
let row = null, C = null, expected = null, source = null, picked = false, steps = keep.get("steps") == null ? null : Math.min(Math.max(+keep.get("steps") || 0, 0), 12), level = 0, anim = 0;

$("addresses").append(...D.rows.map((r) => { const o = document.createElement("option"); o.value = r.name; return o; }));
const map = await makeMap($("map"), D, M, { edge: () => $("gauge").clientWidth * 0.62, onPick: (rows) => choose(rows[0], rows) }).catch(failed);
const gauge = makeGauge($("gauge"), (q) => { cancelAnimationFrame(anim); picked = true; show(q); });

/* choosing a flood size */
function rise(to) {
  picked = to !== expected; door(to); // describe the new choice at once, not after the water stops moving
  cancelAnimationFrame(anim); if (still.matches) { gauge.set(to); return show(to); }
  const from = level, t0 = performance.now(), T = 900;
  (function step(t) { const f = Math.min((t - t0) / T, 1), q = from + (to - from) * (1 - (1 - f) ** 3); gauge.set(q); show(q, f < 1); if (f < 1) anim = requestAnimationFrame(step); })(t0);
}
function sizeOf(q) {
  if (Math.abs(q - 5880) < 60) return "the size of December 2022"; if (Math.abs(q - 7200) < 60) return "the size of February 1998"; if (Math.abs(q - 8800) < 60) return "a 100-year flood";
  return q < 4500 ? "" : q < 5880 ? "a bit smaller than December 2022" : q < 7200 ? "between December 2022 and February 1998" : q < 8800 ? "bigger than February 1998" : "bigger than a 100-year flood";
}
function show(q, moving) {
  level = q; map.setFlow(q); const s = $("scenario"), real = expected != null && Math.abs(q - expected) < 30, size = sizeOf(q);
  if (moving) return;
  if (!picked && expected == null) { // never describe the creek before a reading arrives
    s.replaceChildren(text("strong", C ? "Live creek data isn't loading" : "Checking the creek"), document.createTextNode(C ? "Drag the gauge to see what bigger floods would do." : "Getting the latest reading and forecast.")); return door();
  }
  const said = q <= D.dry.high ? "The creek stays in its banks here." : q <= D.dry.mid ? "The creek is right at the top of its banks." : "Water leaves the creek near Middlefield.";
  s.replaceChildren(text("strong", real ? "What's expected now" : "What if the creek got this high?"), document.createTextNode(real ? `${source === "Our model" ? "Our model" : "NOAA"} expects a peak of ${cfs(q)} cfs. ${said}` : `A peak of ${cfs(q)} cfs${size ? `, ${size}` : ""}. ${said}`));
  if (!real && expected != null) { const b = text("button", "Back to what's expected"); b.type = "button"; b.onclick = () => rise(expected); s.append(document.createElement("br"), b); }
  door(); 
}
const marks = () => gauge.marks([
  { at: expected, text: "Expected" }, { at: 5880, text: "Dec 2022" }, { at: 7200, text: "Feb 1998" }, { at: 8800, text: "100-year" },
  { at: row ? row.first.mid ?? row.first.early : null, text: "Your building", mine: true },
]);

/* one address */
function choose(r, rows = D.byHome[r.home], quiet) {
  row = r; keep.set("address", r.name); $("address").value = r.name; map.choose(r.home); marks();
  const { mid, early } = r.first, t = $("answer-title"), p = $("answer-text"); $("answer").hidden = $("door").hidden = false;
  if (mid == null && early == null) { t.textContent = `No modeled creek flood reaches ${r.name}`; p.textContent = "It stays dry even in floods bigger than the 100-year flood. Heavy rain can still flood streets and low spots."; }
  else if (mid == null) { t.textContent = `The creek probably won't reach ${r.name}`; p.textContent = `It stays dry in our main estimate. In our high estimate, water arrives when the creek peaks near ${cfs(early)} cfs.`; }
  else {
    t.textContent = mid <= 7200 ? `Creek water could reach ${r.name} in a storm like February 1998` : mid <= 8800 ? `Creek water could reach ${r.name} in a storm bigger than February 1998` : `Creek water could reach ${r.name} only in an extreme storm`;
    p.textContent = `Our main estimate is that it first gets there when the creek peaks near ${cfs(mid)} cfs, but it could happen at ${cfs(early)}. December 2022 peaked at 5,880.`;
  }
  if (r.fema) p.append(" This lot is in FEMA's 100-year flood area.");
  const n = $("find-note"); n.className = "hint"; n.textContent = rows.length > 1 ? `This building also includes ${rows.filter((x) => x !== r).slice(0, 4).map((x) => x.number).join(", ")}${rows.length > 5 ? " and others" : ""}. Your address stays on this device.` : "Your address stays on this device.";
  if (quiet) door(); else rise(mid ?? early ?? 9500);
}
ask = () => {
  const f = R.find(D, $("address").value);
  if (f.row) { $("address").blur(); return choose(f.row); }
  const n = $("find-note"); n.className = "hint problem"; n.textContent = f.problem; row = null; $("answer").hidden = $("door").hidden = true; map.choose(null); marks(); // never leave another address's answer on screen
};
$("address").addEventListener("input", (e) => { if (e.inputType === "insertReplacementText" || !e.inputType) { const f = R.find(D, e.target.value); if (f.row) choose(f.row); } });

/* water at the front door */
function door(flow = level) {
  if (!row) return; $("steps").textContent = steps ?? "?"; $("door-picture").style.display = steps == null ? "none" : "";
  if (!picked && expected == null) { $("door-picture").innerHTML = ""; $("door-text").textContent = C ? "Drag the gauge to see what a flood would do at your door." : "Checking the creek."; return; }
  const d = Object.fromEntries(R.VERSIONS.map((v) => [v, R.depth(D, row, flow, v)])), floor = (steps ?? 0) * D.step, sunk = R.depth(D, row, flow, "mid", "sunken"), when = R.arrival(D, row, flow);
  const S = 34, base = 140, px = S / D.step, n = Math.min(steps ?? 0, 6), rise = n ? Math.min(S, 104 / n) : 0, y = (ft) => base - Math.min(ft / D.step, 6.6) * (n && rise < S ? rise : 20), h = n && rise < S ? rise : 20, x0 = 190, run = 20;
  let stairs = `M0 ${base} H${x0}`; for (let i = 0; i < n; i++) stairs += ` V${base - (i + 1) * h} H${x0 + (i + 1) * run}`; const fy = base - n * h, dx = x0 + n * run; stairs += ` H360 V170 H0 Z`;
  const band = d.high > 0.02 ? `<rect x="0" y="${y(d.high)}" width="${x0 + 0}" height="${y(d.low) - y(d.high)}" fill="#a9cdf5" opacity=".55"/>` : "", water = d.mid > 0.02 ? `<rect x="0" y="${y(d.mid)}" width="360" height="${base - y(d.mid)}" fill="#4a93e6"/><path d="M0 ${y(d.mid)}H${x0}" stroke="#12509e" stroke-width="2.5"/>` : "";
  $("door-picture").innerHTML = `${band}${water}<path d="${stairs}" fill="#dfe6da" stroke="#1a1a1a" stroke-width="2" stroke-linejoin="round"/>${steps == null ? "" : `<rect x="${dx + 14}" y="${Math.max(fy - 66, 4)}" width="34" height="${Math.min(66, fy - 4)}" fill="#ffc800" stroke="#1a1a1a" stroke-width="2"/><circle cx="${dx + 41}" cy="${fy - 30}" r="2.4"/>`}`
    + (d.high > 0.02 ? `<text x="8" y="${Math.max(y(d.high) - 7, 12)}">High estimate, ${inches(d.high)}</text>${d.mid > 0.02 ? `<text x="8" y="${base + 18}">Main estimate, ${inches(d.mid)}</text>` : ""}` : `<text x="8" y="${base - 8}">Dry at this creek level</text>`);
  const t = []; const range = `Estimates run from ${d.high < 2 ? Math.round(d.low * 12) : inches(d.low)} to ${inches(d.high)}${d.high < 2 ? "" : "."}`;
  if (d.high < 0.02) t.push(`At ${cfs(flow)} cfs, no creek water reaches the building.`);
  else if (d.mid < 0.02) t.push(`At ${cfs(flow)} cfs it stays dry in our main estimate, but the high estimate is ${inches(d.high)}${steps ? (d.high > floor ? ", which is above your floor." : ", which is below your floor.") : ""}`);
  else t.push(`At ${cfs(flow)} cfs, expect about ${inches(d.mid)} against the building. ${range} `, steps == null ? "Add your front steps to see whether it could get inside." : d.mid > floor ? `That's higher than your floor, so water could get inside.` : d.high > floor ? `Your floor is above the main estimate, but the high estimate reaches it.` : `Your floor is higher than all of them.`);
  if (when != null) t.push(` Water would arrive about ${Math.max(Math.round((when * 60) / 5) * 5, 5)} minutes after the creek overflows.`);
  if (sunk >= D.wet) t.push(` A garage ramp or sunken entry here could fill to ${inches(sunk)}.`);
  $("door-text").textContent = t.join("");
}
const step = (n) => { steps = steps == null ? Math.max(n, 0) : Math.min(Math.max(steps + n, 0), 12); keep.set("steps", steps); door(); };
$("steps-less").onclick = () => step(-1); $("steps-more").onclick = () => step(1); $("zoom-in").onclick = () => map.zoom(1.5); $("zoom-out").onclick = () => map.zoom(1 / 1.5);

/* the creek now */
let turn = 0;
async function refresh(first) {
  const mine = ++turn, [got, model] = await Promise.all([first || readCreek(), K.then((k) => k && getModel(k)).catch(() => null)]), k = await K; if (mine !== turn) return; // a newer check has started
  C = got; const s = $("status"), noaa = C.peak && k ? reach({ made: C.peak.made, points: C.ahead }, k.band) : null, ours = model && Date.now() - model.made < MODEL_OLD * 3600e3 ? reach(model, k.ours) : null;
  const high = Math.max(noaa?.high ?? 0, ours?.high ?? 0), top = ours && ours.q > (C.peak?.q ?? -1) ? { ...ours, who: "Our model" } : C.peak && { ...C.peak, who: "NOAA" };
  const state = R.outlook(C.now?.q, C.peak || ours?.high >= 4500 ? top.q : null, high); expected = top && state !== "unknown" ? Math.max(top.q, C.now?.q ?? 0) : null; source = top?.who;
  s.className = "status" + (state === "calm" ? "" : " alert"); document.querySelector("main").classList.toggle("warn", ["ready", "high", "overflow"].includes(state));
  if (state === "unknown") s.replaceChildren(text("b", C.now ? "NOAA's forecast isn't loading. " : "Live creek data isn't loading. "), C.now ? `The creek is at ${cfs(C.now.q)} cfs.${ours ? ` Our own model, which looks two days ahead, expects a peak of ${cfs(ours.q)} on ${day(ours.t)}.` : ""} ` : "", "Don't assume the creek is calm. Check the ", link("https://www.paloalto.gov/Departments/Public-Works/Engineering-Services/Creek-Monitor-Cam", "City's creek cameras"), ".");
  else {
    const watch = (C.alerts || []).find((a) => /^(Flash )?Flood (Watch|Warning)/.test(a.event));
    const lead = { calm: ours ? "Neither NOAA nor our model expects the creek to overflow. " : "NOAA doesn't expect the creek to overflow. ", ready: "The creek could get high. Get ready in case. ", high: "The creek could get very high. Get ready now. ", overflow: "The creek could overflow near Middlefield. " }[state];
    s.replaceChildren(text("b", lead), `It's at ${cfs(C.now.q)} cfs. ${C.peak ? `NOAA expects a peak of ${cfs(C.peak.q)} cfs on ${day(C.peak.t)}.` : "NOAA's forecast isn't loading."}${ours ? ` Our own model, which looks two days ahead, expects ${cfs(ours.q)} on ${day(ours.t)}.` : ""} Water leaves the creek here near ${cfs(OVER)}.`);
    if (state === "ready") s.append(` Forecasts have run far too low before big storms. If that happens again, the creek could reach about ${cfs(Math.round(high / 100) * 100)}.`);
    if (state === "calm") s.append(watch ? ` A ${watch.event} is on, and forecasts have been far too low before big storms. Keep checking.` : " Big storms can beat the forecasts.");
    if (state === "overflow" && row?.first.early != null && expected >= row.first.early) s.append(text("b", ` That could reach ${row.name}.`));
  }
  chart($("chart"), C, OVER);
  $("now-note").textContent = [C.now && `Read at ${clock(C.now.t)} at the USGS gauge at Stanford, where water passes 15 to 45 minutes before it gets here.`, C.waverley && `The Waverley gauge read ${C.waverley.v.toFixed(1)} ft at ${clock(C.waverley.t)}. The creek overflows near Middlefield when it's around 22.5 ft.`, "cfs is cubic feet per second."].filter(Boolean).join(" ");
  const w = $("warnings"); w.replaceChildren();
  if (C.alerts === null) w.append(text("p", "Couldn't load National Weather Service alerts.", "hint"));
  for (const a of C.alerts || []) { const p = document.createElement("p"); p.append(text("b", a.event), ` from the National Weather Service${a.ends || a.expires ? `, until ${day(Date.parse(a.ends || a.expires))}` : ""}. `, link("https://www.weather.gov/mtr/", "Read it")); w.append(p); }
  marks(); if (!picked) { gauge.set(expected ?? 0); show(expected ?? 0); } else show(level);
}
show(0); marks();
const saved = keep.get("address") && R.find(D, keep.get("address")).row; if (asked) ask(); else if (saved) choose(saved, undefined, true);
refresh(first); setInterval(() => refresh(), 5 * 60e3); document.addEventListener("visibilitychange", () => document.hidden || refresh()); addEventListener("resize", () => C && chart($("chart"), C, OVER));
