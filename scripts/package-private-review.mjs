// Called by the OCI workflow only after cargo tests, build and wasm-tools validation.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {verifiedComponent} from '../src/contract-artifact.mjs';
const [path,sourceCommit,runId]=process.argv.slice(2);
if(process.argv.length!==5||!/^[a-f0-9]{40}$/.test(sourceCommit||'')||!/^[1-9][0-9]*$/.test(runId||''))throw Error('Expected validated component path, source commit and workflow run ID');
const run=Number(runId);
if(!Number.isSafeInteger(run))throw Error('Invalid workflow ID');
const digest=createHash('sha256').update(await readFile(path)).digest('hex');
const {bytes}=await verifiedComponent(path,digest);
const root=new URL('../contracts/private-release/',import.meta.url);
await mkdir(root,{recursive:true});
const file='intentsync_private_review.wasm';
await writeFile(new URL(file,root),bytes);
await writeFile(new URL('manifest.json',root),JSON.stringify({contract:'intentsync-private-review',version:'0.1.0',file,sha256:digest,sourceCommit,validationRunId:run},null,2)+'\n');
await writeFile(new URL('SHA256SUMS',root),digest+'  '+file+'\n');
console.log(JSON.stringify({verified:true,sourceCommit,digest,run}));
