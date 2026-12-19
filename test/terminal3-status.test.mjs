import {test} from 'node:test';
import assert from 'node:assert/strict';
import {terminal3Status} from '../src/terminal3-status.mjs';
test('missing credentials do not call provider',async()=>{
 const r=await terminal3Status({key:'',probe:()=>{throw Error('unexpected');}});
 assert.equal(r.status,'not_configured');
 assert.equal(r.authenticated,false);
});
test('real adapter response is distinguished from contract execution',async()=>{
 const r=await terminal3Status({key:'test',probe:async()=>({environment:'sandbox',authenticated:true,available:'100',contractExecuted:true})});
 assert.equal(r.authenticated,true);
 assert.equal(r.contractExecuted,false);
});
test('provider errors never expose credentials',async()=>{
 const r=await terminal3Status({key:'secret',probe:async()=>{throw Error('secret');}});
 assert.equal(r.status,'unavailable');
 assert.ok(!JSON.stringify(r).includes('secret'));
});
