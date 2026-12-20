import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {createRuntimeStorage,StorageUnavailable} from '../src/storage.mjs';

const policy={currency:'USD',limitCents:1000};
const facts={amountCents:1200,limitCents:999999,currency:'USD',invoiceVerified:true,vendorVerified:true};
const dbUrl=process.env.INTENTSYNC_TEST_DATABASE_URL;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function freePort(){const s=createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));return port;}
async function launch(env){
 const port=await freePort(),base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),T3N_API_KEY:'',T3N_REVIEW_VERSION:'',...env},stdio:'ignore'});
 const stop=async()=>{if(child.exitCode!==null||child.signalCode!==null)return;const wait=new Promise(r=>child.once('exit',r));child.kill();await wait;};
 for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)return {base,stop};}catch{}await delay(40);}
 await stop();throw Error('Test server did not start');
}
const get=(base,path,cookie)=>fetch(base+path,{headers:cookie?{Cookie:cookie}:{}});
const post=(base,path,obj,cookie)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:base,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(obj)});
async function session(base){const r=await get(base,'/api/workspace');assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];}

test('an explicitly configured but invalid PostgreSQL URL cannot fall back to writable local storage',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'intentsync-pg-invalid-'));
 let runtime,app;
 try{
  runtime=createRuntimeStorage({env:{DATABASE_URL:'',EVIDENCE_DIR:dir},postgresOptions:{log:()=>{}}});
  assert.deepEqual(await runtime.report(),{available:false,status:'unavailable',diagnostic:'workspace_storage_unavailable',backend:'postgresql'});
  await assert.rejects(runtime.requireReady(),StorageUnavailable);
  app=await launch({DATABASE_URL:'invalid://never-echo',EVIDENCE_DIR:dir,WORKSPACE_DB_PATH:join(dir,'db.sqlite')});
  const ready=await get(app.base,'/api/readiness');assert.equal(ready.status,503);const status=await ready.json();assert.equal(status.storage.backend,'postgresql');assert.ok(!JSON.stringify(status).includes('never-echo'));
  const c=await session(app.base);
  const p=await (await post(app.base,'/api/payment-review',facts,c)).json();assert.equal(p.workflow.status,'awaiting_confirmation');
  assert.equal((await post(app.base,'/api/review/finalize',{id:p.workflow.id,planDigest:p.digest,confirm:true,mode:'local'},c)).status,503);
  assert.equal((await post(app.base,'/api/workspaces/create',{name:'Test PG',policy},c)).status,503);
  assert.deepEqual(await readdir(dir),[]);
 }finally{await app?.stop();await runtime?.close();await rm(dir,{recursive:true,force:true});}
});

