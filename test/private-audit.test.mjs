import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditPrivatePilot} from '../src/private-audit.mjs';

const tenant='did:t3n:'+'1'.repeat(40),owner='did:t3n:'+'2'.repeat(40),agent='did:t3n:'+'3'.repeat(40),other='did:t3n:'+'4'.repeat(40);
const contract='z:'+'1'.repeat(40)+':intentsync-private-review';
const to=1800000000000,from=to-900000;
const env={T3N_API_KEY:'fixture-not-a-secret',T3N_PILOT_OWNER_DID:owner,T3N_PILOT_AGENT_DID:agent,T3N_PILOT_CONTRACT:contract,
 T3N_PILOT_AUDIT_FROM_MS:String(from),T3N_PILOT_AUDIT_TO_MS:String(to)};
const row=(seq,changes={})=>({seq_no:seq,hash:'a'.repeat(64),timestamp_ms:to-1000,caller_type:'agent',actor:agent,on_behalf_of:owner,contract,function:'review',outcome:'success',custom:{private:'must-not-leak'},...changes});
function fixture(pages,did=tenant){
 let calls=[];return {calls,session:async({key})=>{assert.equal(key,env.T3N_API_KEY);return {trustAnchorConfigured:true,did:{value:did},client:{getActivityLog:async opts=>{calls.push(opts);return pages[calls.length-1];}}};}};
}
test('activity log exhausts empty and short pages, scopes by real identities, and excludes raw data and adoption claims',async()=>{
 const f=fixture([{entries:[row(90),row(89,{actor:other}),row(88,{outcome:'denied'})],next_seq:87},
  {entries:[],next_seq:60},{entries:[row(59,{caller_type:'human'}),row(58,{function:'store'}),row(57,{on_behalf_of:other}),row(56,{outcome:'error'}),row(55,{contract:'tee:other/contracts'})],next_seq:null}]);
 const result=await auditPrivatePilot({env,session:f.session});
 assert.deepEqual(f.calls,[{from_ms:from,to_ms:to,limit:200},{from_ms:from,to_ms:to,limit:200,before_seq:87},{from_ms:from,to_ms:to,limit:200,before_seq:60}]);
 assert.deepEqual(result.outcomes,{success:1,denied:1,error:1});assert.equal(result.rowsScanned,8);assert.equal(result.matched,3);
 assert.deepEqual(result.entries.map(e=>e.sequence),[90,88,56]);
 assert.equal(result.completeWithinSessionScope,true);assert.equal(result.correlatesExactReference,false);
 assert.equal(result.countsTowardAdoption,false);assert.equal(result.contractExecutedByThisCommand,false);
 const text=JSON.stringify(result);for(const secret of [owner,agent,other,'must-not-leak',env.T3N_API_KEY])assert.ok(!text.includes(secret));
});
test('no matches returns scoped empty evidence instead of inventing activity',async()=>{
 const f=fixture([{entries:[],next_seq:null}]);const result=await auditPrivatePilot({env,session:f.session});
 assert.equal(result.matched,0);assert.deepEqual(result.entries,[]);assert.equal(result.completeWithinSessionScope,true);
});
test('bounded audit rejects invalid configuration and non-tenant session before log retrieval',async()=>{
 const f=fixture([],owner);
 await assert.rejects(auditPrivatePilot({env,session:f.session}),e=>e.stage==='audit_tenant_identity_mismatch');
 for(const changes of [{T3N_PILOT_AUDIT_FROM_MS:'bad'},{T3N_PILOT_AUDIT_FROM_MS:String(to-86400001)},{T3N_PILOT_AUDIT_TO_MS:String(from)},{T3N_PILOT_AGENT_DID:owner}]){
  await assert.rejects(auditPrivatePilot({env:{...env,...changes},session:async()=>assert.fail('must validate before session')}));
 }
 assert.equal(f.calls.length,0);
});
test('audit refuses duplicate ledger sequence, stalled cursor, malformed log and unknown matching hash',async()=>{
 for(const pages of [[{entries:[row(90)],next_seq:89},{entries:[row(90)],next_seq:null}],
  [{entries:[],next_seq:89},{entries:[],next_seq:89}], [{entries:[row(90)],next_seq:undefined}],
  [{entries:[row(90,{hash:'invalid'})],next_seq:null}],[{entries:[row(90,{timestamp_ms:to+1})],next_seq:null}]]){
  const f=fixture(pages);await assert.rejects(auditPrivatePilot({env,session:f.session}));
 }
});
test('audit never reports partial pagination as a complete count',async()=>{
 const f=fixture(Array.from({length:20},(_,i)=>({entries:[],next_seq:100-i})));
 await assert.rejects(auditPrivatePilot({env,session:f.session}),e=>e.stage==='audit_window_too_large');
 assert.equal(f.calls.length,20);
});
test('large result counts all matches but bounds report rows; default window uses 15 minutes',async()=>{
 const {T3N_PILOT_AUDIT_FROM_MS,T3N_PILOT_AUDIT_TO_MS,...defaults}=env;
 const f=fixture([{entries:Array.from({length:55},(_,i)=>row(200-i)),next_seq:null}]);
 const result=await auditPrivatePilot({env:defaults,now:()=>to,session:f.session});
 assert.deepEqual(result.window,{fromMs:from,toMs:to});assert.equal(result.matched,55);assert.equal(result.entries.length,50);assert.equal(result.evidenceTruncated,true);
});
