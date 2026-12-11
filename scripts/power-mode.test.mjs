import test from 'node:test';
import assert from 'node:assert/strict';
import { PowerMatch, primaryKey, primarySamples } from '../ui/js/ride/power-mode.js';
const input={target:250,trainer:250,meter:263,cadence:90,enabled:true,segment:0};
test('primary selection preserves raw data and missing values',()=>{const s=[{p:250,p2:263},{p:250,p2:null}];assert.equal(primaryKey(undefined),'power');assert.deepEqual(primarySamples(s,'match').map(x=>x.p),[263,null]);assert.equal(s[0].p,250);});
test('gradual correction converges for higher meter',()=>{const m=new PowerMatch();let cmd=250;for(let i=0;i<60;i++){const next=m.update({...input,trainer:cmd,meter:cmd*1.05,now:i*1000});assert.ok(Math.abs(next-cmd)<=2);cmd=next;}assert.ok(cmd>=237&&cmd<=240);});
test('correction bounded in both directions',()=>{for(const delta of [-100,100]){const m=new PowerMatch();let cmd=250;for(let i=0;i<60;i++)cmd=m.update({...input,trainer:cmd,meter:cmd+delta,now:i*1000});assert.ok(cmd>=225&&cmd<=275);}});
test('dropout, low cadence, disabled and segment changes reset',()=>{for(const change of [{meter:null},{cadence:40},{enabled:false},{segment:1}]){const m=new PowerMatch();for(let i=0;i<10;i++)m.update({...input,now:i*1000});assert.equal(m.update({...input,...change,now:10000}),250);assert.equal(m.active,false);}});

test('auto resolves fresh zero and positive power, and requires ERG for matching', async()=>{
 const {resolvePowerMode}=await import('../ui/js/ride/power-mode.js');
 for(const [trainer,meter,canErg,want] of [[0,0,true,'match'],[200,null,true,'trainer'],[null,0,false,'meter'],[200,210,false,'meter'],[null,null,true,null]]) assert.equal(resolvePowerMode('auto',{trainer,meter,canErg}),want);
 assert.equal(resolvePowerMode('trainer',{trainer:null,meter:210,canErg:true}),'trainer');
});
