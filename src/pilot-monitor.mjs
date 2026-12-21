import {ownerBalance} from './owner-credits.mjs';
import {manageReviewAccess} from './review-access.mjs';
import {preparePrivatePilot} from './private-pilot.mjs';
import {checkOrganisationGrant} from './org-delegation.mjs';

// Read-only agent. Only this projection can leave the session.
export async function inspectPilot({env,auth,now=Date.now,prepare=preparePrivatePilot,org=checkOrganisationGrant}){
 const snapshot={checkedAt:now(),available:null,access:'unknown',expiresAt:null,
  deployment:'unchecked',organisation:'unchecked'};
 try{snapshot.available=await ownerBalance(auth.client);}catch{}
 try{
  const grant=await manageReviewAccess({env,auth,now});
  snapshot.access=grant.state;
  snapshot.expiresAt=grant.expiresAt;
 }catch{}
 if(env.T3N_PRIVATE_REFERENCE&&env.T3N_OWNER_DELEGATED_ENABLED==='1'){
  let ctx;
  try{
   ctx=await prepare({env,allowStatusOnly:true});
   snapshot.deployment=ctx.mapAclVerified?'verified':'status_only';
  }catch{snapshot.deployment='unknown';}
  if(ctx){
   try{
    const result=await org({env,auth:ctx.deployment.auth,confirmGrant:false});
    snapshot.organisation=result.organisationGrantVerified===true?'verified':'not_verified';
   }catch{snapshot.organisation='unknown';}
  }
 }
 return snapshot;
}

export function guidance(snapshot,phase,now,allowStatusOnly){
 const issues=[];
 if(phase==='unconfirmed')issues.push('reconcile');
 if(now-snapshot.checkedAt>=300000)issues.push('stale');
 if(snapshot.available===null)issues.push('balance_unknown');
 if(snapshot.available==='0')issues.push('fund');
 if(snapshot.access==='unknown')issues.push('access_unknown');
 if(snapshot.access==='conflict')issues.push('conflict');
 if(snapshot.access==='expired'||(snapshot.expiresAt&&snapshot.expiresAt*1000<=now))issues.push('expired');
 else if(snapshot.expiresAt&&snapshot.expiresAt*1000-now<=300000)issues.push('expiring');
 if(snapshot.access==='absent'&&['stored','granted'].includes(phase))issues.push('consent');
 if(snapshot.deployment==='unknown')issues.push('deployment');
 if(snapshot.deployment==='status_only'&&!allowStatusOnly)issues.push('acl');
 if(['unknown','not_verified'].includes(snapshot.organisation))issues.push('organisation');
 return issues;
}

// External model may order optional checks only. Never forward user content,
// identifiers, balances, transaction records or model-generated prose.
export async function prioritize(issues,{key,model,transport=fetch}){
 const candidates=issues.filter(code=>['balance_unknown','fund','access_unknown','conflict','expired','expiring','consent','deployment','acl','organisation'].includes(code));
 if(!key||!model||candidates.length<2||issues.includes('reconcile')||issues.includes('stale'))return null;
 const response=await transport('https://api.openai.com/v1/chat/completions',{
  method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  signal:AbortSignal.timeout(10000),
  body:JSON.stringify({model,store:false,response_format:{type:'json_object'},messages:[
   {role:'system',content:'Prioritize diagnostic checks for a sandbox contract. Return JSON {"first":"code"} selecting exactly one supplied issue. Prefer blockers to warnings and verification to changes.'},
   {role:'user',content:JSON.stringify(candidates)}
  ]})
 });
 if(!response.ok)return null;
 const data=await response.json();
 const {first}=JSON.parse(data.choices[0].message.content);
 return candidates.includes(first)?first:null;
}
