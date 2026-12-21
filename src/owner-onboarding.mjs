import {inspectPilot,guidance,prioritize} from './pilot-monitor.mjs';
// A first-party sandbox user session. No raw wallet keys, caller-supplied DIDs,
// or arbitrary case facts. Authentication and remote authorization are separate.
import {CreditBlock,ownerBalance} from './owner-credits.mjs';
import {manageReviewAccess,privateIdentities} from './review-access.mjs';
import {randomUUID} from 'node:crypto';
import {StorageUnavailable} from './storage-error.mjs';
import {executeOwnerReview} from './delegated-review.mjs';
import {sandboxTrustAnchor} from './terminal3.mjs';
import {ownerPrivateOperation,grantPrivateReview,checkPrivatePilot} from './private-pilot.mjs';
const DID=/^did:t3n:[a-f0-9]{40}$/;
const CONTRACT=/^z:[a-f0-9]{40}:intentsync-private-review$/;
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join(',')===keys;
const NO_PROOF={environment:'sandbox',syntheticOnly:true,realDataAllowed:false,countsTowardAdoption:false,organisationGrantVerified:false,delegatedInvocationVerified:false};
export class OwnerFlowError extends Error {
 constructor(status,message){super(message);this.status=status;}
}
const fail=(status,message)=>{throw new OwnerFlowError(status,message);};
export function ownerAuthConfig(env){
 if(env.T3N_OWNER_AUTH_ENABLED!=='1')return {enabled:false,reason:'Owner sign-in is not enabled.'};
 try{
  const redirect=new URL(env.T3N_OWNER_REDIRECT_URI),origin=new URL(env.PUBLIC_ORIGIN);
  if(redirect.protocol!=='https:'||origin.origin!==redirect.origin||redirect.username||redirect.password||redirect.hash||origin.href!==origin.origin+'/'||
     typeof env.T3N_OWNER_CLIENT_ID!=='string'||!/^[A-Za-z0-9_.:-]{1,180}$/.test(env.T3N_OWNER_CLIENT_ID))throw Error();
  if(!DID.test(env.T3N_PILOT_AGENT_DID||'')||!CONTRACT.test(env.T3N_PILOT_CONTRACT||'')||
      env.T3N_PILOT_AGENT_DID==='did:t3n:'+env.T3N_PILOT_CONTRACT.slice(2,42))throw Error();
  return {enabled:true,clientId:env.T3N_OWNER_CLIENT_ID,redirectUri:redirect.href,agent:env.T3N_PILOT_AGENT_DID,contract:env.T3N_PILOT_CONTRACT};
 }catch{return {enabled:false,reason:'Registered Terminal 3 client, HTTPS redirect and pilot identity configuration required.'};}
}
export async function startSdkOwnerLogin(config,email,{load=()=>import('@terminal3/t3n-sdk')}={}){
 const sdk=await load();
 await sdk.setEnvironment('sandbox');
 const trustAnchor=await sandboxTrustAnchor(sdk);
 const url=new URL(sdk.getNodeUrl());
 if(url.protocol!=='https:'||url.username||url.password||!url.hostname.endsWith('.testnet.t3n.terminal3.io'))throw Error('Unexpected sandbox node');
 // Token-mode user sessions do not perform the legacy WASM handshake. The
 // attested TLS fetch is mandatory. No ordinary-fetch or unsafe fallback.
 const fetch=sdk.createAttestedTlsFetch({trustAnchor,timeoutMs:10000});
 const pending=await sdk.UserSession.start({baseUrl:url.origin,clientId:config.clientId,redirectUri:config.redirectUri,
  store:sdk.memoryStore(),timeoutMs:15000,fetch},sdk.loginActions.email(email));
 if(pending.reply?.email_auth_action!=='OtpSent')throw Error('Unconfirmed login challenge');
 return {async finish(code){
  let session;
  try{
   session=await pending.finish(sdk.loginActions.emailCode(code));
   const who=await session.discover('whoami');
   const did=typeof who?.did==='string'?who.did:who?.did?.value;
   if(!DID.test(did||'')||did!==session.did)throw Error('Identity mismatch');
   const client=new sdk.T3nClient({userSession:session});
   return {did:{value:did},client,trustAnchorConfigured:true,forget:()=>session.forget()};
  }catch(error){if(session)await session.forget().catch(()=>{});throw error;}
 }};
}
export function createOwnerOnboarding({env=process.env,now=Date.now,startLogin=startSdkOwnerLogin,
 inspect=inspectPilot,rank=prioritize,store=ownerPrivateOperation,grant=grantPrivateReview,preflight=checkPrivatePilot,storage,execute=executeOwnerReview}={}){
 const flows=new WeakMap();
 const config=ownerAuthConfig(env);
 function drop(state){
  const flow=flows.get(state);flows.delete(state);
  // Drop local token references immediately; forgetting does not revoke remote grants.
  if(flow?.auth)void Promise.resolve().then(()=>flow.auth.forget()).catch(()=>{});
 }
 function current(state,workspace){
  const flow=flows.get(state);
  if(flow&&(flow.workspace!==workspace||flow.expires<=now()||state.expires<=now())){drop(state);return null;}
  return flow||null;
 }
 function status(state,workspace){
  const f=current(state,workspace);
  const accessState=f?.grantExpiresAt?(f.grantExpiresAt*1000>now()?'active':'expired'):f?.accessState||'unchecked';
  const issues=f?.snapshot?guidance(f.snapshot,f.phase,now(),env.T3N_OWNER_ALLOW_STATUS_ONLY_SYNTHETIC==='1'):[];
  const monitor=f?.snapshot?{...f.snapshot,issues,priority:!issues.includes('stale')&&issues.includes(f.priority)?f.priority:null,
   aiAvailable:!!(env.OPENAI_API_KEY&&env.OPENAI_MODEL)&&issues.length>1&&!issues.includes('reconcile')&&!issues.includes('stale')}:null;
  const memberGrantVerified=!!f?.grantExpiresAt&&f.grantExpiresAt*1000>now();
  return {...NO_PROOF,delegatedEnabled:config.enabled&&env.T3N_OWNER_DELEGATED_ENABLED==='1'&&!!storage,
   organisationGrantVerified:f?.execution?.organisationGrantVerified===true,
   delegatedInvocationVerified:f?.execution?.delegatedInvocationVerified===true,
   activityLogReconciled:f?.execution?.activityLogReconciled===true,
   execution:f?.execution||null,enabled:config.enabled,status:!config.enabled?'disabled':!workspace?'workspace_required':f?.phase||'ready',
   reason:config.enabled?null:config.reason,ownerIdentityVerified:!!f?.auth,
   ...(f?.auth?{monitor,availableCredits:f.credits??null,...privateIdentities(f.auth.did.value,config.agent,config.contract),accessState,reference:f.reference||null}:{}),
   stored:f?.stored===true,mapAclVerified:f?.mapAclVerified===true,memberGrantVerified,
   grantExpiresAt:memberGrantVerified?f.grantExpiresAt:null,expiresAt:f?.expires||null,
   canReconcile:f?.phase==='unconfirmed'&&['store','grant'].includes(f.uncertainOp),reconciliationRequired:f?.phase==='unconfirmed'};
 }
 function scopedEnv(f){return {...env,T3N_PILOT_OWNER_KEY:undefined,T3N_PILOT_OWNER_DID:f.auth.did.value,
   T3N_PRIVATE_REFERENCE:f.reference,T3N_PILOT_AGENT_DID:config.agent,T3N_PILOT_CONTRACT:config.contract};}
 async function act(state,workspace,operation,payload){
  if(operation==='leave'){
   if(!exact(payload,''))fail(400,'Unexpected sign-out input.');
   drop(state);return status(state,workspace);
  }
  if(!config.enabled)fail(503,config.reason);
  if(!workspace)fail(401,'Open a workspace first.');
  let f=current(state,workspace);
  if(operation==='start'){
   if(!exact(payload,'consent,email')||payload.consent!==true||typeof payload.email!=='string'||
      payload.email.length>254||!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).test(payload.email))fail(400,'Enter an email and accept the synthetic pilot boundary.');
   if(f)fail(409,'An owner session already exists. Sign out before starting again.');
   try{
    const pending=await startLogin(config,payload.email);
    flows.set(state,{workspace,phase:'code_sent',pending,attempts:0,expires:Math.min(state.expires||Infinity,now()+600000)});
   }catch{fail(503,'Terminal 3 sign-in unavailable. Confirm client enrollment and attested TLS. No insecure fallback was used.');}
   return status(state,workspace);
  }
  if(!f)fail(409,'Owner session expired or missing. Start sign-in.');
  if(operation==='finish'){
   if(f.phase!=='code_sent'||!exact(payload,'code')||typeof payload.code!=='string'||!/^\d{4,10}$/.test(payload.code))fail(400,'Enter the email verification code.');
   if(++f.attempts>3){drop(state);fail(429,'Verification attempt limit reached.');}
   let auth;
   try{auth=await f.pending.finish(payload.code);}catch{
    if(f.attempts>=3)drop(state);fail(401,'Terminal 3 could not verify the code. Try again within the attempt limit.');
   }
   const did=auth?.did?.value;
   if(auth?.trustAnchorConfigured!==true||!DID.test(did||'')||did===config.agent||did==='did:t3n:'+config.contract.slice(2,42)){
    try{await auth?.forget();}catch{}drop(state);fail(403,'A separate verified data-owner identity is required.');
   }
   if(current(state,workspace)!==f){try{await auth.forget();}catch{}fail(409,'Owner session expired while verifying the code. Sign in again.');}
   f.auth=auth;delete f.pending;f.phase='authenticated';f.expires=Math.min(state.expires||Infinity,now()+1800000);
   return status(state,workspace);
  }
  if(!f.auth)fail(401,'Verify the owner identity first.');
  if(operation==='monitor'){
   if(!exact(payload,''))fail(400,'Monitoring uses the current owner only.');
   if(f.nextCheck>now())fail(429,'Wait a minute before another check.');
   f.nextCheck=now()+60000;
   const snapshot=await inspect({env:scopedEnv(f),auth:f.auth,now});
   if(current(state,workspace)!==f)fail(409,'Monitoring session expired.');
   f.snapshot=snapshot;
   f.priority=null;
   f.credits=snapshot.available;
   f.accessState=snapshot.access;
   f.grantExpiresAt=snapshot.expiresAt;
   if(f.phase==='granted'&&snapshot.access!=='active')f.phase='stored';
   return status(state,workspace);
  }
  if(operation==='prioritize'){
   if(!exact(payload,'confirm')||payload.confirm!==true)fail(400,'Explicit AI consent required.');
   const report=status(state,workspace).monitor;
   if(!report?.aiAvailable)fail(409,'Run a fresh check with multiple findings first.');
   let priority;
   try{priority=await rank(report.issues,{key:env.OPENAI_API_KEY,model:env.OPENAI_MODEL});}catch{}
   if(current(state,workspace)!==f||!priority||!report.issues.includes(priority))fail(503,'AI priority unavailable. Follow the listed checks.');
   f.priority=priority;
   return status(state,workspace);
  }
  if(['access','revoke','credits','store','grant','execute','reconcile','forget'].includes(operation)){
   delete f.snapshot;delete f.priority;
  }
  if(operation==='access'||operation==='revoke'){
   const revoke=operation==='revoke';
   if(revoke?(!exact(payload,'confirm')||payload.confirm!==true):!exact(payload,''))
    fail(400,'Use the configured agent and contract only. Revocation requires confirmation.');
   if(revoke&&(!f.grantExpiresAt&&f.accessState!=='expired'||f.phase==='unconfirmed'))fail(409,'Check the direct grant and reconcile any pending action first.');
   const wasGranted=f.phase==='granted';
   delete f.grantExpiresAt;
   f.accessState='unconfirmed';
   let result;
   try{
    result=await manageReviewAccess({env:scopedEnv(f),auth:f.auth,revoke,now,
     stillCurrent:()=>current(state,workspace)===f});
   }catch{fail(409,'Direct grant status unknown. Check access before any further action.');}
   if(current(state,workspace)!==f)fail(409,'Owner session expired. Sign in to check access.');
   f.accessState=result.state;
   f.grantExpiresAt=result.expiresAt;
   if(f.phase==='unconfirmed'&&f.uncertainOp==='grant'&&result.state==='active'){
    delete f.uncertainOp;
    f.phase='stored';
   }
   if(wasGranted||f.phase==='stored')f.phase=result.state==='active'?'granted':'stored';
   return status(state,workspace);
  }
  if(operation==='credits'){
   if(!exact(payload,''))fail(400,'Unexpected balance input.');
   const request=Symbol();
   f.balanceRequest=request;
   f.credits=null;
   let credits;
   try{credits=await ownerBalance(f.auth.client);}
   catch{fail(503,'Owner balance unavailable. No contract was called.');}
   if(current(state,workspace)!==f||f.balanceRequest!==request)fail(409,'Balance check expired.');
   f.credits=credits;
   return status(state,workspace);
  }
  if(f.phase==='unconfirmed'&&operation!=='reconcile')fail(409,'Remote state is unconfirmed. Reconcile before any further writes.');
  if(!exact(payload,'confirm')||payload.confirm!==true)fail(400,'Explicit synthetic operation confirmation required.');
  if(operation==='store'){
   if(f.phase!=='authenticated')fail(409,'Synthetic record already submitted.');
   const reference=randomUUID();
   const scope={...scopedEnv(f),T3N_PRIVATE_REFERENCE:reference};
   let readiness;
   try{readiness=await preflight({env:scope,syntheticStatusCheck:true});}
   catch{fail(503,'Contract, map or agent preflight could not be verified. No record was written.');}
   if(readiness.registeredArtifactVerified!==true||readiness.agentIdentityVerified!==true||
      !(readiness.mapAclVerified===true||(readiness.mapStatus==='active'&&env.T3N_OWNER_ALLOW_STATUS_ONLY_SYNTHETIC==='1')))
     fail(503,'Independent map ACL verification or operator acknowledgement of synthetic-only provisioning is required. No record was written.');
   if(current(state,workspace)!==f||f.phase!=='authenticated')fail(409,'Owner session expired before the write. Sign in again.');
   f.reference=reference;
   f.balanceRequest=null;
   f.credits=null;
   f.mapAclVerified=readiness.mapAclVerified===true;
   f.uncertainOp='store';f.phase='unconfirmed'; // set before the external write, never retry it blindly
   try{
    const result=await store('store',{env:scope,authenticatedOwner:f.auth,onBalance:available=>{
     if(current(state,workspace)!==f)throw new OwnerFlowError(409,'Owner session expired before the write.');
     f.credits=available;
    }});
    if(result.stored!==true||result.ownerIdentityVerified!==true||result.reference!==f.reference)throw Error();
    f.stored=true;f.phase='stored';delete f.uncertainOp;
   }catch(error){
    if(error instanceof CreditBlock){
     f.phase='authenticated';delete f.uncertainOp;delete f.reference;
     if(error.report.reason==='insufficient_credits')fail(402,'Insufficient owner credits. Fund this sandbox identity, then check the balance.');
     fail(503,'Owner balance unavailable. No record was written.');
    }
    fail(409,'Synthetic write unconfirmed. Reconcile its reference before retrying.');}
  }else if(operation==='grant'){
   if(['conflict','unknown','unconfirmed','expired'].includes(f.accessState))fail(409,'Check or clear the existing direct grant first.');
   if(f.phase!=='stored')fail(409,'A confirmed synthetic record is required before delegation.');
   delete f.grantExpiresAt;f.accessState='unconfirmed';
   f.uncertainOp='grant';f.phase='unconfirmed';
   try{
    const result=await grant({env:scopedEnv(f),authenticatedOwner:f.auth});
    if(result.memberGrantVerified!==true||!Number.isSafeInteger(result.grantExpiresAt)||result.grantExpiresAt*1000<=now())throw Error();
    f.accessState='active';f.grantExpiresAt=result.grantExpiresAt;f.phase='granted';delete f.uncertainOp;
   }catch{fail(409,'Owner delegation unconfirmed. Reconcile existing grants before retrying.');}
  }else if(operation==='execute'){
   if(env.T3N_OWNER_DELEGATED_ENABLED!=='1'||!storage)fail(503,'Delegated execution is not enabled.');
   if(f.phase!=='granted'||!f.stored||!f.grantExpiresAt||f.grantExpiresAt*1000<=now())fail(409,'A confirmed fictional record and a current owner delegation are required.');
   let result;
   try{result=await execute({env:scopedEnv(f),authenticatedOwner:f.auth,workspace,storage,stillCurrent:()=>current(state,workspace)===f,now});}
   catch(error){
    // No retry after journal uncertainty; a durable pending claim will block it.
    if(['journal_unconfirmed','claim_conflict'].includes(error?.diagnostic)||error instanceof StorageUnavailable){
     f.phase='unconfirmed';f.uncertainOp='execute';
     fail(409,'Execution ledger unconfirmed. Check stored evidence before any further operations.');
    }
    fail(503,'Delegated review preflight unavailable. Confirm the organisation grant, owner grant and contract readiness.');
   }
   f.execution=result;
   if(result.status==='completed'){f.phase='executed';}
   else {f.phase='unconfirmed';f.uncertainOp='execute';}
  }else if(operation==='reconcile'){
   if(f.phase!=='unconfirmed'||!['store','grant'].includes(f.uncertainOp))fail(409,'This operation requires operator reconciliation.');
   try{
    if(f.uncertainOp==='store'){
     const result=await store('review',{env:scopedEnv(f),authenticatedOwner:f.auth});
     if(result.ownerIdentityVerified!==true||result.contractExecuted!==true||result.reference!==f.reference)throw Error();
     f.stored=true;f.phase='stored';
    }else{
     const result=await grant({env:scopedEnv(f),authenticatedOwner:f.auth,readOnly:true});
     if(result.memberGrantVerified!==true||!Number.isSafeInteger(result.grantExpiresAt)||result.grantExpiresAt*1000<=now())throw Error();
     f.accessState='active';f.grantExpiresAt=result.grantExpiresAt;f.phase='granted';
    }
    delete f.uncertainOp;
   }catch(error){
    if(error instanceof CreditBlock)fail(409,'Check owner credits. The previous write still needs reconciliation.');
    fail(409,'Remote state remains unconfirmed. No write was repeated.');}
  }else if(operation==='forget'){
   if(!['stored','granted','executed'].includes(f.phase))fail(409,'Only a confirmed synthetic record can be removed.');
   const previousPhase=f.phase;
   f.uncertainOp='forget';f.phase='unconfirmed';
   try{
    const result=await store('forget',{env:scopedEnv(f),authenticatedOwner:f.auth});
    if(result.deleted!==true||result.ownerIdentityVerified!==true||result.reference!==f.reference)throw Error();
    f.stored=false;f.phase='deleted';delete f.uncertainOp;
   }catch(error){
    if(error instanceof CreditBlock){
     f.phase=previousPhase;delete f.uncertainOp;f.credits=error.report.availableCredits;
     fail(409,'Check owner credits before deletion. No deletion was confirmed.');
    }
    fail(409,'Synthetic deletion unconfirmed. Reconcile its reference before retrying.');}
  }else fail(404,'Unknown owner operation.');
  return status(state,workspace);
 }
 return {status,act,drop};
}
