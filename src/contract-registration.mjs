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
