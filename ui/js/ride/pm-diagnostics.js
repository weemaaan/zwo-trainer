export const presets = Object.freeze({conservative:[10,10,1,8,25,65,4],balanced:[5,5,2,10,30,60,3],responsive:[3,3,3,10,30,60,2]});
export const fields = ['delay','smoothing','rate','relative','absolute','cadence','deadband'];
const limits = [[3,15],[3,15],[1,3],[5,10],[10,30],[60,80],[2,8]];
export function tuning(value) {
  const preset = Object.hasOwn(presets,value?.preset) ? value.preset : value?.preset === 'custom' ? 'custom' : 'balanced';
  return {preset,...Object.fromEntries(fields.map((k,i)=>[k,preset==='custom' && Number.isFinite(value[k]) ? Math.max(limits[i][0],Math.min(limits[i][1],value[k])) : (presets[preset] || presets.balanced)[i]]))};
}
// State numbers 0–9 are persisted in existing version-1 reviews; append, never reorder.
export const states = Object.freeze(['disabled','missing','low-cadence','learning','waiting-fresh','settling','tracking','limit','deadband','command-error',
  'ramp-native-erg','paused','meter-disconnected','trainer-disconnected','erg-unavailable','free-ride','ready','meter-reconnecting','trainer-reconnecting']);

/** Why PowerMatch is not eligible. Null preserves the existing steady-ERG controller path.
 * These are diagnostic-only states: PowerMatch itself still returns its original status 0–9. */
export function pmSuspension({mode, started, running, trainerConnected, trainerReconnecting, meterConnected, meterReconnecting, canErg, freeLike, ramp}) {
  if (mode !== 'match') return 0;
  if (!running) return started ? 11 : 16;
  if (trainerReconnecting) return 18;
  if (!trainerConnected) return 13;
  if (meterReconnecting) return 17;
  if (!meterConnected) return 12;
  if (freeLike) return 15;
  if (!canErg) return 14;
  if (ramp) return 10;
  return null;
}
export const pmKeys = ['pmCommand','pmCorrection','pmState','pmTrainerAge','pmMeterAge'];
export function report(samples) {
  const rows=samples.filter(s=>Number.isInteger(s.pmState)&&s.pmState>=0&&s.pmState<states.length);
  const valid=rows.filter(s=>Number.isFinite(s.tp)&&Number.isFinite(s.p2)&&Number.isFinite(s.pmCommand)&&[6,7,8].includes(s.pmState));
  const errors=valid.map(s=>s.p2-s.tp);
  const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
  const events=rows.filter((s,i)=>!i||s.pmState!==rows[i-1].pmState).map(s=>({t:s.t,state:states[s.pmState]}));
  return {count:rows.length,valid:valid.length,mae:mean(errors.map(Math.abs)),bias:mean(errors),within:errors.length?100*errors.filter(e=>Math.abs(e)<=5).length/errors.length:null,correction:mean(valid.map(s=>s.pmCorrection)),events};
}
export function csv(samples) {
  const keys=['t','seg','tp','p','p2','c',...pmKeys];
  return [keys.join(','),...samples.filter(s=>Number.isInteger(s.pmState)).map(s=>keys.map(k=>k==='pmState'?states[s[k]]??'':Number.isFinite(s[k])?s[k]:'').join(','))].join('\n');
}
