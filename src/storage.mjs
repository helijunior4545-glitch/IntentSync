import {mkdirSync,mkdtempSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {openWorkspaceStore} from './workspaces.mjs';

export class StorageUnavailable extends Error {
 constructor(){super('Workspace storage unavailable');this.status=503;}
}
// Check actual directory writability, not just existence/permission bits. Never
// substitute a temporary or in-memory workspace store for configured storage.
export function verifyWritableDirectory(path){
 try{mkdirSync(path,{recursive:true,mode:0o700});const probe=mkdtempSync(join(path,'.intentsync-write-'));rmdirSync(probe);}
 catch{throw new StorageUnavailable();}
}
export function createStorageGate({evidenceRoot=process.env.EVIDENCE_DIR||'data/evidence',open=openWorkspaceStore,now=Date.now,retryMs=5000,log=()=>console.warn('IntentSync: configured workspace storage unavailable; preview-only mode')}={}){
 let store=null,retryAfter=0,reported=false;
 const unavailable=()=>({available:false,status:'unavailable',diagnostic:'workspace_storage_unavailable'});
 function check(){
  if(store)return {available:true,status:'ready',store};
  if(now()<retryAfter)return unavailable();
  try{
   if(process.env.WORKSPACE_DB_PATH===':memory:')throw new StorageUnavailable();
   verifyWritableDirectory(evidenceRoot);store=open();reported=false;return {available:true,status:'ready',store};
  }catch{retryAfter=now()+retryMs;if(!reported){log();reported=true;}return unavailable();}
 }
 function report(){const {store:ignored,...status}=check();return status;}
 function requireReady(dir){const s=check();if(!s.available)throw new StorageUnavailable();if(dir)verifyWritableDirectory(dir);return s.store;}
 return {check,report,requireReady,evidenceRoot};
}
