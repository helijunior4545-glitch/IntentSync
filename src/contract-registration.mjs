import {verifiedComponent} from './contract-artifact.mjs';
import {sandboxSession} from './terminal3.mjs';
export async function registerIntegrity({path,digest,version,confirm,session=sandboxSession}){
 if(!/^\d+\.\d+\.\d+$/.test(version||'')||confirm!==`register:${version}:${digest}`)throw Error('Explicit registration confirmation required');
 const artifact=await verifiedComponent(path,digest);
 const {client,did,sdk}=await session();
 if(!/^did:t3n:[a-f0-9]{40}$/.test(did?.value||''))throw Error('Invalid authenticated tenant DID');
 const tenant=new sdk.TenantClient({t3n:client,baseUrl:sdk.getNodeUrl(),tenantDid:did.value});
 if(typeof tenant.tenant?.me==='function')await tenant.tenant.me();
 else await tenant.me();
 const result=await tenant.contracts.register({tail:'intentsync-integrity',version,wasm:artifact.bytes});
 if(!Number.isSafeInteger(result?.contract_id)||result.contract_id<=0||result.name!==`z:${did.value.slice(8)}:intentsync-integrity`)throw Error('Registration response unconfirmed; reconcile before retry');
 return {environment:'sandbox',registered:true,contractId:result.contract_id,name:result.name,version,digest,contractExecuted:false};
}

// Read-only reconciliation of the exact bundled release against remote metadata.
// Never assume a successful local build or matching version implies matching WASM bytes.
export async function inspectIntegrityRegistration({path,digest,version,session=sandboxSession}){
 if(!/^\d+\.\d+\.\d+$/.test(version||''))throw Error('Invalid release version');
 const artifact=await verifiedComponent(path,digest);
 const {client,did,sdk}=await session();
 if(!/^did:t3n:[a-f0-9]{40}$/.test(did?.value||''))throw Error('Invalid authenticated tenant DID');
 const tenant=new sdk.TenantClient({t3n:client,baseUrl:sdk.getNodeUrl(),tenantDid:did.value});
 if(typeof tenant.tenant?.me==='function')await tenant.tenant.me();
 else await tenant.me();
 const versions=await tenant.contracts.versions('intentsync-integrity');
 if(!Array.isArray(versions))throw Error('Unconfirmed contract version response');
 const name='z:'+did.value.slice(8)+':intentsync-integrity';
 const rows=versions.filter(row=>row?.version===version);
 if(rows.length>1)throw Error('Ambiguous remote contract version');
 const row=rows[0];
 if(row&&row.name!==name)throw Error('Remote contract name mismatch');
 if(row&&!/^[a-f0-9]{64}$/.test(row.wasm_sha256||''))throw Error('Remote WASM digest unavailable');
 return {environment:'sandbox',name,version,registered:!!row,artifactMatches:!!row&&row.wasm_sha256===artifact.digest,digest:artifact.digest,remoteDigest:row?.wasm_sha256||null,contractExecuted:false};
}
