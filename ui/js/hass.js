// Live ride data for Home Assistant (Settings → App): what is sent, and how often. The request itself is
// made by the Rust side (hass_send).
import { zoneOf } from './render.js';

const EVERY_MS = 2000;       // while riding
const IDLE_EVERY_MS = 5000;  // ready or paused: a sign of life for Home Assistant's time-outs

/** True for `http(s)://…/api/webhook/<id>` (the Rust side checks the same). */
export function isWebhook(url) {
  try {
    const u = new URL(String(url).trim());
    return ['http:', 'https:'].includes(u.protocol) && /\/api\/webhook\/[^/]+$/.test(u.pathname);
  } catch { return false; }
}

const whole = (v) => (v === null || v === undefined ? null : Math.round(v));

/**
 * The JSON body. `power` / `power2` / `balance` are the 3 s averages on screen; anything without a current
 * reading is null. `zone` (1–5) and `ftp_percent` come from the turbo's power.
 */
export function ridePayload({ state, power, power2, balance, hr, cadence, target, ftp, maxHr, bounds }) {
  const p = whole(power);
  return {
    state,
    power: p,
    power_meter: whole(power2),
    balance_left: whole(balance),
    heart_rate: whole(hr),
    heart_rate_percent: hr == null || !maxHr ? null : Math.round((hr / maxHr) * 100),
    cadence: whole(cadence),
    target_power: whole(target),
    ftp_percent: p === null || !ftp ? null : Math.round((p / ftp) * 100),
    zone: p === null || !ftp ? null : zoneOf(p / ftp, bounds).id,
  };
}

/**
 * One ride's feed. `post(url, payload)` returns a promise; `config()` returns the current setting
 * ({ on, url }). Call update() as often as you like: it sends on a change of state and otherwise at a
 * steady pace, one request at a time (the newest waits, older ones are dropped). Failures are ignored:
 * the ride must never depend on the home network.
 */
export function createFeed(post, config) {
  let lastState = null, lastAt = -Infinity, busy = false, waiting = null, ended = false;
  const deliver = (url, payload) => {
    if (busy) { waiting = [url, payload]; return; }
    busy = true;
    Promise.resolve().then(() => post(url, payload)).catch(() => {}).then(() => {
      busy = false;
      if (waiting) { const next = waiting; waiting = null; deliver(...next); }
    });
  };
  const target = () => { const c = config(); return c?.on && isWebhook(c.url) ? c.url.trim() : null; };
  return {
    /** `snapshot()` builds the payload; it is only called when one is due. */
    update(state, now, snapshot) {
      const url = target();
      if (ended || !url) return;
      if (state === lastState && now - lastAt < (state === 'riding' ? EVERY_MS : IDLE_EVERY_MS)) return;
      lastState = state; lastAt = now;
      deliver(url, snapshot());
    },
    /** Say "finished", once, if anything was sent. Nothing is sent afterwards. */
    end(snapshot) {
      if (ended) return;
      ended = true;
      const url = target();
      if (url && lastState !== null) deliver(url, snapshot());
    },
  };
}
