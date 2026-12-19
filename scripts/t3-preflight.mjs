import {sandboxTrustPreflight,sandboxUsage,SandboxStageError,SANDBOX_ENVIRONMENT} from '../src/terminal3.mjs';

const flag=process.argv[2];
if(process.argv.length!==3||!['--trust-only','--connect'].includes(flag)){
 console.error('Usage: node scripts/t3-preflight.mjs --trust-only | --connect');
 process.exitCode=2;
}else{
 const timer=setTimeout(()=>{
  console.error(JSON.stringify({environment:SANDBOX_ENVIRONMENT,status:'unavailable',diagnostic:'timeout'}));
  process.exit(1);
 },30000);
 try{
  const result=flag==='--trust-only'?await sandboxTrustPreflight():await sandboxUsage();
  // Do not print the API key, DID, available balance, manifest content, or raw SDK errors.
  console.log(JSON.stringify({environment:result.environment,status:'ok',trustAnchorVerified:true,authenticated:result.authenticated,contractExecuted:false}));
 }catch(error){
  console.error(JSON.stringify({environment:SANDBOX_ENVIRONMENT,status:'unavailable',diagnostic:error instanceof SandboxStageError?error.stage:'probe_failed'}));
  process.exitCode=1;
 }finally{clearTimeout(timer);}
}
