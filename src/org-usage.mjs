import {createHash,randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {sandboxSession,SandboxStageError} from './terminal3.mjs';
const did=/^did:t3n:[a-f0-9]{40}$/;
const safeMs=value=>typeof value==='string'&&/^[1-9]\d*$/.test(value)&&Number.isSafeInteger(Number(value));
const MAX_WINDOW=31*86400000;
export async function exportOrgUsage({env=process.env,session=sandboxSession,now=()=>Date.now(),dir=env.T3N_USAGE_REPORT_DIR||'data/operator-reports'}={}){
 const orgDid=env.T3N_PILOT_ORG_DID,rawFrom=env.T3N_USAGE_FROM_MS,rawTo=env.T3N_USAGE_TO_MS;
 if(!did.test(orgDid||'')||!safeMs(rawFrom)||!safeMs(rawTo)||!env.T3N_API_KEY)throw new SandboxStageError('usage_report_configuration');
 const fromMs=Number(rawFrom),toMs=Number(rawTo);if(toMs<=fromMs||toMs-fromMs>MAX_WINDOW||toMs>now()+60000)throw new SandboxStageError('usage_report_window');
 const auth=await session({key:env.T3N_API_KEY});
 if(auth.trustAnchorConfigured!==true||!did.test(auth.did?.value||''))throw new SandboxStageError('usage_report_identity');
 if(typeof auth.sdk.createUsageReportClientFromSession!=='function')throw new SandboxStageError('usage_report_sdk_unavailable');
 // The SDK/node authorizes the organization administrator. No grant or credit movement is performed.
 const client=auth.sdk.createUsageReportClientFromSession(auth.client,auth.sdk.getNodeUrl());
 const report=await client.getOrgUsageReport({orgDid,fromMs,toMs});
 if(!report||typeof report!=='object'||Array.isArray(report))throw new SandboxStageError('usage_report_shape');
 const encoded=JSON.stringify({source:'terminal3_org_usage_report',environment:'sandbox',orgDid,fromMs,toMs,report});
 if(Buffer.byteLength(encoded)>16*1024*1024)throw new SandboxStageError('usage_report_size');
 await mkdir(dir,{recursive:true,mode:0o700});const file='terminal3-usage-'+randomUUID()+'.json';
 await writeFile(join(dir,file),encoded,{flag:'wx',mode:0o600});
 return {status:'report_saved',file,sha256:createHash('sha256').update(encoded).digest('hex'),environment:'sandbox',fromMs,toMs,independentSignatureVerified:false,uniqueRealUserDidsReconciled:false,creditsReconciled:false,countsTowardAdoption:false,contractExecuted:false};
}
