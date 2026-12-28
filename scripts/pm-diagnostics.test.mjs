import test from 'node:test';
import assert from 'node:assert/strict';
import { tuning, report, csv } from '../ui/js/ride/pm-diagnostics.js';
import { PowerMatch } from '../ui/js/ride/power-mode.js';
import { makeReview, validReview } from '../ui/js/ride/review-store.js';
const base={target:250,trainer:250,meter:263,cadence:90,enabled:true,segment:0};
test('preset and custom bounds',()=>{assert.equal(tuning({preset:'conservative'}).rate,1);assert.equal(tuning({preset:'custom',rate:99,cadence:0}).rate,3);assert.equal(tuning({preset:'custom',cadence:0}).cadence,60);assert.equal(tuning({preset:'invalid'}).preset,'balanced');});
test('cached pair cannot repeatedly learn',()=>{const m=new PowerMatch();for(let i=0;i<20;i++)m.update({...base,now:i*1000,trainerAt:1,meterAt:1});assert.equal(m.offset,0);assert.equal(m.status,4);});
test('deadband avoids correction and command error resets',()=>{const m=new PowerMatch();for(let i=0;i<10;i++)m.update({...base,meter:252,now:i*1000});assert.equal(m.offset,0);assert.equal(m.status,8);assert.equal(m.update({...base,now:10000,commandError:true}),250);assert.equal(m.status,9);});
test('report excludes nontracking and missing samples; CSV keeps gaps',()=>{const rows=[{t:0,tp:250,p2:253,pmCommand:240,pmCorrection:-10,pmState:6},{t:1,tp:250,p2:240,pmCommand:240,pmCorrection:-10,pmState:7},{t:2,tp:250,p2:null,pmState:1},{t:3,tp:250,p2:300,pmCommand:250,pmState:3}];const r=report(rows);assert.equal(r.valid,2);assert.equal(r.mae,6.5);assert.equal(r.within,50);assert.equal(r.events.length,4);assert.match(csv(rows),/tracking/);assert.equal(report([{t:0}]).count,0);});
test('diagnostic snapshot persists and older snapshots remain valid',()=>{const ride={powerMode:'match',w:{segments:[{duration:10}]},samples:[{t:0,seg:0,pmState:6,pmCommand:240},{t:1,seg:0,pmState:7}]};const r=JSON.parse(JSON.stringify(makeReview(ride,{}, {ftp:250,zones:[50]})));assert.ok(validReview(r));assert.equal(r.samples[0].pmCommand,240);delete r.samples[0].pmCommand;assert.ok(validReview(r));});

test('existing state numbers stay stable, and every suspension has a distinct code', async () => {
  const { states, pmSuspension } = await import('../ui/js/ride/pm-diagnostics.js');
  const on = { mode: 'match', started: true, running: true, trainerConnected: true, trainerReconnecting: false,
    meterConnected: true, meterReconnecting: false, canErg: true, freeLike: false, ramp: false };
  assert.deepEqual(states.slice(0, 10), ['disabled','missing','low-cadence','learning','waiting-fresh','settling','tracking','limit','deadband','command-error']);
  assert.equal(pmSuspension(on), null);
  for (const [changes, name] of [
    [{ramp:true}, 'ramp-native-erg'], [{running:false}, 'paused'], [{running:false,started:false}, 'ready'],
    [{meterConnected:false}, 'meter-disconnected'], [{trainerConnected:false}, 'trainer-disconnected'],
    [{meterConnected:false,meterReconnecting:true}, 'meter-reconnecting'],
    [{trainerConnected:false,trainerReconnecting:true}, 'trainer-reconnecting'],
    [{canErg:false}, 'erg-unavailable'], [{freeLike:true}, 'free-ride'], [{mode:'trainer'}, 'disabled'],
  ]) assert.equal(states[pmSuspension({...on,...changes})], name);
  // All combinations, including disconnects and reconnects, retain the previous control gate.
  const bits = ['running','trainerConnected','trainerReconnecting','meterConnected','meterReconnecting','canErg','freeLike','ramp'];
  for (const mode of ['trainer','meter','match']) for (let mask=0;mask<2**bits.length;mask++) {
    const x={mode,started:true,...Object.fromEntries(bits.map((k,i)=>[k,!!(mask&(1<<i))]))};
    const old = mode==='match' && x.running && x.trainerConnected && x.canErg && !x.trainerReconnecting &&
      x.meterConnected && !x.meterReconnecting && !x.freeLike && !x.ramp;
    assert.equal(pmSuspension(x)===null, old);
  }
  const { DICTIONARIES } = await import('../ui/js/i18n/index.js');
  for(const dict of Object.values(DICTIONARIES)) for(const state of states) assert.ok(dict[`pmState.${state}`]);
});

test('suspension states export to CSV and do not enter tracking-only error figures', async () => {
  const { states } = await import('../ui/js/ride/pm-diagnostics.js');
  const rows = states.map((_,pmState)=>({t:pmState,tp:120,p2:123,pmCommand:120,pmCorrection:0,pmState}));
  const r = report(rows);
  assert.equal(r.count, states.length);
  assert.equal(r.valid, 3);
  assert.equal(r.mae, 3);
  assert.match(csv(rows), /ramp-native-erg/);
  assert.match(csv(rows), /meter-disconnected/);
  assert.equal(r.events.at(-1).state,'trainer-reconnecting');
});

test('requested Auto selection persists separately from the fixed effective mode', () => {
  const ride={requestedPowerMode:'auto',powerMode:'match',w:{segments:[{duration:10}]},
    match:new PowerMatch(),samples:[{t:0,seg:0,pmState:3},{t:1,seg:0,pmState:10}]};
  const saved=JSON.parse(JSON.stringify(makeReview(ride,{}, {ftp:210,zones:[55,75,90,105]})));
  assert.ok(validReview(saved));
  assert.equal(saved.context.requestedPowerMode,'auto');
  assert.equal(saved.context.powerMode,'match');
  assert.equal(saved.samples[1].pmState,10);
  delete saved.context.requestedPowerMode;
  assert.ok(validReview(saved)); // old files cannot certify Auto selection
  saved.context.requestedPowerMode='bogus';
  assert.equal(validReview(saved),false);
});
