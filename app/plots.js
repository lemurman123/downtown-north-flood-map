// Charts for the creek data page. Plain SVG, sized to their box, redrawn on resize.
import { PT, cfs } from "./creek.js";
import { crest } from "./feeds.js";
const NS = "http://www.w3.org/2000/svg", H = 3600e3, INK = "#1a1a1a", BLUE = "#12509e", SOFT = "#a9cdf5", GRID = "#e3e8df", OURS = "#b34700", OURS_SOFT = "#f3c39c";
const when = (t, o) => new Date(t).toLocaleString("en-US", { ...PT, ...o }), stamp = (t) => when(t, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const ptHour = (t) => +new Date(t).toLocaleString("en-US", { ...PT, hour: "numeric", hourCycle: "h23" });

export function board(host, height, label) {
  host.replaceChildren(); const W = Math.max(host.clientWidth, 260), svg = document.createElementNS(NS, "svg"), tip = document.createElement("div");
  svg.setAttribute("viewBox", `0 0 ${W} ${height}`); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", label); tip.className = "tip"; tip.hidden = true; host.append(svg, tip);
  const el = (n, a = {}, t) => { const e = document.createElementNS(NS, n); for (const k in a) if (a[k] != null) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; svg.append(e); return e; };
  const show = (x, lines) => { tip.hidden = false; tip.replaceChildren(...lines.map((l) => Object.assign(document.createElement("div"), { textContent: l }))); const w = tip.offsetWidth / 2 + 4; tip.style.left = Math.min(Math.max(x, w), W - w) + "px"; };
  const at = (e) => { const r = svg.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * height]; };
  return { W, svg, el, show, at, hide: () => (tip.hidden = true) };
}
export const path = (p, x, y) => p.map((q, i) => (i ? "L" : "M") + x(q).toFixed(1) + " " + y(q).toFixed(1)).join("");

