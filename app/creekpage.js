import { PT, cfs, day, clock } from "./creek.js";
import * as F from "./feeds.js";
import { heightChart, stripChart, versusChart, missChart, floodsChart, bankChart, recordChart, peaksChart } from "./plots.js";

const $ = (id) => document.getElementById(id), H = 3600e3, OVER = 6700, KEY = ["WAVC1", "CHJC1", "SFCC1"], S = Object.fromEntries(F.SITES.map((s) => [s.id, s]));
const tag = (n, t, a = {}) => { const e = document.createElement(n); if (t != null) e.append(...[t].flat()); for (const k in a) k === "class" ? (e.className = a[k]) : e.setAttribute(k, a[k]); return e; };
const ft = (v) => `${v.toFixed(1)} ft`, val = (s, v) => (v == null ? "" : s.unit === "ft" ? ft(v) : `${cfs(v)} cfs`);
const K = await fetch("data/creek.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch((e) => { $("say").className = "say alert"; $("say").textContent = "This page didn't finish loading. Don't assume the creek is calm. Check your connection and reload."; throw e; });
const sites = {}, failed = new Set(); let ahead = null, aheadDone = false, model = null, modelDone = false, pick = "WAVC1", back = 7, close = false, P = null, storm = 0, before = 24, tideDone = false, fourFloods = null;

/* what each gauge's levels mean */
const LINES = {
  WAVC1: [{ h: F.heightAt(OVER, K.curves.WAVC1), text: "Downtown North bank overflows", short: "Bank overflows" }],
  CHJC1: [{ h: 24, text: "Water reaches the road", short: "Reaches the road" }, { h: F.heightAt(4900, K.curves.CHJC1), text: "Overflow can start", short: "Overflow can start" }],
  SFCC1: [{ h: F.heightAt(OVER, K.rating), text: "Downtown North overflows", short: "Bank overflows" }, { h: 12, text: "NOAA minor flood level", short: "NOAA minor flood" }],
};
const NOTE = {
  WAVC1: "This gauge is beside Downtown North. The first bank to overflow is about half a mile downstream, near Middlefield.",
  CHJC1: "Water that leaves the creek here runs into Crescent Park, away from Downtown North.",
  SFCC1: "This gauge is upstream, where the water arrives first. The projection here is NOAA's own.",
};
const highest = (p) => (p.length ? p.reduce((a, b) => (b.h > a.h ? b : a)) : null);

function draw() {
  const now = Date.now(), s = sites[pick], a = F.project(pick, sites, ahead, K, now), m = F.ours(pick, sites, model, K, now), soon = (x) => highest(x.filter((p) => p.t >= now - H)), peak = soon(a), mine = soon(m), last = s?.points.at(-1), old = !last || now - last.t > 3 * H, limit = LINES[pick][0].h;
  $("pick").replaceChildren(...KEY.map((id) => { const p = sites[id]?.points, l = p?.at(-1), up = l && past(p, l.t - H), d = up ? l.v - up.v : 0; const b = tag("button", [S[id].name, tag("b", l ? ft(l.v) : failed.has(id) ? "No data" : "…"), tag("small", l && now - l.t > 3 * H ? `old, from ${clock(l.t)}` : l ? (Math.abs(d) < 0.1 ? "steady" : `${d > 0 ? "up" : "down"} ${Math.abs(d).toFixed(1)} ft in an hour`) : "")], { type: "button", "aria-pressed": id === pick }); b.onclick = () => { pick = id; draw(); $("pick").children[KEY.indexOf(id)].focus({ preventScroll: true }); }; return b; }));
  const say = $("say");
  if (!s && !failed.has(pick)) { say.className = "say"; say.textContent = "Loading the creek gauges."; }
  else if (old) { say.className = "say alert"; say.textContent = `${S[pick].name} has no recent reading. Don't assume the creek is calm.${peak ? ` NOAA's projected high is ${ft(peak.h)}, ${day(peak.t)}.` : ""}`; }
  else {
    const until = (x) => new Date(x.at(-1).t).toLocaleDateString("en-US", { ...PT, weekday: "long" }), tell = (who, x, k) => (k.h > last.v + 0.15 ? `${who} expects a peak of ${ft(k.h)} on ${day(k.t)}, likely ${k.low.toFixed(1)} to ${ft(k.high)}. ` : `${who} expects it to fall or hold steady through ${until(x)}. `), most = Math.max(0, ...[...a, ...m].map((p) => p.high)), near = pick !== "CHJC1" ? "Downtown North's bank overflows" : "Water reaches the road";
    say.className = "say" + (most >= limit ? " alert" : "");
    say.textContent = `${S[pick].name} reads ${ft(last.v)}. ` + (!aheadDone ? "" : !peak ? (mine ? "NOAA's forecast isn't loading. " : "The forecast isn't loading, so there is no projection. ") : tell("NOAA", a, peak)) + (mine ? tell("Our model", m, mine) : "") + `${near} at about ${ft(limit)}.`;
  }
  if (pick !== "CHJC1" && [...a, ...m].some((p) => p.high >= limit)) say.append(" ", tag("a", "Check your address", { href: "./" }), ".");
  document.querySelectorAll("#back button").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.days === back)); $("close").checked = close;
  if (s?.points.length || a.length || m.length) heightChart($("height"), { seen: s?.points || [], ahead: a, mine: m, now, back: back * 24 * H, lines: LINES[pick], close, name: S[pick].name }); else $("height").replaceChildren();
  $("height-note").textContent = `${last ? `Last reading ${clock(last.t)}. ` : ""}${ahead ? `NOAA's forecast: ${day(ahead.made)}. ` : ""}${m.length ? `Our model last ran at ${clock(model.made)}${model.missing.length ? ` without ${model.missing.join(" or ")}` : ""} and looks two days ahead. ` : modelDone ? `Our model isn't shown because it ${model ? `last ran ${day(model.made)}` : "didn't load"}. ` : ""}${a.length || m.length ? "The shaded ranges have held about 8 times in 10. When the creek ran high, they held only about half the time a day or more ahead, and the misses were nearly all higher water. " : ""}${NOTE[pick]}`;
  const hour = (x) => new Map(x.slice(1).filter((p) => p.t % H === 0).map((p) => [p.t, p])), ha = hour(a), hm = hour(m), cell = (p) => tag("td", p ? [`${ft(p.h)} `, tag("span", `${p.low.toFixed(1)} to ${p.high.toFixed(1)}`)] : "");
  $("hours").replaceChildren(tag("thead", tag("tr", ["Time", "NOAA", "Our model"].map((t, i) => tag("th", i ? [`${t} `, tag("span", "likely range")] : t, { scope: "col" })))), tag("tbody", [...new Set([...ha.keys(), ...hm.keys()])].sort((x, y) => x - y).map((t) => tag("tr", [tag("td", new Date(t).toLocaleString("en-US", { ...PT, weekday: "short", month: "short", day: "numeric", hour: "numeric" })), cell(ha.get(t)), cell(hm.get(t))]))));
  banks(now); $("save-ahead").disabled = !F.SITES.some((q) => F.project(q.id, sites, ahead, K, now).length || F.ours(q.id, sites, model, K, now).length); $("save-gauges").disabled = !Object.keys(sites).length;
}
const past = (p, t) => { let b = null; for (const x of p) if (x.t <= t + 10 * 60e3) b = x; else break; return b && t - b.t < 40 * 60e3 ? b : null; };

