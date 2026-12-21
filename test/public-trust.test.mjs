import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pilotAnalytics} from '../src/pilot-analytics.mjs';
import {serviceCache,workspaceIntegration} from '../src/workspace-integration.mjs';

test('concurrent service checks share a bounded snapshot and reserve once',async()=>{
 let now=100,quota=1;
 const cache=serviceCache(async()=>({status:'connected'}),()=>now);
 const take=()=>quota-->0;
 const [a,b]=await Promise.all([cache.read(take),cache.read(take)]);
 assert.equal(a,b);
 assert.equal(await cache.read(take),a);
 assert.equal(quota,0);
 now+=180000;
 assert.equal(cache.peek(),null);
 assert.equal(await cache.read(take),null);
});
test('unsuccessful checks expire sooner and can recover',async()=>{
 let now=0;
 const c=serviceCache(async()=>({status:now?'connected':'unavailable'}),()=>now);
 assert.equal((await c.read(()=>true)).status,'unavailable');
 now=30000;
 assert.equal((await c.read(()=>true)).status,'connected');
});
test('public probe requires explicit private ACLs for this registration',async()=>{
 const name='z:'+'a'.repeat(40)+':intentsync-private-review';
 const check=map=>workspaceIntegration({
  env:{T3N_API_KEY:'test',T3N_PILOT_CONTRACT:name,T3N_PRIVATE_CONTRACT_ID:'7'},
  session:async()=>({trustAnchorConfigured:true,did:{value:'did:t3n:'+'a'.repeat(40)}}),
  context:async()=>({name,tenant:{maps:{getStatus:async()=>map}}}),
  inspect:async()=>({artifactMatches:true,registered:true})
 });
 const map={status:'active',visibility:'private',readers:{only:[7]},writers:{only:[7]}};
 assert.equal((await check(map)).mapAclVerified,true);
 for(const bad of ['active',{...map,visibility:'public'},{...map,writers:{only:[7,8]}}]){
  const report=await check(bad);
  assert.equal(report.mapAclVerified,false);
  assert.equal(report.privateDataAllowed,false);
 }
});
test('workspace analytics exclude incomplete and unmatched runs, never export identifiers',()=>{
 const run={status:'completed',activityLogReconciled:true,delegatedInvocationVerified:true,
 proof:{contractExecuted:true,delegatedInvocationAccepted:true,syntheticOnly:true,paymentExecuted:false,
 countsTowardAdoption:false,ownerDidHash:'a'.repeat(64),agentDidHash:'b'.repeat(64)}};
 const data=pilotAnalytics([run,{...run,id:'second'},{...run,status:'failed'},{...run,activityLogReconciled:false},{...run,proof:null}]);
 assert.deepEqual(data,{windowSize:5,matched:2,ownerCount:1,agentCount:1,repeatOwners:1,countsTowardAdoption:false});
});
