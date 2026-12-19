import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sandboxUsage,sandboxTrustPreflight,SandboxStageError} from '../src/terminal3.mjs';
const did={value:'did:t3n:'+'a'.repeat(40)};
const anchor={rtmr1_allowlist:['test-fixture-not-a-real-anchor']};

function mockSdk(calls,{resolver='legacy',trust=async()=>anchor,identity=did}={}){
 const sdk={
  setEnvironment:e=>calls.push(e),
  eth_get_address:()=> 'address',
  loadWasmComponent:async()=>({}),
  metamask_sign:()=>()=>{},
  createEthAuthInput:a=>a,
  T3nClient:class{
   constructor(options){assert.equal(options.trustAnchor,anchor);calls.push('client_setup')}
   async handshake(){calls.push('handshake')}
   async authenticate(){calls.push('authenticate');return identity}
   async getUsage(){calls.push('usage');return {balance:{available:20}}}
  }
 };
 if(resolver!=='missing')sdk[resolver==='modern'?'resolveTrustAnchor':'fetchTrustedManifest']=async env=>{assert.equal(env,'testnet');calls.push('trust_anchor');return trust()};
 return sdk;
}
const isStage=name=>e=>e instanceof SandboxStageError&&e.stage===name;
test('missing credentials fail closed',async()=>assert.rejects(sandboxUsage({key:''}),isStage('credentials_missing')));
for(const resolver of ['legacy','modern']){
 test(resolver+' verified manifest is required before handshake and authentication',async()=>{
  const calls=[];
  const result=await sandboxUsage({key:'mock',load:async()=>mockSdk(calls,{resolver})});
  assert.deepEqual(calls,['sandbox','trust_anchor','client_setup','handshake','authenticate','usage']);
  assert.equal(result.available,'20');assert.equal(result.contractExecuted,false);
 });
}
test('manifest unavailability fails closed without reaching client construction',async()=>{
 const calls=[];
 await assert.rejects(sandboxUsage({key:'mock',load:async()=>mockSdk(calls,{trust:async()=>{throw Error('secret material')}})}),isStage('trust_anchor'));
 assert.deepEqual(calls,['sandbox','trust_anchor']);
});
test('a missing SDK resolver or unsafe trust opt-out never authenticates',async()=>{
 for(const options of [{resolver:'missing'},{trust:async()=>({unsafe_trust_server:true})},{trust:async()=>undefined}]){
  const calls=[];
  await assert.rejects(sandboxUsage({key:'mock',load:async()=>mockSdk(calls,options)}),isStage('trust_anchor'));
  assert.ok(!calls.includes('client_setup'));
 }
});
test('trust-only preflight is independent of credentials and contract calls',async()=>{
 const calls=[];
 assert.deepEqual(await sandboxTrustPreflight({load:async()=>mockSdk(calls)}),{environment:'sandbox',trustAnchorVerified:true,authenticated:false,contractExecuted:false});
 assert.deepEqual(calls,['sandbox','trust_anchor']);
});
test('authentication must return a valid DID before querying usage',async()=>{
 const calls=[];
 await assert.rejects(sandboxUsage({key:'mock',load:async()=>mockSdk(calls,{identity:{value:'invalid'}})}),isStage('authentication'));
 assert.equal(calls.includes('usage'),false);
});
