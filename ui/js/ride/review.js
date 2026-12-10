// Figures and graphs for the review of a finished ride (opened from the ride summary), from the ride's 1 Hz
// samples. No DOM, so scripts/review.test.mjs can run it.

import { validBalance, balanceStats } from "./balance-analysis.js";

const positive = (v) => v != null && v > 0;
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

/** Trailing mean over `win` values, ignoring gaps; null where the window holds no reading. */
export function smooth(values, win) {
  const out = new Array(values.length);
  let sum = 0, n = 0;
  for (let i = 0; i < values.length; i++) {
    if (values[i] != null) { sum += values[i]; n++; }
    const old = values[i - win];
    if (i >= win && old != null) { sum -= old; n--; }
    out[i] = n ? sum / n : null;
  }
  return out;
}

/** At most `max` points: each is the mean of a run of neighbours (null when the run has no reading). */
export function bin(values, max) {
  if (values.length <= max) return values;
  const size = values.length / max;
  return Array.from({ length: max }, (_, k) => mean(values.slice(Math.floor(k * size), Math.floor((k + 1) * size)).filter((v) => v != null)));
}

/** Average of `key` over the samples, weighted by `weight` (default 1); null without readings. */
function wavg(samples, key, weight, ok = (v) => v != null) {
  let sum = 0, n = 0;
  for (const s of samples) {
    if (!ok(s[key])) continue;
    const w = weight ? weight(s) : 1;
    if (!(w > 0)) continue;
    sum += s[key] * w; n += w;
  }
  return n ? sum / n : null;
}

/** Power meter against turbo over the seconds where both pedal: { watts, percent }, or null. */
function difference(samples) {
  const both = samples.filter((s) => positive(s.p) && positive(s.p2));
  if (!both.length) return null;
  const turbo = mean(both.map((s) => s.p)), meter = mean(both.map((s) => s.p2));
  return { watts: meter - turbo, percent: (meter / turbo - 1) * 100 };
}

const rowOf = (samples) => ({
  seconds: samples.length,
  turbo: wavg(samples, 'p'),
  meter: wavg(samples, 'p2'),
  diff: difference(samples),
  balance: balanceStats(samples).left,
  hr: wavg(samples, 'hr', null, positive),
  cadence: wavg(samples, 'c', null, positive),
});

/**
 * Everything the review shows: whole-ride figures (`overall`), one row per segment that has samples (`rows`,
 * in segment order), the series for the graphs (1 Hz, null for a missing reading) and where each segment
 * starts (`marks`, in seconds along the graph).
 */
export function reviewData(samples, segments) {
  const col = (k) => samples.map((s) => (s[k] == null ? null : s[k]));
  const series = {
    power: col('p'),
    meter: col('p2'),
    hr: samples.map((s) => (positive(s.hr) ? s.hr : null)),
    cadence: samples.map((s) => (s.c == null ? null : s.c)),
    balance: samples.map((s) => (validBalance(s) ? s.b2 : null)),
    target: col('tp'),
  };
  series.right = series.balance.map((v) => (v == null ? null : 100 - v));
  const has = {
    meter: samples.some((s) => positive(s.p2)),
    hr: series.hr.some((v) => v != null),
    cadence: series.cadence.some(positive),
    balance: series.balance.some((v) => v != null),
  };
  const rows = [];
  const bySeg = new Map();
  samples.forEach((s) => { if (!bySeg.has(s.seg)) bySeg.set(s.seg, []); bySeg.get(s.seg).push(s); });
  for (const idx of [...bySeg.keys()].sort((a, b) => a - b)) rows.push({ idx, segment: segments[idx], ...rowOf(bySeg.get(idx)) });
  const marks = [];
  samples.forEach((s, i) => { if (i > 0 && s.seg !== samples[i - 1].seg) marks.push(i); });
  return {
    series, has, rows, marks,
    // the headline averages count only the seconds of pedalling, like the summary's average power
    overall: { ...rowOf(samples), avgTurbo: wavg(samples, 'p', null, positive), avgMeter: wavg(samples, 'p2', null, positive), maxHr: samples.reduce((m, s) => Math.max(m, s.hr || 0), 0) || null },
  };
}

// ------------------------------------------------------------------ graphs

const H = 150, L = 36, R = 8, T = 8, B = 18;

/** 1, 2, 5 × 10ⁿ steps so a graph gets about `count` labelled lines. */
function niceStep(range, count) {
  const raw = range / count, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  return (f >= 5 ? 10 : f >= 2 ? 5 : f >= 1 ? 2 : 1) * p;
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** An SVG path through `values` (null breaks the line). */
function path(values, x, y) {
  let d = '', pen = false;
  values.forEach((v, i) => {
    if (v == null) { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    pen = true;
  });
  return d;
}

/**
 * One graph as SVG markup (numbers only: nothing in it comes from outside). `lines`: [{ values, cls }] at 1 Hz;
 * `area`: a dashed series behind them (the workout's target); `marks`: seconds of the segment starts;
 * `min` / `max`: the vertical range to cover at least; `ref`: a horizontal reference line; `width`: the drawing's
 * width (its text is sized for it, so a graph shown small gets a smaller width).
 * Lines are smoothed over `win` seconds. Null when no line has a reading.
 */
export function chartSvg({ lines, area = null, marks = [], min = 0, max = 100, ref = null, win = 10, width: W = 640 }) {
  const smoothed = lines.map((l) => ({ cls: l.cls, values: bin(smooth(l.values, win), 320) }));
  const all = smoothed.flatMap((l) => l.values).filter((v) => v != null);
  if (all.length < 2) return null;
  const n = lines[0].values.length, pts = smoothed[0].values.length;
  const range = [...all, ...(area ? bin(area, 320).filter(v => v != null) : []), ...(ref == null ? [] : [ref])];
  const lo = Math.min(min, ...range), hi = Math.max(max, ...range);
  const step = niceStep(hi - lo || 1, 3);
  const y0 = Math.floor(lo / step) * step, y1 = Math.ceil(hi / step) * step;
  const x = (i) => L + (i / Math.max(1, pts - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  let out = `<svg viewBox="0 0 ${W} ${H}" role="img" focusable="false" aria-hidden="true">`;
  for (let v = y0; v <= y1 + 1e-9; v += step) {
    out += `<line class="rv-grid" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="rv-tick" x="${L - 5}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${Math.round(v * 10) / 10}</text>`;
  }
  const xs = niceStep(n, 6);
  for (let s = 0; s < n; s += xs) out += `<text class="rv-tick" x="${(L + (s / Math.max(1, n - 1)) * (W - L - R)).toFixed(1)}" y="${H - 4}" text-anchor="middle">${clock(s)}</text>`;
  if (area) {
    const d = path(bin(area, 320), x, y);
    if (d) out += `<path class="rv-target" d="${d}"/>`;
  }
  for (const m of marks) out += `<line class="rv-mark" x1="${(L + (m / Math.max(1, n - 1)) * (W - L - R)).toFixed(1)}" x2="${(L + (m / Math.max(1, n - 1)) * (W - L - R)).toFixed(1)}" y1="${T}" y2="${H - B}"/>`;
  if (ref != null) out += `<line class="rv-ref" x1="${L}" x2="${W - R}" y1="${y(ref).toFixed(1)}" y2="${y(ref).toFixed(1)}"/>`;
  for (const l of smoothed) out += `<path class="rv-line ${l.cls}" d="${path(l.values, x, y)}"/>`;
  return `${out}</svg>`;
}
