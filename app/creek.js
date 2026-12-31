// Live creek readings, straight from USGS, NOAA and the National Weather Service. Nothing about the visitor is sent.
const USGS = "https://api.waterdata.usgs.gov/ogcapi/v0/collections/continuous/items?f=json&monitoring_location_id=USGS-11164500&parameter_code=00060&time=P2D&properties=time,value&skipGeometry=true&limit=1000";
const NOAA = "https://api.water.noaa.gov/nwps/v1/gauges/", NWS = "https://api.weather.gov/alerts/active?point=37.4500,-122.1610";
const get = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(20000), referrerPolicy: "no-referrer" }); if (!r.ok) throw new Error(r.status); return r.json(); };
const safe = (p) => p.then((v) => v, () => null);

export async function readCreek(now = Date.now()) {
  const [seen, ahead, wav, alerts] = await Promise.all([
    safe(get(USGS).then((d) => d.features.map((f) => ({ t: Date.parse(f.properties.time), q: +f.properties.value })).filter((p) => p.q >= 0 && p.t).sort((a, b) => a.t - b.t))),
    safe(get(NOAA + "SFCC1/stageflow/forecast").then((d) => d.data.map((p) => ({ t: Date.parse(p.validTime), q: Math.round(p.secondary * 1000), made: Date.parse(d.issuedTime) })).filter((p) => p.q >= 0))),
    safe(get(NOAA + "WAVC1").then((d) => d.status.observed)),
    safe(get(NWS).then((d) => d.features.map((f) => f.properties).filter((p) => /flood/i.test(p.event)))),
  ]);
  const last = seen?.at(-1), next = (ahead || []).filter((p) => p.t > now - 3600e3), peak = next.length ? next.reduce((a, b) => (b.q > a.q ? b : a)) : null;
  const stale = !last || now - last.t > 2 * 3600e3, old = !peak || now - peak.made > 36 * 3600e3;
  return {
    seen: seen || [], ahead: next, now: stale ? null : last, peak: old ? null : peak, until: next.at(-1)?.t,
    waverley: wav && wav.primary > 0 && now - Date.parse(wav.validTime) < 3 * 3600e3 ? { v: wav.primary, t: Date.parse(wav.validTime) } : null, alerts,
  };
}

export const PT = { timeZone: "America/Los_Angeles" };
export const clock = (t) => new Date(t).toLocaleTimeString("en-US", { ...PT, hour: "numeric", minute: "2-digit" });
export const day = (t) => `${new Date(t).toLocaleDateString("en-US", { ...PT, weekday: "long" })} at ${new Date(t).toLocaleTimeString("en-US", { ...PT, hour: "numeric" })}`;
export const cfs = (q) => Math.round(q).toLocaleString("en-US");

const NS = "http://www.w3.org/2000/svg";
/** Measured and forecast flow against the level where the creek overflows. */
export function chart(host, C, limit) {
  host.replaceChildren(); const all = [...C.seen, ...C.ahead]; if (all.length < 2) return;
  const W = Math.max(host.clientWidth, 260), H = 170, m = { t: 14, b: 22 }, t0 = all[0].t, t1 = all.at(-1).t, top = Math.max(limit * 1.08, ...all.map((p) => p.q * 1.08));
  const x = (t) => ((t - t0) / (t1 - t0)) * W, y = (q) => H - m.b - (q / top) * (H - m.t - m.b), line = (a) => a.map((p, i) => (i ? "L" : "M") + x(p.t).toFixed(1) + " " + y(p.q).toFixed(1)).join("");
  const el = (n, a, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t) e.textContent = t; svg.append(e); return e; };
  const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("role", "img");
  const most = C.seen.length ? C.seen.reduce((a, b) => (b.q > a.q ? b : a)) : null;
  svg.setAttribute("aria-label", `Creek flow. ${most ? `Highest in the last two days: ${cfs(most.q)} cfs.` : ""} ${C.peak ? `Forecast peak: ${cfs(C.peak.q)} cfs.` : ""} The creek overflows near ${cfs(limit)} cfs.`);
  el("path", { d: `M0 ${y(0)}H${W}`, stroke: "#c9d1c5" });
  el("path", { d: `M0 ${y(limit)}H${W}`, stroke: "#1a1a1a", "stroke-width": 1.5 }); el("text", { x: 0, y: y(limit) + 16, class: "strong" }, `Overflows near ${cfs(limit)} cfs`);
  for (let t = Math.ceil((t0 - 8 * 3600e3) / 864e5) * 864e5 + 8 * 3600e3; t < t1; t += 864e5) if (t > t0 && x(t) < W - 26) { el("path", { d: `M${x(t)} ${y(0)}v4`, stroke: "#55605a" }); el("text", { x: x(t) + 3, y: H - 5 }, new Date(t + 36e5).toLocaleDateString("en-US", { ...PT, weekday: "short" })); }
  if (C.seen.length > 1) el("path", { d: line(C.seen), fill: "none", stroke: "#12509e", "stroke-width": 2, "stroke-linejoin": "round" });
  if (C.ahead.length > 1) el("path", { d: line([...C.seen.slice(-1), ...C.ahead]), fill: "none", stroke: "#12509e", "stroke-width": 2, "stroke-dasharray": "2 5", "stroke-linecap": "round" });
  if (most && most.q > 1000) el("text", { x: Math.min(Math.max(x(most.t), 20), W - 60), y: y(most.q) - 7, class: "strong", "text-anchor": "middle" }, cfs(most.q));
  if (C.ahead.length > 6) el("text", { x: x(C.ahead[Math.floor(C.ahead.length / 2)].t), y: y(Math.max(...C.ahead.map((p) => p.q))) - 12, "text-anchor": "middle" }, "NOAA forecast");
  const bar = el("path", { d: "", stroke: "#1a1a1a" }), dot = el("circle", { r: 4, fill: "#12509e", stroke: "#fff", "stroke-width": 2, visibility: "hidden" }), tip = document.createElement("div"); tip.className = "tip"; tip.hidden = true; host.append(svg, tip);
  svg.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect(), t = t0 + ((e.clientX - r.left) / r.width) * (t1 - t0), p = all.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    bar.setAttribute("d", `M${x(p.t)} ${m.t}V${y(0)}`); dot.setAttribute("cx", x(p.t)); dot.setAttribute("cy", y(p.q)); dot.setAttribute("visibility", "visible"); tip.hidden = false; tip.textContent = `${cfs(p.q)} cfs, ${new Date(p.t).toLocaleString("en-US", { ...PT, weekday: "short", hour: "numeric", minute: "2-digit" })}`; tip.style.left = Math.min(Math.max(x(p.t), 75), W - 75) + "px";
  });
  svg.addEventListener("pointerleave", () => { tip.hidden = true; bar.setAttribute("d", ""); dot.setAttribute("visibility", "hidden"); });
}