/* the creek from the side: the modeled water line, shifted to pass through both gauges */
function level(q, w, c) {
  const P = K.profile, i = P.flows.findIndex((f) => f >= q), b = i < 0 ? P.flows.length - 1 : Math.max(i, 1), f = Math.min(Math.max((q - P.flows[b - 1]) / (P.flows[b] - P.flows[b - 1]), 0), 1), base = P.d.map((_, j) => P.level[b - 1][j] * (1 - f) + P.level[b][j] * f);
  const at = (d) => F.lerp(d, P.d, base), gw = w + P.zero.WAVC1 - at(P.at.WAVC1), gc = c + P.zero.CHJC1 - at(P.d.at(-1));
  return base.map((z, j) => Math.max(z + F.lerp(P.d[j], [P.at.WAVC1, P.d.at(-1)], [gw, gc]), P.bed[j] + 0.3));
}
function banks(now) {
  const w = sites.WAVC1?.points.at(-1), c = sites.CHJC1?.points.at(-1), q = sites.SFCC1?.points.filter((p) => p.q != null).at(-1); if (!w || !c || !q || now - w.t > 3 * H || now - c.t > 3 * H) { $("banks").replaceChildren(tag("p", "Waiting for the gauges.", { class: "hint" })); return; }
  const each = (id) => [highest(F.project(id, sites, ahead, K, now)), highest(F.ours(id, sites, model, K, now))], W = each("WAVC1"), use = (W[1]?.h ?? -1) > (W[0]?.h ?? -1) ? 1 : 0, pw = W[use], pc = each("CHJC1")[use], waters = [];
  if (pw && pc && pw.h > w.v + 0.3) waters.push({ level: level(pw.q, pw.h, pc.h), short: "Projected high", text: `Projected high ${ft(pw.h)} at Waverley` });
  waters.push({ level: level(q.q, w.v, c.v), short: "Now", text: `Now ${ft(w.v)} at Waverley` });
  const P = K.profile, near = P.d.map((d, i) => [d, i]).filter(([d]) => d < P.at.MIDDLEFIELD), room = (l) => Math.min(...near.map(([, i]) => P.pa[i] - l[i])), side = (r) => (Math.abs(r) < 0.5 ? "about level with the top of" : `${ft(Math.abs(r))} ${r > 0 ? "below" : "above"}`);
  $("bank-text").textContent = `The creek from the side, from Alma St down to the Pope-Chaucer bridge. At its closest beside Downtown North, the water is ${side(room(waters.at(-1).level))} the bank now${waters.length > 1 ? ` and would be ${side(room(waters[0].level))} it at the ${W[0] && W[1] ? "higher of the two projected peaks" : "projected peak"} (dotted line)` : ""}. Heights are feet above sea level.`;
  bankChart($("banks"), P, waters);
}

