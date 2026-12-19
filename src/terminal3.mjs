export async function sandboxSession({key=process.env.T3N_API_KEY,load=()=>import('@terminal3/t3n-sdk')}={}){
 if(!key)throw Error('Terminal 3 credentials missing');
 const sdk=await load();
 sdk.setEnvironment('sandbox');
 const address=sdk.eth_get_address(key);
 const client=new sdk.T3nClient({wasmComponent:await sdk.loadWasmComponent(),handlers:{EthSign:sdk.metamask_sign(address,undefined,key)}});
 await client.handshake();
 const did=await client.authenticate(sdk.createEthAuthInput(address));
 return {client,did,sdk};
}
export async function connectSandbox(options){return (await sandboxSession(options)).client;}
export async function sandboxUsage(options){
 const client=await connectSandbox(options);
 const {balance}=await client.getUsage();
 if(balance?.available==null)throw Error('Missing balance');
 return {environment:'sandbox',authenticated:true,available:String(balance.available),contractExecuted:false};
}
