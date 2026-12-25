// Gait features, model and scoring for the phone web app.
// A line-by-line port of train_baseline.gait_features, pdgait_pose (canonicalize, split_windows),
// pdgait_predict_v2 (make_reference, score, Shapley effects) and pdgait_extras.assess.
// Runs in the browser and in Node (for the parity test). No dependencies.

export const FPS = 30;
export const SOURCE_SENSITIVE = ["duration_s", "n_strides", "step_width", "trunk_sway_std"];
export const ALL_FEATURES = ["step_amp", "stride_freq", "stride_cv", "knee_rom", "knee_rom_asym", "knee_mean",
  "elbow_mean", "arm_swing", "arm_swing_asym", "trunk_lean_mean", "trunk_lean_std", "ankle_height_rom"];
export const SPEED_FEATURES = ["step_amp", "stride_freq"];
export const BORDER_MARGIN = 0.05;
export const SPREAD_WARN = 0.15;

// ------------------------------------------------------------------ numeric helpers (numpy semantics)
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const std = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };

export function percentile(a, q) {                       // np.percentile, linear interpolation
  const s = Float64Array.from(a).sort();
  const idx = (q / 100) * (s.length - 1), lo = Math.floor(idx), hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}
const rng95 = (a) => percentile(a, 95) - percentile(a, 5);

export function nanQuantile(a, q) {                      // pandas quantile (linear, NaN skipped)
  const v = a.filter((x) => Number.isFinite(x));
  return v.length ? percentile(v, q * 100) : NaN;
}
const nanMean = (a) => { const v = a.filter((x) => Number.isFinite(x)); return v.length ? mean(v) : NaN; };

// scipy.signal.lfilter_zi / lfilter / filtfilt (padtype "odd", padlen 3*max(len(a), len(b)))
function lfilterZi(b, a) {
  // order 2: solve (I - companion(a).T) zi = b[1:] - a[1:] * b[0]
  const B1 = b[1] - a[1] * b[0], B2 = b[2] - a[2] * b[0];
  const m00 = 1 + a[1], m01 = -1, m10 = a[2], m11 = 1;
  const det = m00 * m11 - m01 * m10;
  return [(B1 * m11 - m01 * B2) / det, (m00 * B2 - m10 * B1) / det];
}
function lfilter(b, a, x, zi) {
  let z0 = zi[0], z1 = zi[1];
  const y = new Float64Array(x.length);
  for (let n = 0; n < x.length; n++) {
    const yn = b[0] * x[n] + z0;
    z0 = b[1] * x[n] - a[1] * yn + z1;
    z1 = b[2] * x[n] - a[2] * yn;
    y[n] = yn;
  }
  return y;
}
export function filtfilt(b, a, x) {
  const pad = 3 * Math.max(a.length, b.length), n = x.length;
  const ext = new Float64Array(n + 2 * pad);
  for (let i = 0; i < pad; i++) ext[i] = 2 * x[0] - x[pad - i];
  for (let i = 0; i < n; i++) ext[pad + i] = x[i];
  for (let i = 0; i < pad; i++) ext[pad + n + i] = 2 * x[n - 1] - x[n - 2 - i];
  const zi = lfilterZi(b, a);
  const y = lfilter(b, a, ext, [zi[0] * ext[0], zi[1] * ext[0]]);
  y.reverse();
  const y2 = lfilter(b, a, y, [zi[0] * y[0], zi[1] * y[0]]);
  y2.reverse();
  return y2.slice(pad, pad + n);
}

