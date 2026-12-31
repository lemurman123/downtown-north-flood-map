// The neighborhood map: pan, zoom, tap a building, and water at any creek flow.
import { depth } from "./risk.js";
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const FT = 0.025; // depth of one gray level in the depth pictures

async function depths(q) {
  const img = new Image(); img.src = `data/depth_${q}.png`; await img.decode();
  const c = new OffscreenCanvas(img.width, img.height), g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const a = g.getImageData(0, 0, img.width, img.height).data, out = new Uint8Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) out[i] = a[4 * i];
  return { out, w: img.width, h: img.height };
}
const path = (rings, close = true) => { const p = new Path2D(); for (const r of rings) { for (let i = 0; i < r.length; i += 2) i ? p.lineTo(r[i], r[i + 1]) : p.moveTo(r[0], r[1]); if (close) p.closePath(); } return p; };

/** still: no panning or zooming, so the page scrolls past it. outline: rings drawn as a dashed line. */
export async function makeMap(canvas, D, M, { onPick, edge = () => 0, still = false, outline = null }) {
  const C = Object.fromEntries(["ink", "land", "street", "roof", "w1", "w2", "w3", "creek", "sign", "enamel", "quiet"].map((k) => [k, css("--" + k)]));
  const layers = await Promise.all(D.flows.map(depths)), { w, h } = layers[0], ramp = [C.w1, C.w2, C.w3].map(rgb);
  const wet = new OffscreenCanvas(w, h), wg = wet.getContext("2d"), pix = wg.createImageData(w, h);
  const covered = path([M.covered]), hood = path([M.hood]), streets = path(M.streets, false), creek = path(M.creek, false), others = path(M.others), homes = M.homes.map((r) => path(r));
  const bounds = (v0, pad = 0) => v0.reduce((b, v, i) => (i % 2 ? [b[0], Math.min(b[1], v - pad), b[2], Math.max(b[3], v + pad)] : [Math.min(b[0], v - pad), b[1], Math.max(b[2], v + pad), b[3]]), [1e9, 1e9, -1e9, -1e9]);
  const g = canvas.getContext("2d"), all = bounds(M.covered), wetSide = bounds(D.rows.filter((r) => r.first.mid != null).flatMap((r) => M.homes[r.home][0]), 250); // small screens show just the part that floods
  let view = { k: 0.2, x: 0, y: 0 }, flow = 0, chosen = null, raf = 0, dpr = 1, touched = false, over = null, paint = null; const line = outline && path(outline);

  function water() {
    const xs = [D.dry.mid, ...D.flows]; let i = xs.findIndex((x) => flow <= x); if (i < 0) i = xs.length;
    const a = i >= 2 ? layers[Math.min(i, xs.length - 1) - 2].out : null, b = i >= 1 ? layers[Math.min(i, xs.length - 1) - 1].out : null, f = i >= xs.length ? 1 : i ? (flow - xs[i - 1]) / (xs[i] - xs[i - 1]) : 0;
    for (let p = 0; p < w * h; p++) {
      const d = b ? ((a ? a[p] * (1 - f) : 0) + b[p] * f) * FT : 0, o = 4 * p;
      if (d <= 0.15) { pix.data[o + 3] = 0; continue; }
      const c = ramp[d < 0.5 ? 0 : d < 1 ? 1 : 2]; pix.data[o] = c[0]; pix.data[o + 1] = c[1]; pix.data[o + 2] = c[2]; pix.data[o + 3] = 255;
    }
    wg.putImageData(pix, 0, 0);
  }
  function label(text, x, y, angle, size, color = C.ink, weight = 600) {
    g.save(); g.translate(x * view.k + view.x, y * view.k + view.y); g.rotate((angle * Math.PI) / 180);
    g.font = `${weight} ${size}px ${css("--text")}`; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round"; g.lineWidth = 3.5; g.strokeStyle = C.street; g.strokeText(text, 0, 0); g.fillStyle = color; g.fillText(text, 0, 0); g.restore();
  }
  function draw() {
    raf = 0; const W = canvas.width / dpr, H = canvas.height / dpr, k = view.k;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = "#eef1ec"; g.fillRect(0, 0, W, H);
    g.setTransform(dpr * k, 0, 0, dpr * k, dpr * view.x, dpr * view.y); g.lineCap = g.lineJoin = "round";
    g.fillStyle = C.land; g.fill(covered);
    g.strokeStyle = C.street; g.lineWidth = 34; g.stroke(streets);
    g.fillStyle = "#dde2da"; g.fill(others);
    g.imageSmoothingEnabled = k > 0.35; if (!paint) g.drawImage(wet, 0, 0, w * M.cell, h * M.cell);
    g.strokeStyle = C.creek; g.lineWidth = 42; g.stroke(creek);
    homes.forEach((p, i) => {
      const r = D.byHome[i]?.[0], d = r ? depth(D, r, flow) : 0; g.fillStyle = paint ? paint(r) : d >= D.wet ? "#fff" : C.roof; g.fill(p);
      if (d >= D.wet && !paint) { g.strokeStyle = C.w3; g.lineWidth = Math.max(1.2 / k, 3); g.stroke(p); }
      if (i === over && i !== chosen) { g.strokeStyle = C.ink; g.lineWidth = 2 / k; g.stroke(p); }
    });
    if (chosen != null) { g.fillStyle = C.sign; g.fill(homes[chosen]); g.strokeStyle = C.ink; g.lineWidth = 2.5 / k; g.stroke(homes[chosen]); }
    if (line) { g.strokeStyle = "#c2255c"; g.lineWidth = 2 / k; g.setLineDash([7 / k, 5 / k]); g.stroke(line); g.setLineDash([]); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const used = []; // skip a street name that would sit on top of another
    for (const [t, x, y, a] of M.labels) {
      const X = x * k + view.x, Y = y * k + view.y, s = k > 0.3 ? 13 : 11.5, n = (t.length * s * 0.55) / 2, c = Math.abs(Math.cos((a * Math.PI) / 180)) * n + 6, v = Math.abs(Math.sin((a * Math.PI) / 180)) * n + 6;
      if (used.some(([X2, Y2, c2, v2]) => Math.abs(X - X2) < (c + c2) * 0.8 && Math.abs(Y - Y2) < (v + v2) * 0.8)) continue;
      used.push([X, Y, c, v]); label(t, x, y, a, s);
    }
    if (flow > D.dry.high || paint) { const [x, y] = M.weak, X = x * k + view.x, Y = y * k + view.y; g.fillStyle = C.ink; g.beginPath(); g.arc(X, Y, 5, 0, 7); g.fill(); label("Creek overflows here", (still ? Math.max(X - 78, 74) - view.x : X - 78 - view.x) / k, y - 20 / k, 0, 12.5); }
  }
  const redraw = () => { raf ||= requestAnimationFrame(draw); };
  function fit() {
    const W = canvas.width / dpr - edge(), H = canvas.height / dpr, box = still && W < 600 ? wetSide : all, top = still ? 0 : Math.min(90, H * 0.16), k = Math.min(W / (box[2] - box[0]), (H - top - 20) / (box[3] - box[1])) * 0.98;
    view = { k, x: (W - (box[0] + box[2]) * k) / 2 + 4, y: top + (H - top - (box[1] + box[3]) * k) / 2 };
  }
  function resize() { const r = canvas.getBoundingClientRect(); if (!r.width) return; dpr = Math.min(devicePixelRatio || 1, 2); canvas.width = r.width * dpr; canvas.height = r.height * dpr; if (!touched) fit(); redraw(); }
  function zoom(f, cx, cy) { const k = Math.min(Math.max(view.k * f, 0.08), 2.5); f = k / view.k; view = { k, x: cx - (cx - view.x) * f, y: cy - (cy - view.y) * f }; touched = true; redraw(); }
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function hit([x, y]) {
    const X = (x - view.x) / view.k, Y = (y - view.y) / view.k; g.setTransform(1, 0, 0, 1, 0, 0);
    return homes.findIndex((p, i) => D.byHome[i] && g.isPointInPath(p, X, Y));
  }

  function near([x, y]) { // a finger that just misses a roof still gets that building
    for (const r of [0, 5, 10, 15]) for (let a = 0; a < (r ? 12 : 1); a++) { const i = hit([x + r * Math.cos((a * Math.PI) / 6), y + r * Math.sin((a * Math.PI) / 6)]); if (i >= 0) return i; }
    return -1;
  }
  if (still) {
    canvas.addEventListener("pointermove", (e) => { const i = hit(at(e)), n = i < 0 ? null : i; if (n !== over) { over = n; canvas.style.cursor = n == null ? "" : "pointer"; redraw(); } });
    canvas.addEventListener("click", (e) => { const i = near(at(e)); chosen = i < 0 ? null : i; onPick(i < 0 ? null : D.byHome[i]); redraw(); });
  } else pan();
  function pan() {
  const down = new Map(); let moved = 0;
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); down.set(e.pointerId, at(e)); if (down.size === 1) moved = 0; });
  canvas.addEventListener("pointermove", (e) => {
    const p = at(e), was = down.get(e.pointerId);
    if (!was) { const i = hit(p), n = i < 0 ? null : i; if (n !== over) { over = n; canvas.style.cursor = n == null ? "" : "pointer"; redraw(); } return; }
    if (down.size === 2) { const o = [...down].find(([id]) => id !== e.pointerId)[1], d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]); zoom(d(p, o) / Math.max(d(was, o), 1), (p[0] + o[0]) / 2, (p[1] + o[1]) / 2); moved = 99; }
    else { moved += Math.hypot(p[0] - was[0], p[1] - was[1]); if (moved > 5) { view.x += p[0] - was[0]; view.y += p[1] - was[1]; touched = true; redraw(); } }
    down.set(e.pointerId, p);
  });
  const up = (e) => { if (down.delete(e.pointerId) && e.type === "pointerup" && moved <= 5) { const i = near(at(e)); if (i >= 0) onPick(D.byHome[i]); } };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), ...at(e)); }, { passive: false });
  }
  new ResizeObserver(resize).observe(canvas); resize();

  return {
    setFlow(q) { flow = q; water(); redraw(); },
    setPaint(f) { paint = f; redraw(); },
    choose(i) {
      chosen = i; if (i == null) return redraw();
      const m = M.homes[i][0], W = canvas.width / dpr - edge(), H = canvas.height / dpr, a = { ...view }, k = Math.max(view.k, 0.3), b = { k, x: W / 2 - m[0] * k, y: H * 0.54 - m[1] * k }, t0 = performance.now(); touched = true;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) { view = b; return redraw(); }
      (function move(t) { const f = Math.min((t - t0) / 700, 1), e = 1 - (1 - f) ** 3; if (down.size) return; view = { k: a.k + (b.k - a.k) * e, x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e }; draw(); if (f < 1) requestAnimationFrame(move); })(t0);
    },
    zoom: (f) => zoom(f, (canvas.width / dpr - edge()) / 2, canvas.height / dpr / 2),
  };
}