test('real PostgreSQL: inaccessible filesystem, scoped receipts, policy concurrency and recovery after restart',{skip:!dbUrl},async()=>{
 // Explicit disposable database only; never infer a production connection URL.
 assert.equal(new URL(dbUrl).pathname,'/intentsync_test');
 const pg=(await import('pg')).default,pool=new pg.Pool({connectionString:dbUrl,connectionTimeoutMillis:4000});
 const dir=await mkdtemp(join(tmpdir(),'intentsync-pg-http-')),blocker=join(dir,'read-only');
 await writeFile(blocker,'not a directory');
 const env={DATABASE_URL:dbUrl,EVIDENCE_DIR:join(blocker,'evidence'),WORKSPACE_DB_PATH:join(blocker,'db.sqlite')};
 let app,aa,bb,receipt;
 try{
  app=await launch(env);let {base}=app;
  const ready=await get(base,'/api/readiness');assert.equal(ready.status,200);assert.deepEqual((await ready.json()).storage,{available:true,status:'ready',backend:'postgresql'});
  const a=await session(base),b=await session(base),c=await session(base);
  const created=await post(base,'/api/workspaces/create',{name:'PG Workspace A',policy},a);assert.equal(created.status,201);aa=await created.json();
  const createdB=await post(base,'/api/workspaces/create',{name:'PG Workspace B',policy},b);assert.equal(createdB.status,201);bb=await createdB.json();
  assert.notEqual(aa.accessKey,bb.accessKey);
  assert.equal((await post(base,'/api/workspaces/restore',{accessKey:'isw_'+'f'.repeat(64)},c)).status,401);
  assert.equal((await post(base,'/api/workspaces/restore',{accessKey:aa.accessKey},c)).status,200);
  const p=await (await post(base,'/api/payment-review',facts,a)).json();assert.equal(p.input.limitCents,1000);
  const req={id:p.workflow.id,planDigest:p.digest,confirm:true,mode:'local'};
  const competing=await Promise.all([post(base,'/api/workspaces/policy',{currency:'USD',limitCents:2000,revision:1},c),post(base,'/api/workspaces/policy',{currency:'USD',limitCents:3000,revision:1},a)]);
  assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);
  const revised=await (await post(base,'/api/payment-review',facts,a)).json();assert.equal(revised.policyRevision,2);
  // Recompile under the current authoritative policy; previous confirmation is invalid.
  assert.equal((await post(base,'/api/review/finalize',req,a)).status,400);
  const confirm={id:revised.workflow.id,planDigest:revised.digest,confirm:true,mode:'local'};
  const done=await (await post(base,'/api/review/finalize',confirm,a)).json();assert.equal(done.status,'completed');receipt=done.receipt;
  assert.equal((await (await post(base,'/api/review/finalize',confirm,a)).json()).receipt.id,receipt.id);
  assert.equal((await get(base,'/api/evidence/'+receipt.id,b)).status,404);
  assert.deepEqual(await (await get(base,'/api/evidence/'+receipt.id,c)).json(),receipt);
  const utility=await (await post(base,'/api/execute',{operation:'sha256',text:'hello'},a)).json();assert.ok(utility.receipt.id);
  assert.equal((await get(base,'/api/evidence/'+utility.receipt.id,c)).status,200);
  assert.equal((await get(base,'/api/evidence/'+utility.receipt.id,b)).status,404);
  const summary=await (await get(base,'/api/workspace',c)).json();assert.equal(summary.caseTotals.recorded,1);assert.equal(summary.adoption.verifiedUniqueDids,null);assert.ok(!JSON.stringify(summary).includes(aa.accessKey));
  const stored=await pool.query('SELECT key_hash FROM public.intentsync_workspaces WHERE id=$1',[aa.workspace.id]);assert.match(stored.rows[0].key_hash,/^[a-f0-9]{64}$/);assert.notEqual(stored.rows[0].key_hash,aa.accessKey);
  // Replace the process without mounting or copying any application data.
  await app.stop();app=await launch(env);base=app.base;
  const d=await session(base);assert.equal((await post(base,'/api/workspaces/restore',{accessKey:aa.accessKey},d)).status,200);
  assert.deepEqual(await (await get(base,'/api/evidence/'+receipt.id,d)).json(),receipt);
  const restored=await (await get(base,'/api/workspace',d)).json();assert.equal(restored.workspace.policy.revision,2);assert.equal(restored.caseTotals.recorded,1);
  // Corruption is not presented as verified evidence or turned into an inbox case.
  await pool.query('UPDATE public.intentsync_receipts SET payload=$1 WHERE id=$2',[JSON.stringify({...receipt,checksum:'bad'}),receipt.id]);
  assert.equal((await get(base,'/api/evidence/'+receipt.id,d)).status,404);
  assert.deepEqual((await (await get(base,'/api/review/cases',d)).json()).cases,[]);
  assert.deepEqual(await readdir(dir),['read-only']);
 }finally{
  await app?.stop();
  for(const item of [aa,bb])if(item?.workspace){await pool.query('DELETE FROM public.intentsync_receipts WHERE scope=$1',['workspace-'+item.workspace.id]);await pool.query('DELETE FROM public.intentsync_workspaces WHERE id=$1',[item.workspace.id]);}
  await pool.end();await rm(dir,{recursive:true,force:true});
 }
});

test('real PostgreSQL rejects an explicitly read-only connection without SQLite fallback',{skip:!dbUrl},async()=>{
 assert.equal(new URL(dbUrl).pathname,'/intentsync_test');
 const url=new URL(dbUrl);url.searchParams.set('options','-c default_transaction_read_only=on');
 const runtime=createRuntimeStorage({env:{DATABASE_URL:url.toString()},postgresOptions:{log:()=>{}}});
 try{assert.equal((await runtime.report()).available,false);await assert.rejects(runtime.requireReady(),StorageUnavailable);}
 finally{await runtime.close();}
});
