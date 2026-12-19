import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {verifiedComponent} from '../src/contract-artifact.mjs';
import {registerIntegrity,inspectIntegrityRegistration} from '../src/contract-registration.mjs';
import {SandboxStageError} from '../src/terminal3.mjs';
import {REVIEW_VERSION} from '../src/review-runtime.mjs';

try {
 const root=new URL('../contracts/release/',import.meta.url);
 const manifest=JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
 if(manifest.contract!=='intentsync-integrity'||manifest.file!=='intentsync_integrity.wasm'||manifest.version!==REVIEW_VERSION)throw Error('Invalid release manifest');
 const path=fileURLToPath(new URL(manifest.file,root));
 const {digest}=await verifiedComponent(path,manifest.sha256);
 if(process.argv.length===2){
  console.log(JSON.stringify({verified:true,version:manifest.version,digest,sourceCommit:manifest.sourceCommit,registered:false}));
 }else if(process.argv.length===3&&process.argv[2]==='--inspect'){
  const report=await inspectIntegrityRegistration({path,digest,version:manifest.version});
  console.log(JSON.stringify(report));
  if(!report.artifactMatches)process.exitCode=1;
 }else{
  if(process.argv.length!==3||process.argv[2]!=='--register='+manifest.version)throw Error('Explicit registration confirmation required');
  const report=await registerIntegrity({path,digest,version:manifest.version,confirm:'register:'+manifest.version+':'+digest});
  console.log(JSON.stringify(report));
 }
}catch(error){
 console.error(JSON.stringify({status:'unconfirmed',diagnostic:error instanceof SandboxStageError?error.stage:'registration_or_inspection_failed',message:'Reconcile remote state before retrying registration.'}));
 process.exitCode=1;
}
