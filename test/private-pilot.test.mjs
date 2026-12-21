import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {privateArtifact,inspectPrivateContext,inspectPrivateMap,provisionPrivate} from '../src/private-release.mjs';
import {ownerPrivateOperation,grantPrivateReview,checkPrivatePilot,runPrivatePilot} from '../src/private-pilot.mjs';
const tenant='did:t3n:'+'1'.repeat(40),owner='did:t3n:'+'2'.repeat(40),agent='did:t3n:'+'3'.repeat(40);
const name='z:'+'1'.repeat(40)+':intentsync-private-review',reference='9e3c4abc-4f00-4d2a-9be4-6e7864e1f013';
const digest='a'.repeat(64),version='0.1.0',id=42;
const env={T3N_API_KEY:'tenant-test',T3N_PILOT_OWNER_KEY:'owner-test',T3N_PILOT_OWNER_DID:owner,T3N_PILOT_AGENT_DID:agent,
 T3N_PILOT_CONTRACT:name,T3N_PRIVATE_REFERENCE:reference,T3N_PRIVATE_CONTRACT_ID:String(id)};
const output={schema:'intentsync.private-review.v1',reference,decision:'review_required',route:'escalate_exception',policySource:'owner_asserted',paymentExecuted:false};
const acl={visibility:'private',readers:{only:[id]},writers:{only:[id]}};
const artifact=async()=>({bytes:Buffer.from('test'),digest,version});
test('bundle provenance must match the OCI source revision and actual component digest',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'private-artifact-'));
 try{
  const root=pathToFileURL(dir+'/'), rev='b'.repeat(40),bytes=Buffer.from([0,97,115,109,13,0,1,0]);
  const sha=createHash('sha256').update(bytes).digest('hex');
  await writeFile(join(dir,'manifest.json'),JSON.stringify({contract:'intentsync-private-review',version,file:'intentsync_private_review.wasm',sha256:sha,sourceCommit:rev,validationRunId:1}));
  await writeFile(join(dir,'intentsync_private_review.wasm'),bytes);
  const revisionPath=join(dir,'revision');await writeFile(revisionPath,rev);
  assert.equal((await privateArtifact({root,revisionPath})).digest,sha);
  await writeFile(revisionPath,'c'.repeat(40));
  await assert.rejects(privateArtifact({root,revisionPath}),e=>e.stage==='private_release_revision_mismatch');
  await writeFile(revisionPath,rev);
  await writeFile(join(dir,'intentsync_private_review.wasm'),Buffer.concat([bytes,Buffer.from([1])]));
  await assert.rejects(privateArtifact({root,revisionPath}),/digest mismatch/i);
 }finally{await rm(dir,{recursive:true,force:true});}
});
function fixture({existing=false,badDigest=false,mapError=false,mapStatus=acl}={}){
 let saved=existing,calls=[];
 const sdk={getNodeUrl:()=> 'https://cn-api.sg.testnet.t3n.terminal3.io',TenantClient:class{
  tenant={me:async()=>{}};
  contracts={versions:async()=>saved?[{name,version,wasm_sha256:badDigest?'b'.repeat(64):digest}]:[],
   register:async args=>{calls.push(['register',args]);saved=true;return {name,contract_id:id}}};
  maps={getStatus:async()=>mapStatus,create:async args=>{calls.push(['create',args]);if(mapError)throw Error('uncertain')}};
 }};
 return {calls,options:{artifact,session:async()=>({did:{value:tenant},sdk,client:{},trustAnchorConfigured:true})}};
}
test('explicit registration reconciles remote digest before private map creation using returned contract ID',async()=>{
 const f=fixture();
 const result=await provisionPrivate({confirm:version,...f.options});
 assert.equal(result.contractId,id);assert.equal(result.artifactMatches,true);assert.equal(result.mapCreateAccepted,true);assert.equal(result.mapAclVerified,false);
 assert.deepEqual(f.calls[1],['create',{tail:'intentsync-private-review',...acl}]);
});
test('existing release or mismatched digest cannot create a map',async()=>{
 for(const opts of [{existing:true},{badDigest:true}]){
  const f=fixture(opts);await assert.rejects(provisionPrivate({confirm:version,...f.options}));
  assert.equal(f.calls.filter(([n])=>n==='create').length,0);
 }
});
test('uncertain map creation is returned as reconciliation required; registration is not repeated',async()=>{
 const f=fixture({mapError:true});const report=await provisionPrivate({confirm:version,...f.options});
 assert.equal(report.reconciliationRequired,true);assert.equal(report.mapCreateAccepted,false);assert.equal(report.contractId,id);assert.equal(f.calls.length,2);
});
test('owner credentials are separate, self calls omit pii_did and review/forget pass only reference',async()=>{
 const calls=[];const session=async opts=>{assert.equal(opts.key,'owner-test');return {did:{value:owner},trustAnchorConfigured:true,client:{getUsage:async()=>({balance:{available:1}}),executeAndDecode:async req=>{calls.push(req);return req.function_name==='store'?{stored:true,reference}:req.function_name==='forget'?{deleted:true,reference}:output}}}};
 for(const mode of ['store','review','forget'])assert.equal((await ownerPrivateOperation(mode,{env,artifact,session})).contractExecuted,true);
 assert.equal(calls[0].input.amountCents,1200000);assert.ok(calls.every(req=>!Object.hasOwn(req,'pii_did')));
 assert.deepEqual(calls[1].input,{reference});assert.deepEqual(calls[2].input,{reference});
 await assert.rejects(ownerPrivateOperation('store',{env,artifact,session:async()=>({did:{value:tenant},trustAnchorConfigured:true})}),e=>e.stage==='owner_identity_mismatch');
});
test('private grant rejects existing other function grants rather than broadening permissions',async()=>{
 let writes=0;
 const session=async()=>({did:{value:owner},trustAnchorConfigured:true,client:{getMemberDelegation:async()=>({grants:[{grantee:agent,contract_id:name,function:'store'}]}),updateMemberDelegation:async()=>{writes++}}});
 await assert.rejects(grantPrivateReview({env,artifact,session}),e=>e.stage==='existing_delegation_reconcile');assert.equal(writes,0);
});
const pilot=({map=acl,result=output,artifactMatches=true}={})=>{
 const calls=[];return {calls,opts:{env,verify:async()=>({name,version,digest,artifactMatches,tenant:{maps:{getStatus:async()=>map}},auth:{did:{value:tenant},sdk:{invoke:async req=>{calls.push(req);return result}}}}),
  resolveAgent:async()=>({did:agent,baseUrl:'https://cn-api.sg.testnet.t3n.terminal3.io',apiKey:'t3n_key_test.test'})}};
};
test('operator readiness verifies the configured map and agent without executing or claiming authorization',async()=>{
 const p=pilot();const check=await checkPrivatePilot(p.opts);
 assert.equal(check.operatorChecksPassed,true);assert.equal(check.mapAclVerified,true);
 assert.equal(check.contractExecuted,false);assert.equal(check.ownerGrantVerified,false);
 assert.equal(check.organisationGrantVerified,false);assert.equal(check.countsTowardAdoption,false);
 assert.equal(p.calls.length,0);assert.ok(!JSON.stringify(check).includes(owner));
 assert.ok(!JSON.stringify(check).includes('t3n_key_test'));
});
test('readiness refuses malformed contract ID and same identity before remote calls',async()=>{
 const p=pilot();let verified=0;const verify=async()=>{verified++;return p.opts.verify();};
 for(const changes of [{T3N_PRIVATE_CONTRACT_ID:'0x2a'},{T3N_PRIVATE_CONTRACT_ID:'0'},{T3N_PILOT_AGENT_DID:owner}]){
  await assert.rejects(checkPrivatePilot({...p.opts,verify,env:{...env,...changes}}));
 }
 assert.equal(verified,0);assert.equal(p.calls.length,0);
});
test('operator check fails closed when fetched map ACL is broad or wrong agent identity',async()=>{
 const p=pilot({map:{...acl,writers:{only:[id,43]}}});
 await assert.rejects(checkPrivatePilot(p.opts),e=>e.stage==='private_map_acl_unconfirmed');
 const q=pilot();await assert.rejects(checkPrivatePilot({...q.opts,resolveAgent:async()=>({did:owner})}),e=>e.stage==='agent_identity_mismatch');
 assert.equal(p.calls.length+q.calls.length,0);
});
test('owner can check missing or present exact grant without writing, running review or claiming org authorization',async()=>{
 let reads=0,writes=0;const grants=[];
 const session=async()=>({did:{value:owner},trustAnchorConfigured:true,client:{getMemberDelegation:async()=>{reads++;return {grants};},updateMemberDelegation:async()=>{writes++;}}});
 const opts={env,artifact,session,now:()=>1800000000,readOnly:true};
 assert.equal((await grantPrivateReview(opts)).memberGrantVerified,false);
 grants.push({grantee:agent,contract_id:name,version_req:'=0.1.0',function:'review',scopes:[],allowed_hosts:[],window:{valid_from_secs:1800000000,valid_until_secs:1800003600}});
 const report=await grantPrivateReview(opts);assert.equal(report.memberGrantVerified,true);assert.equal(report.organisationGrantVerified,false);
 grants[0].window.valid_until_secs=1799999999;
 await assert.rejects(grantPrivateReview(opts),e=>e.stage==='existing_delegation_reconcile');
 assert.equal(reads,3);assert.equal(writes,0);
});
test('delegated private invocation discloses reference only and stores no claimed traction',async()=>{
 const p=pilot();const proof=await runPrivatePilot(p.opts);
 assert.deepEqual(p.calls[0].request,{contract_id:name,contract_version:version,function_name:'review',pii_did:owner,input:{reference}});
 assert.equal(proof.privateVaultUsed,true);assert.equal(proof.countsTowardAdoption,false);assert.equal(proof.paymentExecuted,false);
 assert.equal(proof.activityLogReconciled,false);assert.ok(proof.invocationWindow.startedAtMs<=proof.invocationWindow.completedAtMs);
 assert.ok(!JSON.stringify(proof).includes('t3n_key_test'));assert.ok(!JSON.stringify(proof).includes(owner));
});
test('ACL or artifact mismatch blocks invocation; private fields or wrong reference prevent evidence',async()=>{
 for(const option of [{map:{...acl,readers:{only:[id,43]}}},{artifactMatches:false}]){
  const p=pilot(option);await assert.rejects(runPrivatePilot(p.opts));assert.equal(p.calls.length,0);
 }
 for(const result of [{...output,amountCents:1200000},{...output,reference:'incorrect'},{...output,paymentExecuted:true}]){
  const p=pilot({result});await assert.rejects(runPrivatePilot(p.opts),e=>e.stage==='private_review_response_unconfirmed');
 }
});

