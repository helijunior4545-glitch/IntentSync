// Operator-only pilot integration. No public browser can supply a DID or a key.
// The agent's opaque key is distinct from the tenant and the human owner.
import {createHash,randomUUID} from 'node:crypto';
import {sandboxSession,sandboxTrustAnchor,SandboxStageError} from './terminal3.mjs';
import {verifiedReviewDeployment,REVIEW_VERSION} from './verified-release.mjs';
import {compilePayment} from './payment-policy.mjs';
import {correlatedReviewResult} from './review-runtime.mjs';

const DID=/^did:t3n:[a-f0-9]{40}$/;
const CONTRACT=/^z:[a-f0-9]{40}:intentsync-integrity$/;
const sha256=value=>createHash('sha256').update(value).digest('hex');
const didValue=value=>typeof value==='string'?value:value?.value;
const sample=()=>compilePayment({amountCents:1200000,currency:'USD',limitCents:1000000,invoiceVerified:true,vendorVerified:true});
function requireValue(value,pattern,stage){
 if(typeof value!=='string'||!pattern.test(value))throw new SandboxStageError(stage);
 return value;
}
async function step(name,fn){
 try{return await fn();}
 catch(error){
  if(error instanceof SandboxStageError)throw error;
  const status=error?.status;
  throw new SandboxStageError(Number.isInteger(status)&&status>=400&&status<=599?name+'_http_'+status:name);
 }
}
function agentCredential(env){
 return requireValue(env.T3N_PILOT_AGENT_API_KEY,/^t3n_key_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/,'agent_credentials_missing_or_invalid');
}
function trustedNode(sdk){
 const url=new URL(sdk.getNodeUrl());
 if(url.protocol!=='https:'||url.username||url.password||!url.hostname.endsWith('.testnet.t3n.terminal3.io'))throw new SandboxStageError('unexpected_sandbox_node');
 return url.origin;
}

export async function resolvePilotAgent({sdk,env=process.env}){
 const expected=requireValue(env.T3N_PILOT_AGENT_DID,DID,'agent_did_missing');
 const apiKey=agentCredential(env);
 await step('environment_setup',()=>sdk.setEnvironment('sandbox'));
 await sandboxTrustAnchor(sdk);
 const baseUrl=trustedNode(sdk);
 const identity=await step('agent_authentication',()=>sdk.discoverWhoami({apiKey,baseUrl}));
 if(didValue(identity?.did)!==expected)throw new SandboxStageError('agent_identity_mismatch');
 return {did:expected,apiKey,baseUrl};
}

