import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {verifiedComponent} from './contract-artifact.mjs';
import {sandboxSession,SandboxStageError} from './terminal3.mjs';

export const PRIVATE_TAIL='intentsync-private-review';
export const PRIVATE_VERSION='0.1.0';
const DID=/^did:t3n:[a-f0-9]{40}$/;
const SHA=/^[a-f0-9]{64}$/;
const base=new URL('../contracts/private-release/',import.meta.url);
const fail=stage=>{throw new SandboxStageError(stage);};
export async function step(stage,fn){
 try{return await fn();}catch(e){if(e instanceof SandboxStageError)throw e;throw new SandboxStageError(stage);}
}
export async function privateArtifact({root=base,revisionPath=new URL('../.build-revision',import.meta.url)}={}){
 const manifest=JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
 if(manifest.contract!==PRIVATE_TAIL||manifest.version!==PRIVATE_VERSION||manifest.file!=='intentsync_private_review.wasm'||
    !SHA.test(manifest.sha256||'')||!/^[a-f0-9]{40}$/.test(manifest.sourceCommit||'')||
    !Number.isSafeInteger(manifest.validationRunId)||manifest.validationRunId<=0)fail('invalid_private_release_manifest');
 const revision=(await readFile(revisionPath,'utf8')).trim();
 if(revision!==manifest.sourceCommit)fail('private_release_revision_mismatch');
 const {bytes,digest}=await verifiedComponent(fileURLToPath(new URL(manifest.file,root)),manifest.sha256);
 return {bytes,digest,version:manifest.version,sourceCommit:manifest.sourceCommit,validationRunId:manifest.validationRunId};
}
export async function tenantPrivateContext({session=sandboxSession,artifact=privateArtifact}={}){
 const release=await step('local_private_artifact',artifact);
 const auth=await session();
 if(auth.trustAnchorConfigured!==true||!DID.test(auth.did?.value||''))fail('tenant_identity_unconfirmed');
 const tenant=new auth.sdk.TenantClient({t3n:auth.client,baseUrl:auth.sdk.getNodeUrl(),tenantDid:auth.did.value});
 await step('tenant_authentication',()=>typeof tenant.tenant?.me==='function'?tenant.tenant.me():tenant.me());
 return {release,auth,tenant,name:'z:'+auth.did.value.slice(8)+':'+PRIVATE_TAIL};
}
export async function inspectPrivateContext(ctx){
 const versions=await step('private_versions',()=>ctx.tenant.contracts.versions(PRIVATE_TAIL));
 if(!Array.isArray(versions))fail('private_versions_unconfirmed');
 const rows=versions.filter(r=>r?.version===PRIVATE_VERSION);
 if(rows.length>1)fail('ambiguous_private_version');
 const row=rows[0];
 if(row&&(row.name!==ctx.name||!SHA.test(row.wasm_sha256||'')))fail('private_version_unconfirmed');
 return {name:ctx.name,version:PRIVATE_VERSION,registered:!!row,artifactMatches:!!row&&row.wasm_sha256===ctx.release.digest,
  digest:ctx.release.digest,remoteDigest:row?.wasm_sha256||null,contractExecuted:false};
}
export async function verifyPrivateDeployment(options){
 const ctx=await tenantPrivateContext(options);
 const inspection=await inspectPrivateContext(ctx);
 if(!inspection.registered)fail('private_version_not_registered');
 if(!inspection.artifactMatches)fail('private_registered_artifact_mismatch');
 return {...ctx,...inspection};
}
// Explicit, one-time write. A preexisting version or uncertain response is never overwritten.
export async function provisionPrivate({confirm,...options}={}){
 if(confirm!==PRIVATE_VERSION)fail('explicit_private_registration_required');
 const ctx=await tenantPrivateContext(options);
 const before=await inspectPrivateContext(ctx);
 if(before.registered)fail('private_version_already_registered_reconcile');
 const r=await step('private_registration',()=>ctx.tenant.contracts.register({tail:PRIVATE_TAIL,version:PRIVATE_VERSION,wasm:ctx.release.bytes}));
 if(r?.name!==ctx.name||!Number.isSafeInteger(r.contract_id)||r.contract_id<=0)fail('private_registration_unconfirmed');
 const inspection=await inspectPrivateContext(ctx);
 if(!inspection.artifactMatches)fail('private_registration_digest_mismatch');
 // Only the numeric ID returned by this verified registration may get the ACL.
 const acl={only:[r.contract_id]};
 try{
  await ctx.tenant.maps.create({tail:PRIVATE_TAIL,visibility:'private',readers:acl,writers:acl});
 }catch{
  // Registration has already happened. Return the confirmed ID so the
  // operator can reconcile the map in the tenant console; do not retry.
  return {...inspection,contractId:r.contract_id,mapCreateAccepted:false,mapAclVerified:false,reconciliationRequired:true};
 }
 return {...inspection,contractId:r.contract_id,mapCreateAccepted:true,mapAclVerified:false,reconciliationRequired:false};
}
// We don't guess the shape of an unverified SDK response or print map data.
// A live operator must compare the exact status and registration ID before use.
export async function inspectPrivateMap(options={}){
 const ctx=await verifyPrivateDeployment(options);
 const status=await step('private_map_status',()=>ctx.tenant.maps.getStatus(PRIVATE_TAIL));
 // SDK 5.44.0 live testnet returns the string 'active', not ACL metadata.
 // Never infer privacy or exact ACLs from a lifecycle status alone.
 if(status==='active')return {name:ctx.name,version:PRIVATE_VERSION,registeredArtifactVerified:true,mapStatusReceived:true,
  mapStatus:'active',mapActive:true,mapAclReadable:false,mapAclVerified:false,responseKeys:[],visibility:null,readers:null,writers:null,contractExecuted:false};
 if(!status||typeof status!=='object'||Array.isArray(status))fail('private_map_status_unconfirmed');
 // Only return ACL-related metadata, never entries or arbitrary response values.
 const keys=Object.keys(status).sort();
 const acl=only=>Array.isArray(only?.only)&&only.only.every(n=>Number.isSafeInteger(n)&&n>0)?{only:only.only}:null;
 const visibility=status.visibility==='private'||status.visibility==='public'?status.visibility:null;
 return {name:ctx.name,version:PRIVATE_VERSION,registeredArtifactVerified:true,mapStatusReceived:true,
  responseKeys:keys,visibility,readers:acl(status.readers),writers:acl(status.writers),
  mapAclReadable:!!(visibility&&acl(status.readers)&&acl(status.writers)),mapAclVerified:false,contractExecuted:false};
}
