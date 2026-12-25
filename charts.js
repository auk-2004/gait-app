// Small SVG charts (no libraries). Every function returns an SVG string sized by its viewBox.
import { smooth, FPS } from "./gait.js";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const svg = (w, h, body, label) => `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}" class="chart">${body}</svg>`;
export const SHORT = { step_amp: "Step size", stride_freq: "Cadence", stride_cv: "Stride irregularity", knee_rom: "Knee movement",
  knee_rom_asym: "Knee L/R difference", knee_mean: "Knee bend", elbow_mean: "Elbow angle", arm_swing: "Arm swing",
  arm_swing_asym: "Arm swing L/R diff.", trunk_lean_mean: "Trunk lean", trunk_lean_std: "Trunk lean variation", ankle_height_rom: "Foot lift" };
const C = { pd: "#dc6b5a", ok: "#4f86c6", healthy: "#4caf7d", ink: "#334155", muted: "#94a3b8", grid: "#e2e8f0" };

export function clipScores(a) {
  const W = 360, rowH = 22, top = 10, left = 92, right = 14, H = top + a.nClips * rowH + 50;
  const x = (v) => left + v * (W - left - right);
  let b = "";
  for (let t = 0; t <= 1.001; t += 0.25) b += `<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${top + a.nClips * rowH}" stroke="${C.grid}"/><text x="${x(t)}" y="${top + a.nClips * rowH + 14}" font-size="10" text-anchor="middle" fill="${C.muted}">${t.toFixed(2)}</text>`;
  const [lo, hi] = a.interval;
  b += `<rect x="${x(lo)}" y="${top}" width="${Math.max(1, x(hi) - x(lo))}" height="${a.nClips * rowH}" fill="#94a3b8" opacity=".22"/>`;
  a.clipScores.forEach((s, i) => {
    const y = top + i * rowH + 4;
    b += `<text x="${left - 6}" y="${y + 11}" font-size="10" text-anchor="end" fill="${C.ink}">${esc(a.clipNames[i].slice(0, 16))}</text>`;
    b += `<rect x="${x(0)}" y="${y}" width="${Math.max(1, x(s) - x(0))}" height="${rowH - 8}" rx="3" fill="${s > a.threshold ? C.pd : C.ok}"/>`;
  });
  b += `<line x1="${x(a.threshold)}" x2="${x(a.threshold)}" y1="${top - 4}" y2="${top + a.nClips * rowH}" stroke="${C.ink}" stroke-dasharray="4 3"/>`;
  b += `<line x1="${x(a.score)}" x2="${x(a.score)}" y1="${top - 4}" y2="${top + a.nClips * rowH}" stroke="#0f172a" stroke-width="2.5"/>`;
  const ly = top + a.nClips * rowH + 34, lx = 12;
  b += `<line x1="${lx}" x2="${lx + 16}" y1="${ly - 4}" y2="${ly - 4}" stroke="${C.ink}" stroke-dasharray="4 3"/><text x="${lx + 20}" y="${ly}" font-size="10" fill="${C.ink}">threshold ${a.threshold.toFixed(2)}</text>`;
  b += `<line x1="${lx + 112}" x2="${lx + 128}" y1="${ly - 4}" y2="${ly - 4}" stroke="#0f172a" stroke-width="2.5"/><text x="${lx + 132}" y="${ly}" font-size="10" fill="${C.ink}">person ${a.score.toFixed(2)}</text>`;
  b += `<rect x="${lx + 222}" y="${ly - 9}" width="14" height="9" fill="#94a3b8" opacity=".35"/><text x="${lx + 240}" y="${ly}" font-size="10" fill="${C.ink}">90% interval</text>`;
  return svg(W, H, b, "Score of each clip");
}