// Run only by the data owner, with their own credential and their express choice.
// updateMemberDelegation merges one grant; do not replace the whole document.
export async function grantPilotReview({env=process.env,session=sandboxSession,now=()=>Math.floor(Date.now()/1000),contractPattern=CONTRACT,version=REVIEW_VERSION,exclusive=false,readOnly=false,authenticatedOwner}={}){
 const owner=requireValue(env.T3N_PILOT_OWNER_DID,DID,'owner_did_missing');
 const agent=requireValue(env.T3N_PILOT_AGENT_DID,DID,'agent_did_missing');
 const contract=requireValue(env.T3N_PILOT_CONTRACT,contractPattern,'pilot_contract_missing');
 if(owner===agent||(!authenticatedOwner&&!env.T3N_PILOT_OWNER_KEY))throw new SandboxStageError('owner_credentials_missing_or_invalid');
 const authenticated=authenticatedOwner||await session({key:env.T3N_PILOT_OWNER_KEY});
 if(authenticated.trustAnchorConfigured!==true||authenticated.did?.value!==owner)throw new SandboxStageError('owner_identity_mismatch');
 const {client}=authenticated;
 const timestamp=now();
 const grant={grantee:agent,contract_id:contract,version_req:'='+version,function:'review',scopes:[],
  allowed_hosts:[],window:{valid_from_secs:timestamp,valid_until_secs:timestamp+3600}};
 const read=async()=>{
  const doc=await step('member_delegation_read',()=>client.getMemberDelegation());
  if(!Array.isArray(doc?.grants))throw new SandboxStageError('member_delegation_response_unconfirmed');
  return doc.grants.filter(row=>row?.grantee===agent&&row.contract_id===contract&&(exclusive||row.function==='review'||row.function==='*'));
 };
 const matches=row=>row.function==='review'&&row.version_req===grant.version_req&&
  Array.isArray(row.scopes)&&row.scopes.length===0&&Array.isArray(row.allowed_hosts)&&row.allowed_hosts.length===0&&
  Number(row.window?.valid_from_secs)<=timestamp&&Number(row.window?.valid_until_secs)>timestamp&&
  Number(row.window?.valid_until_secs)<=timestamp+3600;
 const existing=await read();
 if(existing.length){
  if(existing.length===1&&matches(existing[0]))return {memberGrantVerified:true,alreadyGranted:true,organisationGrantVerified:false,grantExpiresAt:Number(existing[0].window.valid_until_secs)};
  // Never overwrite a pre-existing broader, expired or otherwise different grant.
  throw new SandboxStageError('existing_delegation_reconcile');
 }
 if(readOnly)return {memberGrantVerified:false,alreadyGranted:false,organisationGrantVerified:false,grantExpiresAt:null};
 await step('member_delegation_write',()=>client.updateMemberDelegation(grant));
 const saved=await read();
 if(saved.length!==1||!matches(saved[0]))throw new SandboxStageError('member_delegation_unconfirmed');
 return {memberGrantVerified:true,alreadyGranted:false,organisationGrantVerified:false,grantExpiresAt:Number(saved[0].window.valid_until_secs)};
}

// The node enforces both member and organisation grants on invoke(). The
// operator submits only fixed synthetic facts; this is not a data-owner login UI.
export async function runDelegatedPilot({env=process.env,session=sandboxSession,verifyDeployment=verifiedReviewDeployment,resolveAgent=resolvePilotAgent}={}){
 const owner=requireValue(env.T3N_PILOT_OWNER_DID,DID,'owner_did_missing');
 if(!env.T3N_API_KEY)throw new SandboxStageError('credentials_missing');
 const authenticated=await session({key:env.T3N_API_KEY});
 const contract=await step('registered_artifact',()=>verifyDeployment(authenticated));
 const agent=await resolveAgent({sdk:authenticated.sdk,env});
 if(agent.did===owner||agent.did===authenticated.did.value)throw new SandboxStageError('identity_separation_required');
 if(contract.name!==env.T3N_PILOT_CONTRACT||contract.version!==REVIEW_VERSION||!/^[a-f0-9]{64}$/.test(contract.sha256||''))throw new SandboxStageError('pilot_contract_mismatch');
 const plan=sample(),reviewId=randomUUID();
 const result=await step('delegated_invocation',()=>authenticated.sdk.invoke({baseUrl:agent.baseUrl,apiKey:agent.apiKey,request:{
  contract_id:contract.name,contract_version:contract.version,function_name:'review',pii_did:owner,
  input:{reviewId,planDigest:plan.digest,facts:plan.input}
 }}));
 const correlated=await step('review_response',()=>correlatedReviewResult(result,plan,reviewId));
 return {schema:'intentsync.operator-proof.v1',timestamp:new Date().toISOString(),environment:'sandbox',
  mode:'delegated_operator_smoke',countsTowardAdoption:false,reviewId,planDigest:plan.digest,
  contract,agentDidHash:sha256(agent.did),ownerDidHash:sha256(owner),agentIdentityVerified:true,
  registeredArtifactVerified:true,contractExecuted:true,delegatedInvocationAccepted:true,
  ...correlated,privateVaultUsed:false,paymentExecuted:false,evidenceType:'correlated_application_response'};
}
