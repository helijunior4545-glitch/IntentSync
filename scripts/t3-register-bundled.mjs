import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {verifiedComponent} from '../src/contract-artifact.mjs';
import {registerIntegrity} from '../src/contract-registration.mjs';
import {REVIEW_VERSION} from '../src/review-runtime.mjs';

try {
 const root=new URL('../contracts/release/',import.meta.url);
 const manifest=JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
 if(manifest.contract!=='intentsync-integrity'||manifest.file!=='intentsync_integrity.wasm'||manifest.version!==REVIEW_VERSION)throw Error('Invalid release manifest');
 const path=fileURLToPath(new URL(manifest.file,root));
 const {digest}=await verifiedComponent(path,manifest.sha256);
 if(process.argv.length===2){
  console.log(JSON.stringify({verified:true,version:manifest.version,digest,sourceCommit:manifest.sourceCommit,registered:false}));
 }else{
  if(process.argv.length!==3||process.argv[2]!=='--register='+manifest.version)throw Error('Explicit registration confirmation required');
  const report=await registerIntegrity({path,digest,version:manifest.version,confirm:'register:'+manifest.version+':'+digest});
  console.log(JSON.stringify(report));
 }
}catch{
 console.error('Registration not confirmed. Verify the bundled artifact and tenant setup; reconcile remote state before retrying.');
 process.exitCode=1;
}