// scipy.signal.find_peaks(x, distance, prominence)
export function findPeaks(x, distance, prominence) {
  const n = x.length; let peaks = [];
  let i = 1; const iMax = n - 1;
  while (i < iMax) {                                       // _local_maxima_1d (plateaus -> middle)
    if (x[i - 1] < x[i]) {
      let ia = i + 1;
      while (ia < iMax && x[ia] === x[i]) ia++;
      if (x[ia] < x[i]) { peaks.push(Math.floor((i + ia - 1) / 2)); i = ia; }
    }
    i++;
  }
  if (distance && peaks.length) {                          // _select_by_peak_distance
    const d = Math.ceil(distance), keep = peaks.map(() => true);
    const order = peaks.map((_, k) => k).sort((p, q) => x[peaks[p]] - x[peaks[q]] || p - q);
    for (let o = order.length - 1; o >= 0; o--) {
      const j = order[o];
      if (!keep[j]) continue;
      for (let k = j - 1; k >= 0 && peaks[j] - peaks[k] < d; k--) keep[k] = false;
      for (let k = j + 1; k < peaks.length && peaks[k] - peaks[j] < d; k++) keep[k] = false;
    }
    peaks = peaks.filter((_, k) => keep[k]);
  }
  if (prominence !== undefined) {                          // _peak_prominences (wlen = whole signal)
    peaks = peaks.filter((p) => {
      let lmin = x[p], rmin = x[p];
      for (let k = p; k >= 0 && x[k] <= x[p]; k--) if (x[k] < lmin) lmin = x[k];
      for (let k = p; k < n && x[k] <= x[p]; k++) if (x[k] < rmin) rmin = x[k];
      return x[p] - Math.max(lmin, rmin) >= prominence;
    });
  }
  return peaks;
}

function angleSeries(A, B, C) {                            // degrees at joint B, per frame
  return A.map((a, t) => {
    const b = B[t], c = C[t];
    const v1 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v2 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    const dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
    const nn = Math.hypot(...v1) * Math.hypot(...v2) + 1e-9;
    return Math.acos(Math.min(1, Math.max(-1, dot / nn))) * 180 / Math.PI;
  });
}

// ------------------------------------------------------------------ features (train_baseline.gait_features)
// seq: array of T frames, each 12 joints x [x, y, z]; joints: 0 LSh 1 RSh 2 LEl 3 REl 4 LWr 5 RWr
// 6 LHip 7 RHip 8 LKn 9 RKn 10 LAnk 11 RAnk; hip-centred, facing +x, y up, leg-length units.
export function smooth(seq, filt) {
  if (!filt || seq.length <= 12) return seq;
  const T = seq.length, out = seq.map((f) => f.map((j) => j.slice()));
  for (let j = 0; j < 12; j++) for (let c = 0; c < 3; c++) {
    const y = filtfilt(filt.b, filt.a, seq.map((f) => f[j][c]));
    for (let t = 0; t < T; t++) out[t][j][c] = y[t];
  }
  return out;
}

export function gaitFeatures(seq, filt) {
  const x = smooth(seq, filt), T = x.length, J = (i) => x.map((f) => f[i]);
  const [ls, rs, le, re, lw, rw, lh, rh, lk, rk, la, ra] = Array.from({ length: 12 }, (_, i) => J(i));
  const f = { duration_s: T / FPS };

  let sep = la.map((p, t) => p[0] - ra[t][0]);
  const ms = mean(sep); sep = sep.map((v) => v - ms);
  f.step_amp = std(sep);
  f.step_width = mean(la.map((p, t) => Math.abs(p[2] - ra[t][2])));
  const n = Math.max(256, 1 << Math.ceil(Math.log2(Math.max(T, 2))));
  const win = sep.map((v, t) => v * (T > 1 ? 0.5 - 0.5 * Math.cos(2 * Math.PI * t / (T - 1)) : 1));
  let best = -1, bestF = NaN;
  for (let k = 0; k <= n / 2; k++) {                       // |rfft| only inside the 0.3-2 Hz band
    const fr = k * FPS / n;
    if (fr < 0.3 || fr > 2.0) continue;
    let re_ = 0, im = 0;
    for (let t = 0; t < T; t++) { const w = -2 * Math.PI * k * t / n; re_ += win[t] * Math.cos(w); im += win[t] * Math.sin(w); }
    const mag = Math.hypot(re_, im);
    if (mag > best) { best = mag; bestF = fr; }
  }
  f.stride_freq = best > 0 ? bestF : NaN;
  const pk = findPeaks(sep, Math.trunc(0.35 * FPS), 0.1 * std(sep) + 1e-9);
  const iv = pk.slice(1).map((p, k) => (p - pk[k]) / FPS);
  f.n_strides = pk.length;
  f.stride_cv = iv.length >= 3 && mean(iv) > 0 ? std(iv) / mean(iv) : NaN;

  const kl = angleSeries(lh, lk, la), kr = angleSeries(rh, rk, ra);
  f.knee_rom = (rng95(kl) + rng95(kr)) / 2;
  f.knee_rom_asym = Math.abs(rng95(kl) - rng95(kr));
  f.knee_mean = (mean(kl) + mean(kr)) / 2;
  const el = angleSeries(ls, le, lw), er = angleSeries(rs, re, rw);
  f.elbow_mean = (mean(el) + mean(er)) / 2;

  const al = lw.map((p, t) => p[0] - ls[t][0]), ar = rw.map((p, t) => p[0] - rs[t][0]);
  f.arm_swing = (rng95(al) + rng95(ar)) / 2;
  f.arm_swing_asym = Math.abs(rng95(al) - rng95(ar));

  const tr = ls.map((p, t) => [0, 1, 2].map((c) => (p[c] + rs[t][c]) / 2 - (lh[t][c] + rh[t][c]) / 2));
  const lean = tr.map((v) => Math.atan2(v[0], v[1]) * 180 / Math.PI);
  const sway = tr.map((v) => Math.atan2(v[2], v[1]) * 180 / Math.PI);
  f.trunk_lean_mean = mean(lean); f.trunk_lean_std = std(lean); f.trunk_sway_std = std(sway);
  f.ankle_height_rom = (rng95(la.map((p) => p[1])) + rng95(ra.map((p) => p[1]))) / 2;
  return f;
}