/** Height before and after now, with the creek's staff gauge standing at "now" as the scale. lines: [{h, text}] */
export function heightChart(host, { seen, ahead, mine = [], now, back, lines, close, name }) {
  const tall = host.clientWidth < 600 ? 360 : 400, start = now - back, past = seen.filter((p) => p.t >= start), high = Math.max(...past.map((p) => p.v), ...ahead.map((p) => p.high), ...mine.map((p) => p.high), 1);
  const top = close ? high * 1.15 : Math.max(high * 1.08, ...lines.map((l) => l.h * 1.1)), most = (a) => (a.length ? a.reduce((x, y) => (y.h > x.h ? y : x)) : null), peak = most(ahead), top2 = most(mine), last = seen.at(-1), both = [["NOAA", ahead, BLUE, SOFT, 0.7], ["Our model", mine, OURS, OURS_SOFT, 0.45]].filter((s) => s[1].length > 1);
  const { W, svg, el, show, at, hide } = board(host, tall, `${name}: creek height. ${last ? `Now ${last.v.toFixed(1)} feet.` : ""} ${peak ? `NOAA's highest ${peak.h.toFixed(1)} feet.` : ""} ${top2 ? `Our model's highest ${top2.h.toFixed(1)} feet.` : ""}`);
  const m = { t: 26, b: 26 }, staff = 46, room = W - staff, share = both.length ? 0.46 : 0.12, sx = room * (1 - share), end = Math.max(ahead.at(-1)?.t ?? 0, mine.at(-1)?.t ?? 0, now + 12 * H);
  const xp = (t) => ((t - start) / (now - start)) * sx, xf = (t) => sx + staff + ((t - now) / (end - now)) * (room - sx), y = (h) => tall - m.b - (h / top) * (tall - m.t - m.b), x = (t) => (t <= now ? xp(t) : xf(t));
  const big = top > 16 ? 5 : top > 6 ? 2 : 1, small = big / 5;
  for (let h = 0; h <= top; h += big) for (const [a, b] of [[0, sx], [sx + staff, W]]) el("path", { d: `M${a} ${y(h)}H${b}`, stroke: h ? GRID : "#c9d1c5" });
  // days
  const days = (a, b, X, left, right) => { const n = (b - a) / (24 * H), every = Math.max(1, Math.ceil((n * 40) / (right - left))); let i = 0;
    for (let t = Math.ceil(a / H) * H; t < b; t += H) if (ptHour(t) === 0) { el("path", { d: `M${X(t)} ${y(0)}v5`, stroke: "#55605a" }); if (i++ % every === 0 && X(t) + 30 < right) el("text", { x: X(t) + 3, y: tall - 7 }, n > 8 ? when(t, { month: "numeric", day: "numeric" }) : when(t, { weekday: "short" })); } };
  days(start, now, xp, 0, sx); days(now, end, xf, sx + staff, W);
  // levels that matter
  const marks = lines.filter((l) => l.h <= top).map((l) => ({ ...l, y: y(l.h) })).sort((a, b) => a.y - b.y);
  marks.forEach((l) => { for (const [a, b] of [[0, sx], [sx + staff, W]]) el("path", { d: `M${a} ${l.y}H${b}`, stroke: INK, "stroke-width": 1.5 }); });
  // measured and projected
  if (past.length > 1) { const cut = []; past.forEach((p, i) => { if (!i || p.t - past[i - 1].t > 6 * H) cut.push([]); cut.at(-1).push(p); }); cut.forEach((c) => { el("path", { d: `${path(c, (p) => xp(p.t), (p) => y(p.v))}V${y(0)}H${xp(c[0].t)}Z`, fill: SOFT, opacity: 0.4 }); el("path", { d: path(c, (p) => xp(p.t), (p) => y(p.v)), fill: "none", stroke: BLUE, "stroke-width": 2, "stroke-linejoin": "round" }); }); }
  const lines2 = both.map((s) => [...s, s[1].map((p) => ({ ...p, x: xf(Math.max(p.t, now)) }))]);
  for (const [, , , soft, see, f] of lines2) el("path", { d: `${path(f, (p) => p.x, (p) => y(p.high))}${path([...f].reverse(), (p) => p.x, (p) => y(p.low)).replace("M", "L")}Z`, fill: soft, opacity: see });
  for (const [, , ink, , , f] of lines2) el("path", { d: path(f, (p) => p.x, (p) => y(p.h)), fill: "none", stroke: ink, "stroke-width": 2.25, "stroke-dasharray": "2 5", "stroke-linecap": "round" });
  const slim = W < 560; marks.forEach((l) => { el("text", { x: 0, y: l.y + 15, class: "strong" }, slim ? l.short : `${l.text}, ${l.h.toFixed(1)} ft`); if (slim) el("text", { x: sx + staff + 5, y: l.y + 15, class: "strong" }, `${l.h.toFixed(1)} ft`); });
  el("text", { x: 0, y: 14 }, "Measured"); if (!both.length) el("text", { x: W, y: 14, "text-anchor": "end" }, "No forecast"); let at0 = W; for (const [who, , ink] of [...both].reverse()) { const n = W < 560 && who === "Our model" ? "Ours" : who, t = el("text", { x: at0, y: 14, "text-anchor": "end", class: "strong" }, n), w = t.getComputedTextLength() || n.length * 7.5; el("path", { d: `M${at0 - w - 21} 10h14`, stroke: ink, "stroke-width": 2.5, "stroke-dasharray": "2 4.5", "stroke-linecap": "round" }); at0 -= w + 34; } if (both.length && W >= 560) el("text", { x: at0, y: 14, "text-anchor": "end" }, "Projected by");
  // the staff
  el("rect", { x: sx, y: m.t - 8, width: staff, height: tall - m.b - m.t + 12, fill: "#fff", stroke: INK, "stroke-width": 1.5, rx: 3 });
  for (let h = 0, i = 0; h + small <= top; h += small, i++) if (i % 2 === 0) el("rect", { x: sx + 1, y: y(h + small), width: i % 10 === 0 ? 18 : 10, height: Math.max(y(h) - y(h + small), 1), fill: INK });
  for (let h = big; h <= top - small; h += big) el("text", { x: sx + staff - 5, y: y(h) + 6, class: "numeral", "text-anchor": "end" }, h);
  if (last && now - last.t < 3 * H) { el("rect", { x: sx, y: y(last.v), width: staff, height: y(0) - y(last.v) + 4, fill: "#2c6fb5", opacity: 0.55 }); el("path", { d: `M${sx - 4} ${y(last.v)}h${staff + 8}`, stroke: BLUE, "stroke-width": 4, "stroke-linecap": "round" }); }
  el("text", { x: sx + staff / 2, y: 14, class: "strong", "text-anchor": "middle" }, "Now");
  // reading a moment
  const all = [...past.map((p) => ({ ...p, h: p.v })), ...(ahead.length ? ahead : mine).slice(1).map((p) => ({ ...p, future: true }))], bar = el("path", { d: "", stroke: INK }), dot = el("circle", { r: 4.5, fill: BLUE, stroke: "#fff", "stroke-width": 2, visibility: "hidden" });
  const read = (e) => { if (!all.length) return; const [X] = at(e), t = X <= sx ? start + (X / sx) * (now - start) : X < sx + staff ? now : now + ((X - sx - staff) / (room - sx)) * (end - now), p = all.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)), px = x(p.t);
    bar.setAttribute("d", `M${px} ${m.t}V${y(0)}`); dot.setAttribute("cx", px); dot.setAttribute("cy", y(p.h)); dot.setAttribute("visibility", "visible");
    const near = (a) => { const b = a.length && a.reduce((u, v) => (Math.abs(v.t - p.t) < Math.abs(u.t - p.t) ? v : u)); return b && Math.abs(b.t - p.t) <= H ? b : null; };
    show(px, p.future ? [...both.map(([n, a]) => [n, near(a)]).filter((s) => s[1]).map(([n, b]) => `${n}: ${b.h.toFixed(1)} ft, likely ${b.low.toFixed(1)} to ${b.high.toFixed(1)}`), stamp(p.t)] : [`${p.h.toFixed(1)} ft`, ...(p.q != null ? [`${cfs(p.q)} cfs at Stanford`] : []), stamp(p.t)]); };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read);
  svg.addEventListener("pointerleave", () => { hide(); bar.setAttribute("d", ""); dot.setAttribute("visibility", "hidden"); });
}

