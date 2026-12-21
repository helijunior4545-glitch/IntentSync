import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectPilot,guidance,prioritize} from '../src/pilot-monitor.mjs';
const owner='did:t3n:'+'1'.repeat(40),agent='did:t3n:'+'2'.repeat(40);
const env={T3N_PILOT_OWNER_DID:owner,T3N_PILOT_AGENT_DID:agent,
 T3N_PILOT_CONTRACT:'z:'+'3'.repeat(40)+':intentsync-private-review',
 T3N_PRIVATE_REFERENCE:'private-reference',T3N_OWNER_DELEGATED_ENABLED:'1'};
const auth={did:{value:owner},trustAnchorConfigured:true,client:{
 getUsage:async()=>({balance:{available:0},entries:['sensitive']}),
 getMemberDelegation:async()=>({grants:[]})
}};
test('monitor reads only narrow projections and does not confirm organisation grants',async()=>{
 let checked=false;
 const snapshot=await inspectPilot({env,auth,now:()=>100,
  prepare:async()=>({deployment:{auth:{secret:'sensitive'}},mapAclVerified:false}),
  org:async opts=>{checked=opts.confirmGrant===false;return {organisationGrantVerified:false}}});
 assert.ok(checked);
 assert.deepEqual(snapshot,{access:'absent',expiresAt:null,available:'0',checkedAt:100,
  deployment:'status_only',organisation:'not_verified'});
 assert.deepEqual(guidance(snapshot,'stored',100,false),['fund','consent','acl','organisation']);
 assert.ok(!guidance(snapshot,'stored',100,true).includes('acl'));
});
test('failed checks are isolated and errors stay private',async()=>{
 const s=await inspectPilot({env,auth:{...auth,client:{}},prepare:async()=>{throw Error('sensitive')}});
 assert.deepEqual(guidance(s,'unconfirmed',s.checkedAt+300000,false),
  ['reconcile','stale','balance_unknown','access_unknown','deployment']);
 assert.ok(!JSON.stringify(s).includes('sensitive'));
});
test('warning turns into expiry at the exact grant boundary',()=>{
 const s={checkedAt:1000,expiresAt:60,access:'active',available:'1'};
 assert.deepEqual(guidance(s,'granted',59000),['expiring']);
 assert.deepEqual(guidance(s,'granted',60000),['expired']);
});
test('model receives allowed categories only and cannot authorize an action',async()=>{
 let count=0;
 const options={key:'test',model:'test',transport:async(url,opts)=>{
  const payload=JSON.parse(opts.body);
  assert.equal(payload.store,false);
  assert.deepEqual(JSON.parse(payload.messages[1].content),['fund','consent']);
  const content=JSON.stringify({first:++count===1?'execute':'fund'});
  return {ok:true,json:async()=>({choices:[{message:{content}}]})};
 }};
 const issues=['fund','consent',owner,'private-reference'];
 assert.equal(await prioritize(issues,options),null);
 assert.equal(await prioritize(issues,options),'fund');
 assert.equal(await prioritize([...issues,'reconcile'],options),null);
 assert.equal(await prioritize([...issues,'stale'],options),null);
 assert.equal(count,2);
});
