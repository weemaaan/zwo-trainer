import test from 'node:test';
import assert from 'node:assert/strict';
import { createFeed, isWebhook, ridePayload } from '../ui/js/hass.js';

const bounds = [55, 75, 90, 105];
const base = { state: 'riding', power: 199.6, power2: null, balance: null, hr: 148, cadence: 90, target: 200, ftp: 250, maxHr: 185, bounds };
const flush = () => new Promise((r) => setTimeout(r, 0));

test('ridePayload: whole numbers, zone and percentages, null without a reading', () => {
  assert.deepEqual(ridePayload(base), {
    state: 'riding', power: 200, power_meter: null, balance_left: null, heart_rate: 148, heart_rate_percent: 80,
    cadence: 90, target_power: 200, ftp_percent: 80, zone: 3,
  });
  const none = ridePayload({ ...base, power: null, hr: null, cadence: undefined, target: null });
  assert.deepEqual([none.power, none.zone, none.ftp_percent, none.heart_rate_percent, none.cadence, none.target_power], [null, null, null, null, null, null]);
  assert.equal(ridePayload({ ...base, power: 0 }).zone, 1);
  assert.equal(ridePayload({ ...base, power: 400 }).zone, 5);
});

test('isWebhook', () => {
  assert.ok(isWebhook(' http://homeassistant.local:8123/api/webhook/abc '));
  for (const u of ['', undefined, 'homeassistant.local/api/webhook/a', 'ftp://h/api/webhook/a', 'http://h/api/webhook/', 'http://h/api/states']) assert.ok(!isWebhook(u), String(u));
});

function rig(config = { on: true, url: 'http://ha:8123/api/webhook/x' }) {
  const sent = [];
  const feed = createFeed((url, p) => { sent.push(p.n); return Promise.resolve(); }, () => config);
  return { sent, feed, config };
}

test('createFeed: every 2 s riding, every 5 s otherwise, at once on a change of state', async () => {
  const { sent, feed } = rig();
  const at = async (state, now) => { feed.update(state, now, () => ({ n: `${state}@${now}` })); await flush(); };
  await at('ready', 0); await at('ready', 4000); await at('ready', 5000);
  await at('riding', 5250); await at('riding', 7000); await at('riding', 7250);
  await at('paused', 7500);
  assert.deepEqual(sent, ['ready@0', 'ready@5000', 'riding@5250', 'riding@7250', 'paused@7500']);
});

test('createFeed: one request at a time, the newest waits; failures are ignored', async () => {
  const sent = [], release = [];
  const feed = createFeed((url, p) => { sent.push(p.n); return new Promise((_, no) => release.push(no)); }, () => ({ on: true, url: 'http://ha/api/webhook/x' }));
  for (const n of [1, 2, 3]) feed.update('riding', n * 2000, () => ({ n }));
  await flush();
  assert.deepEqual(sent, [1]);
  release[0](new Error('offline')); await flush(); await flush();
  assert.deepEqual(sent, [1, 3]);
});

test('createFeed: end() says finished once; silent when off or never used', async () => {
  const a = rig();
  a.feed.update('riding', 0, () => ({ n: 'r' }));
  a.feed.end(() => ({ n: 'end' })); a.feed.end(() => ({ n: 'again' })); a.feed.update('riding', 9000, () => ({ n: 'late' }));
  await flush(); await flush();
  assert.deepEqual(a.sent, ['r', 'end']);
  const off = rig({ on: false, url: 'http://ha/api/webhook/x' });
  off.feed.update('riding', 0, () => ({ n: 1 })); off.feed.end(() => ({ n: 2 }));
  const unused = rig(); unused.feed.end(() => ({ n: 3 }));
  await flush();
  assert.deepEqual([...off.sent, ...unused.sent], []);
});
