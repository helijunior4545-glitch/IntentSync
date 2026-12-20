// A recorded direct org grant is independent from the owner's narrower grant.
// Read from the configured organisation using its authenticated administrator.
// A separate explicit CLI option may add a narrow direct grant.
import {sandboxSession,SandboxStageError} from './terminal3.mjs';
import {step} from './private-release.mjs';
const DID=/^did:t3n:[a-f0-9]{40}$/;
const CONTRACT=/^z:[a-f0-9]{40}:intentsync-private-review$/;
const fail=stage=>{throw new SandboxStageError(stage);};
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
 // Org edges support functions/scopes only; version/window/host constraints
 // belong to the member edge. Do not equate a wildcard or broad grant to this one.
 const narrow=rows.length===1&&rows[0].contract_id===contractId&&rows[0].function==='review'&&
   Array.isArray(rows[0].scopes)&&rows[0].scopes.length===0&&
   ['version_req','window','allowed_hosts','legacy_read_scopes'].every(k=>rows[0][k]===undefined);
 if(doc.grantee_kinds?.[agent]!==undefined&&doc.grantee_kinds[agent]!=='agent')fail('organisation_grantee_kind_mismatch');
 return {rows,narrow};
 };
 let {rows,narrow}=await read();
 // Explicit operator action only. Never replace unrelated grants or broaden an existing grant.
 if(confirmGrant&&!narrow){
  if(rows.length)fail('existing_organisation_grant_reconcile');
  await step('organisation_grant_write',()=>client.addDelegationGrants({orgDid,grants:[{grantee:agent,contract_id:contractId,function:'review',scopes:[]}]}));
  ({rows,narrow}=await read());
  if(!narrow)fail('organisation_grant_write_unconfirmed');
 }
 return {organisationGrantVerified:narrow,diagnostic:narrow?'direct_review_grant_verified':rows.length?'organisation_grant_not_narrow':'organisation_grant_missing',
  source:'terminal3_org_delegation_readback',effectiveAuthorizationVerified:false,contractExecuted:false,countsTowardAdoption:false};
}
