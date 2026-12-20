import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {inspectIntegrityRegistration} from './contract-registration.mjs';

export const REVIEW_VERSION='0.2.0';
const root=new URL('../contracts/release/',import.meta.url);

// The authenticated tenant, bundled bytes and registered version must all
// agree before any real review call. A matching version string alone is not proof.
export async function verifiedReviewDeployment(authenticated,{inspect=inspectIntegrityRegistration}={}){
 const {did,trustAnchorConfigured}=authenticated||{};
 if(trustAnchorConfigured!==true||!/^did:t3n:[a-f0-9]{40}$/.test(did?.value||''))throw Error('Verified tenant session required');
 const manifest=JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
 if(manifest.contract!=='intentsync-integrity'||manifest.file!=='intentsync_integrity.wasm'||
    manifest.version!==REVIEW_VERSION||!/^[a-f0-9]{64}$/.test(manifest.sha256||''))throw Error('Invalid bundled release');
 const report=await inspect({
  path:fileURLToPath(new URL(manifest.file,root)),digest:manifest.sha256,version:manifest.version,
  session:async()=>authenticated
 });
 const name='z:'+did.value.slice(8)+':intentsync-integrity';
 if(report?.registered!==true||report.artifactMatches!==true||report.remoteDigest!==manifest.sha256||
    report.version!==manifest.version||report.name!==name)throw Error('Registered contract does not match bundled review artifact');
 return {name,version:manifest.version,sha256:manifest.sha256};
}