// ------------------------------------------------------------------ pose sequence helpers (pdgait_pose)
export function canonicalize(pts) {                       // pts: T x 12 x 3 (metres, y up)
  const T = pts.length;
  const x = pts.map((f) => { const c = [0, 1, 2].map((k) => (f[6][k] + f[7][k]) / 2); return f.map((j) => [j[0] - c[0], j[1] - c[1], j[2] - c[2]]); });
  const lr = [0, 1, 2].map((k) => mean(x.map((f) => f[6][k] - f[7][k])));
  const phi = Math.atan2(lr[0], -lr[2]);                    // facing = cross(lr, up) = [-lr_z, 0, lr_x]
  const c = Math.cos(phi), s = Math.sin(phi);
  const y = x.map((f) => f.map((j) => [c * j[0] + s * j[2], j[1], -s * j[0] + c * j[2]]));
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const leg = mean(y.map((f) => d(f[8], f[6]) + d(f[10], f[8])));
  const sc = Math.max(leg, 1e-6);
  return { seq: y.map((f) => f.map((j) => j.map((v) => v / sc))), legLength: mean(pts.map((f) => d(f[8], f[6]) + d(f[10], f[8]))), T };
}

export function splitWindows(seq, windowS = 3.5, overlap = 0.5, maxWindows = 20) {
  const w = Math.round(windowS * FPS), n = seq.length;
  if (n <= Math.trunc(1.5 * w)) return [seq];
  const hop = Math.max(1, Math.trunc(w * (1 - overlap)));
  let starts = [];
  for (let a = 0; a <= n - w; a += hop) starts.push(a);
  if (starts.length > maxWindows) starts = Array.from({ length: maxWindows }, (_, i) => Math.trunc(i * (n - w) / (maxWindows - 1)));
  return starts.map((a) => seq.slice(a, a + w));
}

// ------------------------------------------------------------------ model
export class Model {
  constructor(json) {
    Object.assign(this, json);
    this.filt = { b: json.butter_b, a: json.butter_a };
    this.trees = json.trees.map((t) => ({ l: Int32Array.from(t.l), r: Int32Array.from(t.r), f: Int32Array.from(t.f),
      t: Float64Array.from(t.t), v: Float64Array.from(t.v) }));
  }
  proba(z) {                                               // z: array in model feature order (NaN allowed)
    const x = z.map((v, i) => Math.fround(Number.isFinite(v) ? v : this.imputer[i]));   // trees compare float32
    let s = 0;
    for (const t of this.trees) {
      let k = 0;
      while (t.l[k] !== -1) k = x[t.f[k]] <= t.t[k] ? t.l[k] : t.r[k];
      s += t.v[k];
    }
    return s / this.trees.length;
  }
  featureTable(windows) { return windows.map((w) => gaitFeatures(w, this.filt)); }
}

