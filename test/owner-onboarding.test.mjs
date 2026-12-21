import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOwnerOnboarding,startSdkOwnerLogin,ownerAuthConfig} from '../src/owner-onboarding.mjs';
const tenant='1'.repeat(40),agent='did:t3n:'+'2'.repeat(40),owner='did:t3n:'+'3'.repeat(40);
const config={PUBLIC_ORIGIN:'https://pilot.example',T3N_OWNER_AUTH_ENABLED:'1',T3N_OWNER_CLIENT_ID:'registered-client',
 T3N_OWNER_REDIRECT_URI:'https://pilot.example/',T3N_PILOT_AGENT_DID:agent,T3N_PILOT_CONTRACT:'z:'+tenant+':intentsync-private-review',
 T3N_PILOT_OWNER_KEY:'never-use-server-owner-key'};
function fixture(options={}){
 let clock=1700000000000,forgot=0,writes=0,grants=0;
 const auth={did:{value:owner},trustAnchorConfigured:true,secret:'never-return-token',forget:async()=>{forgot++;}};
 const svc=createOwnerOnboarding({env:config,now:()=>clock,startLogin:async()=>({finish:async code=>{if(code!=='123456')throw Error('private response');return auth;}}),
 preflight:async()=>({registeredArtifactVerified:true,agentIdentityVerified:true,mapAclVerified:true}),
 store:async(mode,{env,authenticatedOwner})=>{assert.equal(authenticatedOwner,auth);assert.equal(env.T3N_PILOT_OWNER_KEY,undefined);assert.equal(env.T3N_PILOT_OWNER_DID,owner);if(mode==='store')writes++;return {stored:true,deleted:true,ownerIdentityVerified:true,reference:env.T3N_PRIVATE_REFERENCE,contractExecuted:true};},
 grant:async({env,authenticatedOwner})=>{assert.equal(env.T3N_PILOT_OWNER_KEY,undefined);assert.equal(authenticatedOwner,auth);grants++;return {memberGrantVerified:true,grantExpiresAt:clock/1000+3600};},...options});
 const state={expires:clock+3600000},space='workspace-a';
 const act=(op,p)=>svc.act(state,space,op,p),status=()=>svc.status(state,space);
 const start=()=>act('start',{email:'person@example.com',consent:true});
 const signIn=async()=>{await start();return act('finish',{code:'123456'});};
 const storeCase=()=>act('store',{confirm:true});
 return {svc,state,space,act,status,start,signIn,storeCase,auth,advance:n=>clock+=n,forgot:()=>forgot,writes:()=>writes,grants:()=>grants};
}
test('owner feature is disabled by default; only same-origin HTTPS registered-client config is eligible',async()=>{
 assert.equal(ownerAuthConfig({}).enabled,false);
 assert.equal(ownerAuthConfig({...config,T3N_OWNER_REDIRECT_URI:'https://untrusted.example/'}).enabled,false);
 assert.equal(ownerAuthConfig({...config,T3N_OWNER_CLIENT_ID:''}).enabled,false);
 assert.equal(ownerAuthConfig({...config,T3N_PILOT_AGENT_DID:'did:t3n:'+tenant}).enabled,false);
 const f=fixture({env:{}});await assert.rejects(f.start(),{status:503});assert.equal(f.status().status,'disabled');
});
test('email consent, workspace binding and strict action schemas prevent identity or facts injection',async()=>{
 const f=fixture();
 await assert.rejects(f.svc.act(f.state,null,'start',{email:'person@example.com',consent:true}),{status:401});
 await assert.rejects(f.act('start',{email:'person@example.com',consent:true,key:'secret'}),{status:400});
 await assert.rejects(f.act('start',{email:'person@example.com',consent:false}),{status:400});
 await f.start();await assert.rejects(f.act('finish',{code:'123456',did:owner}),{status:400});
 await f.act('finish',{code:'123456'});await assert.rejects(f.act('store',{confirm:true,amount:1}),{status:400});
 assert.equal(f.svc.status({},f.space).ownerIdentityVerified,false);
 assert.equal(f.svc.status(f.state,'workspace-b').ownerIdentityVerified,false);
 assert.equal(f.status().ownerIdentityVerified,false);
});
test('OTP attempts are bounded and sensitive provider diagnostics never escape',async()=>{
 const f=fixture();await f.start();
 for(let i=0;i<3;i++)await assert.rejects(f.act('finish',{code:'000000'}),e=>e.status===401&&!e.message.includes('private response'));
 assert.equal(f.status().status,'ready');await assert.rejects(f.act('finish',{code:'123456'}),{status:409});
});
test('separate owner authentication, fixed sandbox record, narrow member grant and deletion',async()=>{
 const f=fixture();const signed=await f.signIn();
 assert.equal(signed.ownerIdentityVerified,true);assert.equal(signed.ownerDid,owner);
 assert.equal(signed.countsTowardAdoption,false);assert.equal(signed.realDataAllowed,false);assert.ok(!JSON.stringify(signed).includes('never-return-token'));
 await assert.rejects(f.act('grant',{confirm:true}),{status:409});
 await assert.rejects(f.act('store',{confirm:false}),{status:400});
 const stored=await f.storeCase();assert.equal(stored.stored,true);assert.match(stored.reference,/^[a-f0-9-]{36}$/);assert.equal(f.writes(),1);
 await assert.rejects(f.storeCase(),{status:409});
 const grant=await f.act('grant',{confirm:true});assert.equal(grant.memberGrantVerified,true);assert.equal(grant.organisationGrantVerified,false);assert.equal(grant.delegatedInvocationVerified,false);
 await assert.rejects(f.act('grant',{confirm:true}),{status:409});
 const deleted=await f.act('forget',{confirm:true});assert.equal(deleted.status,'deleted');assert.equal(deleted.stored,false);assert.equal(deleted.memberGrantVerified,true);
 await f.act('leave',{});assert.equal(f.status().ownerIdentityVerified,false);await Promise.resolve();assert.equal(f.forgot(),1);
});
test('expiry and tenant/agent identity conflicts fail closed',async()=>{
 const f=fixture();await f.start();f.advance(600001);assert.equal(f.status().status,'ready');
 await assert.rejects(f.act('finish',{code:'123456'}),{status:409});
 for(const did of [agent,'did:t3n:'+tenant]){
  const g=fixture({startLogin:async()=>({finish:async()=>({did:{value:did},trustAnchorConfigured:true,forget:async()=>{}})})});
  await assert.rejects(g.signIn(),{status:403});
 }
 const g=fixture();await g.signIn();g.advance(1800001);assert.equal(g.status().ownerIdentityVerified,false);
});
test('active lifecycle status is not ACL verification; operator must explicitly permit synthetic-only use',async()=>{
 const preflight=async()=>({registeredArtifactVerified:true,agentIdentityVerified:true,mapAclVerified:false,mapStatus:'active'});
 const f=fixture({preflight});await f.signIn();await assert.rejects(f.storeCase(),{status:503});assert.equal(f.writes(),0);
 const g=fixture({preflight,env:{...config,T3N_OWNER_ALLOW_STATUS_ONLY_SYNTHETIC:'1'}});await g.signIn();const r=await g.storeCase();
 assert.equal(r.mapAclVerified,false);assert.equal(r.realDataAllowed,false);assert.equal(r.countsTowardAdoption,false);
});
test('unknown store result blocks duplicate writes; reconciliation only reviews the fixed reference',async()=>{
 let calls=[];const f=fixture({store:async(mode,{env})=>{calls.push(mode);if(mode==='store')throw Error('lost response');return {ownerIdentityVerified:true,contractExecuted:true,reference:env.T3N_PRIVATE_REFERENCE};}});
 await f.signIn();await assert.rejects(f.storeCase(),{status:409});assert.equal(f.status().reconciliationRequired,true);
 await assert.rejects(f.storeCase(),{status:409});await assert.rejects(f.act('grant',{confirm:true}),{status:409});
 const reconciled=await f.act('reconcile',{confirm:true});assert.equal(reconciled.stored,true);assert.deepEqual(calls,['store','review']);
});
test('uncertain grant never repeats the write; read-only reconciliation remains distinct from organisation approval',async()=>{
 const calls=[];const f=fixture({grant:async opts=>{calls.push(!!opts.readOnly);if(!opts.readOnly)throw Error('lost response');return {memberGrantVerified:true,grantExpiresAt:1700003600};}});
 await f.signIn();await f.storeCase();await assert.rejects(f.act('grant',{confirm:true}),{status:409});
 const r=await f.act('reconcile',{confirm:true});assert.deepEqual(calls,[false,true]);assert.equal(r.memberGrantVerified,true);assert.equal(r.organisationGrantVerified,false);
});
test('SDK adapter requires attestation and matching whoami; never falls back to global fetch',async()=>{
 const events=[],anchor={expected_peer_ids:[]},fetch=()=>{throw Error('fake transport');};
 const sdk={setEnvironment:async env=>events.push(env),getNodeUrl:()=> 'https://cn-api.sg.testnet.t3n.terminal3.io',
 resolveTrustAnchor:async env=>{events.push(env);return anchor;},createAttestedTlsFetch:({trustAnchor})=>{assert.equal(trustAnchor,anchor);return fetch;},
 memoryStore:()=>({}),loginActions:{email:x=>({email:x}),emailCode:x=>({code:x})},
 UserSession:{start:async(opts,action)=>{assert.equal(opts.fetch,fetch);assert.equal(action.email,'person@example.com');return {reply:{email_auth_action:'OtpSent'},finish:async()=>({did:owner,discover:async()=>({did:owner}),forget:async()=>{}})};}},
 T3nClient:class {constructor({userSession}){assert.equal(userSession.did,owner);}}};
 const pending=await startSdkOwnerLogin(ownerAuthConfig(config),'person@example.com',{load:async()=>sdk});
 assert.equal((await pending.finish('123456')).did.value,owner);assert.deepEqual(events,['sandbox','testnet']);
 let started=false;await assert.rejects(startSdkOwnerLogin(ownerAuthConfig(config),'person@example.com',{load:async()=>({...sdk,createAttestedTlsFetch:()=>{throw Error('no quote');},UserSession:{start:async()=>{started=true;}}})}));assert.equal(started,false);
});
test('browser delegated execution requires explicit confirmation, owner grant and feature enablement',async()=>{
 let calls=0;
 const f=fixture({env:{...config,T3N_OWNER_DELEGATED_ENABLED:'1'},storage:{},execute:async p=>{
  calls++;assert.equal(p.authenticatedOwner,f.auth);assert.equal(p.env.T3N_PILOT_OWNER_KEY,undefined);assert.equal(p.env.T3N_PILOT_OWNER_DID,owner);
  assert.equal(p.stillCurrent(),true);return {id:'a'.repeat(64),status:'completed',organisationGrantVerified:true,delegatedInvocationVerified:true,activityLogReconciled:false};
 }});
 await f.signIn();await f.storeCase();
 await assert.rejects(f.act('execute',{confirm:true}),{status:409});
 await f.act('grant',{confirm:true});
 await assert.rejects(f.act('execute',{confirm:true,reference:'override'}),{status:400});
 const result=await f.act('execute',{confirm:true});assert.equal(result.status,'executed');assert.equal(result.delegatedInvocationVerified,true);assert.equal(result.organisationGrantVerified,true);assert.equal(result.countsTowardAdoption,false);
 await assert.rejects(f.act('execute',{confirm:true}),{status:409});assert.equal(calls,1);
 assert.equal((await f.act('forget',{confirm:true})).status,'deleted');
 const disabled=fixture();await disabled.signIn();await disabled.storeCase();await disabled.act('grant',{confirm:true});await assert.rejects(disabled.act('execute',{confirm:true}),{status:503});
});