/** The creek from the side, Alma to Pope-Chaucer: bank tops, creek bed, and water now and at the projected peak. */
export function bankChart(host, P, waters) {
  const T = host.clientWidth < 600 ? 300 : 320, { W, svg, el, show, at, hide } = board(host, T, `Creek banks and water level from Alma to Pope-Chaucer. ${waters.map((w) => w.text).join(". ")}`);
  const m = { t: 34, b: 34, l: 30 }, d0 = P.d[0], d1 = P.d.at(-1), lo = Math.floor((Math.min(...P.bed) - 2) / 10) * 10, hi = Math.max(...P.pa, ...P.other) + 3, x = (d) => m.l + ((d - d0) / (d1 - d0)) * (W - m.l), y = (z) => T - m.b - ((z - lo) / (hi - lo)) * (T - m.t - m.b), line = (v, f = 0) => path(v.map((z, i) => ({ z, d: P.d[i] })), (q) => x(q.d), (q) => y(q.z + f));
  for (let z = lo; z < hi; z += 10) { el("path", { d: `M${m.l} ${y(z)}H${W}`, stroke: GRID }); el("text", { x: 0, y: y(z) + 4 }, z); }
  el("path", { d: `${line(P.pa)}L${W} ${y(lo)}H${m.l}Z`, fill: "#dfe6da" });
  waters.forEach((w, i) => el("path", { d: `${line(w.level)}L${W} ${y(lo)}H${m.l}Z`, fill: i ? "#4a93e6" : SOFT, opacity: i ? 0.85 : 0.7 }));
  el("path", { d: `${line(P.bed)}L${W} ${y(lo)}H${m.l}Z`, fill: "#aab5a3" }); el("path", { d: line(P.other), fill: "none", stroke: "#8a9583", "stroke-width": 1.5, "stroke-dasharray": "5 4" }); el("path", { d: line(P.pa), fill: "none", stroke: INK, "stroke-width": 2 });
  waters.forEach((w, i) => el("path", { d: line(w.level), fill: "none", stroke: BLUE, "stroke-width": 1.75, "stroke-dasharray": i || waters.length === 1 ? null : "2 5", "stroke-linecap": "round" }));
  const slim = W < 560; for (const [d, t, a] of [[P.at.CALTRAIN, slim ? "Alma" : "Alma St", "start"], [P.at.WAVC1, slim ? "Waverley" : "Waverley gauge", "middle"], [P.at.MIDDLEFIELD, slim ? "Middlefield" : "Middlefield Rd", "middle"], [P.at.CHAUCER, "Pope-Chaucer", "end"]]) { const X = Math.min(Math.max(x(d), m.l), W - 1); el("path", { d: `M${X} ${m.t - 12}V${T - m.b + 4}`, stroke: "#55605a", "stroke-dasharray": "1 4" }); el("text", { x: X, y: T - 12, "text-anchor": a }, t); }
  const bar = el("path", { d: "", stroke: INK });
  const read = (e) => { const d = d0 + ((at(e)[0] - m.l) / (W - m.l)) * (d1 - d0), i = P.d.reduce((a, v, j) => (Math.abs(v - d) < Math.abs(P.d[a] - d) ? j : a), 0); bar.setAttribute("d", `M${x(P.d[i])} ${m.t}V${T - m.b}`); show(x(P.d[i]), waters.map((w) => { const f = P.pa[i] - w.level[i]; return `${w.short}: ${Math.abs(f).toFixed(1)} ft ${f >= 0 ? "below" : "above"} the Palo Alto bank`; })); };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read); svg.addEventListener("pointerleave", () => { hide(); bar.setAttribute("d", ""); });
}

export const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return [5, 2, 1].map((k) => k * p).find((k) => k <= v); };
const dash = { fill: "none", "stroke-width": 2.25, "stroke-dasharray": "2 5", "stroke-linecap": "round" };
const nearest = (a, t, gap = 1.5 * H) => { if (!a.length) return null; const b = a.reduce((u, v) => (Math.abs(v.t - t) < Math.abs(u.t - t) ? v : u)); return Math.abs(b.t - t) <= gap ? b : null; };