export function featureBars(a, labels) {
  const pf = a.perFeature.filter((p) => p.z !== null), W = 360, rowH = 34, top = 8, left = 112, right = 40;
  const H = top + pf.length * rowH + 40, lim = Math.min(8, Math.max(3, ...pf.map((p) => Math.abs(p.z)))) * 1.05;
  const x = (v) => left + ((Math.max(-lim, Math.min(lim, v)) + lim) / (2 * lim)) * (W - left - right);
  let b = `<rect x="${x(-0.5)}" y="${top}" width="${x(0.5) - x(-0.5)}" height="${pf.length * rowH}" fill="${C.healthy}" opacity=".15"/>`;
  b += `<line x1="${x(0)}" x2="${x(0)}" y1="${top}" y2="${top + pf.length * rowH}" stroke="${C.healthy}"/>`;
  pf.forEach((p, i) => {
    const y = top + i * rowH;
    b += `<text x="${left - 6}" y="${y + 14}" font-size="10" text-anchor="end" fill="${C.ink}">${esc(SHORT[p.feature] || p.feature)}</text>`;
    b += `<text x="${left - 6}" y="${y + 26}" font-size="9" text-anchor="end" fill="${C.muted}">PD: ${p.pd_pattern.includes("higher") ? "higher" : "lower"}</text>`;
    const x0 = x(0), x1 = x(p.z);
    b += `<rect x="${Math.min(x0, x1)}" y="${y + 8}" width="${Math.max(1, Math.abs(x1 - x0))}" height="16" rx="3" fill="${p.in_pd_direction ? C.pd : C.ok}"/>`;
    if (Math.abs(p.z) > lim) b += `<text x="${x1 + (p.z > 0 ? -2 : 2)}" y="${y + 20}" font-size="10" fill="#fff" text-anchor="${p.z > 0 ? "end" : "start"}">${p.z > 0 ? "&#9654;" : "&#9664;"}</text>`;
    b += `<text x="${W - 2}" y="${y + 20}" font-size="10" text-anchor="end" fill="${p.in_pd_direction ? C.pd : C.ink}">${p.z >= 0 ? "+" : ""}${p.z.toFixed(1)}</text>`;
  });
  const ay = top + pf.length * rowH;
  for (const t of [-lim, -lim / 2, 0, lim / 2, lim]) b += `<text x="${x(t)}" y="${ay + 13}" font-size="9" text-anchor="middle" fill="${C.muted}">${t.toFixed(1)}</text>`;
  b += `<text x="${W / 2}" y="${ay + 27}" font-size="9.5" text-anchor="middle" fill="${C.ink}">distance from the healthy median (IQRs) · green = middle half of healthy walkers</text>`;
  return svg(W, H, b, "Features compared with the healthy reference");
}

export function effectBars(a, labels) {
  const pf = a.perFeature, W = 360, rowH = 24, top = 8, left = 112, right = 40, H = top + pf.length * rowH + 30;
  const lim = Math.max(0.05, ...pf.map((p) => Math.abs(p.effect || 0))) * 1.1;
  const x = (v) => left + ((v + lim) / (2 * lim)) * (W - left - right);
  let b = `<line x1="${x(0)}" x2="${x(0)}" y1="${top}" y2="${top + pf.length * rowH}" stroke="${C.ink}"/>`;
  pf.forEach((p, i) => {
    const y = top + i * rowH, e = p.effect || 0, x1 = x(e);
    b += `<text x="${left - 6}" y="${y + 15}" font-size="10" text-anchor="end" fill="${C.ink}">${esc(SHORT[p.feature] || p.feature)}</text>`;
    b += `<rect x="${Math.min(x(0), x1)}" y="${y + 5}" width="${Math.max(1, Math.abs(x1 - x(0)))}" height="14" rx="3" fill="${e > 0 ? C.pd : C.ok}"/>`;
    b += `<text x="${W - 2}" y="${y + 16}" font-size="10" text-anchor="end" fill="${e > 0 ? C.pd : C.ink}">${e >= 0 ? "+" : ""}${e.toFixed(2)}</text>`;
  });
  b += `<text x="${W / 2}" y="${top + pf.length * rowH + 18}" font-size="9.5" text-anchor="middle" fill="${C.ink}">from a typical healthy walk (${a.baseline.toFixed(2)}) to this person (${a.score.toFixed(2)})</text>`;
  return svg(W, H, b, "Effect of each feature on the score");
}

function angle(a, b, c) {
  const v1 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v2 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  const d = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
  return (Math.acos(Math.max(-1, Math.min(1, d / (Math.hypot(...v1) * Math.hypot(...v2) + 1e-9)))) * 180) / Math.PI;
}
function curves(seq, filt) {
  const x = smooth(seq, filt);
  const la = x.map((f) => f[10][1]), ra = x.map((f) => f[11][1]), base = Math.min(...la, ...ra);
  return { la: la.map((v) => v - base), ra: ra.map((v) => v - base),
    kl: x.map((f) => 180 - angle(f[6], f[8], f[10])), kr: x.map((f) => 180 - angle(f[7], f[9], f[11])) };
}
function linePanel(series, y0, h, W, left, right, maxT, ylabel) {
  const all = series.flatMap((s) => s.v.slice(0, Math.round(maxT * FPS)));
  const lo = Math.min(...all), hi = Math.max(...all), rngv = hi - lo || 1;
  const X = (t) => left + (t / maxT) * (W - left - right), Y = (v) => y0 + h - ((v - lo) / rngv) * h;
  let b = `<rect x="${left}" y="${y0}" width="${W - left - right}" height="${h}" fill="none" stroke="${C.grid}"/>`;
  b += `<text x="10" y="${y0 + h / 2}" font-size="10" fill="${C.ink}" transform="rotate(-90 10 ${y0 + h / 2})" text-anchor="middle">${ylabel}</text>`;
  for (const s of series) {
    const n = Math.min(s.v.length, Math.round(maxT * FPS));
    const d = Array.from({ length: n }, (_, i) => `${i ? "L" : "M"}${X(i / FPS).toFixed(1)},${Y(s.v[i]).toFixed(1)}`).join("");
    b += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.dash ? 1.2 : 1.6}" ${s.dash ? 'stroke-dasharray="4 3"' : ""}/>`;
  }
  return b;
}
export function gaitCurves(seq, example, filt) {
  const W = 360, left = 22, right = 8, maxT = Math.min(6, seq.length / FPS), c = curves(seq, filt), e = example ? curves(example, filt) : null;
  let b = linePanel([{ v: c.la, color: "#2563eb" }, { v: c.ra, color: "#f97316" }, ...(e ? [{ v: e.la, color: C.healthy, dash: 1 }] : [])], 8, 90, W, left, right, maxT, "ankle height");
  b += linePanel([{ v: c.kl, color: "#2563eb" }, { v: c.kr, color: "#f97316" }, ...(e ? [{ v: e.kl, color: C.healthy, dash: 1 }] : [])], 112, 90, W, left, right, maxT, "knee flexion");
  for (let t = 0; t <= maxT + 1e-9; t += 1) b += `<text x="${left + (t / maxT) * (W - left - right)}" y="216" font-size="9" text-anchor="middle" fill="${C.muted}">${t}s</text>`;
  b += `<text x="${left}" y="234" font-size="10" fill="#2563eb">left</text><text x="${left + 34}" y="234" font-size="10" fill="#f97316">right</text>`;
  if (e) b += `<text x="${left + 74}" y="234" font-size="10" fill="${C.healthy}">- - healthy example (left)</text>`;
  b += `<text x="${W - right}" y="234" font-size="9" text-anchor="end" fill="${C.muted}">each ankle peak = one step</text>`;
  return svg(W, 240, b, "Gait cycle curves");
}