export function makeReference(model, windows, minWalks = 18) {
  if (windows.length < minWalks) throw new Error(`need at least ${minWalks} healthy walk windows, got ${windows.length}`);
  const F = model.featureTable(windows);
  const median = {}, iqr = {};
  for (const c of ALL_FEATURES) {
    const col = F.map((r) => r[c]);
    median[c] = nanQuantile(col, 0.5);
    const floor = (model.train_iqr[c] || 0) * 0.5;
    iqr[c] = Math.max(Math.max(nanQuantile(col, 0.75) - nanQuantile(col, 0.25), floor), 1e-6);
  }
  return { median, iqr, n_walks: windows.length };
}

function shapley(model, Z) {                               // exact Shapley values, absent feature = 0 (healthy median)
  const d = model.features.length, M = 1 << d, n = Z.length;
  const P = new Float64Array(M);                           // mean over windows of p(mask)
  for (let m = 0; m < M; m++) {
    let s = 0;
    for (const z of Z) s += model.proba(z.map((v, i) => ((m >> i) & 1 ? v : 0)));
    P[m] = s / n;
  }
  const fact = [1]; for (let k = 1; k <= d; k++) fact[k] = fact[k - 1] * k;
  const phi = new Array(d).fill(0);
  for (let i = 0; i < d; i++) for (let m = 0; m < M; m++) {
    if ((m >> i) & 1) continue;
    let size = 0; for (let k = 0; k < d; k++) size += (m >> k) & 1;
    phi[i] += (fact[size] * fact[d - size - 1] / fact[d]) * (P[m | (1 << i)] - P[m]);
  }
  return { phi, base: P[0] };
}

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// clips: [{name, seq, windows}] -> result (same fields as pdgait_extras.assess)
export function assess(model, ref, clips, nBoot = 1000) {
  const cols = model.features, thr = model.threshold;
  const windows = [], owner = [];
  clips.forEach((c, i) => c.windows.forEach((w) => { windows.push(w); owner.push(i); }));
  const F = model.featureTable(windows);
  const Z = F.map((r) => cols.map((c) => (r[c] - ref.median[c]) / ref.iqr[c]));
  const p = Z.map((z) => model.proba(z));
  const clipScores = clips.map((_, i) => mean(p.filter((_, k) => owner[k] === i)));
  const rnd = mulberry32(1);
  const boots = [];
  for (let b = 0; b < nBoot; b++) {
    if (clips.length >= 2) {
      const pick = new Set(Array.from({ length: clips.length }, () => Math.floor(rnd() * clips.length)));
      const sel = p.filter((_, k) => pick.has(owner[k]));
      boots.push(mean(sel));
    } else {
      boots.push(mean(Array.from({ length: p.length }, () => p[Math.floor(rnd() * p.length)])));
    }
  }
  const lo = percentile(boots, 5), hi = percentile(boots, 95), score = mean(p);
  const band = lo > thr && score - thr >= BORDER_MARGIN ? "high" : hi < thr && thr - score >= BORDER_MARGIN ? "low" : "borderline";

  const sIdx = SPEED_FEATURES.map((c) => cols.indexOf(c)).filter((i) => i >= 0);
  const neutral = mean(Z.map((z) => model.proba(z.map((v, i) => (sIdx.includes(i) ? 0 : v)))));
  const { phi, base } = shapley(model, Z);
  const zMean = cols.map((_, i) => nanMean(Z.map((z) => z[i])));
  const perFeature = cols.map((c, i) => {
    const toward = zMean[i] * model.direction[c];
    return { feature: c, value: nanMean(F.map((r) => r[c])),
      z: Number.isFinite(zMean[i]) ? zMean[i] : null,
      in_pd_direction: Number.isFinite(toward) ? toward > 0.5 : null,
      pd_pattern: model.direction[c] > 0 ? "higher in PD" : "lower in PD", effect: phi[i] };
  });
  const clipSd = clips.length > 1 ? std(clipScores) : null;
  return { score, interval: [lo, hi], threshold: thr, band, clipNames: clips.map((c) => c.name), clipScores, clipSd,
    shareAbove: mean(clipScores.map((s) => (s > thr ? 1 : 0))), nClips: clips.length, nWindows: windows.length,
    speedNeutral: neutral, speedZ: Object.fromEntries(sIdx.map((i) => [cols[i], zMean[i]])), baseline: base,
    perFeature, firstSeq: clips[0].seq, windowScores: p };
}
