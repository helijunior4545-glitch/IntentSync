// One explicitly confirmed synthetic invocation per reference, with durable
// claim-before-call semantics. A lost response is never retried automatically.
import {createHash} from 'node:crypto';
import {preparePrivatePilot,invokePreparedPrivatePilot,grantPrivateReview} from './private-pilot.mjs';
import {checkOrganisationGrant} from './org-delegation.mjs';
import {auditPrivatePilot} from './private-audit.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
const SHA=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fail=(diagnostic,message)=>Object.assign(Error(message),{diagnostic});
export const runKey=(env)=>hash(JSON.stringify(['intentsync.delegated-review.v1',env.T3N_PILOT_CONTRACT,'0.1.0',env.T3N_PILOT_OWNER_DID,env.T3N_PILOT_AGENT_DID,env.T3N_PRIVATE_REFERENCE]));
export function validPilotScope(workspace,key){return UUID.test(workspace||'')&&SHA.test(key||'');}
export async function executeOwnerReview({env,authenticatedOwner,workspace,storage,stillCurrent=()=>true,
 grant=grantPrivateReview,prepare=preparePrivatePilot,orgCheck=checkOrganisationGrant,invoke=invokePreparedPrivatePilot,audit=auditPrivatePilot,now=Date.now}){
 if(env.T3N_OWNER_DELEGATED_ENABLED!=='1')throw fail('execution_disabled','Delegated execution is not enabled.');
 const key=runKey(env);
 if(!validPilotScope(workspace,key))throw fail('invalid_workspace','A valid workspace is required.');
 const journal=await storage.requireReady();
 // A prior pending claim may have reached the node. Do not repeat even after restart.
 const existing=await journal.getPilotRun(workspace,key);
 if(existing)return existing;
 const member=await grant({env,authenticatedOwner,readOnly:true});
 if(member.memberGrantVerified!==true||!Number.isSafeInteger(member.grantExpiresAt)||member.grantExpiresAt*1000<=now())throw fail('member_grant_unconfirmed','Refresh the narrow owner delegation before execution.');
 const ctx=await prepare({env,allowStatusOnly:env.T3N_OWNER_ALLOW_STATUS_ONLY_SYNTHETIC==='1'});
 const org=await orgCheck({env,auth:ctx.deployment.auth});
 if(org.organisationGrantVerified!==true)throw fail(org.diagnostic,'The organisation administrator must confirm the direct review-only grant.');
 if(!stillCurrent()||member.grantExpiresAt*1000<=now())throw fail('owner_session_expired','Owner session or delegation expired before execution.');
 const pending={id:key,status:'pending',createdAt:new Date(now()).toISOString(),syntheticOnly:true,countsTowardAdoption:false,
  organisationGrantVerified:true,memberGrantVerified:true,mapAclVerified:ctx.mapAclVerified===true,
  registeredArtifactVerified:true,contractExecuted:false,delegatedInvocationVerified:false,activityLogReconciled:false};
 const claimed=await journal.claimPilotRun(workspace,key,pending);
 if(!claimed){const raced=await journal.getPilotRun(workspace,key);if(raced)return raced;throw fail('claim_conflict','An execution claim already exists. Do not retry.');}
 let done;
 try{
  if(!stillCurrent()||member.grantExpiresAt*1000<=now())throw Error('Session expired after claim');
  const proof=await invoke(ctx,ctx.mapAclVerified?{}:{syntheticMapConfirmation:ctx.syntheticConfirmation});
  if(proof.contractExecuted!==true||proof.delegatedInvocationAccepted!==true||proof.reference!==env.T3N_PRIVATE_REFERENCE||
     proof.paymentExecuted!==false||proof.countsTowardAdoption!==false||proof.syntheticOnly!==true||
     proof.contract?.name!==env.T3N_PILOT_CONTRACT||proof.contract?.version!=='0.1.0'||
     proof.contract?.sha256!==ctx.deployment.digest||proof.ownerDidHash!==hash(env.T3N_PILOT_OWNER_DID)||proof.agentDidHash!==hash(env.T3N_PILOT_AGENT_DID))throw Error('Uncorrelated invocation response');
  done={...pending,status:'completed',contractExecuted:true,delegatedInvocationVerified:true,proof};
 }catch{
  done={...pending,status:'unconfirmed',diagnostic:'remote_invocation_unconfirmed'};
 }
 // If finishing fails the existing pending row is the authoritative record.
 if(!await journal.finishPilotRun(workspace,key,done))throw fail('journal_unconfirmed','Execution ledger update unconfirmed. Do not retry.');
 if(done.status!=='completed')return done;
 // Audit is secondary evidence, not a prerequisite for storing the correlated
 // response. Its visibility is partial and it cannot attest the exact reference.
 try{
  const {startedAtMs,completedAtMs}=done.proof.invocationWindow;
  const report=await audit({env:{...env,T3N_PILOT_AUDIT_FROM_MS:String(startedAtMs-5000),T3N_PILOT_AUDIT_TO_MS:String(completedAtMs+5000)}});
  if(report.completeWithinSessionScope===true&&report.matched===1&&report.outcomes.success===1&&report.entries?.length===1&&
    report.ownerDidHash===done.proof.ownerDidHash&&report.agentDidHash===done.proof.agentDidHash&&report.contract===done.proof.contract.name){
   const updated={...done,activityLogReconciled:true,audit:{source:'terminal3_activity_log',entry:report.entries[0],correlatesExactReference:false,contractVersionVerifiedByLog:false}};
   if(await journal.auditPilotRun(workspace,key,updated))done=updated;
  }
 }catch{/* Keep the already persisted execution proof; audit is unresolved. */}
 return done;
}
