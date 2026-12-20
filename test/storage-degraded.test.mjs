import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,mkdir,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {createStorageGate,StorageUnavailable} from '../src/storage.mjs';
import {openWorkspaceStore} from '../src/workspaces.mjs';

test('storage gate probes real writability, backs off, and recovers configured storage without fallback',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'intentsync-storage-'));const blocker=join(dir,'mount');const root=join(blocker,'evidence');await writeFile(blocker,'not a directory');
 let time=1,opens=0,logs=0;
 const gate=createStorageGate({evidenceRoot:root,open:()=>{opens++;return openWorkspaceStore(join(root,'workspaces.sqlite'));},now:()=>time,retryMs:100,log:()=>{logs++;}});
 try{
  assert.deepEqual(gate.report(),{available:false,status:'unavailable',diagnostic:'workspace_storage_unavailable'});assert.equal(opens,0);assert.equal(logs,1);
  assert.throws(()=>gate.requireReady(join(root,'case')),StorageUnavailable);
  await rm(blocker);await mkdir(blocker);assert.equal(gate.report().available,false);time+=101;
  assert.equal(gate.report().available,true);assert.equal(opens,1);assert.equal(logs,1);assert.ok((await readdir(root)).includes('workspaces.sqlite'));
  assert.ok(!(await readdir(root)).some(n=>n.startsWith('.intentsync-write-')));gate.requireReady().close();
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('HTTP is live with inaccessible storage; readiness degraded and no writes or metered finalization',async()=>{
 const listener=createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const dir=await mkdtemp(join(tmpdir(),'intentsync-unmounted-'));const blocker=join(dir,'missing-volume');await writeFile(blocker,'blocked');const storage=join(blocker,'evidence');const base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),EVIDENCE_DIR:storage,WORKSPACE_DB_PATH:join(storage,'workspaces.sqlite'),T3N_REVIEW_VERSION:'0.2.0',T3N_API_KEY:'unused-test-value'},stdio:'ignore'});
 try{
  let live=false;for(let i=0;i<70;i++){try{if((await fetch(base+'/health')).ok){live=true;break;}}catch{}await new Promise(r=>setTimeout(r,30));}assert.equal(live,true);
  const ready=await fetch(base+'/api/readiness');assert.equal(ready.status,503);assert.equal((await ready.json()).storage.available,false);
  const page=await fetch(base+'/');assert.equal(page.status,200);assert.match(await page.text(),/Storage unavailable/);
  const summary=await fetch(base+'/api/workspace');assert.equal(summary.status,200);const c=summary.headers.get('set-cookie').split(';')[0];const data=await summary.json();assert.equal(data.storage.available,false);assert.equal(data.caseTotals,null);
  const post=(url,obj)=>fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json',Origin:base,Cookie:c},body:JSON.stringify(obj)});
  assert.equal((await post('/api/workspaces/create',{name:'Test',policy:{currency:'USD',limitCents:100}})).status,503);
  assert.equal((await post('/api/workspaces/restore',{accessKey:'isw_'+'f'.repeat(64)})).status,503);
  const p=await post('/api/payment-review',{amountCents:200,limitCents:100,currency:'USD',invoiceVerified:true,vendorVerified:true});assert.equal(p.status,200);const plan=await p.json();assert.equal(plan.decision,'review_required');
  for(const mode of ['local','terminal3']){const result=await post('/api/review/finalize',{id:plan.workflow.id,planDigest:plan.digest,confirm:true,mode});assert.equal(result.status,503);assert.match((await result.json()).error,/no execution or receipt/);}
  const current=await (await fetch(base+'/api/review/current',{headers:{Cookie:c}})).json();assert.equal(current.workflow.status,'awaiting_confirmation');assert.equal(current.workflow.receipt,undefined);
  assert.equal((await fetch(base+'/api/review/cases',{headers:{Cookie:c}})).status,503);
  assert.equal((await post('/api/execute',{operation:'sha256',text:'hello'})).status,503);
  assert.equal((await fetch(base+'/health')).status,200);
 }finally{child.kill();await new Promise(r=>child.once('exit',r));await rm(dir,{recursive:true,force:true});}
});