test('balance is session scoped, rejects foreign input and clears on logout',async()=>{
 const f=fixture();
 f.auth.client={getUsage:async()=>({balance:{available:0},entries:[{note:'sensitive'}]})};
 await assert.rejects(f.act('credits',{}));
 await f.signIn();
 await assert.rejects(f.act('credits',{did:owner}));
 const report=await f.act('credits',{});
 assert.equal(report.availableCredits,'0');
 assert.ok(!JSON.stringify(report).includes('sensitive'));
 await f.act('leave',{});
 assert.equal(f.status().availableCredits,undefined);
});

test('a credit block releases the unused case reference without reconciliation',async()=>{
 const {CreditBlock}=await import('../src/owner-credits.mjs');
 const f=fixture({store:async()=>{throw new CreditBlock('owner_store','insufficient_credits','0')}});
 await f.signIn();
 await assert.rejects(f.storeCase(),e=>e.status===402);
 assert.equal(f.status().status,'authenticated');
 assert.equal(f.status().reference,null);
 assert.equal(f.status().reconciliationRequired,false);
});
test('access survives a fresh login, revocation requires explicit consent and preserves the case',async()=>{
 const f=fixture();
 let grants=[{grantee:agent,contract_id:config.T3N_PILOT_CONTRACT,function:'review',version_req:'=0.1.0',
  scopes:[],allowed_hosts:[],window:{valid_from_secs:1700000000,valid_until_secs:1700003600}}];
 f.auth.client={getMemberDelegation:async()=>({grants}),removeMemberDelegationGrants:async()=>{grants=[]}};
 await f.signIn();
 assert.equal((await f.act('access',{})).accessState,'active');
 await f.act('leave',{});
 assert.equal((await f.signIn()).accessState,'unchecked');
 const stored=await f.storeCase();
 assert.equal((await f.act('access',{})).status,'granted');
 await assert.rejects(f.act('revoke',{confirm:false}),{status:400});
 await assert.rejects(f.act('revoke',{confirm:true,agent}),{status:400});
 const report=await f.act('revoke',{confirm:true});
 assert.equal(report.status,'stored');
 assert.equal(report.reference,stored.reference);
 assert.equal(report.memberGrantVerified,false);
 assert.equal(report.accessState,'revoked');
 assert.equal(report.tenantDid,'did:t3n:'+tenant);
 assert.equal(f.grants(),0);
});

