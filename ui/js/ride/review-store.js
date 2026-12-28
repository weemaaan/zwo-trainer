import { pmKeys } from './pm-diagnostics.js';
// Versioned, self-contained snapshot; no dependency on the current workout or rider settings.
const sampleKeys = ['t', 'wall', 'p', 'p2', 'b2', 'c', 'hr', 'v', 'tp', 'seg', ...pmKeys];
const statKeys = ['avgPower', 'np', 'avgHr', 'maxHr', 'avgCadence', 'kj', 'tss'];
const numeric = (v) => v == null || (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e15);
const pick = (obj, keys) => Object.fromEntries(keys.map(k => [k, obj[k] ?? null]));
export function makeReview(ride, stats, context) {
  if (ride.samples.length < 2) return null;
  return { version: 1, context: { ftp: context.ftp, powerMode: ride.powerMode || 'trainer', requestedPowerMode: ride.requestedPowerMode ?? null, pmTuning: ride.powerMode === 'match' ? ride.match?.config ?? null : null, zones: [...context.zones] },
    stats: pick(stats, statKeys), segments: JSON.parse(JSON.stringify(ride.w.segments)),
    samples: ride.samples.map(s => pick(s, sampleKeys)) };
}
export function validReview(r) {
  return !!r && r.version === 1 && Number.isFinite(r.context?.ftp) && r.context.ftp > 0 &&
    (r.context.requestedPowerMode == null || ['auto','trainer','meter','match'].includes(r.context.requestedPowerMode)) &&
    Array.isArray(r.context.zones) && r.context.zones.every(Number.isFinite) &&
    !!r.stats && statKeys.every(k => numeric(r.stats[k])) &&
    Array.isArray(r.segments) && r.segments.every(s => s && ['duration','p0','p1','cadence','rep','reps'].every(k => numeric(s[k]))) &&
    Array.isArray(r.samples) && r.samples.length >= 2 && r.samples.length <= 100000 &&
    r.samples.every(s => s && sampleKeys.every(k => numeric(s[k])) && Number.isInteger(s.seg) && s.seg >= 0 && s.seg < r.segments.length);
}