export function historyChart(rows) {
  const W = 360, H = 190, left = 30, right = 10, top = 10, bottom = 40, n = rows.length;
  const X = (i) => left + (n === 1 ? 0.5 : i / (n - 1)) * (W - left - right), Y = (v) => top + (1 - v) * (H - top - bottom);
  let b = "";
  for (const t of [0, 0.25, 0.5, 0.75, 1]) b += `<line x1="${left}" x2="${W - right}" y1="${Y(t)}" y2="${Y(t)}" stroke="${C.grid}"/><text x="${left - 4}" y="${Y(t) + 3}" font-size="9" text-anchor="end" fill="${C.muted}">${t}</text>`;
  if (n > 1) b += `<path d="${rows.map((r, i) => `${i ? "L" : "M"}${X(i)},${Y(r.high)}`).join("")}${rows.map((r, i) => `L${X(n - 1 - i)},${Y(rows[n - 1 - i].low)}`).join("")}Z" fill="#94a3b8" opacity=".25"/>`;
  b += `<line x1="${left}" x2="${W - right}" y1="${Y(rows[0].threshold)}" y2="${Y(rows[0].threshold)}" stroke="${C.ink}" stroke-dasharray="4 3"/>`;
  b += `<path d="${rows.map((r, i) => `${i ? "L" : "M"}${X(i)},${Y(r.speedNeutral)}`).join("")}" fill="none" stroke="${C.ok}" stroke-dasharray="2 3"/>`;
  b += `<path d="${rows.map((r, i) => `${i ? "L" : "M"}${X(i)},${Y(r.score)}`).join("")}" fill="none" stroke="#0f172a" stroke-width="2"/>`;
  rows.forEach((r, i) => { b += `<circle cx="${X(i)}" cy="${Y(r.score)}" r="3.5" fill="#0f172a"/><text x="${X(i)}" y="${H - bottom + 14}" font-size="8" text-anchor="middle" fill="${C.muted}">${esc(r.date.slice(5, 16))}</text>`; });
  b += `<text x="${left}" y="${H - 6}" font-size="9" fill="${C.ink}">— score   - - threshold   ··· score with typical speed   grey: 90% interval</text>`;
  return svg(W, H, b, "Scores across visits");
}

const BONES = [[0, 1], [0, 2], [2, 4], [1, 3], [3, 5], [0, 6], [1, 7], [6, 7], [6, 8], [8, 10], [7, 9], [9, 11]];
const LEFT = new Set([0, 2, 4, 6, 8, 10]);
export function skeletonStrip(seq, n = 7) {
  const W = 360, H = 120, sc = 34, ys = seq.flatMap((f) => f.map((j) => j[1])), yMax = Math.max(...ys), yMin = Math.min(...ys);
  let b = "";
  for (let k = 0; k < n; k++) {
    const i = Math.round((k * (seq.length - 1)) / (n - 1)), f = seq[i], cx = 26 + k * ((W - 52) / (n - 1));
    const P = (j) => [cx + f[j][0] * sc, 8 + (yMax - f[j][1]) * sc];
    for (const [a, c] of BONES) { const [x1, y1] = P(a), [x2, y2] = P(c); b += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${LEFT.has(a) && LEFT.has(c) ? "#2563eb" : "#f97316"}" stroke-width="2" stroke-linecap="round"/>`; }
    b += `<text x="${cx}" y="${12 + (yMax - yMin) * sc + 12}" font-size="9" text-anchor="middle" fill="${C.muted}">${(i / FPS).toFixed(1)}s</text>`;
  }
  return svg(W, H, b, "Reconstructed skeleton, side view (blue = left side)");
}
