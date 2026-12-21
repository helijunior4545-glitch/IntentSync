import {mkdirSync,mkdtempSync,rmdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {openWorkspaceStore} from './workspaces.mjs';

import {StorageUnavailable} from './storage-error.mjs';
import {createPostgresStorage} from './postgres-storage.mjs';
import {record,recordReview,retrieve,listReviewCases} from './evidence.mjs';
export {StorageUnavailable};
// Check actual directory writability, not just existence/permission bits. Never
// substitute a temporary or in-memory workspace store for configured storage.
export function verifyWritableDirectory(path){
 try{mkdirSync(path,{recursive:true,mode:0o700});const probe=mkdtempSync(join(path,'.intentsync-write-'));rmdirSync(probe);}
 catch{throw new StorageUnavailable();}
}
export function createStorageGate({evidenceRoot=process.env.EVIDENCE_DIR||'data/evidence',open=openWorkspaceStore,now=Date.now,retryMs=5000,log=()=>console.warn('IntentSync: configured workspace storage unavailable; preview-only mode')}={}){
 let rootIdentity,store=null,retryAfter=0,reported=false;
 const unavailable=()=>({available:false,status:'unavailable',diagnostic:'workspace_storage_unavailable'});
 function check(){
  if(store){
   try{
    const current=statSync(evidenceRoot);
    if(current.dev!==rootIdentity.dev||current.ino!==rootIdentity.ino)return unavailable();
    store.checkFile?.();
    return {available:true,status:'ready',store};
   }catch{return unavailable();}
  }
  if(now()<retryAfter)return unavailable();
  try{
   if(process.env.WORKSPACE_DB_PATH===':memory:')throw new StorageUnavailable();
   verifyWritableDirectory(evidenceRoot);rootIdentity=statSync(evidenceRoot);store=open();reported=false;return {available:true,status:'ready',store};
  }catch{retryAfter=now()+retryMs;if(!reported){log();reported=true;}return unavailable();}
 }
 function report(){
  const {store:current,...status}=check();
  if(current){
   try{verifyWritableDirectory(evidenceRoot);current.probe?.();}
   catch{return unavailable();}
  }
  return status;
 }
 function close(){store?.close();store=null;}
 function requireReady(dir){
  const s=check();
  if(!s.available)throw new StorageUnavailable();
  if(dir){
   try{s.store.probe?.();}catch{throw new StorageUnavailable();}
   verifyWritableDirectory(dir);
  }
  return s.store;
 }
 return {check,report,requireReady,evidenceRoot,close};
}


// DATABASE_URL is authoritative when supplied, including invalid/empty values.
// Never silently fall back to SQLite or a volatile filesystem after DB failure.
export function createRuntimeStorage({env=process.env,postgresOptions={}}={}){
 if(Object.hasOwn(env,'DATABASE_URL'))return createPostgresStorage({...postgresOptions,url:env.DATABASE_URL});
 const root=env.EVIDENCE_DIR||'data/evidence';
 const file=createStorageGate({evidenceRoot:root,open:()=>openWorkspaceStore(env.WORKSPACE_DB_PATH||join(root,'workspaces.sqlite'))});
 const path=scope=>join(root,scope);
 return {
  async close(){file.close();},
  async report(){return {...file.report(),backend:'sqlite_files'};},
  async requireReady(scope){return file.requireReady(scope?path(scope):undefined);},
  async record(result,mode,scope){file.requireReady();return record(result,mode,path(scope));},
  async recordReview(input,scope){file.requireReady();return recordReview(input,path(scope));},
  async retrieve(id,scope){file.requireReady();return retrieve(id,path(scope));},
  async listReviewCases(scope){file.requireReady();return listReviewCases(path(scope));}
 };
}
