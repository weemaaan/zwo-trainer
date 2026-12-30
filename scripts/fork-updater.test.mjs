import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ENDPOINT, REPO, UNSET, validateConfig, validatePublicKey } from './configure-fork-updater.mjs';

// Synthetic public key bytes for validation tests only; no real signing key is generated.
const key = (bytes, comment = 'public key') =>
  Buffer.from(`untrusted comment: ${comment}\n${bytes.toString('base64')}\n`).toString('base64');
const raw = Buffer.concat([Buffer.from('Ed'), Buffer.alloc(40, 42)]);
const pub = key(raw);
const conf = (endpoints = [ENDPOINT], pubkey = pub) => ({plugins: {updater: {endpoints, pubkey}}});
test('fork config accepts a correctly shaped public key and correct channel', () => {
  assert.equal(validatePublicKey(pub), pub);
  assert.doesNotThrow(() => validateConfig(conf(), REPO));
});
test('fork config refuses wrong repository, endpoint, unset or malformed keys', () => {
  assert.throws(() => validateConfig(conf(), 'steffenr/zwo-trainer'));
  assert.throws(() => validateConfig(conf(['https://github.com/steffenr/zwo-trainer/releases/latest/download/latest.json'])));
  assert.throws(() => validateConfig(conf([ENDPOINT, 'https://other.invalid'])));
  assert.throws(() => validateConfig(conf([ENDPOINT], UNSET)));
  assert.throws(() => validatePublicKey('not-a-public-key'));
  assert.throws(() => validatePublicKey(key(Buffer.alloc(100))));
});
test('upstream key is rejected even with a different comment', () => {
  const upstream = Buffer.from('RWTcQgAsFrEkO8JtueR6NY6QaM8ADoNCMYs0uJpEb+K0i4NHtYOd+8Qu', 'base64');
  assert.throws(() => validatePublicKey(key(upstream, 'different comment')));
});
test('checked-in config uses the fork endpoint; placeholder is allowed only for development', () => {
  const c = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url)));
  assert.deepEqual(c.plugins.updater.endpoints, [ENDPOINT]);
  if (c.plugins.updater.pubkey === UNSET) assert.throws(() => validateConfig(c));
  else assert.doesNotThrow(() => validateConfig(c));
});
