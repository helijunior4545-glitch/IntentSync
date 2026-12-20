import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';

test('HTTP end-to-end structured review, session isolation, confirmation, replay, evidence download',async()=>{
 const listener=createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const dir=await mkdtemp(join(tmpdir(),'intentsync-http-'));
 const child=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),EVIDENCE_DIR:dir,T3N_REVIEW_VERSION:'',T3N_OWNER_AUTH_ENABLED:'0'},stdio:'ignore'});
 const base='http://127.0.0.1:'+port;
 try{
  let healthy=false;for(let i=0;i<70;i++){try{healthy=(await fetch(base+'/health')).ok;if(healthy)break;}catch{}await new Promise(r=>setTimeout(r,50));}assert.ok(healthy);
  const release=await (await fetch(base+'/api/release')).json();assert.equal(release.application,'IntentSync');assert.equal(release.contract?.version,'0.2.0');
  const initial=await fetch(base+'/api/review/current');const cookie=initial.headers.get('set-cookie').split(';')[0];assert.ok(cookie);
  const post=(path,data,session=cookie)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Cookie:session,Origin:base},body:JSON.stringify(data)});
  assert.equal((await fetch(base+'/api/payment-review',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://untrusted.example'},body:'{}'})).status,403);
  const owner=await (await fetch(base+'/api/owner/status',{headers:{Cookie:cookie}})).json();
  assert.equal(owner.status,'disabled');assert.equal(owner.countsTowardAdoption,false);assert.equal(owner.ownerIdentityVerified,false);
  assert.equal((await post('/api/owner/start',{email:'person@example.com',consent:true})).status,503);
  assert.equal((await post('/api/owner/finish',{did:'fake',code:'123456'})).status,503);
  assert.equal((await post('/api/owner/leave',{})).status,200);
  const preview=await post('/api/payment-review',{amountCents:1200000,limitCents:1000000,currency:'USD',invoiceVerified:true,vendorVerified:true});assert.equal(preview.status,200);
  const plan=await preview.json();assert.equal(plan.decision,'review_required');assert.equal(plan.workflow.status,'awaiting_confirmation');
  const request={id:plan.workflow.id,planDigest:plan.digest,confirm:true,mode:'local'};
  assert.equal((await post('/api/review/finalize',request,'')).status,400);
  assert.equal((await post('/api/review/finalize',{...request,planDigest:'bad'})).status,400);
  const done=await (await post('/api/review/finalize',request)).json();assert.equal(done.status,'completed');assert.equal(done.receipt.outcome.route,'escalate_exception');assert.equal(done.receipt.paymentExecuted,false);
  const replay=await (await post('/api/review/finalize',request)).json();assert.equal(replay.receipt.id,done.receipt.id);
  const saved=await (await fetch(base+'/api/review/current',{headers:{Cookie:cookie}})).json();assert.equal(saved.workflow.receipt.id,done.receipt.id);
  const inbox=await (await fetch(base+'/api/review/cases',{headers:{Cookie:cookie}})).json();assert.equal(inbox.cases.length,1);assert.equal(inbox.cases[0].status,'exception_pending');assert.equal(inbox.cases[0].receiptId,done.receipt.id);
  assert.deepEqual(await (await fetch(base+'/api/review/cases')).json(),{cases:[]});
  const receiptUrl=base+'/api/evidence/'+done.receipt.id;assert.equal((await fetch(receiptUrl)).status,404);
  assert.deepEqual(await (await fetch(receiptUrl,{headers:{Cookie:cookie}})).json(),done.receipt);
 }finally{child.kill();await new Promise(r=>child.once('exit',r));await rm(dir,{recursive:true,force:true});}
});