/** Every gauge on one clock, hills at the top, Bay at the bottom. rows: [{name, at, unit, seen, ahead, mine, limit}] */
export function stripChart(host, rows, now, days = 2) {
  const slim = host.clientWidth < 760, L = slim ? 0 : 150, R = slim ? 0 : 196, head = slim ? 40 : 0, tall = slim ? 74 : 72, gap = slim ? 14 : 22, T = 46, step = head + tall + gap, a = now - days * 24 * H, b = now + days * 24 * H;
  const say = (r, v) => (r.unit === "ft" ? `${v.toFixed(1)} ft` : `${cfs(v)} cfs`), at = (t) => when(t, { weekday: "short", hour: "numeric" }), most = (p) => p.reduce((x, y) => (y.h > x.h ? y : x));
  const data = rows.map((r) => { const past = r.seen.filter((p) => p.t >= a), last = r.seen.at(-1), live = last && now - last.t < 3 * H, cut = (p) => p.filter((x) => x.t >= now - 3 * H && x.t <= b), both = [["NOAA", cut(r.ahead), BLUE, SOFT, 0.7], ["Our model", cut(r.mine), OURS, OURS_SOFT, 0.45]].filter((s) => s[1].length > 1);
    const highs = both.map(([n, p, ink]) => { const k = most(p); return { n, k, ink, text: live && k.h <= last.v + (r.unit === "ft" ? 0.15 : Math.max(10, last.v * 0.05)) ? "falling" : `${say(r, k.h)}, ${at(k.t)}` }; }); return { ...r, past, last, live, both, highs, top: Math.max(...past.map((p) => p.v), ...both.flatMap((s) => s[1].map((p) => p.high)), r.unit === "ft" ? 2 : 60) * 1.12 }; });
  const { W, svg, el, show, at: spot, hide } = board(host, T + rows.length * step + 14, `Water at ${rows.length} gauges, two days back and two days ahead. ${data.map((r) => `${r.name}: ${r.live ? `now ${say(r, r.last.v)}` : "no recent reading"}. ${r.highs.map((h) => `${h.n}: ${h.text}`).join(". ")}`).join(". ")}`);
  const x0 = L, x1 = W - R, x = (t) => x0 + ((t - a) / (b - a)) * (x1 - x0), end = T + rows.length * step - gap, key = (X, Y, ink) => el("path", { ...dash, d: `M${X} ${Y - 4}h14`, stroke: ink, "stroke-dasharray": "2 4.5" });
  el("rect", { x: x(now), y: T - 6, width: x1 - x(now), height: end - T + 6, fill: "#f4f6f1" });
  for (let t = Math.ceil(a / H) * H; t < b; t += H) if (ptHour(t) === 0) { el("path", { d: `M${x(t)} ${T - 6}V${end}`, stroke: GRID }); for (const Y of [T - 12, end + 16]) if (x(t) + 26 < x1 && (Math.abs(x(t) - x(now)) > 30 || Y > T)) el("text", { x: x(t) + 3, y: Y }, when(t, { weekday: "short" })); }
  if (!slim) { el("text", { x: x0, y: 14 }, "Measured"); el("text", { x: x1 + 16, y: 14, class: "strong" }, "Highest in the next 2 days"); }
  const X0 = slim ? 0 : x(now) + 8; let kx = X0; for (const [n, ink, w] of [["NOAA", BLUE, 66], ["Our model", OURS, 96]]) { key(kx, 14, ink); el("text", { x: kx + 20, y: 14, class: "strong" }, n); kx += w; }
  data.forEach((r, i) => {
    const Y = T + i * step, p0 = Y + head, y = (v) => p0 + tall - (v / r.top) * tall, lined = r.limit && r.limit.h <= r.top, step1 = nice(r.top / 1.02), tick = lined && y(step1) - y(r.limit.h) < 30 ? step1 / 2 : step1, value = r.live ? say(r, r.last.v) : r.last ? "Old reading" : r.failed ? "No data" : "";
    el("path", { d: `M${x0} ${y(0)}H${x1}`, stroke: "#c9d1c5" }); el("path", { d: `M${x0} ${y(tick)}H${x1}`, stroke: GRID });
    if (lined) { el("path", { d: `M${x0} ${y(r.limit.h)}H${x1}`, stroke: INK, "stroke-width": 1.5 }); }
    if (r.past.length > 1) { const d = path(r.past, (p) => x(p.t), (p) => y(p.v)); el("path", { d: `${d}V${y(0)}H${x(r.past[0].t)}Z`, fill: SOFT, opacity: 0.4 }); el("path", { d, fill: "none", stroke: BLUE, "stroke-width": 1.75, "stroke-linejoin": "round" }); }
    for (const [, p, , soft, see] of r.both) el("path", { d: `${path(p, (q) => x(q.t), (q) => y(q.high))}${path([...p].reverse(), (q) => x(q.t), (q) => y(q.low)).replace("M", "L")}Z`, fill: soft, opacity: see });
    for (const [, p, ink] of r.both) el("path", { ...dash, d: path(p, (q) => x(q.t), (q) => y(q.h)), stroke: ink });
    for (const h of r.highs) if (h.text !== "falling") el("circle", { cx: x(h.k.t), cy: y(h.k.h), r: 3.5, fill: h.ink, stroke: "#fff", "stroke-width": 1.5 });
    el("text", { x: x0 + 3, y: y(tick) - 3 }, r.unit === "ft" ? `${tick} ft` : `${cfs(tick)} cfs`);
    if (r.past.length > 1) { const m = r.past.reduce((u, v) => (v.v > u.v ? v : u)); if (m.v > 0.6 * r.top && now - m.t > 6 * H && x(m.t) - x0 > 74) el("text", { x: x(m.t) + 6, y: y(m.v) + 9, class: "strong" }, say(r, m.v)); }
    if (lined) el("text", { x: x0 + 3, y: y(r.limit.h) + 13, class: "strong" }, r.limit.short);
    if (slim) { el("text", { x: 0, y: Y + 8, class: "name" }, r.name); el("text", { x: W, y: Y + 8, class: "name", "text-anchor": "end" }, value); let X = 0; for (const h of r.highs) { key(X, Y + 28, h.ink); el("text", { x: X + 19, y: Y + 28, class: "strong" }, h.text); X = W / 2; } }
    else { el("text", { x: 0, y: Y + 13, class: "name" }, r.name); el("text", { x: 0, y: Y + 30 }, r.at); el("text", { x: 0, y: Y + 58, class: "numeral" }, value); r.highs.forEach((h, j) => { const V = Y + 28 + j * 20; key(x1 + 16, V, h.ink); el("text", { x: x1 + 36, y: V, class: "strong" }, h.text); }); if (!r.highs.length) el("text", { x: x1 + 16, y: Y + 28 }, "No forecast"); }
  });
  el("path", { d: `M${x(now)} ${T - 6}V${end}`, stroke: INK, "stroke-width": 1.5 }); el("text", { x: x(now), y: T - 12, class: "strong", "text-anchor": "middle" }, "Now");
  const bar = el("path", { d: "", stroke: INK }), marks = data.map(() => el("text", { class: "strong", visibility: "hidden" })), off = () => { hide(); bar.setAttribute("d", ""); marks.forEach((m) => m.setAttribute("visibility", "hidden")); };
  const read = (e) => { const X = spot(e)[0]; if (X < x0 || X > x1) return off(); const t = a + ((X - x0) / (x1 - x0)) * (b - a), right = X > x1 - 130; bar.setAttribute("d", `M${X} ${T - 6}V${end}`); show(X, [stamp(t)]);
    data.forEach((r, i) => { const p = t <= (r.last?.t ?? 0) ? nearest(r.past, t) : null, u = r.unit === "ft" ? "ft" : "cfs", f = (v) => (u === "ft" ? v.toFixed(1) : cfs(v)), s = p ? say(r, p.v) : r.both.map(([n, q]) => [n, nearest(q, t)]).filter((q) => q[1]).map(([n, q]) => `${n === "NOAA" ? n : "ours"} ${f(q.h)}`).join(", ") + ` ${u}`, m = marks[i]; m.textContent = p || s.length > 5 ? s : ""; m.setAttribute("x", X + (right ? -6 : 6)); m.setAttribute("text-anchor", right ? "end" : "start"); m.setAttribute("y", T + i * step + head + 11); m.setAttribute("visibility", "visible"); }); };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read); svg.addEventListener("pointerleave", off);
}

