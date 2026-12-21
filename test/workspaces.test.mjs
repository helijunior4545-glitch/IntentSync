import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {openWorkspaceStore,summarizeWorkspace} from '../src/workspaces.mjs';
import {compileWorkspacePayment} from '../src/payment-policy.mjs';
import {startReview,finalizeReview} from '../src/review-workflow.mjs';
import {compileIntent} from '../src/intent-compiler.mjs';
import {workspaceIntegration} from '../src/workspace-integration.mjs';
const policy={currency:'USD',limitCents:1000};
const facts={amountCents:1200,limitCents:999999,currency:'USD',invoiceVerified:true,vendorVerified:true};
test('persistent workspace access key is returned only on creation, hashed and isolated across reopening',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'workspace-store-')),path=join(dir,'db.sqlite');let store=openWorkspaceStore(path);
 try{const a=store.create({name:'Finance A',policy}),b=store.create({name:'Finance B',policy});
  assert.notEqual(a.workspace.id,b.workspace.id);assert.notEqual(a.accessKey,b.accessKey);assert.match(a.accessKey,/^isw_[a-f0-9]{64}$/);
  assert.equal(store.restore({accessKey:'isw_'+'0'.repeat(64)}),null);
  assert.equal(store.restore({accessKey:a.accessKey}).id,a.workspace.id);assert.equal(store.restore({accessKey:b.accessKey}).id,b.workspace.id);
  assert.equal(Object.hasOwn(store.get(a.workspace.id),'accessKey'),false);assert.equal(store.get(a.workspace.id).identity.terminal3UserVerified,false);
  assert.equal(store.update(a.workspace.id,{...policy,revision:1,limitCents:2000}).policy.revision,2);
  assert.equal(store.update(a.workspace.id,{...policy,revision:1}),null);assert.equal(store.get(b.workspace.id).policy.limitCents,1000);
  store.close();const bytes=await readFile(path);assert.equal(bytes.includes(Buffer.from(a.accessKey)),false);
  store=openWorkspaceStore(path);assert.equal(store.restore({accessKey:a.accessKey}).policy.limitCents,2000);
 }finally{store.close();await rm(dir,{recursive:true,force:true});}
});
test('workspace policy overrides caller limit and binds revision into the plan and receipt',async()=>{
 const p=compileWorkspacePayment(facts,{...policy,revision:3});assert.equal(p.input.limitCents,1000);assert.equal(p.decision,'review_required');assert.equal(p.policySource,'workspace_configured');assert.equal(p.policyRevision,3);
 assert.notEqual(p.digest,compileWorkspacePayment(facts,{...policy,revision:4}).digest);assert.throws(()=>compileWorkspacePayment({...facts,currency:'EUR'},{...policy,revision:3}));
 const w=startReview(p,'structured');const r=await finalizeReview(w,{id:w.id,planDigest:p.digest,confirm:true,mode:'local'},{env:{},record:async v=>v});assert.equal(r.status,'completed');assert.equal(r.receipt.plan.policyRevision,3);
 const q=compileIntent({operation:'payment_review',facts:{amountCents:500,invoiceVerified:true,vendorVerified:true}},{...policy,revision:3});assert.equal(q.state,'preview_ready');assert.equal(q.plan.input.currency,'USD');assert.equal(q.plan.input.limitCents,1000);
});
test('workspace analytics distinguish local receipts and sandbox receipts from adoption',()=>{
 const report=summarizeWorkspace([{runtime:'local',status:'rejected'},{runtime:'terminal3_sandbox',status:'exception_pending'}],null);assert.deepEqual(report.caseTotals,{recorded:2,local:1,terminal3:1,rejected:1,exceptionPending:1,financePending:0});assert.equal(report.adoption.verifiedUniqueDids,null);assert.equal(report.adoption.creditsConsumed,null);assert.equal(report.adoption.countsTowardAdoption,false);
});
test('read-only workspace integration reports real checks separately without inventing user identity or ACLs',async()=>{
 const sdk={},auth={did:{value:'did:t3n:'+'a'.repeat(40)},trustAnchorConfigured:true,sdk};let calls=0;
 const result=await workspaceIntegration({env:{T3N_API_KEY:'never-reveal',T3N_PILOT_AGENT_API_KEY:'agent-secret',T3N_PILOT_AGENT_DID:'example'},session:async()=>auth,context:async()=>({tenant:{maps:{getStatus:async()=>{calls++;return 'active';}}}}),inspect:async()=>({registered:true,artifactMatches:true,version:'0.1.0',digest:'a'.repeat(64)}),resolveAgent:async()=>{calls++;return {did:'agent'};}});
 assert.equal(calls,2);assert.equal(result.serviceAuthenticated,true);assert.equal(result.mapActive,true);assert.equal(result.agentIdentityVerified,true);assert.equal(result.mapAclVerified,false);assert.equal(result.visitorIdentityVerified,false);assert.equal(result.privateDataAllowed,false);assert.equal(result.countsTowardAdoption,false);assert.equal(result.contractExecuted,false);assert.ok(!JSON.stringify(result).includes('never-reveal'));assert.ok(!JSON.stringify(result).includes('agent-secret'));
});
test('HTTP workspace create, recovery, case isolation, revision conflicts and synthetic-only metrics',async()=>{
 const listener=createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const dir=await mkdtemp(join(tmpdir(),'workspace-http-'));const base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),EVIDENCE_DIR:dir,WORKSPACE_DB_PATH:join(dir,'db.sqlite'),T3N_REVIEW_VERSION:'',T3N_API_KEY:''},stdio:'ignore'});
 try{for(let i=0;i<50;i++){try{if((await fetch(base+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,30));}
  async function session(){const r=await fetch(base+'/api/workspace');assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];}
  const a=await session(),b=await session(),c=await session();const post=(path,obj,cookie)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:base,Cookie:cookie},body:JSON.stringify(obj)});const get=(path,cookie)=>fetch(base+path,{headers:{Cookie:cookie}});
  const created=await (await post('/api/workspaces/create',{name:'A',policy},a)).json();assert.equal(created.error,'Invalid or unsupported request');
  const aa=await (await post('/api/workspaces/create',{name:'Workspace A',policy},a)).json();assert.ok(aa.accessKey);
  const bb=await (await post('/api/workspaces/create',{name:'Workspace B',policy},b)).json();assert.ok(bb.accessKey);
  assert.equal((await post('/api/workspaces/restore',{accessKey:'isw_'+'f'.repeat(64)},c)).status,401);
  assert.equal((await post('/api/workspaces/restore',{accessKey:aa.accessKey},c)).status,200);
  const draft=await (await post('/api/payment-review',facts,a)).json();
  const decline={id:draft.workflow.id,planDigest:draft.digest,status:'declined'};
  assert.equal((await post('/api/review/return',decline,b)).status,409);
  assert.equal((await post('/api/review/return',{...decline,status:'completed'},a)).status,400);
  assert.equal((await post('/api/review/return',decline,a)).status,200);
  assert.equal((await post('/api/review/finalize',{id:decline.id,planDigest:draft.digest,confirm:true,mode:'local'},a)).status,400);
  const p=await (await post('/api/payment-review',facts,a)).json();assert.equal(p.input.limitCents,1000);assert.equal(p.policySource,'workspace_configured');
  const req={id:p.workflow.id,planDigest:p.digest,confirm:true,mode:'local'};
  assert.equal((await post('/api/workspaces/policy',{...policy,limitCents:2000,revision:1},c)).status,200);
  assert.equal((await post('/api/review/finalize',req,a)).status,409);
  const revised=await (await post('/api/payment-review',facts,a)).json();assert.equal(revised.input.limitCents,2000);assert.equal(revised.policyRevision,2);
  const done=await (await post('/api/review/finalize',{id:revised.workflow.id,planDigest:revised.digest,confirm:true,mode:'local'},a)).json();assert.equal(done.status,'completed');assert.equal(done.receipt.policyRevision,2);
  assert.equal((await get('/api/evidence/'+done.receipt.id,b)).status,404);assert.equal((await get('/api/evidence/'+done.receipt.id,c)).status,200);
  assert.equal((await (await get('/api/review/cases',b)).json()).cases.length,0);assert.equal((await (await get('/api/review/cases',c)).json()).cases.length,1);
  const summary=await (await get('/api/workspace',a)).json();assert.equal(summary.caseTotals.local,1);assert.equal(summary.adoption.verifiedUniqueDids,null);assert.ok(!JSON.stringify(summary).includes(aa.accessKey));
  assert.equal((await post('/api/workspaces/leave',{},c)).status,200);assert.equal((await get('/api/evidence/'+done.receipt.id,c)).status,404);
  const health=await get('/',a);assert.match(health.headers.get('content-security-policy'),/script-src 'self'/);assert.equal((await get('/workspace.js',a)).status,200);
 }finally{child.kill();await new Promise(r=>child.once('exit',r));await rm(dir,{recursive:true,force:true});}
});

