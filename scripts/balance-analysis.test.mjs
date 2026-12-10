import test from 'node:test';
import assert from 'node:assert/strict';
import {balanceStats,balanceAnalysis} from '../ui/js/ride/balance-analysis.js';
test('weighted endpoints and missing readings',()=>{const b=balanceStats([{p2:100,b2:0},{p2:300,b2:100},{p2:100,b2:null},{p2:0,b2:50},{p2:100,b2:101}]);assert.equal(b.left,75);assert.equal(b.count,2);assert.equal(b.eligible,4);assert.equal(b.coverage,50);});
test('no eligible power is unknown',()=>{assert.equal(balanceStats([{p2:0,b2:50}]).coverage,null);assert.equal(balanceStats([{p2:100,b2:null}]).left,null);});
test('recorded zones, cadence and half drift',()=>{const b=balanceAnalysis([{p2:100,b2:40,c:60},{p2:200,b2:60,c:100}],200,[55,75,90,105]);assert.equal(b.power[0].left,40);assert.equal(b.power[3].left,60);assert.equal(b.cadence[1].left,40);assert.equal(b.cadence[4].left,60);assert.equal(b.drift,20);});
