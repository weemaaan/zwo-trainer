import test from 'node:test';
import assert from 'node:assert/strict';
import { cadenceSource, selectCadence } from '../ui/js/cadence.js';

test('automatic prefers meter and falls back only when missing', () => {
  assert.equal(selectCadence('auto', 85, 92), 92);
  assert.equal(selectCadence('auto', 85, null), 85);
  assert.equal(selectCadence('auto', null, undefined), null);
  assert.equal(selectCadence('auto', 85, 0), 0);
});
test('fixed trainer never falls back', () => {
  assert.equal(selectCadence('trainer', 85, 92), 85);
  assert.equal(selectCadence('trainer', null, 92), null);
  assert.equal(selectCadence('trainer', 0, 92), 0);
});
test('fixed meter never falls back', () => {
  assert.equal(selectCadence('meter', 85, 92), 92);
  assert.equal(selectCadence('meter', 85, null), null);
  assert.equal(selectCadence('meter', 85, 0), 0);
});
test('old or invalid preferences default to automatic', () => {
  for (const v of [undefined, null, '', 'invalid']) {
    assert.equal(cadenceSource(v), 'auto');
    assert.equal(selectCadence(v, 85, 92), 92);
  }
});

test('implausible cadence is missing, not clipped or replaced in fixed mode',()=>{
 assert.equal(selectCadence('meter',90,602),null);
 assert.equal(selectCadence('auto',90,602),90);
 assert.equal(selectCadence('trainer',-1,90),null);
 assert.equal(selectCadence('auto',90,0),0);
});
