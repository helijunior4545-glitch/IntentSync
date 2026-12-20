import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compilePayment} from '../src/payment-policy.mjs';
import {startReview,finalizeReview} from '../src/review-workflow.mjs';
import {sandboxReview,REVIEW_VERSION} from '../src/review-runtime.mjs';
import {retrieve} from '../src/evidence.mjs';

const facts={amountCents:100,limitCents:200,currency:'USD',invoiceVerified:true,vendorVerified:true};
const newReview=(extra={})=>startReview(compilePayment({...facts,...extra}),'structured');
const confirm=(w,mode='local')=>({id:w.id,planDigest:w.plan.digest,confirm:true,mode});
const env={T3N_API_KEY:'test',T3N_REVIEW_VERSION:REVIEW_VERSION};
const stored=async item=>item;

test('all three local decisions complete without transfer or queue update',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'review-'));
 try{
  for(const [extra,route] of [[{},'queue_for_finance_review'],[{amountCents:300},'escalate_exception'],[{invoiceVerified:false},'reject_request']]){
   const w=newReview(extra);const result=await finalizeReview(w,confirm(w),{dir,env:{}});
   assert.equal(result.status,'completed');assert.equal(result.receipt.outcome.route,route);
   assert.equal(result.receipt.paymentExecuted,false);assert.equal(result.receipt.externalQueueUpdated,false);assert.equal(result.receipt.internalCaseRecorded,true);assert.equal(result.receipt.confidential,false);
   assert.deepEqual(await retrieve(result.receipt.id,dir),result.receipt);
   assert.equal((await finalizeReview(w,confirm(w),{dir,env:{}})).receipt.id,result.receipt.id);
  }
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('digest, id, confirmation and runtime cannot be changed by caller',async()=>{
 const w=newReview();for(const patch of [{planDigest:'a'.repeat(64)},{id:'wrong'},{confirm:false},{mode:'shell'},{extra:true}]){
  await assert.rejects(finalizeReview(w,{...confirm(w),...patch},{record:stored}));
 }
 assert.equal(w.status,'awaiting_confirmation');
 await assert.rejects(finalizeReview(w,confirm(w,'terminal3'),{env:{},record:stored}));
});
test('remote quota checked before execution, repeated confirmation cannot re-execute',async()=>{
 const w=newReview();let calls=0;const remote=async()=>{calls++;return {runtime:'terminal3_sandbox',decision:w.plan.decision,route:'queue_for_finance_review',contractExecuted:true}};
 await assert.rejects(finalizeReview(w,confirm(w,'terminal3'),{env,remote,record:stored,authorizeRemote:()=>false}));
 const options={env,remote,record:stored};const result=await finalizeReview(w,confirm(w,'terminal3'),options);
 assert.equal(result.status,'completed');
 assert.equal((await finalizeReview(w,confirm(w,'terminal3'),options)).status,'completed');assert.equal(calls,1);
 await assert.rejects(finalizeReview(w,confirm(w),options));
});
test('remote failure is visible and never falls back to local completion',async()=>{
 const w=newReview();let writes=0;const result=await finalizeReview(w,confirm(w,'terminal3'),{env,remote:async()=>{throw Error('secret');},record:async()=>{writes++}});
 assert.equal(result.status,'failed');assert.match(result.failure,/no local fallback/);assert.equal(result.receipt,undefined);assert.equal(writes,0);
 await assert.rejects(finalizeReview(w,confirm(w,'terminal3'),{env,record:stored}));
});
test('parallel confirmation cannot execute twice',async()=>{
 const w=newReview();let finish;const gate=new Promise(resolve=>{finish=resolve});
 const first=finalizeReview(w,confirm(w),{record:async item=>{await gate;return item;}});
 await assert.rejects(finalizeReview(w,confirm(w),{record:stored}));finish();assert.equal((await first).status,'completed');
});
test('sandbox adapter pins own DID, version, review function and checks exact response',async()=>{
 const w=newReview();const did='did:t3n:'+'a'.repeat(40);let args;
 const {readFile}=await import('node:fs/promises');
 const manifest=JSON.parse(await readFile(new URL('../contracts/release/manifest.json',import.meta.url),'utf8'));
 const name='z:'+'a'.repeat(40)+':intentsync-integrity';
 const sdk={getNodeUrl:()=> 'mock',TenantClient:class{
  tenant={me:async()=>{}};
  contracts={versions:async()=>[{name,version:manifest.version,wasm_sha256:manifest.sha256}]};
 }};
 const session=async()=>({did:{value:did},sdk,trustAnchorConfigured:true,client:{executeAndDecode:async request=>{args=request;return {reviewId:w.id,planDigest:w.plan.digest,decision:w.plan.decision,route:'queue_for_finance_review'};}}});
 const result=await sandboxReview(w.plan,w.id,{env,session});
 assert.equal(args.contract_id,'z:'+'a'.repeat(40)+':intentsync-integrity');assert.equal(args.contract_version,REVIEW_VERSION);assert.equal(args.function_name,'review');
 assert.deepEqual(args.input.facts,w.plan.input);assert.equal(result.contractExecuted,true);
 assert.equal(result.registeredArtifactVerified,true);assert.equal(result.contract.sha256,manifest.sha256);
 const corrupt=async()=>({did:{value:did},sdk,trustAnchorConfigured:true,client:{executeAndDecode:async()=>({reviewId:w.id,planDigest:w.plan.digest,decision:'blocked',route:'reject_request'})}});
 await assert.rejects(sandboxReview(w.plan,w.id,{env,session:corrupt}),/did not match/);
 const mismatchedSdk={...sdk,TenantClient:class{tenant={me:async()=>{}};contracts={versions:async()=>[{name,version:manifest.version,wasm_sha256:'b'.repeat(64)}]}}};
 await assert.rejects(sandboxReview(w.plan,w.id,{env,session:async()=>({...await session(),sdk:mismatchedSdk,client:{executeAndDecode:async()=>assert.fail('must not execute mismatched artifact')}})}),/does not match/);
});
test('receipt write failure is not reported as successful execution',async()=>{
 const w=newReview();const result=await finalizeReview(w,confirm(w),{record:async()=>{throw Error('disk unavailable')}});
 assert.equal(result.status,'failed');assert.equal(result.receipt,undefined);
});

test('agent extraction, clarification and confirmed receipt use the same deterministic policy',async()=>{
 const {reason}=await import('../src/intent-compiler.mjs');
 const {clarify}=await import('../src/conversation.mjs');
 const partial=await reason('Review USD 1',{key:'fake',model:'fake',request:async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({operation:'payment_review',facts:{amountCents:100,currency:'USD',limitCents:null,invoiceVerified:null,vendorVerified:null}})}}]})})});
 assert.equal(partial.state,'clarification_required');assert.equal(partial.questions.length,3);
 const complete=clarify(partial,{limitCents:200,invoiceVerified:true,vendorVerified:true});
 const w=startReview(complete.plan,'agent');
 const result=await finalizeReview(w,confirm(w),{record:stored,env:{}});
 assert.equal(result.status,'completed');assert.equal(result.receipt.outcome.decision,'eligible_for_review');
});
