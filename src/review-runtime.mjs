import {sandboxSession} from './terminal3.mjs';
import {compilePayment} from './payment-policy.mjs';

export const REVIEW_VERSION = '0.2.0';
export const sandboxReviewConfigured = (env=process.env) =>
 Boolean(env.T3N_API_KEY && env.T3N_REVIEW_VERSION === REVIEW_VERSION);

export function decisionRoute(decision) {
 const routes={blocked:'reject_request',review_required:'escalate_exception',eligible_for_review:'queue_for_finance_review'};
 if (!Object.hasOwn(routes,decision)) throw Error('Unknown decision');
 return routes[decision];
}

let pending;
export async function sandboxReview(plan,reviewId,{session=sandboxSession,env=process.env,timeoutMs=20000}={}) {
 if (!sandboxReviewConfigured(env)) throw Error('Sandbox review not configured');
 if (pending) throw Error('Sandbox review busy');
 const expected=compilePayment(plan.input);
 if (expected.digest!==plan.digest) throw Error('Plan was changed');
 const work=(async()=>{
  const {client,did,trustAnchorConfigured}=await session({key:env.T3N_API_KEY});
  if (!/^did:t3n:[a-f0-9]{40}$/.test(did?.value||'')) throw Error('Invalid platform identity');
  const name='z:'+did.value.slice(8)+':intentsync-integrity';
  const result=await client.executeAndDecode({
   contract_id:name,contract_version:REVIEW_VERSION,function_name:'review',
   input:{reviewId,planDigest:plan.digest,facts:expected.input}
  });
  if (!result || Object.keys(result).sort().join(',')!=='decision,planDigest,reviewId,route' ||
      result.reviewId!==reviewId || result.planDigest!==plan.digest ||
      result.decision!==expected.decision || result.route!==decisionRoute(expected.decision)) throw Error('Contract response did not match authorized plan');
  return {runtime:'terminal3_sandbox',contract:{name,version:REVIEW_VERSION,function:'review'},
   serviceIdentityVerified:true,trustAnchorConfigured:trustAnchorConfigured===true,
   decision:result.decision,route:result.route,contractExecuted:true};
 })();
 pending=work;
 work.finally(()=>{if(pending===work)pending=undefined;}).catch(()=>{});
 let timer;
 try{return await Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Sandbox review timed out')),timeoutMs);})]);}
 finally{clearTimeout(timer);}
}
