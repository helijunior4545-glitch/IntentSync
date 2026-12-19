import {randomUUID} from 'node:crypto';
import {compilePayment} from './payment-policy.mjs';
import {decisionRoute,sandboxReview,sandboxReviewConfigured} from './review-runtime.mjs';
import {recordReview} from './evidence.mjs';

export function startReview(plan,source) {
 const canonical=compilePayment(plan.input);
 if(canonical.digest!==plan.digest || !['agent','structured'].includes(source)) throw Error('Invalid review plan');
 return {id:randomUUID(),plan:canonical,source,status:'awaiting_confirmation'};
}
export function reviewView(workflow,env=process.env) {
 if (!workflow) return null;
 return {id:workflow.id,planDigest:workflow.plan.digest,status:workflow.status,source:workflow.source,
   route:decisionRoute(workflow.plan.decision),sandboxAvailable:sandboxReviewConfigured(env),
   ...(workflow.receipt?{receipt:workflow.receipt}:{}),...(workflow.failure?{failure:workflow.failure}:{})};
}
export async function finalizeReview(workflow,request,{dir,remote=sandboxReview,record=recordReview,env=process.env,authorizeRemote=()=>true}={}) {
 if (!workflow || !request || typeof request!=='object'||Array.isArray(request) ||
  Object.keys(request).sort().join(',')!=='confirm,id,mode,planDigest' ||
  request.confirm!==true || request.id!==workflow.id || request.planDigest!==workflow.plan.digest ||
  !['local','terminal3'].includes(request.mode)) throw Error('Confirmation does not match current plan');
 if(workflow.status==='completed'){
  if(workflow.mode!==request.mode)throw Error('Review already finalized with another runtime');
  return reviewView(workflow,env);
 }
 if(workflow.status!=='awaiting_confirmation')throw Error('Review is not available for confirmation');
 const plan=compilePayment(workflow.plan.input);
 if(plan.digest!==workflow.plan.digest)throw Error('Review integrity failure');
 if(request.mode==='terminal3'&&(!sandboxReviewConfigured(env)||!authorizeRemote()))throw Error('Sandbox review unavailable or quota reached');
 workflow.status='executing';
 workflow.mode=request.mode;
 const approval={type:'visitor_demo_confirmation',at:new Date().toISOString(),planDigest:plan.digest};
 let outcome;
 try {
  outcome=request.mode==='terminal3'?await remote(plan,workflow.id):{
    runtime:'local',decision:plan.decision,route:decisionRoute(plan.decision),contractExecuted:false,serviceIdentityVerified:false,trustAnchorConfigured:false
  };
  if(outcome.decision!==plan.decision||outcome.route!==decisionRoute(plan.decision)||
     outcome.runtime!==(request.mode==='terminal3'?'terminal3_sandbox':'local')||
     outcome.contractExecuted!==(request.mode==='terminal3'))throw Error('Unexpected execution result');
  workflow.receipt=await record({reviewId:workflow.id,source:workflow.source,plan,approval,outcome},dir);
  workflow.status='completed';
 }catch{
  workflow.status='failed';
  workflow.failure=request.mode==='terminal3'?'Sandbox completion unconfirmed; no local fallback or automatic retry.':'Local completion unconfirmed; no receipt issued.';
 }
 return reviewView(workflow,env);
}
