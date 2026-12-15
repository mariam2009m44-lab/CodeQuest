// Two small charts for the admin console, drawn as plain SVG: no libraries, no paid service, and
// nothing leaves the page.
const NS = "http://www.w3.org/2000/svg";
function svgEl(name, attrs) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, String(v));
  return n;
}

// A sparkline of daily counts: the shape of the last two weeks in one glance.
export function sparkline(values, opts) {
  const o = opts || {};
  const width = o.width || 260, height = o.height || 56, pad = 4;
  const vals = (Array.isArray(values) ? values : []).map(v => Math.max(0, Number(v) || 0));
  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-label": o.label || "اتجاه الأيام الأخيرة", preserveAspectRatio: "none" });
  if (!vals.length) return svg;
  const max = Math.max(1, ...vals);
  const stepX = vals.length > 1 ? (width - pad * 2) / (vals.length - 1) : 0;
  const y = v => height - pad - (v / max) * (height - pad * 2);
  const pts = vals.map((v, i) => [pad + i * stepX, y(v)]);
  const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  svg.append(svgEl("path", { d: line + ` L ${pad + (vals.length - 1) * stepX} ${height - pad} L ${pad} ${height - pad} Z`, fill: o.fill || "rgba(90,63,208,.12)", stroke: "none" }));
  svg.append(svgEl("path", { d: line, fill: "none", stroke: o.stroke || "#5a3fd0", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  const last = pts[pts.length - 1];
  svg.append(svgEl("circle", { cx: last[0].toFixed(1), cy: last[1].toFixed(1), r: 3, fill: o.stroke || "#5a3fd0" }));
  return svg;
}

// This week against the week before it: the one comparison that says whether things are moving.
export function weekCompare(days, nowMs) {
  const list = Array.isArray(days) ? days.slice() : [];
  if (!list.length) return null;
  const total = (slice) => slice.reduce((n, d) => n + (Number(d && d.active) || 0), 0);
  const thisWeek = total(list.slice(-7));
  const lastWeek = total(list.slice(-14, -7));
  const delta = lastWeek > 0 ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : (thisWeek > 0 ? 100 : 0);
  return { days: list.map(d => Number(d && d.active) || 0), thisWeek, lastWeek, delta, hasLast: list.length > 7 };
}