const legend = (el, items) => { let X = 0; for (const [n, ink, a] of items) { el("path", { d: `M${X} 10h16`, stroke: ink, "stroke-width": 2.5, "stroke-linecap": "round", ...a }); const t = el("text", { x: X + 22, y: 14, class: "strong" }, n); X += 22 + (t.getComputedTextLength() || n.length * 7.5) + 18; } };

/** One past storm: what came, and what each forecast said beforehand. */
export function versusChart(host, s, peak) {
  const T = host.clientWidth < 600 ? 280 : 320, t0 = s.made, line = (v, from = 0) => v.map((q, i) => ({ t: t0 + (i + from) * H, q })).filter((p) => p.q != null), real = [...line(s.before, -s.before.length), ...line(s.real)], noaa = line(s.noaa), mine = line(s.ours), a = t0 - s.before.length * H, b = t0 + (s.real.length - 1) * H, top = Math.max(...[...real, ...noaa, ...mine].map((p) => p.q)) * 1.12;
  const sets = [["Measured", real, BLUE, s.real], ["NOAA", noaa, BLUE, s.noaa], ["Our model", mine, OURS, s.ours]], tops = sets.map(([n, , ink, v]) => { const c = crest(v, t0, peak); return { n, ink, k: c && { q: c[0], t: t0 + c[1] * H } }; }), { W, svg, el, show, at, hide } = board(host, T, `Flow at Stanford. ${tops.map(({ n, k }) => (k ? `${n} peak ${cfs(k.q)} cfs` : `${n} not on record`)).join(". ")}`);
  const m = { l: 44, t: 40, b: 24 }, x = (t) => m.l + ((t - a) / (b - a)) * (W - m.l), y = (q) => T - m.b - (q / top) * (T - m.t - m.b), tick = nice(top / 2.5);
  el("rect", { x: x(t0), y: m.t, width: W - x(t0), height: T - m.t - m.b, fill: "#f4f6f1" });
  for (let q = 0; q < top; q += tick) { el("path", { d: `M${m.l} ${y(q)}H${W}`, stroke: q ? GRID : "#c9d1c5" }); el("text", { x: 0, y: y(q) + 4 }, cfs(q)); }
  for (let t = Math.ceil(a / H) * H; t < b; t += H) if (ptHour(t) % 12 === 0) { el("path", { d: `M${x(t)} ${y(0)}v5`, stroke: "#55605a" }); if (x(t) + 40 < W) el("text", { x: x(t) + 3, y: T - 6 }, ptHour(t) ? "noon" : when(t, { weekday: "short" })); }
  el("path", { d: `${path(real, (p) => x(p.t), (p) => y(p.q))}V${y(0)}H${x(real[0].t)}Z`, fill: SOFT, opacity: 0.4 }); el("path", { d: path(real, (p) => x(p.t), (p) => y(p.q)), fill: "none", stroke: BLUE, "stroke-width": 2, "stroke-linejoin": "round" });
  for (const [, p, ink] of sets.slice(1)) if (p.length) el("path", { ...dash, d: path(p, (q) => x(q.t), (q) => y(q.q)), stroke: ink });
  el("path", { d: `M${x(t0)} ${m.t - 6}V${y(0)}`, stroke: INK, "stroke-width": 1.5 }); el("text", { x: x(t0) + 5, y: m.t + 6 }, W < 560 ? "Forecast" : `Forecast from here, ${when(t0, { weekday: "short", hour: "numeric" })}`);
  legend(el, [["Measured", BLUE, {}], [noaa.length ? "NOAA" : "NOAA not on record", BLUE, { "stroke-dasharray": "2 4.5" }], ["Our model", OURS, { "stroke-dasharray": "2 4.5" }]]);
  const labels = tops.filter((l) => l.k).map(({ k, ink }) => ({ k, ink, X: x(k.t), Y: y(k.q) - 8 })).sort((u, v) => u.Y - v.Y); labels.forEach((l, i) => { for (const u of labels.slice(0, i)) if (Math.abs(u.X - l.X) < 42 && l.Y - u.Y < 15) l.Y = u.Y + 15; });
  for (const l of labels) { el("circle", { cx: l.X, cy: y(l.k.q), r: 4, fill: l.ink, stroke: "#fff", "stroke-width": 1.5 }); el("text", { x: Math.min(l.X, W - 18), y: l.Y, class: "strong", "text-anchor": "middle" }, cfs(l.k.q)); }
  const bar = el("path", { d: "", stroke: INK }), read = (e) => { const t = Math.round((a + ((at(e)[0] - m.l) / (W - m.l)) * (b - a)) / H) * H; if (t < a || t > b) return; bar.setAttribute("d", `M${x(t)} ${m.t}V${y(0)}`); show(x(t), [stamp(t), ...sets.map(([n, p]) => [n, nearest(p, t, 0.6 * H)]).filter((q) => q[1]).map(([n, q]) => `${n}: ${cfs(q.q)} cfs`)]); };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read); svg.addEventListener("pointerleave", () => { hide(); bar.setAttribute("d", ""); });
}

