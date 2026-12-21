import {ownerAuthConfig} from './owner-onboarding.mjs';
export function deploymentReport(env,release){
 const blockers=[],warnings=[];
 let origin;
 try{origin=new URL(env.PUBLIC_ORIGIN);}catch{}
 if(!origin||origin.protocol!=='https:'||origin.origin!==env.PUBLIC_ORIGIN)blockers.push('https_origin_required');
 if(env.NODE_ENV!=='production')blockers.push('production_mode_required');
 if(env.T3N_PILOT_OWNER_KEY)blockers.push('remove_owner_key');
 if(env.NODE_TLS_REJECT_UNAUTHORIZED==='0')blockers.push('tls_verification_disabled');
 if(!release.revision||!release.privateContract||release.privateContract.sourceCommit!==release.revision)
  blockers.push('verified_private_build_required');
 if(!release.contract)blockers.push('missing_integrity_manifest');
 if(Object.hasOwn(env,'DATABASE_URL')){
  try{
   const url=new URL(env.DATABASE_URL);
   if(!['postgres:','postgresql:'].includes(url.protocol)||!url.hostname)throw Error();
   if(url.searchParams.get('sslmode')!=='verify-full')warnings.push('review_database_transport');
  }catch{blockers.push('invalid_database_url');}
 }else warnings.push('verify_persistent_sqlite_volume');
 if(Boolean(env.OPENAI_API_KEY)!==Boolean(env.OPENAI_MODEL))warnings.push('incomplete_ai_config');
 const auth=ownerAuthConfig(env);
 if(env.T3N_OWNER_AUTH_ENABLED==='1'&&!auth.enabled)blockers.push('owner_login_config');
 if(env.T3N_OWNER_DELEGATED_ENABLED==='1'){
  if(!auth.enabled||!env.T3N_API_KEY||!env.T3N_PILOT_AGENT_API_KEY||
     !/^did:t3n:[a-f0-9]{40}$/.test(env.T3N_PILOT_ORG_DID||'')||
     !/^[1-9]\d*$/.test(env.T3N_PRIVATE_CONTRACT_ID||''))blockers.push('delegated_review_config');
  if(env.T3N_OWNER_ALLOW_STATUS_ONLY_SYNTHETIC==='1')warnings.push('map_acl_not_guaranteed');
 }
 return {status:blockers.length?'blocked':'checks_passed',blockers,warnings,remoteChecks:false,syntheticOnly:true};
}
