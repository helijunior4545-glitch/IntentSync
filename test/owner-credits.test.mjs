import {test} from 'node:test';
import assert from 'node:assert/strict';
import {meteredOwnerCall} from '../src/owner-credits.mjs';
import {ownerEnrollment} from '../src/owner-enrollment.mjs';

for(const available of [0,'0',null,-1,1.2,'bad']){
 test('no dispatch for balance '+available,async()=>{
  let calls=0;
  const client={getUsage:async()=>({balance:{available}})};
  await assert.rejects(meteredOwnerCall(client,'owner_store',()=>calls++),
   e=>e.report.reason===(String(available)==='0'?'insufficient_credits':'balance_unavailable'));
  assert.equal(calls,0);
 });
}
test('only typed credit denials are classified as blocked after dispatch',async()=>{
 const client={getUsage:async()=>({balance:{available:12}})};
 for(const name of ['InsufficientCreditError','RpcError']){
  const invoke=()=>{throw Object.assign(Error('secret'),{name})};
  await assert.rejects(meteredOwnerCall(client,'owner_store',invoke),e=>
   e.stage==='owner_store'&&!!e.report===(name==='InsufficientCreditError')&&!JSON.stringify(e).includes('secret'));
 }
});
function fixture(){
 const did='did:t3n:'+'a'.repeat(40);
 const calls=[];
 const client={
  getUsage:async()=>({balance:{available:calls.includes('submit')?50:0}}),
  otpRequest:async()=>{calls.push('send');return {channel:'email'}},
  otpVerify:async()=>{calls.push('verify');return {did,channel:'email'}},
  submitUserInput:async input=>{assert.equal(input.becomeDevTenant,true);calls.push('submit');return {tenantAdmit:{status:'admitted'}}}
 };
 const run=(mode='enroll')=>ownerEnrollment({mode,env:{T3N_PILOT_OWNER_DID:did,T3N_PILOT_OWNER_KEY:'fake'},
  session:async()=>({client,did:{value:did},trustAnchorConfigured:true}),prompt:async(_,secret)=>secret?'012345':'user@example.org'});
 return {run,client,calls};
}
test('balance never enrolls, explicit enrollment checks balance again',async()=>{
 const {run,calls}=fixture();
 assert.equal((await run('balance')).availableCredits,'0');
 assert.deepEqual(calls,[]);
 assert.equal((await run()).availableCredits,'50');
 assert.deepEqual(calls,['send','verify','submit']);
});
test('RPC error does not leak details, retry OTP or submit profile',async()=>{
 const {run,client,calls}=fixture();
 client.otpVerify=async()=>{throw {httpStatus:-32602,detail:'012345 user@example.org'}};
 assert.deepEqual(await run(),{stage:'otp_verify',status:'blocked',reason:'rpc_invalid_params',retryAllowed:false});
 assert.deepEqual(calls,['send']);
});
test('merge requires separate user decision',async()=>{
 const {run,client,calls}=fixture();
 client.otpVerify=async()=>({mergeSuggestion:{}});
 assert.equal((await run()).reason,'identity_conflict');
 assert.deepEqual(calls,['send']);
});
test('no welcome grant does not imply a funded account',async()=>{
 const {run,client}=fixture();
 client.submitUserInput=async()=>({tenantAdmit:{status:'already-admitted'}});
 const report=await run();
 assert.equal(report.reason,'insufficient_credits');
 assert.equal(report.availableCredits,'0');
});
test('expired challenges stop before verification',async()=>{
 const {run,client,calls}=fixture();
 client.otpRequest=async()=>({channel:'email',expiresAtSec:1});
 assert.equal((await run()).reason,'expired');
 assert.deepEqual(calls,[]);
});