/** Four floods side by side on one scale: measured flow, and our model run on the measured rain. */
export function floodsChart(host, rows) {
  const slim = host.clientWidth < 640, cols = slim ? 1 : 2, gap = 36, each = slim ? 170 : 200, T = Math.ceil(rows.length / cols) * each + 24, { W, svg, el, show, at, hide } = board(host, T, rows.map((r) => `${when(r.start + 16 * H, { month: "long", year: "numeric" })}: measured ${cfs(Math.max(...r.was))} cfs, model ${cfs(Math.max(...r.model))} cfs`).join(". ")), w = (W - gap * (cols - 1)) / cols, top = 8000, l = 40, x = (i, k, n) => k * (w + gap) + l + (i / (n - 1)) * (w - l), y = (q, j) => 24 + j * each + each - 26 - (q / top) * (each - 62);
  legend(el, [["Measured", BLUE, {}], ["Our model", OURS, {}]]);
  const bar = el("path", { d: "", stroke: INK });
  rows.forEach((r, z) => {
    const k = z % cols, j = Math.floor(z / cols), n = r.was.length, x0 = k * (w + gap), step = r.step_min * 60e3;
    el("text", { x: x0, y: 24 + j * each + 18, class: "strong" }, `${when(r.start + 16 * H, { month: "short", year: "numeric" })}: ${cfs(Math.max(...r.was))} cfs measured, ${cfs(Math.max(...r.model))} from our model`);
    for (const q of [0, 2000, 4000, 6000]) { el("path", { d: `M${x0 + l} ${y(q, j)}H${x0 + w}`, stroke: q ? GRID : "#c9d1c5" }); el("text", { x: x0, y: y(q, j) + 4 }, cfs(q)); }
    for (let t = Math.ceil(r.start / H) * H; t < r.start + (n - 1) * step; t += H) { const X = x((t - r.start) / step, k, n); if (ptHour(t) % 6 === 0 && X + 36 < x0 + w) { el("path", { d: `M${X} ${y(0, j)}v5`, stroke: "#55605a" }); el("text", { x: X + 3, y: y(0, j) + 16 }, when(t, { hour: "numeric" })); } }
    for (const [v, ink] of [[r.was, BLUE], [r.model, OURS]]) el("path", { d: path(v.map((q, i) => ({ q, i })).filter((p) => p.q != null), (p) => x(p.i, k, n), (p) => y(p.q, j)), fill: "none", stroke: ink, "stroke-width": 2.25, "stroke-linejoin": "round" });
  });
  const read = (e) => { const [X, Y] = at(e), k = Math.min(Math.floor(X / (w + gap / 2)), cols - 1), j = Math.floor((Y - 24) / each), r = rows[j * cols + k]; if (!r || j < 0) return; const n = r.was.length, i = Math.round(((X - k * (w + gap) - l) / (w - l)) * (n - 1)); if (i < 0 || i >= n) return; bar.setAttribute("d", `M${x(i, k, n)} ${y(7400, j)}V${y(0, j)}`); show(x(i, k, n), [stamp(r.start + i * r.step_min * 60e3), `Measured: ${cfs(r.was[i])} cfs`, `Our model: ${cfs(r.model[i])} cfs`]); host.querySelector(".tip").style.top = `${24 + j * each}px`; };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read); svg.addEventListener("pointerleave", () => { hide(); bar.setAttribute("d", ""); });
}