function gauges() {
  const now = Date.now(), rows = F.SITES.map((s) => ({ ...s, seen: sites[s.id]?.points || [], failed: failed.has(s.id), ahead: noaa(s.id, now), mine: F.ours(s.id, sites, model, K, now), limit: LINES[s.id]?.[0] }));
  stripChart($("strips"), rows, now);
  const bay = rows.at(-1);
  $("strips-note").textContent = `Each strip has its own scale, and each gauge measures from its own zero, so compare a gauge with itself. Heights aren't published for the three hill gauges, so they show flow (cfs), which reads zero below about 50 cfs. NOAA forecasts only Stanford, so the hills show our model alone. Los Trancos Creek is the least certain: when it has run high, it has usually gone above our range. Bear Creek usually peaks about an hour before Stanford, and Searsville Lake an hour after. The peak then takes about 15 minutes to reach Waverley St, 45 to Pope-Chaucer and 90 to West Bayshore.${tideDone && !bay.ahead.length && !bay.mine.length ? " West Bayshore has no projection right now because the tide or flow forecast isn't loading." : ""}`;
  const high = (s, p) => { const k = highest(p.filter((x) => x.t >= now - H && x.t <= now + 48 * H)); return tag("td", k ? [val(s, k.h), tag("small", new Date(k.t).toLocaleString("en-US", { ...PT, weekday: "short", hour: "numeric" }))] : "None"); };
  $("gauges").replaceChildren(tag("thead", tag("tr", ["Gauge", "Now", "An hour ago", "Highest in 30 days", "NOAA, next 2 days", "Our model, next 2 days", "Read at"].map((t) => tag("th", t, { scope: "col" })))), tag("tbody", rows.map((s) => {
    const p = s.seen, l = p.at(-1), name = tag("td", [s.name, tag("small", s.at)]);
    if (!l) return tag("tr", [name, tag("td", s.failed ? "Not loading" : "Loading", { colspan: 3 }), high(s, s.ahead), high(s, s.mine), tag("td", "")]);
    const h = past(p, l.t - H), m = p.reduce((a, b) => (b.v > a.v ? b : a)), old = now - l.t > 3 * H;
    return tag("tr", [name, tag("td", val(s, l.v)), tag("td", h ? val(s, h.v) : ""), tag("td", [val(s, m.v), tag("small", new Date(m.t).toLocaleDateString("en-US", { ...PT, month: "short", day: "numeric" }))]), high(s, s.ahead), high(s, s.mine), tag("td", old ? [clock(l.t), tag("small", "old reading", { class: "old" })] : clock(l.t))]);
  })));
}

