import {sandboxUsage,SandboxStageError} from './terminal3.mjs';

let pending;
export async function terminal3Status({key=process.env.T3N_API_KEY, probe=sandboxUsage}={}){
 const base={environment:'sandbox',authenticated:false,contractExecuted:false};
 if(!key)return {...base,status:'not_configured'};
 if(pending)return {...base,status:'busy'};
 const work=Promise.resolve().then(()=>probe({key}));
 pending=work;
 work.finally(()=>{if(pending===work)pending=undefined;}).catch(()=>{});
 let timer;
 try{
 const result=await Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new SandboxStageError('timeout')),15000);})]);
 if(result?.authenticated!==true||result.environment!=='sandbox'||typeof result.available!=='string')throw Error('Invalid probe');
 return {...base,status:'connected',authenticated:true,available:result.available};
 }catch(error){return {...base,status:'unavailable',diagnostic:error instanceof SandboxStageError?error.stage:'probe_failed'};}
 finally{clearTimeout(timer);}
}
