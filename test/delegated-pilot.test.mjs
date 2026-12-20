import {test} from 'node:test';
import assert from 'node:assert/strict';
import {grantPilotReview,resolvePilotAgent,runDelegatedPilot} from '../src/delegated-pilot.mjs';

const owner='did:t3n:'+'1'.repeat(40),agent='did:t3n:'+'2'.repeat(40),tenant='did:t3n:'+'3'.repeat(40);
const name='z:'+'3'.repeat(40)+':intentsync-integrity';
const env={T3N_PILOT_OWNER_DID:owner,T3N_PILOT_AGENT_DID:agent,T3N_PILOT_CONTRACT:name,
 T3N_PILOT_OWNER_KEY:'owner-fixture',T3N_API_KEY:'tenant-fixture',T3N_PILOT_AGENT_API_KEY:'t3n_key_fixture.test-only'};
const deployment={name,version:'0.2.0',sha256:'a'.repeat(64)};
function agentSdk(returned=agent){
 return {setEnvironment:env=>assert.equal(env,'sandbox'),resolveTrustAnchor:async env=>{assert.equal(env,'testnet');return {fixture:true};},
  getNodeUrl:()=> 'https://cn-api.sg.testnet.t3n.terminal3.io',
  discoverWhoami:async opts=>{assert.equal(opts.apiKey,env.T3N_PILOT_AGENT_API_KEY);return {did:returned};}};
}
test('agent credential is resolved by Terminal 3 and must match configured DID',async()=>{
 const sdk=agentSdk();
 assert.equal((await resolvePilotAgent({sdk,env})).did,agent);
 await assert.rejects(resolvePilotAgent({sdk:agentSdk(owner),env}),e=>e.stage==='agent_identity_mismatch');
 await assert.rejects(resolvePilotAgent({sdk:{...sdk,getNodeUrl:()=> 'https://example.com'},env}),e=>e.stage==='unexpected_sandbox_node');
});
test('owner grant is exact, read back, expires in one hour and preserves unrelated grants',async()=>{
 const other={grantee:tenant,contract_id:name,function:'verify'};const grants=[other];let writes=0;
 const session=async ({key})=>{assert.equal(key,env.T3N_PILOT_OWNER_KEY);return {did:{value:owner},trustAnchorConfigured:true,client:{
  getMemberDelegation:async()=>({grants}),updateMemberDelegation:async grant=>{writes++;grants.push(grant);}
 }}};
 const options={env,session,now:()=>1800000000};
 const result=await grantPilotReview(options);
 assert.equal(result.memberGrantVerified,true);assert.equal(result.organisationGrantVerified,false);
 assert.deepEqual(grants,[other,{grantee:agent,contract_id:name,version_req:'=0.2.0',function:'review',scopes:[],allowed_hosts:[],window:{valid_from_secs:1800000000,valid_until_secs:1800003600}}]);
 assert.equal((await grantPilotReview(options)).alreadyGranted,true);assert.equal(writes,1);
});
test('owner mismatch and existing different grant are refused before mutation',async()=>{
 const client={getMemberDelegation:async()=>({grants:[{grantee:agent,contract_id:name,function:'*'}]}),updateMemberDelegation:async()=>assert.fail('must not overwrite')};
 await assert.rejects(grantPilotReview({env,session:async()=>({did:{value:owner},trustAnchorConfigured:true,client})}),e=>e.stage==='existing_delegation_reconcile');
 await assert.rejects(grantPilotReview({env,session:async()=>({did:{value:agent},trustAnchorConfigured:true,client})}),e=>e.stage==='owner_identity_mismatch');
});
test('delegated invocation uses the exact pinned contract, authenticated agent and selected owner',async()=>{
 let calls=0;const sdk={...agentSdk(),invoke:async ({apiKey,request})=>{
  calls++;assert.equal(apiKey,env.T3N_PILOT_AGENT_API_KEY);assert.equal(request.pii_did,owner);
  assert.equal(request.contract_id,name);assert.equal(request.contract_version,'0.2.0');assert.equal(request.function_name,'review');
  return {reviewId:request.input.reviewId,planDigest:request.input.planDigest,decision:'review_required',route:'escalate_exception'};
 }};
 const result=await runDelegatedPilot({env,session:async()=>({sdk,did:{value:tenant}}),verifyDeployment:async()=>deployment});
 assert.equal(calls,1);assert.equal(result.contractExecuted,true);assert.equal(result.delegatedInvocationAccepted,true);
 assert.equal(result.countsTowardAdoption,false);assert.equal(result.privateVaultUsed,false);
 assert.equal(JSON.stringify(result).includes(env.T3N_PILOT_AGENT_API_KEY),false);
});
test('delegated refusal, changed artifact or response mismatch never yields a proof or local fallback',async()=>{
 let calls=0;const sdk={...agentSdk(),invoke:async()=>{calls++;throw Error('refused');}};
 const options={env,session:async()=>({sdk,did:{value:tenant}}),verifyDeployment:async()=>deployment};
 await assert.rejects(runDelegatedPilot(options),e=>e.stage==='delegated_invocation');assert.equal(calls,1);
 await assert.rejects(runDelegatedPilot({...options,verifyDeployment:async()=>{throw Error('different artifact')}}),e=>e.stage==='registered_artifact');assert.equal(calls,1);
 sdk.invoke=async()=>({decision:'eligible_for_review'});
 await assert.rejects(runDelegatedPilot(options),e=>e.stage==='review_response');
});
