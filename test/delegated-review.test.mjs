import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {openWorkspaceStore} from '../src/workspaces.mjs';
import {executeOwnerReview,runKey} from '../src/delegated-review.mjs';
import {checkOrganisationGrant,SYNTHETIC_ORG_SCOPE} from '../src/org-delegation.mjs';
import {createPostgresStorage} from '../src/postgres-storage.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
const tenant='1'.repeat(40),agent='did:t3n:'+'2'.repeat(40),owner='did:t3n:'+'3'.repeat(40),org='did:t3n:'+'4'.repeat(40);
const env={T3N_OWNER_DELEGATED_ENABLED:'1',T3N_PILOT_ORG_DID:org,T3N_PILOT_AGENT_DID:agent,T3N_PILOT_OWNER_DID:owner,
 T3N_PILOT_CONTRACT:'z:'+tenant+':intentsync-private-review',T3N_PRIVATE_REFERENCE:randomUUID()};
const timestamp=1700000000000,digest='a'.repeat(64);
function opts(journal,overrides={}){
 const scope={...env,T3N_PRIVATE_REFERENCE:randomUUID()};
 const proof={contractExecuted:true,delegatedInvocationAccepted:true,reference:scope.T3N_PRIVATE_REFERENCE,paymentExecuted:false,
  syntheticOnly:true,countsTowardAdoption:false,ownerDidHash:hash(owner),agentDidHash:hash(agent),
  contract:{name:env.T3N_PILOT_CONTRACT,version:'0.1.0',sha256:digest},invocationWindow:{startedAtMs:timestamp,completedAtMs:timestamp+1}};
 const o={env:scope,workspace:randomUUID(),authenticatedOwner:{},storage:{requireReady:async()=>journal},now:()=>timestamp,
  grant:async p=>{assert.equal(p.readOnly,true);return {memberGrantVerified:true,grantExpiresAt:timestamp/1000+3600};},
  prepare:async()=>({deployment:{auth:{},digest},mapAclVerified:true}),orgCheck:async()=>({organisationGrantVerified:true}),
  invoke:async()=>proof,audit:async()=>{throw Error('log not available');},...overrides};
 return {o,proof};
}
test('a durable claim precedes exactly one invocation, survives reopening and is workspace-scoped',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'intentsync-pilot-'));const file=join(dir,'db.sqlite');let db=openWorkspaceStore(file);
 try{
  const {o,proof}=opts(db);let calls=0;
  o.invoke=async()=>{calls++;assert.equal(db.getPilotRun(o.workspace,runKey(o.env)).status,'pending');await new Promise(r=>setTimeout(r,20));return proof;};
  const result=await Promise.all([executeOwnerReview(o),executeOwnerReview(o)]);
  assert.equal(calls,1);assert.ok(result.some(r=>r.status==='completed'));assert.equal(db.listPilotRuns(o.workspace).length,1);
  assert.equal(db.listPilotRuns(randomUUID()).length,0);
  db.close();db=openWorkspaceStore(file);o.storage={requireReady:async()=>db};
  const restored=await executeOwnerReview(o);assert.equal(restored.status,'completed');assert.equal(restored.delegatedInvocationVerified,true);
  assert.equal(restored.countsTowardAdoption,false);assert.equal(calls,1);
  await assert.rejects(executeOwnerReview({...o,workspace:randomUUID()}),/claim already exists/);
 }finally{db.close();await rm(dir,{recursive:true,force:true});}
});
test('missing grants and unavailable storage block execution; uncertain result is never repeated',async()=>{
 const db=openWorkspaceStore(':memory:');try{
  const {o}=opts(db);let calls=0;o.invoke=async()=>{calls++;throw Error('lost response secret');};
  await assert.rejects(executeOwnerReview({...o,orgCheck:async()=>({organisationGrantVerified:false})}),/organisation administrator/);
  await assert.rejects(executeOwnerReview({...o,grant:async()=>({memberGrantVerified:false})}),/owner delegation/);
  await assert.rejects(executeOwnerReview({...o,storage:{requireReady:async()=>{throw Error('unavailable');}}}),/unavailable/);
  assert.equal(calls,0);assert.equal(db.listPilotRuns(o.workspace).length,0);
  const result=await executeOwnerReview(o);assert.equal(result.status,'unconfirmed');assert.equal(result.contractExecuted,false);
  assert.ok(!JSON.stringify(result).includes('secret'));
  assert.equal((await executeOwnerReview(o)).status,'unconfirmed');assert.equal(calls,1);
 }finally{db.close();}
});
test('a correlated response is saved before the optional log; only an unambiguous metadata match is corroborated',async()=>{
 const db=openWorkspaceStore(':memory:');try{
  const {o,proof}=opts(db);
  o.audit=async()=>{assert.equal(db.getPilotRun(o.workspace,runKey(o.env)).status,'completed');return {completeWithinSessionScope:true,matched:1,outcomes:{success:1,denied:0,error:0},
   entries:[{sequence:9,hash:digest,timestampMs:timestamp,outcome:'success'}],ownerDidHash:proof.ownerDidHash,agentDidHash:proof.agentDidHash,contract:proof.contract.name};};
  const r=await executeOwnerReview(o);assert.equal(r.activityLogReconciled,true);assert.equal(r.audit.correlatesExactReference,false);assert.equal(db.listPilotRuns(o.workspace)[0].activityLogReconciled,true);
 }finally{db.close();}
});
test('crash after claim and a mismatched response cannot become verified execution',async()=>{
 const db=openWorkspaceStore(':memory:');try{
  const {o,proof}=opts(db);let calls=0;const key=runKey(o.env);
  db.claimPilotRun(o.workspace,key,{id:key,status:'pending',createdAt:new Date(timestamp).toISOString()});
  o.invoke=async()=>{calls++;return proof;};
  assert.equal((await executeOwnerReview(o)).status,'pending');assert.equal(calls,0);
  const b=opts(db);b.o.invoke=async()=>({...b.proof,reference:randomUUID()});
  assert.equal((await executeOwnerReview(b.o)).status,'unconfirmed');
 }finally{db.close();}
});
test('organisation grant administrator readback is separate, narrow and never replaces a broad grant',async()=>{
 const grant={grantee:agent,contract_id:env.T3N_PILOT_CONTRACT,function:'review',scopes:[{path:SYNTHETIC_ORG_SCOPE,access:['read']}]};let grants=[],writes=0,admin=true,member=true,writeError=null;
 const auth={trustAnchorConfigured:true,did:{value:'did:t3n:'+tenant},client:{},sdk:{getNodeUrl:()=> 'https://node.testnet.t3n.terminal3.io',
  createOrgDataClientFromSession:()=>({amIAdmin:async()=>admin,listAgents:async()=>({agents:member?[{did:agent}]:[]}),getDelegation:async()=>({contract_id:env.T3N_PILOT_CONTRACT,grants,grantee_kinds:{[agent]:'agent'}}),
   addDelegationGrants:async p=>{assert.deepEqual(p,{orgDid:org,grants:[grant]});writes++;if(writeError)throw writeError;grants=[grant];}})}};
 assert.equal((await checkOrganisationGrant({env,auth})).organisationGrantVerified,false);assert.equal(writes,0);
 assert.equal((await checkOrganisationGrant({env,auth,confirmGrant:true})).organisationGrantVerified,true);assert.equal(writes,1);
 assert.equal((await checkOrganisationGrant({env,auth,confirmGrant:true})).organisationGrantVerified,true);assert.equal(writes,1);
 for(const invalid of [
  {...grant,function:'*'},{...grant,scopes:[]},{...grant,scopes:[{path:'*',access:['read']}]},
  {...grant,scopes:[{path:SYNTHETIC_ORG_SCOPE,access:['read','write']}]},
  {...grant,scopes:[...grant.scopes,{path:'profile',access:['read']}]},
  {...grant,scopes:[{path:'profile/email',access:['read']}]}
 ]){
  grants=[invalid];assert.equal((await checkOrganisationGrant({env,auth})).organisationGrantVerified,false);
  await assert.rejects(checkOrganisationGrant({env,auth,confirmGrant:true}),{stage:'existing_organisation_grant_reconcile'});assert.equal(writes,1);
 }
 grants=[];member=false;
 await assert.rejects(checkOrganisationGrant({env,auth,confirmGrant:true}),{stage:'organisation_agent_membership_unconfirmed'});assert.equal(writes,1);
 member=true;writeError=Object.assign(Error('secret provider detail'),{detail:'InvalidGrant: scopes must not be empty'});
 await assert.rejects(checkOrganisationGrant({env,auth,confirmGrant:true}),{stage:'organisation_grant_scope_required'});assert.equal(writes,2);
 admin=false;await assert.rejects(checkOrganisationGrant({env,auth}),{stage:'organisation_admin_unconfirmed'});
});
test('real PostgreSQL serializes concurrent claims and preserves evidence across connections',{skip:!process.env.INTENTSYNC_TEST_DATABASE_URL},async()=>{
 const url=process.env.INTENTSYNC_TEST_DATABASE_URL;assert.equal(new URL(url).pathname,'/intentsync_test');
 const a=createPostgresStorage({url}),b=createPostgresStorage({url});const workspace=randomUUID(),key=hash(randomUUID());
 const payload={id:key,createdAt:new Date(timestamp).toISOString(),status:'pending'};
 const pg=(await import('pg')).default,pool=new pg.Pool({connectionString:url});
 try{
  const x=await a.requireReady(),y=await b.requireReady();
  assert.deepEqual((await Promise.all([x.claimPilotRun(workspace,key,payload),y.claimPilotRun(workspace,key,payload)])).sort(),[false,true]);
  assert.equal((await y.getPilotRun(workspace,key)).status,'pending');
  assert.equal(await y.getPilotRun(randomUUID(),key),null);
  assert.equal(await x.finishPilotRun(workspace,key,{...payload,status:'completed'}),true);
  assert.equal(await y.finishPilotRun(workspace,key,{...payload,status:'unconfirmed'}),false);
  assert.equal((await y.listPilotRuns(workspace))[0].status,'completed');
 }finally{await pool.query('DELETE FROM public.intentsync_pilot_runs WHERE id=$1',[key]);await pool.end();await a.close();await b.close();}
});
