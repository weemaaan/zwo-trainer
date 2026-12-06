import test from 'node:test';
import assert from 'node:assert/strict';
import {dualAnalysis} from '../ui/js/ride/dual-analysis.js';
const ride=(n,p=200,p2=210)=>Array.from({length:n},(_,t)=>({t,p,p2}));
test('constant power and historical FTP',()=>{const d=dualAnalysis(ride(3600),200);assert.equal(d.trainer.np,200);assert.equal(d.trainer.tss,100);assert.equal(d.meter.curve.at(-1),210);assert.equal(d.pair.percent,5);});
test('zeros count, missing data does not',()=>{const d=dualAnalysis([{t:0,p:0,p2:20},{t:1,p:100,p2:null}],200);assert.equal(d.trainer.average,50);assert.equal(d.meter.coverage,50);assert.equal(d.pair.watts,20);assert.equal(d.pair.percent,null);});
test('gaps and seeks break windows',()=>{const s=ride(60);s[29].p2=null;s[45].t=99;const d=dualAnalysis(s,200);assert.equal(d.meter.np,null);assert.equal(d.meter.tss,null);assert.equal(d.meter.curve[2],null);});
test('drift at matching loads only',()=>{const s=ride(240);for(const x of s.slice(180))x.p2=220;assert.equal(dualAnalysis(s,200).drift,5);for(const x of s.slice(180))x.p=300;assert.equal(dualAnalysis(s,200).drift,null);});
test('all zero and absent meter',()=>{const d=dualAnalysis(ride(60,0,null),200);assert.equal(d.trainer.np,0);assert.equal(d.trainer.tss,0);assert.equal(d.meter.average,null);assert.equal(d.pairedCoverage,0);});
