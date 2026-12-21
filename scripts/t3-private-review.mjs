import {CreditBlock} from '../src/owner-credits.mjs';
import {privateArtifact,tenantPrivateContext,inspectPrivateContext,provisionPrivate,inspectPrivateMap} from '../src/private-release.mjs';
import {ownerPrivateOperation,grantPrivateReview,checkPrivatePilot,runPrivatePilot} from '../src/private-pilot.mjs';
import {auditPrivatePilot} from '../src/private-audit.mjs';
import {manageReviewAccess,privateIdentities} from '../src/review-access.mjs';
import {SandboxStageError,sandboxSession} from '../src/terminal3.mjs';
const flag=process.argv[2];
const timer=setTimeout(()=>{
 console.error(JSON.stringify({status:'unconfirmed',diagnostic:'timeout',countsTowardAdoption:false,message:'Reconcile remote state before retrying.'}));process.exit(1);
},90000);
try{
 if(process.argv.length!==3)throw new SandboxStageError('invalid_command');
 let report;
 if(flag==='--verify'){
  const {bytes,...manifest}=await privateArtifact();
  report={...manifest,verified:true,contractExecuted:false};
 }else if(flag==='--inspect'){
  report=await inspectPrivateContext(await tenantPrivateContext());
  if(!report.artifactMatches)process.exitCode=1;
 }else if(flag.startsWith('--register=')){
  report=await provisionPrivate({confirm:flag.slice('--register='.length)});
  if(report.reconciliationRequired)process.exitCode=1;
 }else if(flag==='--inspect-map'){
  report=await inspectPrivateMap();
 }else if(flag==='--check'){
  report=await checkPrivatePilot();
 }else if(flag==='--check-synthetic'){
  report=await checkPrivatePilot({syntheticStatusCheck:true});
 }else if(flag==='--access'||flag==='--revoke-review'){
  const env=process.env;
  const identities=privateIdentities(env.T3N_PILOT_OWNER_DID,env.T3N_PILOT_AGENT_DID,env.T3N_PILOT_CONTRACT);
  if(!env.T3N_PILOT_OWNER_KEY)throw new SandboxStageError('owner_credentials_missing');
  const auth=await sandboxSession({key:env.T3N_PILOT_OWNER_KEY});
  const access=await manageReviewAccess({env,auth,revoke:flag==='--revoke-review'});
  report={mode:'direct_review_access',...identities,...access,contractExecuted:false};
  if(access.state==='conflict')process.exitCode=1;
 }else if(flag==='--check-owner'){
  report={mode:'private_owner_grant_check',...(await grantPrivateReview({readOnly:true})),contractExecuted:false};
  if(!report.memberGrantVerified)process.exitCode=1;
 }else if(flag==='--audit'){
  report=await auditPrivatePilot();
 }else if(flag==='--grant-review'){
  report=await grantPrivateReview();
 }else if(flag==='--execute-delegated'){
  report=await runPrivatePilot();
 }else if(flag.startsWith('--execute-delegated-synthetic=')){
  report=await runPrivatePilot({syntheticMapConfirmation:flag.slice('--execute-delegated-synthetic='.length)});
 }else if(['--store-synthetic','--review-synthetic','--forget-synthetic'].includes(flag)){
  report=await ownerPrivateOperation(flag.slice(2,-'-synthetic'.length));
 }else throw new SandboxStageError('invalid_command');
 console.log(JSON.stringify({status:process.exitCode?'unconfirmed':'ok',environment:'sandbox',...report,countsTowardAdoption:false}));
}catch(error){
 if(error instanceof CreditBlock)console.error(JSON.stringify({...error.report,environment:'sandbox',countsTowardAdoption:false}));
 else console.error(JSON.stringify({status:'unconfirmed',environment:'sandbox',diagnostic:error instanceof SandboxStageError?error.stage:'private_operation_unconfirmed',countsTowardAdoption:false,message:'Reconcile remote state before retrying any write or call.'}));
 process.exitCode=1;
}finally{clearTimeout(timer);}
