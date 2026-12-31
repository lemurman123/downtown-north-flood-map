// Flood answers for one address. Mirrors floodmap/homes.py; tests/test_app.mjs checks that the two agree.
export const VERSIONS = ["low", "mid", "high"];

export function load(data) {
  const rows = data.rows.map(([number, street, home, depth, hours, sunken, first, fema, units]) => ({
    number, street, home, fema: !!fema, units, hours, sunken,
    depth: { low: depth[0], mid: depth[1], high: depth[2] }, first: { mid: first[0], early: first[1], late: first[2] },
    name: `${number} ${street}`,
  }));
  return { ...data, rows, byHome: rows.reduce((m, r) => ((m[r.home] ||= []).push(r), m), {}) };
}

function interp(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
  return ys[ys.length - 1];
}

/** Feet of water against the building when the creek peaks at this flow (cfs at Stanford). */
export function depth(D, row, flow, version = "mid", what = "depth") {
  const y = what === "sunken" ? row.sunken : row.depth[version];
  if (!y) return 0;
  const xs = [D.dry[version]], ys = [0];
  D.flows.forEach((q, i) => { if (q > D.dry[version]) { xs.push(q); ys.push(y[i]); } });
  return interp(flow, xs, ys);
}

/** Hours from the bank overflowing to water at the building, or null if it stays dry. */
export function arrival(D, row, flow) {
  if (depth(D, row, flow) < D.wet) return null;
  const near = D.flows.map((q, i) => [Math.abs(q - flow), i]).sort((a, b) => a[0] - b[0]).find(([, i]) => row.depth.mid[i] >= D.wet && row.hours[i] != null);
  return near ? row.hours[near[1]] : null;
}

const SHORT = { avenue: "ave", av: "ave", street: "st", road: "rd", court: "ct" }, KINDS = new Set(["ave", "st", "rd", "ct"]);

/** Finds "601 Byron Street, Palo Alto". Returns { row } or { problem }. */
export function find(D, text) {
  const m = text.toLowerCase().match(/^\s*(\d+)\s+(.+?)\s*(?:,|#|\b(?:apt|unit|ste)\b|$)/);
  if (!m) return { problem: "Start with the house number, then the street name." };
  const words = m[2].replace(/\./g, "").split(/\s+/).map((w) => SHORT[w] || w), full = words.join(" ");
  const bare = KINDS.has(words.at(-1)) ? words.slice(0, -1).join(" ") : full;
  let on = D.rows.filter((r) => r.street.toLowerCase() === full);
  if (!on.length) on = D.rows.filter((r) => r.street.toLowerCase().replace(/ \S+$/, "") === bare);
  if (!on.length) return { problem: "That street isn't in Downtown North. This app only covers the blocks between the creek, Alma, Middlefield and University." };
  const n = +m[1], row = on.find((r) => r.number === n);
  if (row) return { row };
  const near = on.reduce((a, b) => (Math.abs(b.number - n) < Math.abs(a.number - n) ? b : a));
  return { problem: `No ${n} on ${near.street}. The closest number is ${near.number}.`, near };
}

/** What the creek is expected to do, from the latest reading and NOAA's forecast (both cfs). Missing data is never treated as calm. */
/** peak: the highest forecast. high: the upper end of its likely range, which has given warning before floods that the forecasts themselves missed. */
export function outlook(now, peak, high = 0) {
  if (now == null || peak == null) return "unknown";
  const top = Math.max(now, peak);
  return top >= 6500 ? "overflow" : top >= 4500 ? "high" : high >= 4500 ? "ready" : "calm";
}