test('watch checks require sign-in, have a cooldown and cannot act on the case',async()=>{
 const f=fixture();
 await assert.rejects(f.act('monitor',{}),{status:409});
 await f.start();
 await assert.rejects(f.act('monitor',{}),{status:401});
 await f.act('finish',{code:'123456'});
 await assert.rejects(f.act('monitor',{owner}),{status:400});
 f.auth.client={getUsage:async()=>({balance:{available:0}}),getMemberDelegation:async()=>({grants:[]})};
 const report=await f.act('monitor',{});
 assert.deepEqual(report.monitor.issues,['fund']);
 assert.equal(report.status,'authenticated');
 await assert.rejects(f.act('monitor',{}),{status:429});
 f.advance(300001);
 assert.ok(f.status().monitor.issues.includes('stale'));
 await f.act('monitor',{});
 assert.equal(f.writes()+f.grants(),0);
 await f.act('leave',{});
 assert.equal(f.status().monitor,undefined);
});
test('AI needs separate consent, cannot choose a mutation or erase findings',async()=>{
 let calls=0;
 const f=fixture({env:{...config,OPENAI_API_KEY:'test',OPENAI_MODEL:'test'},rank:async()=>{calls++;return 'execute'}});
 await f.signIn();
 await f.act('monitor',{});
 await assert.rejects(f.act('prioritize',{}),{status:400});
 assert.equal(calls,0);
 await assert.rejects(f.act('prioritize',{confirm:true}),{status:503});
 assert.equal(calls,1);
 assert.equal(f.status().monitor.priority,null);
 assert.deepEqual(f.status().monitor.issues,['balance_unknown','access_unknown']);
 assert.equal(f.writes()+f.grants(),0);
});
test('revocation detected by monitoring removes execution eligibility without repeating writes',async()=>{
 const f=fixture();
 await f.signIn();await f.storeCase();await f.act('grant',{confirm:true});
 f.auth.client={getUsage:async()=>({balance:{available:5}}),getMemberDelegation:async()=>({grants:[]})};
 const result=await f.act('monitor',{});
 assert.equal(result.memberGrantVerified,false);
 assert.equal(result.status,'stored');
 assert.equal(f.writes(),1);
 assert.equal(f.grants(),1);
});