test('organization usage export calls only the documented admin report, stores restricted data and never claims traction',async()=>{
 const {exportOrgUsage}=await import('../src/org-usage.mjs');const {stat}=await import('node:fs/promises');
 const dir=await mkdtemp(join(tmpdir(),'usage-report-'));try{const orgDid='did:t3n:'+'b'.repeat(40),env={T3N_API_KEY:'secret',T3N_PILOT_ORG_DID:orgDid,T3N_USAGE_FROM_MS:'10000',T3N_USAGE_TO_MS:'20000'};let reads=0;
 const session=async()=>({did:{value:'did:t3n:'+'a'.repeat(40)},trustAnchorConfigured:true,client:{},sdk:{getNodeUrl:()=> 'https://example.test',createUsageReportClientFromSession:()=>({getOrgUsageReport:async input=>{reads++;assert.deepEqual(input,{orgDid,fromMs:10000,toMs:20000});return {report:'private signed report'};}})}});
 const result=await exportOrgUsage({env,session,dir,now:()=>25000});assert.equal(reads,1);assert.equal(result.countsTowardAdoption,false);assert.equal(result.independentSignatureVerified,false);assert.equal(result.contractExecuted,false);assert.ok(!JSON.stringify(result).includes('private signed report'));
 assert.equal((await stat(join(dir,result.file))).mode&0o777,0o600);assert.match(await readFile(join(dir,result.file),'utf8'),/private signed report/);
 await assert.rejects(exportOrgUsage({env:{...env,T3N_USAGE_TO_MS:'1'},session,dir}),e=>e.stage==='usage_report_window');assert.equal(reads,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
