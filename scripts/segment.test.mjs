import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentAverages } from '../ui/js/ride/segment.js';

const s = (t, seg, p, p2 = null, b2 = null) => ({ t, seg, p, p2, b2 });

test('segmentAverages: only the asked segment, null without readings', () => {
  const a = segmentAverages([s(1, 0, 500, 500, 10), s(2, 1, 200), s(3, 1, 220)], 1);
  assert.deepEqual(a, { turbo: 210, meter: null, pairTurbo: null, pairMeter: null, balance: null });
  assert.equal(segmentAverages([], 0).turbo, null);
  assert.equal(segmentAverages([s(1, 0, 100)], 1).turbo, null);
});

test('segmentAverages: the difference pair skips seconds with one source missing', () => {
  const a = segmentAverages([s(1, 0, 200, 190, 50), s(2, 0, 300, null), s(3, 0, null, 210, 50)], 0);
  assert.equal(a.turbo, 250);
  assert.equal(a.meter, 200);
  assert.equal(a.pairTurbo, 200);
  assert.equal(a.pairMeter, 190);
});

test('segmentAverages: balance is weighted by power and ignores coasting', () => {
  assert.equal(segmentAverages([s(1, 0, 0, 100, 40), s(2, 0, 0, 300, 48), s(3, 0, 0, 0, 90)], 0).balance, 46);
});

test('segmentAverages: restarting or rewinding a segment starts afresh', () => {
  const restarted = [s(10, 1, 400), s(11, 1, 400), s(10, 1, 200), s(11, 1, 220)];
  assert.equal(segmentAverages(restarted, 1).turbo, 210);
  const returned = [s(10, 1, 400), s(20, 2, 100), s(10, 1, 200)];
  assert.equal(segmentAverages(returned, 1).turbo, 200);
});
