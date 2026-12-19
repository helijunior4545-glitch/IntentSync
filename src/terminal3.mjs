export class SandboxStageError extends Error {constructor(stage){super('Sandbox stage failed');this.stage=stage;}}
async function stage(name,fn){try{return await fn();}catch{throw new SandboxStageError(name);}}
export async function sandboxSession({key=process.env.T3N_API_KEY,load=()=>import('@terminal3/t3n-sdk')}={}){
 if(!key)throw Error('Terminal 3 credentials missing');
 const sdk=await stage('sdk_load',load);
 await stage('environment_setup',()=>sdk.setEnvironment('sandbox'));
 const address=await stage('credential_format',()=>sdk.eth_get_address(key));
 const wasmComponent=await stage('wasm_load',()=>sdk.loadWasmComponent());
 const trustAnchor=typeof sdk.resolveTrustAnchor==='function'?await stage('trust_anchor',()=>sdk.resolveTrustAnchor('sandbox')):undefined;
 const client=await stage('client_setup',()=>new sdk.T3nClient({wasmComponent,...(trustAnchor?{trustAnchor}:{}),handlers:{EthSign:sdk.metamask_sign(address,undefined,key)}}));
 await stage('handshake',()=>client.handshake());
 const did=await stage('authentication',()=>client.authenticate(sdk.createEthAuthInput(address)));
 return {client,did,sdk,trustAnchorConfigured:!!trustAnchor};
}
export async function connectSandbox(options){return (await sandboxSession(options)).client;}
export async function sandboxUsage(options){
 const client=await connectSandbox(options);
 const {balance}=await stage('usage_query',()=>client.getUsage());
 if(balance?.available==null)throw new SandboxStageError('usage_response');
 return {environment:'sandbox',authenticated:true,available:String(balance.available),contractExecuted:false};
}