/* rain */
const SHADE = [[0.05, "#f1f5ee", "#1a1a1a"], [0.25, "#dbe9fb", "#1a1a1a"], [0.75, "#a9cdf5", "#1a1a1a"], [1.5, "#6fabeb", "#1a1a1a"], [3, "#2b6cbd", "#fff"], [99, "#12509e", "#fff"]];
async function rain() {
  const rows = await F.readRain(K.areas).catch(() => []), name = (t) => new Date(t + 6 * H).toLocaleDateString("en-US", { ...PT, weekday: "short" }), date = (t) => new Date(t + 6 * H).toLocaleDateString("en-US", { ...PT, month: "numeric", day: "numeric" });
  const P = rows.find((r) => r.past.length)?.past || [], N = (rows.find((r) => r.next.length)?.next || []).slice(0, 6), radar = rows.some((r) => r.radar != null);
  if (!P.length && !N.length) { $("rain").replaceChildren(tag("tbody", tag("tr", tag("td", "Rain isn't loading right now.")))); return; }
  const cell = (v, cut) => { const [, bg, ink] = SHADE.find(([k]) => (v ?? 0) < k); return tag("td", v == null ? "–" : v < 0.005 ? "0" : v.toFixed(2), { style: v == null ? "" : `background:${bg};color:${ink}`, ...(cut ? { class: "cut" } : {}) }); };
  const top = [tag("th", "")]; if (P.length) top.push(tag("th", tag("span", "Measured"), { colspan: P.length })); if (radar) top.push(tag("th", "Radar", { class: "cut" })); if (N.length) top.push(tag("th", "Forecast", { colspan: N.length, class: "cut" }));
  const heads = [tag("th", "Area"), ...P.map((d) => tag("th", [name(d.start), tag("small", date(d.start))])), ...(radar ? [tag("th", ["Past", tag("small", "24 hours")], { class: "cut" })] : []), ...N.map((d, i) => tag("th", [name(d.start), tag("small", d.part ? "rest of day" : date(d.start))], i ? {} : { class: "cut" }))];
  $("rain").replaceChildren(tag("thead", [tag("tr", top), tag("tr", heads)]), tag("tbody", rows.map((r) => tag("tr", [tag("td", [r.name, tag("small", r.feeds)]), ...P.map((d) => cell(r.past.find((x) => x.start === d.start)?.v)), ...(radar ? [cell(r.radar, true)] : []), ...N.map((d, i) => cell(r.next.find((x) => x.start === d.start)?.v, !i))]))));
  if (!rain.placed) { rain.placed = true; const box = $("rain").parentElement; if (box.scrollWidth > box.clientWidth) { const c = $("rain").tBodies[0].rows[0].cells; box.scrollLeft = c[Math.max(P.length - 1, 1)].offsetLeft - c[0].offsetWidth; } } // small screens open on the newest days
  $("rain-note").textContent = "Each day runs from 4 a.m. to 4 a.m. Measured rain blends rain gauges with radar and comes out once a day. Radar alone fills in the latest hours, but it often reads low in these hills, sometimes by half.";
}

