import {validateMap} from './private-pilot.mjs';
import {sandboxSession,SandboxStageError} from './terminal3.mjs';
import {inspectPrivateContext,tenantPrivateContext,PRIVATE_TAIL} from './private-release.mjs';
import {resolvePilotAgent} from './delegated-pilot.mjs';
const stage=e=>e instanceof SandboxStageError?e.stage:'integration_unconfirmed';
let pending;
// One bounded, read-only service probe. Never expose credentials, usage balance,
// private data, or an unverified caller DID; never execute a contract.
export async function workspaceIntegration({env=process.env,session=sandboxSession,context=tenantPrivateContext,inspect=inspectPrivateContext,resolveAgent=resolvePilotAgent,timeoutMs=25000}={}){
 const base={environment:'sandbox',checkedAt:new Date().toISOString(),serviceAuthenticated:false,trustAnchorVerified:false,registeredArtifactVerified:false,mapActive:false,mapAclVerified:false,agentIdentityVerified:false,visitorIdentityVerified:false,privateDataAllowed:false,contractExecuted:false,countsTowardAdoption:false};
 if(!env.T3N_API_KEY)return {...base,status:'not_configured'};
 if(pending)return {...base,status:'busy'};
 const work=(async()=>{let report={...base};try{
  const a=await session({key:env.T3N_API_KEY});
  if(a.trustAnchorConfigured!==true||!/^did:t3n:[a-f0-9]{40}$/.test(a.did?.value||''))throw new SandboxStageError('tenant_identity_unconfirmed');
  report={...report,serviceAuthenticated:true,trustAnchorVerified:true};
  const ctx=await context({session:async()=>a});const registered=await inspect(ctx);
  if(!registered.artifactMatches||!registered.registered)throw new SandboxStageError('private_artifact_unconfirmed');
  report={...report,registeredArtifactVerified:true,contract:{version:registered.version,digest:registered.digest}};
  const map=await ctx.tenant.maps.getStatus(PRIVATE_TAIL);
  report.mapActive=map==='active'||map?.status==='active';
  // An active lifecycle state is never readback of permissions.
  if(!report.mapActive)throw new SandboxStageError('private_map_status_unconfirmed');
  if(map?.status==='active'&&ctx.name&&ctx.name===env.T3N_PILOT_CONTRACT&&
     /^[1-9][0-9]*$/.test(env.T3N_PRIVATE_CONTRACT_ID||'')){
   validateMap(map,Number(env.T3N_PRIVATE_CONTRACT_ID));
   report.mapAclVerified=true;
  }
  if(env.T3N_PILOT_AGENT_API_KEY&&env.T3N_PILOT_AGENT_DID){await resolveAgent({sdk:a.sdk,env});report.agentIdentityVerified=true;}
  return {...report,status:'connected',diagnostic:report.mapAclVerified?'service_verified':'acl_readback_required'};
 }catch(error){return {...report,status:'partial',diagnostic:stage(error)};}})();
 pending=work;work.finally(()=>{if(pending===work)pending=undefined;}).catch(()=>{});
 let timer;try{return await Promise.race([work,new Promise(resolve=>{timer=setTimeout(()=>resolve({...base,status:'unavailable',diagnostic:'timeout'}),timeoutMs);})]);}finally{clearTimeout(timer);}
}

// Process-wide, service-only snapshot. Never put owner sessions or workspace
// evidence here. Charge the existing remote quota only for a new probe.
export function serviceCache(probe=workspaceIntegration,now=Date.now){
 let current,expires=0,flight;
 function peek(){return now()<expires?current:null;}
 async function read(reserve){
  if(peek())return current;
  if(flight)return flight;
  if(!reserve())return null;
  flight=Promise.resolve().then(()=>probe()).then(report=>{
   const ttl=report.status==='connected'?180000:30000;
   expires=now()+ttl;
   current={...report,expiresAt:new Date(expires).toISOString()};
   return current;
  }).finally(()=>{flight=undefined;});
  return flight;
 }
 return {peek,read};
}
