import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sandboxUsage} from '../src/terminal3.mjs';
test('missing credentials fail closed',async()=>assert.rejects(sandboxUsage({key:''})));
test('mock SDK authenticates before usage',async()=>{
 const calls=[];
 const sdk={setEnvironment:e=>calls.push(e),eth_get_address:()=> 'address',loadWasmComponent:async()=>({}),metamask_sign:()=>()=>{},createEthAuthInput:a=>a,T3nClient:class{async handshake(){calls.push('handshake')}async authenticate(){calls.push('authenticate')}async getUsage(){calls.push('usage');return {balance:{available:20}}}}};
 const result=await sandboxUsage({key:'mock',load:async()=>sdk});
 assert.deepEqual(calls,['sandbox','handshake','authenticate','usage']);
 assert.equal(result.available,'20');assert.equal(result.contractExecuted,false);
});
