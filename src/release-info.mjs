import {readFile} from 'node:fs/promises';
import {privateArtifact,PRIVATE_TAIL} from './private-release.mjs';

export async function releaseInfo({revisionPath=new URL('../.build-revision',import.meta.url),manifestPath=new URL('../contracts/release/manifest.json',import.meta.url)}={}){
 let revision=null,contract=null;
 try{
  const value=(await readFile(revisionPath,'utf8')).trim();
  if(/^[a-f0-9]{40}$/.test(value))revision=value;
 }catch{}
 try{
  const value=JSON.parse(await readFile(manifestPath,'utf8'));
  if(value.contract==='intentsync-integrity'&&/^\d+\.\d+\.\d+$/.test(value.version)&&/^[a-f0-9]{64}$/.test(value.sha256))
   contract={name:value.contract,version:value.version,sha256:value.sha256};
 }catch{}
 let privateContract=null;
 try{
  const artifact=await privateArtifact({revisionPath});
  privateContract={name:PRIVATE_TAIL,version:artifact.version,sha256:artifact.digest,sourceCommit:artifact.sourceCommit,validationRunId:artifact.validationRunId,registrationChecked:false};
 }catch{}
 return {privateContract,application:'IntentSync',revision,contract};
}
