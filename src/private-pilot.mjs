// No public route accepts owner credentials, a DID override or private facts.
import {privateIdentities} from './review-access.mjs';
import {meteredOwnerCall} from './owner-credits.mjs';
import {createHash} from 'node:crypto';
import {sandboxSession,SandboxStageError} from './terminal3.mjs';
import {grantPilotReview,resolvePilotAgent} from './delegated-pilot.mjs';
import {PRIVATE_VERSION,PRIVATE_TAIL,privateArtifact,verifyPrivateDeployment,step} from './private-release.mjs';
const DID=/^did:t3n:[a-f0-9]{40}$/;
const CONTRACT=/^z:[a-f0-9]{40}:intentsync-private-review$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hash=value=>createHash('sha256').update(value).digest('hex');
const requireValue=(v,re,stage)=>{if(typeof v!=='string'||!re.test(v))throw new SandboxStageError(stage);return v;};
const strict=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys;
const fail=stage=>{throw new SandboxStageError(stage);};
function parameters(env){
 const owner=requireValue(env.T3N_PILOT_OWNER_DID,DID,'owner_did_missing');
 const contract=requireValue(env.T3N_PILOT_CONTRACT,CONTRACT,'private_contract_missing');
 const reference=requireValue(env.T3N_PRIVATE_REFERENCE,UUID,'private_reference_missing');
 const tenant='did:t3n:'+contract.slice(2,42);
 if(owner===tenant)fail('separate_owner_required');
 return {owner,contract,reference,tenant};
}
const smokeFacts=reference=>({reference,amountCents:1200000,limitCents:1000000,currency:'USD',invoiceVerified:true,vendorVerified:true});
function validateResult(value,reference){
 if(!strict(value,'decision,paymentExecuted,policySource,reference,route,schema')||
    value.schema!=='intentsync.private-review.v1'||value.reference!==reference||
    value.policySource!=='owner_asserted'||value.paymentExecuted!==false||
    value.decision!=='review_required'||value.route!=='escalate_exception')fail('private_review_response_unconfirmed');
 return {schema:value.schema,reference:value.reference,decision:value.decision,route:value.route,policySource:value.policySource,paymentExecuted:false};
}
export async function ownerPrivateOperation(mode,{env=process.env,session=sandboxSession,artifact=privateArtifact,authenticatedOwner,onBalance}={}){
 if(!['store','review','forget'].includes(mode))fail('invalid_owner_operation');
 const {owner,contract,reference}=parameters(env);
 privateIdentities(owner,env.T3N_PILOT_AGENT_DID,contract);
 await step('local_private_artifact',artifact);
 if(!authenticatedOwner&&!env.T3N_PILOT_OWNER_KEY)fail('owner_credentials_missing');
 const auth=authenticatedOwner||await session({key:env.T3N_PILOT_OWNER_KEY});
 if(auth.trustAnchorConfigured!==true||auth.did?.value!==owner)fail('owner_identity_mismatch');
 const result=await meteredOwnerCall(auth.client,'owner_'+mode,()=>auth.client.executeAndDecode({contract_id:contract,contract_version:PRIVATE_VERSION,
  function_name:mode,input:mode==='store'?smokeFacts(reference):{reference}}),onBalance);
 if(mode==='review')return {mode:'owner_review',ownerIdentityVerified:true,contractExecuted:true,...validateResult(result,reference)};
 const flag=mode==='store'?'stored':'deleted';
 if(!strict(result,mode==='store'?'reference,stored':'deleted,reference')||result.reference!==reference||result[flag]!==true)fail('owner_'+mode+'_unconfirmed');
 return {mode:'owner_'+mode,ownerIdentityVerified:true,reference,[flag]:true,contractExecuted:true,paymentExecuted:false};
}
export async function grantPrivateReview({env=process.env,artifact=privateArtifact,...options}={}){
 const {owner,tenant}=parameters(env);
 const agent=requireValue(env.T3N_PILOT_AGENT_DID,DID,'agent_did_missing');
 if(agent===owner||agent===tenant)fail('identity_separation_required');
 await step('local_private_artifact',artifact);
 return grantPilotReview({env,...options,contractPattern:CONTRACT,version:PRIVATE_VERSION,exclusive:true});
}
export function validateMap(status,id){
 if(!Number.isSafeInteger(id)||id<=0||status?.visibility!=='private'||
    !strict(status.readers,'only')||!strict(status.writers,'only')||
    !Array.isArray(status.readers.only)||!Array.isArray(status.writers.only)||
    status.readers.only.length!==1||status.writers.only.length!==1||
    status.readers.only[0]!==id||status.writers.only[0]!==id)fail('private_map_acl_unconfirmed');
}
export async function preparePrivatePilot({env=process.env,verify=verifyPrivateDeployment,resolveAgent=resolvePilotAgent,allowStatusOnly=false}={}){
 const {owner,contract,reference,tenant}=parameters(env);
 const expectedAgent=requireValue(env.T3N_PILOT_AGENT_DID,DID,'agent_did_missing');
 if(expectedAgent===owner||expectedAgent===tenant)fail('identity_separation_required');
 if(!env.T3N_API_KEY)fail('credentials_missing');
 const id=Number(env.T3N_PRIVATE_CONTRACT_ID);
 if(!/^[1-9][0-9]*$/.test(env.T3N_PRIVATE_CONTRACT_ID||'')||!Number.isSafeInteger(id))fail('private_contract_id_missing_or_invalid');
 const deployment=await verify({session:()=>sandboxSession({key:env.T3N_API_KEY})});
 if(deployment.name!==contract||deployment.auth.did?.value!==tenant||deployment.artifactMatches!==true||
    deployment.version!==PRIVATE_VERSION||!/^[a-f0-9]{64}$/.test(deployment.digest||''))fail('private_release_mismatch');
 const map=await step('private_map_status',()=>deployment.tenant.maps.getStatus(PRIVATE_TAIL));
 const statusOnly=map==='active';
 if(statusOnly){if(!allowStatusOnly)fail('private_map_acl_readback_unavailable');}
 else validateMap(map,id);
 const agent=await resolveAgent({sdk:deployment.auth.sdk,env});
 if(agent.did!==expectedAgent)fail('agent_identity_mismatch');
 // This is a scope-binding challenge, not a receipt or proof of ACLs.
 const syntheticConfirmation=statusOnly?hash(JSON.stringify(['intentsync.synthetic-map-ack.v1','sandbox',contract,PRIVATE_VERSION,id,deployment.digest,owner,agent.did,reference])):null;
 return {owner,contract,reference,deployment,agent,mapAclVerified:!statusOnly,syntheticConfirmation};
}
export async function checkPrivatePilot({syntheticStatusCheck=false,...options}={}){
 const {owner,contract,deployment,agent,mapAclVerified,syntheticConfirmation}=await preparePrivatePilot({...options,allowStatusOnly:syntheticStatusCheck});
 return {mode:syntheticStatusCheck?'private_synthetic_readiness':'private_operator_readiness',operatorChecksPassed:mapAclVerified,trustAnchorVerified:true,
  tenantAuthenticated:true,registeredArtifactVerified:true,mapAclVerified,agentIdentityVerified:true,
  ...(syntheticConfirmation?{mapStatus:'active',mapAclReadbackAvailable:false,syntheticConfirmationRequired:true,syntheticConfirmation,
   realDataAllowed:false,syntheticOnly:true}:{}),
  contract:{name:contract,version:PRIVATE_VERSION,sha256:deployment.digest},ownerDidHash:hash(owner),agentDidHash:hash(agent.did),
  ownerGrantVerified:false,organisationGrantVerified:false,contractExecuted:false,countsTowardAdoption:false,
  note:mapAclVerified?'Operator checks only. Owner grant and node authorization are separate gates.':'Lifecycle status only. Confirm the exact original provisioning and synthetic case before explicit smoke invocation. No real data or adoption.'};
}
export async function runPrivatePilot({syntheticMapConfirmation,...options}={}){
 const explicitSynthetic=syntheticMapConfirmation!==undefined;
 if(explicitSynthetic&&!/^[a-f0-9]{64}$/.test(syntheticMapConfirmation||''))fail('invalid_synthetic_confirmation');
 const context=await preparePrivatePilot({...options,allowStatusOnly:explicitSynthetic});
 return invokePreparedPrivatePilot(context,{syntheticMapConfirmation});
}
export async function invokePreparedPrivatePilot({owner,contract,reference,deployment,agent,mapAclVerified,syntheticConfirmation},{syntheticMapConfirmation}={}){
 const explicitSynthetic=syntheticMapConfirmation!==undefined;
 if(!mapAclVerified&&(!explicitSynthetic||!syntheticConfirmation||syntheticConfirmation!==syntheticMapConfirmation))fail('synthetic_confirmation_mismatch');
 if(explicitSynthetic&&(!syntheticConfirmation||syntheticConfirmation!==syntheticMapConfirmation))fail('synthetic_confirmation_mismatch');
 // The agent receives only the opaque reference, not the amount or thresholds.
 const startedAtMs=Date.now();
 const response=await step('private_delegated_review',()=>deployment.auth.sdk.invoke({baseUrl:agent.baseUrl,apiKey:agent.apiKey,request:{
  contract_id:contract,contract_version:PRIVATE_VERSION,function_name:'review',pii_did:owner,input:{reference}
 }}));
 const completedAtMs=Date.now();
 return {proofSchema:'intentsync.private-pilot-proof.v1',timestamp:new Date(completedAtMs).toISOString(),mode:'private_delegated_smoke',
  contract:{name:contract,version:PRIVATE_VERSION,sha256:deployment.digest},ownerDidHash:hash(owner),agentDidHash:hash(agent.did),
  invocationWindow:{startedAtMs,completedAtMs},activityLogReconciled:false,
  registeredArtifactVerified:true,mapAclVerified,agentIdentityVerified:true,delegatedInvocationAccepted:true,
  mapProvisioningAcknowledged:explicitSynthetic,aclEvidence:mapAclVerified?'sdk_readback':'operator_acknowledged_provisioning_status_only',
  syntheticOnly:true,contractExecuted:true,privateVaultUsed:true,countsTowardAdoption:false,evidenceType:'correlated_application_response',
  ...validateResult(response,reference)};
}
