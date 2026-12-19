const key=process.env.T3N_API_KEY;
if(!key){console.error('T3N_API_KEY is required');process.exit(2);}
try{
 const {T3nClient,loadWasmComponent,setEnvironment,createEthAuthInput,eth_get_address,metamask_sign}=await import('@terminal3/t3n-sdk');
 setEnvironment('sandbox');
 const address=eth_get_address(key);
 const client=new T3nClient({wasmComponent:await loadWasmComponent(),handlers:{EthSign:metamask_sign(address,undefined,key)}});
 await client.handshake();
 await client.authenticate(createEthAuthInput(address));
 const {balance}=await client.getUsage();
 if(balance?.available==null)throw Error('Missing usage balance');
 console.log(JSON.stringify({environment:'sandbox',authenticated:true,available:String(balance.available),contractExecuted:false}));
}catch{console.error('Terminal 3 probe failed; verify SDK installation, credentials and network.');process.exitCode=1;}