/* files */
const csv = (name, rows) => { const a = tag("a", "", { href: URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, iso = (t) => new Date(t).toISOString();
$("save-gauges").onclick = () => csv("creek-gauges.csv", [["time_utc", "gauge", "value", "unit", "stanford_flow_cfs"], ...Object.values(sites).flatMap((s) => s.points.map((p) => [iso(p.t), s.name, +p.v.toFixed(2), s.unit, p.q == null ? "" : Math.round(p.q)]))]);
$("save-ahead").onclick = () => csv("creek-projections.csv", [["time_utc", "gauge", "source", "projected", "low", "high", "unit", "stanford_flow_cfs", "forecast_issued_utc"], ...F.SITES.map((s) => s.id).flatMap((id) => [["NOAA", noaa(id), ahead], ["our model", F.ours(id, sites, model, K), model]].flatMap(([who, x, f]) => x.slice(1).map((p) => [iso(p.t), S[id].name, who, p.h.toFixed(2), p.low.toFixed(2), p.high.toFixed(2), S[id].unit, S[id].unit === "ft" ? Math.round(p.q) : "", iso(f.made)])))]);
$("back").onclick = (e) => { if (e.target.dataset.days) { back = +e.target.dataset.days; draw(); } }; $("close").onchange = (e) => { close = e.target.checked; draw(); };

/* parts that don't change by the hour */
const worst = [...K.record].filter((r) => r.said24).sort((a, b) => b.was / b.said24 - a.was / a.said24), big = worst.filter((r) => r.was >= 2000), low = big.filter((r) => r.was > 1.5 * r.said24).length;
function still() {
  const top = Math.max(...(sites.SFCC1?.points || []).map((p) => p.q || 0)), end = K.peaks.at(-1); if (top > end[1]) { const p = sites.SFCC1.points.find((x) => x.q === top); K.peaks[K.peaks.length - 1] = [end[0], Math.round(top), new Date(p.t - 8 * H).toISOString().slice(0, 10)]; }
  recordChart($("record"), [...K.record].reverse()); peaksChart($("peaks"), K.peaks, OVER); if (fourFloods) floodsChart($("floods"), fourFloods);
  const m = K.record.reduce((a, b) => (b.was > a.was ? b : a)); $("record-text").textContent = `Sometimes very far, and often too low in big storms. On ${new Date(m.day.slice(0, 10) + "T12:00:00-08:00").toLocaleDateString("en-US", { ...PT, month: "long", day: "numeric", year: "numeric" })}, the creek peaked at ${cfs(m.was)} cfs. The day before, NOAA expected ${cfs(m.said24)} and our model ${cfs(m.ours24)}. We replayed both on ${cfs(K.duel.moments)} rainy moments since 2020. In the day before the creek passed 1,000 cfs, NOAA called it ${K.duel.noaa.hit} times in ${K.duel.rises} and our model ${K.duel.ours.hit}. Ours also raised more false alarms, ${K.duel.ours.false} against ${K.duel.noaa.false}. Neither one called a flood over 4,500 cfs ahead of time.`;
  $("record-note").textContent = `What each expected a day ahead, against the peak at Stanford in cubic feet per second (cfs), for storms over 800 cfs with a NOAA forecast on record. Of ${big.length} storms over 2,000 cfs, ${low} came in more than half again as high as NOAA expected. The archive may be missing some forecasts. Our model is replayed with the rain forecast from that day, and never learned from the winter it's shown on.`;
}
const noaa = (id, now) => (id === "SFCC1" || K.curves[id] ? F.project(id, sites, ahead, K, now) : []);
function versus() {
  if (!P) return; const s = P.storms[storm], a = s.at[before], d = P.miss, ratio = d.ours.map((v, i) => v / d.noaa[i]), good = ratio.findIndex((r) => r >= 0.85), far = ratio.findLastIndex((r) => r < 1) + 1, date = (r) => new Date(F.peakTime(r)).toLocaleDateString("en-US", { ...PT, month: "short", day: "numeric", year: "numeric" });
  if (!$("storm").options.length) { P.storms.forEach((r, i) => $("storm").prepend(tag("option", `${date(r)}, ${cfs(r.was)} cfs`, { value: i }))); $("storm").value = storm; }
  document.querySelectorAll("#before button").forEach((b) => { b.setAttribute("aria-pressed", +b.dataset.h === before); b.disabled = !s.at[b.dataset.h]; });
  $("versus-text").textContent = `For the first ${good} hours, our model misses by much less, partly because it starts from the live creek reading. From there to ${far} hours the two are about even. Further out, NOAA is closer.`;
  const peak = F.peakTime(s), n = F.crest(a.noaa, a.made, peak), o = F.crest(a.ours, a.made, peak); versusChart($("versus"), a, peak); const by = { 24: "a day", 12: "12 hours", 6: "6 hours" }[before];
  $("versus-note").textContent = `Flow at Stanford in cubic feet per second (cfs). At least ${by} before the ${date(s)} peak of ${cfs(s.was)} cfs, ${n ? `NOAA expected up to ${cfs(n[0])}` : "NOAA has no forecast on record"} and our model ${cfs(o[0])}.`;
  missChart($("miss"), d); $("miss-note").textContent = `Average miss in cfs at Stanford, over ${cfs(d.moments)} rainy moments since December 2020. It counts hours when the creek ran over 300 cfs or either forecast said it would. Each winter is scored by a version of our model that never saw it.`;
}
$("storm").onchange = (e) => { storm = +e.target.value; if (!P.storms[storm].at[before]) before = +Object.keys(P.storms[storm].at).at(-1); versus(); }; $("before").onclick = (e) => { if (e.target.dataset.h) { before = +e.target.dataset.h; versus(); } };
fetch("data/floods.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => { fourFloods = d; still(); }).catch(() => { $("floods").textContent = "This graph didn't load. Reload the page to see it."; });
fetch("data/past.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => { P = d; storm = d.storms.length - 1; versus(); }).catch(() => { $("versus-text").textContent = "The past storms didn't load. Reload the page to see them."; });

still(); draw(); gauges(); rain();

/* live */
const load = (s) => F.readSite(s).then((r) => { sites[s.id] = r; failed.delete(s.id); }, () => failed.add(s.id));
const both = () => { draw(); gauges(); }; // each source shows as soon as it arrives, so a slow one holds nothing up
F.readTide().then((t) => (K.tide = t), () => {}).then(() => { tideDone = true; gauges(); });
await Promise.all([...KEY.map((id) => load(S[id]).then(both)), F.readAhead().then((a) => (ahead = a), () => {}).then(() => { aheadDone = true; both(); }), F.getModel(K).then((a) => (model = a), () => {}).then(() => { modelDone = true; both(); })]); still();
for (const s of F.SITES) if (!KEY.includes(s.id)) load(s).then(gauges);
let full = Date.now();
async function fresh() { // mostly small files; NOAA's run about an hour behind its full record, so the three main gauges reload fully every 15 minutes
  const whole = Date.now() - full > 14 * 60e3; if (whole) full = Date.now();
  await Promise.all(F.SITES.map((s) => (sites[s.id] && !(whole && KEY.includes(s.id)) ? F.latest(s).then((p) => { const a = sites[s.id].points; if (p && p.t > (a.at(-1)?.t ?? 0)) a.push(p); }, () => {}) : F.readSite(s).then((r) => { sites[s.id] = r; failed.delete(s.id); }, () => sites[s.id] || failed.add(s.id)))));
  await Promise.all([F.readAhead().then((a) => (ahead = a), () => {}), F.getModel(K).then((a) => (model = a), () => {}), ...(whole || !K.tide ? [F.readTide().then((t) => (K.tide = t), () => {})] : [])]); draw(); gauges();
}
setInterval(() => document.hidden || fresh(), 5 * 60e3); setInterval(() => document.hidden || rain(), 60 * 60e3); let hid = 0; document.addEventListener("visibilitychange", () => { if (document.hidden) hid = Date.now(); else if (Date.now() - hid > 5 * 60e3) fresh(); });
let w = innerWidth; addEventListener("resize", () => { if (innerWidth !== w) { w = innerWidth; still(); draw(); gauges(); versus(); } });
