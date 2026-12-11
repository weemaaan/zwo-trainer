import { tuning } from './pm-diagnostics.js';
// Measurement selection is independent of the trainer's resistance controller.
export const powerMode = v => ['auto','trainer','meter','match'].includes(v) ? v : 'trainer';
export function resolvePowerMode(mode, {trainer, meter, canErg}) {
  if (powerMode(mode) !== 'auto') return powerMode(mode);
  if (Number.isFinite(meter) && meter >= 0) return Number.isFinite(trainer) && trainer >= 0 && canErg ? 'match' : 'meter';
  return Number.isFinite(trainer) && trainer >= 0 ? 'trainer' : null;
}
export const primaryKey = mode => ['meter','match'].includes(powerMode(mode)) ? 'power2' : 'power';
export const primarySamples = (samples, mode) => primaryKey(mode) === 'power' ? samples : samples.map(s => ({...s, p:s.p2}));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi,v));
// Conservative offset estimator, not a second fast ERG feedback loop. Only learn at steady cadence.
export class PowerMatch {
  constructor(config) { this.config=tuning(config); this.reset(); }
  reset() { this.offset=0; this.last=null; this.since=null; this.segment=null; this.active=false; this.pair=null; this.window=[]; this.status=0; }
  update({target, trainer, meter, cadence, now, enabled, segment, trainerAt=now, meterAt=now, commandError=false}) {
    const c=this.config;
    const stop=status=>{this.reset();this.status=status;return target;};
    if(!enabled) return stop(0);
    if(commandError) return stop(9);
    if(![target,trainer,meter,cadence,now,trainerAt,meterAt].every(Number.isFinite)||target<50||trainer<30||meter<30) return stop(1);
    if(cadence<c.cadence) return stop(2);
    if(this.segment!==segment||this.last===null||now-this.last>3000||now<this.last){this.reset();this.segment=segment;this.last=now;this.since=now;this.status=3;return target;}
    const limit=Math.min(c.absolute,target*c.relative/100);
    if(now-this.last>=1000){
      this.last=now;
      if(this.pair && (trainerAt<=this.pair[0]||meterAt<=this.pair[1])) this.status=4;
      else if(Math.abs(trainerAt-meterAt)>1500) this.status=4;
      else {
        this.pair=[trainerAt,meterAt];
        this.window.push({now,diff:trainer-meter,error:meter-target});
        this.window=this.window.filter(x=>now-x.now<c.smoothing*1000);
        const avg=k=>this.window.reduce((a,x)=>a+x[k],0)/this.window.length;
        if(now-this.since<c.delay*1000) this.status=3;
        else if(Math.abs(trainer-(target+this.offset))>Math.max(15,target*.08)) this.status=5;
        else if(Math.abs(avg('error'))<=c.deadband){this.status=8;this.active=true;}
        else {const desired=clamp(avg('diff'),-limit,limit);this.offset=clamp(this.offset+clamp((desired-this.offset)*.2,-c.rate,c.rate),-limit,limit);this.active=true;this.status=Math.abs(avg('diff'))>limit?7:6;}
      }
    }
    this.offset=clamp(this.offset,-limit,limit);
    return Math.round(target+this.offset);
  }
}
