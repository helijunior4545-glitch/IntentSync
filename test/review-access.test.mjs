import {test} from 'node:test';
import assert from 'node:assert/strict';
import {manageReviewAccess,privateIdentities} from '../src/review-access.mjs';
const did=n=>'did:t3n:'+n.repeat(40);
const owner=did('1'),agent=did('2'),tenant=did('3');
const contract='z:'+'3'.repeat(40)+':intentsync-private-review';
const env={T3N_PILOT_OWNER_DID:owner,T3N_PILOT_AGENT_DID:agent,T3N_PILOT_CONTRACT:contract};
const row={grantee:agent,contract_id:contract,function:'review',version_req:'=0.1.0',
 scopes:[],allowed_hosts:[],window:{valid_from_secs:1000,valid_until_secs:4600}};
function setup(grants=[row]){
 const removed=[];
 const client={
  getMemberDelegation:async()=>({grants}),
  removeMemberDelegationGrants:async targets=>{
   removed.push(...targets);
   grants=grants.filter(g=>!targets.some(t=>g.contract_id===t.contract_id&&g.grantee===t.grantee));
  }
 };
 const auth={client,did:{value:owner},trustAnchorConfigured:true};
 const run=opts=>manageReviewAccess({env,auth,now:()=>1100000,...opts});
 return {run,client,removed};
}
test('separates all three DIDs and rejects mixed sessions',async()=>{
 for(const pair of [[owner,owner],[tenant,agent],[owner,tenant]])assert.throws(()=>privateIdentities(...pair,contract));
 const {run}=setup();
 await assert.rejects(run({auth:{did:{value:agent},trustAnchorConfigured:true}}),{stage:'owner_identity_mismatch'});
});
test('check and revoke only the exact member edge, then verify absence',async()=>{
 const other=[{...row,grantee:did('4')},{...row,contract_id:'other'}];
 const {run,client,removed}=setup([row,...other]);
 assert.equal((await run()).state,'active');
 assert.deepEqual(removed,[]);
 assert.equal((await run({revoke:true})).state,'revoked');
 assert.equal((await run({revoke:true})).state,'absent');
 assert.deepEqual(removed,[{grantee:agent,contract_id:contract}]);
 assert.deepEqual((await client.getMemberDelegation()).grants,other);
});
test('expired scope may be cleaned up, never treated as active',async()=>{
 const {run}=setup();
 const now=()=>4600000;
 assert.equal((await run({now})).state,'expired');
 assert.equal((await run({now,revoke:true})).state,'revoked');
});
test('wildcard, wrong version, multiple functions and broad scopes fail closed',async()=>{
 for(const grants of [[row,row],...[{function:'store'},{contract_id:'*'},{version_req:'*'},
  {legacy_read_scopes:['x']},{scopes:['x']},{allowed_hosts:['example.com']},
  {window:{valid_from_secs:900,valid_until_secs:4600}}].map(change=>[{...row,...change}])]){
  const {run,removed}=setup(grants);
  assert.equal((await run({revoke:true})).state,'conflict');
  assert.deepEqual(removed,[]);
 }
});
test('no removal after session expiry, no success without readback',async()=>{
 const {run,client,removed}=setup();
 await assert.rejects(run({revoke:true,stillCurrent:()=>false}),{stage:'owner_session_expired'});
 assert.deepEqual(removed,[]);
 client.removeMemberDelegationGrants=async()=>{};
 await assert.rejects(run({revoke:true}),{stage:'member_revocation_unconfirmed'});
 client.getMemberDelegation=async()=>({grants:[null]});
 await assert.rejects(run({revoke:true}),{stage:'member_delegation_response_unconfirmed'});
});
