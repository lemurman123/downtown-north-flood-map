// The staff gauge: drag the water up and down to choose how high the creek peaks.
const NS = "http://www.w3.org/2000/svg", TOP = 10000, MAX = 9500;
const el = (n, a = {}, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; return e; };

export function makeGauge(host, onChange) {
  const svg = el("svg", { tabindex: 0, role: "slider", "aria-label": "How high the creek peaks, in cubic feet per second at Stanford", "aria-orientation": "vertical", "aria-valuemin": 0, "aria-valuemax": MAX }); host.append(svg);
  let marks = [], value = 0, W = 0, H = 0;
  const pad = 26, Y = (q) => H - pad - (q / TOP) * (H - 2 * pad);

  function draw() {
    W = host.clientWidth; H = host.clientHeight; svg.replaceChildren(); svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const pw = 50, px = W - pw - 8, unit = Y(0) - Y(100);
    svg.append(el("rect", { x: px, y: 8, width: pw, height: H - 16, rx: 3, fill: "#fff", stroke: "#1a1a1a", "stroke-width": 1.5 }));
    for (let q = 0; q < TOP; q += 200) svg.append(el("rect", { x: px + 1, y: Y(q + 100), width: q % 1000 === 0 ? 20 : 11, height: Math.max(unit, 1.5), fill: "#1a1a1a" }));
    for (let k = 1; k < 10; k++) svg.append(el("text", { x: px + pw - 6, y: Y(k * 1000) + 6, class: "numeral", "text-anchor": "end" }, k));
    svg.append(el("rect", { x: px, y: Y(value), width: pw, height: H - 8 - Y(value), fill: "#2c6fb5", opacity: 0.55 }));
    // labels to the left, nudged apart where they would touch
    const L = marks.filter((m) => m.at != null).map((m) => ({ ...m, y: Y(Math.min(m.at, TOP)) })).sort((a, b) => a.y - b.y), gap = 17;
    for (let r = 0; r < 60; r++) for (let i = 1; i < L.length; i++) { const o = gap - (L[i].y - L[i - 1].y); if (o > 0) { L[i - 1].y -= o / 2; L[i].y += o / 2; } }
    for (const m of L) {
      const w = m.text.length * 6.7 + 10, x = px - 12;
      svg.append(el("path", { d: `M${px} ${Y(Math.min(m.at, TOP))} L${x} ${m.y}`, stroke: "#1a1a1a", "stroke-width": 1.5, fill: "none" }));
      svg.append(el("rect", { x: x - w, y: m.y - 8.5, width: w, height: 17, rx: 2, fill: m.mine ? "#ffc800" : "#fff", opacity: m.mine ? 1 : 0.88, class: "grab", "data-at": m.at }), el("text", { x: x - 5, y: m.y + 4.2, "text-anchor": "end" }, m.text));
    }
    if (Math.min(...L.map((m) => m.y), Y(value)) > 62) [["Creek flow,", 22], ["1,000s of cfs", 37]].forEach(([t, y]) => svg.append(el("text", { x: px - 10, y, "text-anchor": "end" }, t)));
    const y = Y(value); svg.append(el("path", { d: `M${px - 6} ${y} h${pw + 12}`, stroke: "#12509e", "stroke-width": 4, "stroke-linecap": "round" }), el("circle", { cx: px + pw / 2, cy: y, r: 11, fill: "#12509e", stroke: "#fff", "stroke-width": 2 }), el("path", { d: `M${px + pw / 2 - 4} ${y - 2} l4 -4 l4 4 M${px + pw / 2 - 4} ${y + 2} l4 4 l4 -4`, stroke: "#fff", "stroke-width": 1.8, fill: "none" }));
    svg.append(el("rect", { x: px - 10, y: 0, width: pw + 18, height: H, fill: "transparent", class: "grab" })); // only the gauge and its labels take touches; the rest is map
    svg.setAttribute("aria-valuenow", Math.round(value)); svg.setAttribute("aria-valuetext", `${Math.round(value).toLocaleString("en-US")} cubic feet per second`);
  }
  const set = (q, by, exact) => { q = Math.min(Math.max(q, 0), MAX); if (by && !exact) q = Math.round(q / 50) * 50; if (q === value) return; value = q; draw(); if (by) onChange(q); };
  const from = (e) => { const r = svg.getBoundingClientRect(); return ((H - pad - (e.clientY - r.top)) / (H - 2 * pad)) * TOP; };
  let on = false;
  svg.addEventListener("pointerdown", (e) => { const at = e.target.dataset?.at; if (at) return set(+at, true, true); on = true; svg.setPointerCapture(e.pointerId); set(from(e), true); });
  svg.addEventListener("pointermove", (e) => on && set(from(e), true));
  for (const n of ["pointerup", "pointercancel"]) svg.addEventListener(n, () => (on = false));
  svg.addEventListener("keydown", (e) => {
    const d = { ArrowUp: 100, ArrowRight: 100, ArrowDown: -100, ArrowLeft: -100, PageUp: 1000, PageDown: -1000 }[e.key], to = e.key === "Home" ? 0 : e.key === "End" ? MAX : d ? value + d : null;
    if (to != null) { e.preventDefault(); set(to, true); }
  });
  new ResizeObserver(draw).observe(host);
  return { set: (q) => set(q, false), marks(m) { marks = m; draw(); }, get value() { return value; } };
}
