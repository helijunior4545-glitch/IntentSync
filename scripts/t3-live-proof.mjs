import {randomUUID} from 'node:crypto';
import {sandboxSession,SandboxStageError} from '../src/terminal3.mjs';
import {verifiedReviewDeployment} from '../src/verified-release.mjs';
import {compilePayment} from '../src/payment-policy.mjs';
import {sandboxReview} from '../src/review-runtime.mjs';
import {grantPilotReview,runDelegatedPilot,resolvePilotAgent} from '../src/delegated-pilot.mjs';

const flag=process.argv[2];
const flags=['--check','--execute-synthetic','--check-agent','--grant-review','--execute-delegated'];
if(process.argv.length!==3||!flags.includes(flag)){
 console.error('Usage: node scripts/t3-live-proof.mjs '+flags.join(' | '));
 process.exitCode=2;
}else{
 const timer=setTimeout(()=>{
  console.error(JSON.stringify({status:'unconfirmed',diagnostic:'timeout',countsTowardAdoption:false,message:'Reconcile remote state before retrying any write or execution.'}));
  process.exit(1);
 },90000);
 try{
  let report;
  if(flag==='--check'){
   const session=await sandboxSession();
   let contract;
   try{contract=await verifiedReviewDeployment(session);}catch{throw new SandboxStageError('registered_artifact');}
   report={mode:'registered_release_check',trustAnchorVerified:true,tenantAuthenticated:true,registeredArtifactVerified:true,contract,contractExecuted:false};
  }else if(flag==='--check-agent'){
   const sdk=await import('@terminal3/t3n-sdk');
   await resolvePilotAgent({sdk});
   report={mode:'agent_identity_check',agentIdentityVerified:true,contractExecuted:false};
  }else if(flag==='--grant-review'){
   report={mode:'data_owner_member_grant',...(await grantPilotReview()),contractExecuted:false};
  }else if(flag==='--execute-delegated'){
   report=await runDelegatedPilot();
  }else{
   const plan=compilePayment({amountCents:1200000,currency:'USD',limitCents:1000000,invoiceVerified:true,vendorVerified:true});
   const reviewId=randomUUID();
   // Explicit CLI smoke call, never a public-user metric.
   const outcome=await sandboxReview(plan,reviewId);
   report={schema:'intentsync.operator-proof.v1',timestamp:new Date().toISOString(),mode:'tenant_operator_smoke',
    reviewId,planDigest:plan.digest,...outcome,privateVaultUsed:false,paymentExecuted:false,evidenceType:'correlated_application_response'};
  }
  console.log(JSON.stringify({status:'ok',environment:'sandbox',...report,countsTowardAdoption:false}));
 }catch(error){
  console.error(JSON.stringify({status:'unconfirmed',environment:'sandbox',countsTowardAdoption:false,
   diagnostic:error instanceof SandboxStageError?error.stage:'operation_unconfirmed',
   message:'Reconcile remote state before retrying any write or execution.'}));
  process.exitCode=1;
 }finally{clearTimeout(timer);}
}
