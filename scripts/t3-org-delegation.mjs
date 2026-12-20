import {checkOrganisationGrant} from '../src/org-delegation.mjs';
import {SandboxStageError} from '../src/terminal3.mjs';
if(process.argv.length!==3||!['--inspect','--grant-review'].includes(process.argv[2])){
 console.error('Usage: node scripts/t3-org-delegation.mjs --inspect | --grant-review');process.exitCode=2;
}else{
 const timeout=setTimeout(()=>{console.error(JSON.stringify({status:'unconfirmed',diagnostic:'timeout',countsTowardAdoption:false}));process.exit(1);},60000);
 try{
  const report=await checkOrganisationGrant({confirmGrant:process.argv[2]==='--grant-review'});
  console.log(JSON.stringify({status:report.organisationGrantVerified?'ok':'not_ready',environment:'sandbox',...report}));
  if(!report.organisationGrantVerified)process.exitCode=1;
 }catch(error){console.error(JSON.stringify({status:'unconfirmed',environment:'sandbox',diagnostic:error instanceof SandboxStageError?error.stage:'organisation_check_unconfirmed',countsTowardAdoption:false}));process.exitCode=1;}
 finally{clearTimeout(timeout);}
}
