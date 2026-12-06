import test from 'node:test';
import assert from 'node:assert/strict';
import { bin, chartSvg, reviewData, smooth } from '../ui/js/ride/review.js';

const s = (t, seg, p, p2 = null, b2 = null, extra = {}) => ({ t, seg, p, p2, b2, c: null, hr: null, tp: null, ...extra });
const segs = [{ label: '1' }, { label: '2' }];

test('smooth: trailing mean, gaps ignored, null while the window is empty', () => {
  assert.deepEqual(smooth([10, 20, 30, 40], 2), [10, 15, 25, 35]);
  assert.deepEqual(smooth([10, null, null, null, 50], 2), [10, 10, null, null, 50]);
});

test('bin: short series untouched, long ones averaged into runs', () => {
  assert.deepEqual(bin([1, 2, 3], 5), [1, 2, 3]);
  assert.deepEqual(bin([1, 3, 5, 7], 2), [2, 6]);
  assert.deepEqual(bin([null, null, 4, 6], 2), [null, 5]);
});

test('reviewData: a row per segment with its averages', () => {
  const d = reviewData([s(0, 0, 100, 110, 48), s(1, 0, 200, 190, 52), s(2, 1, 300, 330, 50), s(3, 1, 0, 0, 90)], segs);
  assert.deepEqual(d.rows.map((r) => [r.idx, r.seconds, r.turbo, r.meter]), [[0, 2, 150, 150], [1, 2, 150, 165]]);
  assert.equal(d.rows[1].segment.label, '2');
  assert.deepEqual(d.marks, [2]);
});

test('reviewData: difference compares only seconds where both read and pedal', () => {
  const d = reviewData([s(0, 0, 200, 210), s(1, 0, 300, null), s(2, 0, 0, 0), s(3, 0, 400, 420)], segs);
  assert.equal(d.overall.diff.watts, 15);
  assert.ok(Math.abs(d.overall.diff.percent - 5) < 1e-9);
  assert.equal(reviewData([s(0, 0, 200)], segs).overall.diff, null);
});

test('reviewData: balance is weighted by the meter\'s power and skips coasting', () => {
  const d = reviewData([s(0, 0, 0, 100, 40), s(1, 0, 0, 300, 48), s(2, 0, 0, 0, 90)], segs);
  assert.equal(d.overall.balance, 46);
  assert.equal(d.overall.avgMeter, 200);
  assert.deepEqual(d.series.balance, [40, 48, null]);
  assert.deepEqual(d.series.right, [60, 52, null]);
  assert.equal(d.has.balance, true);
});

test('reviewData: heart rate and cadence ignore zeros; what was never recorded is flagged', () => {
  const d = reviewData([s(0, 0, 100, null, null, { hr: 120, c: 80 }), s(1, 0, 100, null, null, { hr: 0, c: 0 }), s(2, 0, 100, null, null, { hr: 140, c: 100 })], segs);
  assert.equal(d.overall.hr, 130);
  assert.equal(d.overall.maxHr, 140);
  assert.equal(d.overall.cadence, 90);
  assert.equal(d.overall.avgTurbo, 100);
  assert.equal(d.has.meter, false);
  assert.equal(d.has.balance, false);
  assert.equal(reviewData([], segs).rows.length, 0);
});

test('chartSvg: a graph for readings, null without; the range covers the data', () => {
  assert.equal(chartSvg({ lines: [{ values: [null, null, null], cls: 'a' }] }), null);
  const svg = chartSvg({ lines: [{ values: Array.from({ length: 120 }, (_, i) => 150 + (i % 7) * 10), cls: 'rv-turbo' }], marks: [60], ref: 200, min: 0, max: 100, win: 5 });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 640 150"/);
  assert.match(svg, /class="rv-line rv-turbo"/);
  assert.match(svg, /class="rv-mark"/);
  assert.match(svg, /class="rv-ref"/);
  assert.match(svg, />200</); // the smoothed peak (about 200) sets the top line, and the line stays inside the frame
  assert.ok([...svg.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].every((m) => +m[2] >= 8 && +m[2] <= 132));
  assert.ok(!/NaN|undefined/.test(svg));
});