/** Average miss by hours ahead, both forecasts. */
export function missChart(host, d) {
  const T = 250, n = d.noaa.length, top = Math.max(...d.noaa, ...d.ours) * 1.15, { W, svg, el, show, at, hide } = board(host, T, `Average miss by hours ahead, from 1 to ${n}. NOAA goes from ${d.noaa[0]} to ${d.noaa.at(-1)} cfs, our model from ${d.ours[0]} to ${d.ours.at(-1)} cfs.`), m = { l: 34, t: 30, b: 38 }, x = (h) => m.l + ((h - 1) / (n - 1)) * (W - m.l - 8), y = (q) => T - m.b - (q / top) * (T - m.t - m.b);
  for (let q = 0; q < top; q += 100) { el("path", { d: `M${m.l} ${y(q)}H${W}`, stroke: q ? GRID : "#c9d1c5" }); el("text", { x: 0, y: y(q) + 4 }, q); }
  for (const h of [1, 6, 12, 18, 24, 30, 36, 42]) if (h <= n) { el("path", { d: `M${x(h)} ${y(0)}v5`, stroke: "#55605a" }); el("text", { x: x(h), y: T - 19, "text-anchor": h === 1 ? "start" : h === n ? "end" : "middle" }, h); } el("text", { x: m.l, y: T - 3 }, "Hours ahead");
  for (const [v, ink] of [[d.noaa, BLUE], [d.ours, OURS]]) el("path", { d: path(v.map((q, i) => ({ q, h: i + 1 })), (p) => x(p.h), (p) => y(p.q)), fill: "none", stroke: ink, "stroke-width": 2.25, "stroke-linejoin": "round" });
  legend(el, [["NOAA", BLUE, {}], ["Our model", OURS, {}]]);
  const bar = el("path", { d: "", stroke: INK }), read = (e) => { const h = Math.min(Math.max(Math.round(1 + ((at(e)[0] - m.l) / (W - m.l - 8)) * (n - 1)), 1), n); bar.setAttribute("d", `M${x(h)} ${m.t}V${y(0)}`); show(x(h), [`${h} hour${h > 1 ? "s" : ""} ahead`, `NOAA: off by ${d.noaa[h - 1]} cfs`, `Our model: off by ${d.ours[h - 1]} cfs`]); };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read); svg.addEventListener("pointerleave", () => { hide(); bar.setAttribute("d", ""); });
}

