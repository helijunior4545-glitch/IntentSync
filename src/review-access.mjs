import {SandboxStageError} from './terminal3.mjs';
import {PRIVATE_VERSION,PRIVATE_TAIL} from './private-release.mjs';

const did=/^did:t3n:[a-f0-9]{40}$/;
const fail=stage=>{throw new SandboxStageError(stage);};

export function privateIdentities(owner,agent,contract){
 const tenant='did:t3n:'+contract?.slice(2,42);
 if(!did.test(owner)||!did.test(agent)||!did.test(tenant)||
    contract!=='z:'+tenant.slice(8)+':'+PRIVATE_TAIL||
    new Set([owner,agent,tenant]).size!==3)fail('identity_separation_required');
 return {ownerDid:owner,agentDid:agent,tenantDid:tenant,contract,contractVersion:PRIVATE_VERSION};
}

// Member grants are contract-scoped. A wildcard must never look like an absent grant.
export async function readReviewRows(client,agent,contract){
 let doc;
 try{doc=await client.getMemberDelegation();}
 catch{fail('member_delegation_read');}
 if(!Array.isArray(doc?.grants)||doc.grants.some(r=>!r||typeof r.grantee!=='string'||typeof r.contract_id!=='string'))
  fail('member_delegation_response_unconfirmed');
 return doc.grants.filter(r=>r.grantee===agent&&(r.contract_id===contract||r.contract_id==='*'));
}

export function reviewState(rows,contract,version,now){
 if(!rows.length)return 'absent';
 const [row]=rows;
 const start=row.window?.valid_from_secs,end=row.window?.valid_until_secs;
 if(rows.length!==1||row.contract_id!==contract||row.function!=='review'||row.version_req!=='='+version||
    !Array.isArray(row.scopes)||row.scopes.length||!Array.isArray(row.allowed_hosts)||row.allowed_hosts.length||
    (row.legacy_read_scopes!=null&&(!Array.isArray(row.legacy_read_scopes)||row.legacy_read_scopes.length))||
    !Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>now||end<=start||end-start>3600)
  return 'conflict';
 return end>now?'active':'expired';
}

// Works after a fresh sign-in, even when the old case reference is gone.
export async function manageReviewAccess({env,auth,revoke=false,now=Date.now,stillCurrent=()=>true}){
 const {ownerDid,agentDid,contract}=privateIdentities(env.T3N_PILOT_OWNER_DID,env.T3N_PILOT_AGENT_DID,env.T3N_PILOT_CONTRACT);
 if(auth?.trustAnchorConfigured!==true||auth.did?.value!==ownerDid)fail('owner_identity_mismatch');
 const read=()=>readReviewRows(auth.client,agentDid,contract);
 const rows=await read();
 const state=reviewState(rows,contract,PRIVATE_VERSION,Math.floor(now()/1000));
 if(!revoke||state==='absent'||state==='conflict')
  return {state,expiresAt:state==='active'?rows[0].window.valid_until_secs:null};
 if(!stillCurrent())fail('owner_session_expired');
 try{
  await auth.client.removeMemberDelegationGrants([{grantee:agentDid,contract_id:contract}]);
  if((await read()).length)fail('member_revocation_unconfirmed');
 }catch{fail('member_revocation_unconfirmed');}
 return {state:'revoked',expiresAt:null};
}
