import test from 'node:test';
import assert from 'node:assert/strict';
import { makeReview, validReview } from '../ui/js/ride/review-store.js';
import { reviewData } from '../ui/js/ride/review.js';
const ride = { w: { segments: [{ duration: 2, p0: 1, p1: 1 }] }, samples: [{wall: 1000, seg: 0, p: 0, p2: null, tp: 250}, {wall: 2000, seg: 0, p: 240, p2: 250, tp: 260}] };
test('review survives JSON round trip and preserves original settings and targets', () => {
  const context = { ftp: 250, zones: [50,70,88,104] };
  const saved = JSON.parse(JSON.stringify(makeReview(ride, {avgPower: 120}, context)));
  context.ftp = 300; context.zones[0] = 60;
  assert.ok(validReview(saved)); assert.equal(saved.context.ftp, 250); assert.equal(saved.context.zones[0], 50);
  assert.deepEqual(reviewData(saved.samples, saved.segments), reviewData(ride.samples, ride.w.segments));
});
test('empty, unsupported and corrupt reviews are rejected', () => {
  assert.equal(makeReview({samples: []}, {}, {}), null);
  const saved = makeReview(ride, {}, {ftp:250,zones:[]});
  assert.equal(validReview({...saved, version:2}), false);
  assert.equal(validReview({...saved, samples:[null,null]}), false);
  assert.equal(validReview({...saved, samples:[{seg:9},{seg:0}]}), false);
});