/** What each forecast expected a day before each storm, and what came. */
export function recordChart(host, rows) {
  const L = 84, R = 26, T = 30, { W, svg, el, show, at, hide } = board(host, T + rows.length * R + 22, `Forecast and actual peak flow for ${rows.length} storms`), top = 6500, x = (q) => L + (q / top) * (W - L - 40);
  for (let q = 0; q <= 6000; q += W < 500 ? 2000 : 1000) { el("path", { d: `M${x(q)} ${T - 6}V${T + rows.length * R}`, stroke: q ? GRID : "#c9d1c5" }); el("text", { x: x(q), y: T + rows.length * R + 16, "text-anchor": "middle" }, cfs(q)); }
  el("circle", { cx: L + 5, cy: 9, r: 4.5, fill: "#fff", stroke: BLUE, "stroke-width": 2 }); el("text", { x: L + 14, y: 13 }, "NOAA"); el("circle", { cx: L + 62, cy: 9, r: 4.5, fill: "#fff", stroke: OURS, "stroke-width": 2 }); el("text", { x: L + 71, y: 13 }, "Our model"); el("circle", { cx: L + 143, cy: 9, r: 5, fill: BLUE }); el("text", { x: L + 152, y: 13 }, "Measured");
  rows.forEach((r, i) => { const Y = T + i * R + R / 2; el("text", { x: 0, y: Y + 4 }, new Date(r.day.replace(" ", "T") + ":00-08:00").toLocaleDateString("en-US", { ...PT, month: "short", day: "numeric", year: "numeric" }));
    const all = [r.said24, r.ours24, r.was].filter((v) => v != null); el("path", { d: `M${x(Math.min(...all))} ${Y}H${x(Math.max(...all))}`, stroke: "#dfe6da", "stroke-width": 4 });
    el("circle", { cx: x(r.was), cy: Y, r: 5, fill: BLUE }); for (const [v, ink] of [[r.said24, BLUE], [r.ours24, OURS]]) if (v != null) el("circle", { cx: x(v), cy: Y, r: 4.5, fill: "#fff", stroke: ink, "stroke-width": 2 }); el("text", { x: x(Math.max(...all)) + 9, y: Y + 4, class: "strong" }, cfs(r.was)); });
  const read = (e) => { const i = Math.floor((at(e)[1] - T) / R), r = rows[i]; if (!r) return hide(); show(at(e)[0], [r.day.slice(0, 10), `NOAA: ${r.said24 == null ? "not on record" : cfs(r.said24) + " cfs"}`, `Our model: ${r.ours24 == null ? "not run" : cfs(r.ours24) + " cfs"}`, `Measured ${cfs(r.was)} cfs`]); };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read); svg.addEventListener("pointerleave", hide);
}

/** Highest flow each winter since 1931. */
export function peaksChart(host, rows, limit) {
  const T = 230, { W, svg, el, show, at, hide } = board(host, T, `Highest creek flow each winter, ${rows[0][0]} to ${rows.at(-1)[0]}`), m = { l: 42, b: 24, t: 14 }, y0 = rows[0][0], n = rows.at(-1)[0] - y0 + 1, top = 7600, w = (W - m.l) / n, x = (y) => m.l + (y - y0) * w, y = (q) => T - m.b - (q / top) * (T - m.t - m.b);
  for (let q = 0; q <= 6000; q += 2000) { el("path", { d: `M${m.l} ${y(q)}H${W}`, stroke: q ? GRID : "#c9d1c5" }); el("text", { x: 0, y: y(q) + 4 }, cfs(q)); }
  for (let k = 1940; k < y0 + n; k += W < 500 ? 20 : 10) el("text", { x: x(k) + w / 2, y: T - 6, "text-anchor": "middle" }, k);
  rows.forEach(([k, q]) => el("rect", { x: x(k) + w * 0.12, y: y(q), width: w * 0.76, height: y(0) - y(q), fill: k === rows.at(-1)[0] ? "#ffc800" : q >= 5000 ? BLUE : "#4a93e6", stroke: k === rows.at(-1)[0] ? INK : null, "stroke-width": 1 }));
  el("path", { d: `M${m.l} ${y(limit)}H${W}`, stroke: INK, "stroke-width": 1.5 }); el("text", { x: m.l + 4, y: y(limit) + 15, class: "strong" }, `Downtown North overflows, about ${cfs(limit)} cfs`);
  const read = (e) => { const k = Math.floor((at(e)[0] - m.l) / w) + y0, r = rows.find((q) => q[0] === k); if (!r) return hide(); show(x(k) + w / 2, [`${cfs(r[1])} cfs`, new Date(r[2] + "T12:00:00-08:00").toLocaleDateString("en-US", { ...PT, month: "short", day: "numeric", year: "numeric" })]); };
  svg.addEventListener("pointermove", read); svg.addEventListener("pointerdown", read); svg.addEventListener("pointerleave", hide);
}
