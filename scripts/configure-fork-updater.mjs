// Set or validate the public updater key. No Rust, npm project or signing secret needed.
// node scripts/configure-fork-updater.mjs <path-to-key.pub>
// node scripts/configure-fork-updater.mjs --check
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const REPO = 'weemaaan/zwo-trainer';
export const ENDPOINT = `https://github.com/${REPO}/releases/latest/download/latest.json`;
export const UNSET = 'UPDATER_PUBLIC_KEY_NOT_SET';
const CONFIG = fileURLToPath(new URL('../src-tauri/tauri.conf.json', import.meta.url));
// Compare raw key bytes so changing the original key's comment cannot bypass the check.
const UPSTREAM = 'RWTcQgAsFrEkO8JtueR6NY6QaM8ADoNCMYs0uJpEb+K0i4NHtYOd+8Qu';

function decode64(s) {
  if (typeof s !== 'string' || !s || Buffer.from(s, 'base64').toString('base64') !== s) {
    throw new Error('Expected a Tauri signer .pub file (base64 public key only).');
  }
  return Buffer.from(s, 'base64');
}

export function validatePublicKey(key) {
  if (key === UNSET) throw new Error("Fork updater public key is not configured. Follow docs/fork-updater.md.");
  const lines = decode64(key).toString('utf8').trim().split(/\r?\n/);
  if (lines.length !== 2 || !lines[0].startsWith('untrusted comment: ')) {
    throw new Error('Expected a Tauri signer .pub file, not a private key.');
  }
  const bytes = decode64(lines[1]);
  if (bytes.length !== 42 || bytes.subarray(0, 2).toString() !== 'Ed') {
    throw new Error('Not a minisign public key.');
  }
  if (lines[1] === UPSTREAM) throw new Error('Use your own fork signing key, not the upstream key.');
  return key;
}

export function validateConfig(conf, repo = REPO) {
  if (repo.toLowerCase() !== REPO) throw new Error(`Releases must come from ${REPO}.`);
  const u = conf.plugins?.updater;
  if (!Array.isArray(u?.endpoints) || u.endpoints.length !== 1 || u.endpoints[0] !== ENDPOINT) {
    throw new Error(`Expected the fork updater endpoint: ${ENDPOINT}`);
  }
  validatePublicKey(u.pubkey);
}

function main() {
  const arg = process.argv[2];
  if (!arg || process.argv.length !== 3) throw new Error('Usage: node scripts/configure-fork-updater.mjs <key.pub | --check>');
  const conf = JSON.parse(readFileSync(CONFIG, 'utf8'));
  if (arg === '--check') {
    validateConfig(conf, process.env.GITHUB_REPOSITORY || REPO);
    console.log('Fork updater configured.');
    return;
  }
  if (!arg.toLowerCase().endsWith('.pub')) throw new Error('Supply only the .pub file.');
  const key = validatePublicKey(readFileSync(arg, 'utf8').trim());
  const current = conf.plugins?.updater?.pubkey;
  if (current !== UNSET && current !== key) {
    throw new Error('Refusing to replace an existing trust key. Plan key rotation or a manual reinstall first.');
  }
  conf.plugins.updater.pubkey = key;
  validateConfig(conf);
  writeFileSync(CONFIG, JSON.stringify(conf, null, 2) + '\n');
  console.log('Fork public key configured in src-tauri/tauri.conf.json. Only commit the public configuration.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