test('live status-only map inspection confirms active lifecycle without inventing ACLs',async()=>{
 const f=fixture({existing:true,mapStatus:'active'});
 const report=await inspectPrivateMap(f.options);
 assert.equal(report.mapStatus,'active');assert.equal(report.mapActive,true);
 assert.equal(report.mapAclReadable,false);assert.equal(report.mapAclVerified,false);
 assert.equal(report.visibility,null);assert.equal(report.readers,null);assert.equal(report.writers,null);
 assert.equal(report.contractExecuted,false);assert.equal(f.calls.length,0);
});
test('unknown map lifecycle is not interpreted as active or ACL metadata',async()=>{
 for(const mapStatus of ['disabled','unknown',null,[]]){
  const f=fixture({existing:true,mapStatus});await assert.rejects(inspectPrivateMap(f.options),e=>e.stage==='private_map_status_unconfirmed');
 }
});
test('normal readiness and invocation both fail closed against status-only response',async()=>{
 const p=pilot({map:'active'});
 await assert.rejects(checkPrivatePilot(p.opts),e=>e.stage==='private_map_acl_readback_unavailable');
 await assert.rejects(runPrivatePilot(p.opts),e=>e.stage==='private_map_acl_readback_unavailable');
 assert.equal(p.calls.length,0);
});
test('synthetic check gives scoped acknowledgement challenge without claiming ACLs or execution',async()=>{
 const p=pilot({map:'active'});
 const report=await checkPrivatePilot({...p.opts,syntheticStatusCheck:true});
 assert.equal(report.mapStatus,'active');assert.equal(report.mapAclVerified,false);
 assert.equal(report.operatorChecksPassed,false);assert.equal(report.syntheticConfirmationRequired,true);
 assert.match(report.syntheticConfirmation,/^[a-f0-9]{64}$/);assert.equal(report.realDataAllowed,false);
 assert.equal(report.contractExecuted,false);assert.equal(report.countsTowardAdoption,false);assert.equal(p.calls.length,0);
 assert.ok(!JSON.stringify(report).includes(owner));assert.ok(!JSON.stringify(report).includes(reference));
 const proof=await runPrivatePilot({...p.opts,syntheticMapConfirmation:report.syntheticConfirmation});
 assert.equal(proof.mapAclVerified,false);assert.equal(proof.mapProvisioningAcknowledged,true);
 assert.equal(proof.syntheticOnly,true);assert.equal(proof.countsTowardAdoption,false);
 assert.equal(proof.aclEvidence,'operator_acknowledged_provisioning_status_only');
 assert.equal(proof.paymentExecuted,false);assert.equal(p.calls.length,1);
 assert.deepEqual(p.calls[0].request.input,{reference});
});
test('synthetic confirmation does not allow other references, IDs, artifact digests, broad ACLs or inactive maps',async()=>{
 const p=pilot({map:'active'});
 const {syntheticConfirmation}=await checkPrivatePilot({...p.opts,syntheticStatusCheck:true});
 for(const overrides of [{T3N_PRIVATE_REFERENCE:'be3c4abc-4f00-4d2a-9be4-6e7864e1f013'},{T3N_PRIVATE_CONTRACT_ID:'43'}]){
  await assert.rejects(runPrivatePilot({...p.opts,env:{...env,...overrides},syntheticMapConfirmation:syntheticConfirmation}),e=>e.stage==='synthetic_confirmation_mismatch');
 }
 await assert.rejects(runPrivatePilot({...p.opts,verify:async()=>({...await p.opts.verify(),digest:'c'.repeat(64)}),syntheticMapConfirmation:syntheticConfirmation}),e=>e.stage==='synthetic_confirmation_mismatch');
 await assert.rejects(runPrivatePilot({...p.opts,syntheticMapConfirmation:'0'.repeat(64)}),e=>e.stage==='synthetic_confirmation_mismatch');
 await assert.rejects(runPrivatePilot({...p.opts,syntheticMapConfirmation:'not a challenge'}),e=>e.stage==='invalid_synthetic_confirmation');
 for(const map of ['disabled',{...acl,readers:{only:[id,43]}}]){
  const q=pilot({map});await assert.rejects(runPrivatePilot({...q.opts,syntheticMapConfirmation:syntheticConfirmation}),e=>e.stage==='private_map_acl_unconfirmed');
  assert.equal(q.calls.length,0);
 }
 assert.equal(p.calls.length,0);
});
