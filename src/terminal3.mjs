export class SandboxStageError extends Error {
 constructor(stage){super('Sandbox stage failed');this.name='SandboxStageError';this.stage=stage;}
}
async function stage(name,fn){try{return await fn();}catch{throw new SandboxStageError(name);}}
const sdkLoad=()=>import('@terminal3/t3n-sdk');
export const SANDBOX_ENVIRONMENT='sandbox';
// Official SDK reference: sandbox is an alias of testnet. The signed
// manifest is resolved by its canonical testnet environment name.
const TRUST_ENVIRONMENT='testnet';
export async function sandboxTrustAnchor(sdk){
 return stage('trust_anchor',async()=>{
  // SDK 5.16+ exposes the convenience helper; older versions expose the
  // equivalent verified-manifest API. Never omit the anchor or trust the server.
  const resolve=typeof sdk.resolveTrustAnchor==='function'?
   sdk.resolveTrustAnchor.bind(sdk):sdk.fetchTrustedManifest?.bind(sdk);
  if(!resolve)throw Error('SDK has no verified manifest resolver');
  const anchor=await resolve(TRUST_ENVIRONMENT);
  if(!anchor||typeof anchor!=='object'||Array.isArray(anchor)||anchor.unsafe_trust_server===true)throw Error('Invalid trust anchor');
  return anchor;
 });
}
export async function sandboxTrustPreflight({load=sdkLoad}={}){
 const sdk=await stage('sdk_load',load);
 await stage('environment_setup',()=>sdk.setEnvironment(SANDBOX_ENVIRONMENT));
 await sandboxTrustAnchor(sdk);
 return {environment:SANDBOX_ENVIRONMENT,trustAnchorVerified:true,authenticated:false,contractExecuted:false};
}
export async function sandboxSession({key=process.env.T3N_API_KEY,load=sdkLoad}={}){
 if(!key)throw new SandboxStageError('credentials_missing');
 const sdk=await stage('sdk_load',load);
 await stage('environment_setup',()=>sdk.setEnvironment(SANDBOX_ENVIRONMENT));
 const address=await stage('credential_format',()=>sdk.eth_get_address(key));
 const wasmComponent=await stage('wasm_load',()=>sdk.loadWasmComponent());
 const trustAnchor=await sandboxTrustAnchor(sdk);
 const client=await stage('client_setup',()=>new sdk.T3nClient({wasmComponent,trustAnchor,handlers:{EthSign:sdk.metamask_sign(address,undefined,key)}}));
 await stage('handshake',()=>client.handshake());
 const did=await stage('authentication',async()=>{
  const result=await client.authenticate(sdk.createEthAuthInput(address));
  if(!/^did:t3n:[a-f0-9]{40}$/.test(result?.value||''))throw Error('Authenticated identity unavailable');
  return result;
 });
 return {client,did,sdk,trustAnchorConfigured:true};
}
export async function connectSandbox(options){return (await sandboxSession(options)).client;}
export async function sandboxUsage(options){
 const client=await connectSandbox(options);
 const {balance}=await stage('usage_query',()=>client.getUsage());
 if(balance?.available==null)throw new SandboxStageError('usage_response');
 return {environment:SANDBOX_ENVIRONMENT,authenticated:true,available:String(balance.available),contractExecuted:false};
}
