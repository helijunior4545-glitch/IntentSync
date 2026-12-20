// The organisation edge requires a nonempty scope on testnet org-data 4.3.0.
// Reserve a single fictional-only path. The owner's member grant still has
// no profile scopes, the private-review contract rejects the user-profile
// input channel, and this application never writes org data at this path.
import {sandboxSession,SandboxStageError} from './terminal3.mjs';
import {step} from './private-release.mjs';
export const SYNTHETIC_ORG_SCOPE='intentsync/synthetic-review';
const DID=/^did:t3n:[a-f0-9]{40}$/;
const CONTRACT=/^z:[a-f0-9]{40}:intentsync-private-review$/;
const fail=stage=>{throw new SandboxStageError(stage);};
const scopedReview=()=>[{path:SYNTHETIC_ORG_SCOPE,access:['read']}];
function isExactSyntheticScope(scopes){
 return Array.isArray(scopes)&&scopes.length===1&&scopes[0]?.path===SYNTHETIC_ORG_SCOPE&&
  Object.keys(scopes[0]).sort().join(',')==='access,path'&&
  Array.isArray(scopes[0].access)&&scopes[0].access.length===1&&scopes[0].access[0]==='read';
}
async function verifyOrgAgent(client,orgDid,agent){
 let cursor;const seen=new Set();
 for(let i=0;i<20;i++){
  const page=await step('organisation_agent_roster',()=>client.listAgents({orgDid,...(cursor?{cursor}:{})}));
  if(!Array.isArray(page?.agents))fail('organisation_agent_roster_unconfirmed');
  if(page.agents.some(row=>row?.did===agent))return;
  if(!page.next_cursor)break;
  if(typeof page.next_cursor!=='string'||seen.has(page.next_cursor))fail('organisation_agent_roster_unconfirmed');
  cursor=page.next_cursor;seen.add(cursor);
 }
 fail('organisation_agent_membership_unconfirmed');
}
// Translate only recognised error categories; never expose raw node responses.
function safeWriteFailure(error){
 const detail=String(error?.detail||error?.message||'');
 if(/scopes must not be empty/i.test(detail))return 'organisation_grant_scope_required';
 if(/InvalidGrant/i.test(detail))return 'organisation_grant_invalid';
 if(error?.httpStatus===-32602)return 'organisation_grant_invalid_parameters';
 return 'organisation_grant_write_unconfirmed';
}
export async function checkOrganisationGrant({env=process.env,auth,session=sandboxSession,confirmGrant=false}={}){
 const orgDid=env.T3N_PILOT_ORG_DID,agent=env.T3N_PILOT_AGENT_DID,contractId=env.T3N_PILOT_CONTRACT;
 if(!DID.test(orgDid||'')||!DID.test(agent||'')||!CONTRACT.test(contractId||'')||orgDid===agent)fail('organisation_configuration_required');
 auth=auth||await session({key:env.T3N_API_KEY});
 if(auth.trustAnchorConfigured!==true||auth.did?.value!=='did:t3n:'+contractId.slice(2,42))fail('organisation_admin_identity_unconfirmed');
 const sdk=auth.sdk;
 if(typeof sdk.createOrgDataClientFromSession!=='function')fail('organisation_grant_sdk_unavailable');
 const client=sdk.createOrgDataClientFromSession(auth.client,sdk.getNodeUrl());
 if(await step('organisation_admin_check',()=>client.amIAdmin({orgDid}))!==true)fail('organisation_admin_unconfirmed');
 const read=async()=>{
  const doc=await step('organisation_grant_read',()=>client.getDelegation({orgDid,contractId}));
  if(doc?.contract_id!==contractId||!Array.isArray(doc.grants))fail('organisation_grant_response_unconfirmed');
  const rows=doc.grants.filter(g=>g?.grantee===agent);
  // Version, validity and egress constraints belong to the member edge.
  // Never accept empty, wildcard, extra, or broader data scopes.
  const narrow=rows.length===1&&rows[0].contract_id===contractId&&rows[0].function==='review'&&
   isExactSyntheticScope(rows[0].scopes)&&
   ['version_req','window','allowed_hosts','legacy_read_scopes'].every(k=>rows[0][k]===undefined);
  if(doc.grantee_kinds?.[agent]!==undefined&&doc.grantee_kinds[agent]!=='agent')fail('organisation_grantee_kind_mismatch');
  return {rows,narrow};
 };
 let {rows,narrow}=await read();
 // Explicit CLI action only. No replacement or broadening of existing grants.
 if(confirmGrant&&!narrow){
  if(rows.length)fail('existing_organisation_grant_reconcile');
  await verifyOrgAgent(client,orgDid,agent);
  ({rows,narrow}=await read());
  if(rows.length&&!narrow)fail('existing_organisation_grant_reconcile');
  if(!narrow){
   try{await client.addDelegationGrants({orgDid,grants:[{grantee:agent,contract_id:contractId,function:'review',scopes:scopedReview()}]});}
   catch(error){fail(safeWriteFailure(error));}
   ({rows,narrow}=await read());
   if(!narrow)fail('organisation_grant_write_unconfirmed');
  }
 }
 return {organisationGrantVerified:narrow,diagnostic:narrow?'direct_review_grant_verified':rows.length?'organisation_grant_not_narrow':'organisation_grant_missing',
  requiredScope:SYNTHETIC_ORG_SCOPE,requiredAccess:'read',syntheticOnly:true,
  source:'terminal3_org_delegation_readback',effectiveAuthorizationVerified:false,contractExecuted:false,countsTowardAdoption:false};
}
