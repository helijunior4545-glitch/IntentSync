import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {mkdtemp,rename,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deploymentReport} from '../src/deployment.mjs';
import {allowedOrigin,lifecycle,publicAsset,serveAsset} from '../src/runtime.mjs';
import {createRuntimeStorage,StorageUnavailable} from '../src/storage.mjs';

const env={NODE_ENV:'production',PUBLIC_ORIGIN:'https://app.example'};
test('production session mutations use only the configured application origin',()=>{
 const allowed=headers=>allowedOrigin({method:'POST',headers:{cookie:'session',host:'alternate.example',...headers}},env);
 assert.equal(allowed({origin:env.PUBLIC_ORIGIN}),true);
 assert.equal(allowed({origin:'https://alternate.example'}),false);
 assert.equal(allowed({origin:env.PUBLIC_ORIGIN,'sec-fetch-site':'cross-site'}),false);
 assert.equal(allowed({}),false);
 assert.equal(allowedOrigin({method:'POST',headers:{}},env),true);
});
test('precompressed public files negotiate gzip without changing decoded bytes',()=>{
 const body=Buffer.from('synthetic data '.repeat(100));
 const asset=publicAsset('text/plain',body);
 assert.ok(asset.gzip.length<body.length);
 for(const [encoding,compressed] of [['gzip, br',true],['GZip;q=0.5',true],['gzip;q=0.00',false],['br',false]]){
  const h={};let result;
  serveAsset({headers:{'accept-encoding':encoding}},{setHeader:(k,v)=>h[k]=v,end:b=>result=b},asset);
  assert.equal(h.Vary,'Accept-Encoding');
  assert.equal(h['Content-Length'],result.length);
  assert.equal(h['Content-Encoding'],compressed?'gzip':undefined);
  assert.deepEqual(compressed?gunzipSync(result):result,body);
 }
});
test('shutdown drains pending handlers after socket close, closes storage once',async()=>{
 const events=[];
 let finish;
 const pending=new Promise(resolve=>finish=resolve);
 const service=lifecycle(async()=>{await pending;events.push('recorded')},()=>events.push('closed'));
 service.request({},{});
 const server={close:cb=>cb()};
 const done=service.stop(server);
 assert.equal(service.stop(server),done);
 service.request({},{writeHead:n=>events.push(n),end:()=>{}});
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(events,[503]);
 finish();await done;
 assert.deepEqual(events,[503,'recorded','closed']);
});
test('deployment checks report only safe codes and catch incomplete owner or release configuration',()=>{
 const release={revision:'abc',contract:{},privateContract:{sourceCommit:'abc'}};
 assert.equal(deploymentReport(env,release).status,'checks_passed');
 const bad=deploymentReport({...env,PUBLIC_ORIGIN:'http://invalid',T3N_PILOT_OWNER_KEY:'sensitive',
  NODE_TLS_REJECT_UNAUTHORIZED:'0',T3N_OWNER_DELEGATED_ENABLED:'1',DATABASE_URL:'sensitive'}, {});
 for(const code of ['invalid_database_url','https_origin_required','delegated_review_config','remove_owner_key','tls_verification_disabled','verified_private_build_required'])assert.ok(bad.blockers.includes(code));
 assert.equal(JSON.stringify(bad).includes('sensitive'),false);
});
test('SQLite refuses a replaced volume or database and recovers the original workspace',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'intent-recovery-')),root=join(dir,'volume'),db=join(root,'workspaces.sqlite');
 const runtime=createRuntimeStorage({env:{EVIDENCE_DIR:root}});
 try{
  const store=await runtime.requireReady();
  const {workspace}=store.create({name:'Recovery',policy:{currency:'USD',limitCents:10}});
  await rename(root,root+'.old');await mkdir(root);
  assert.equal((await runtime.report()).available,false);
  await assert.rejects(runtime.requireReady(),StorageUnavailable);
  await rm(root,{recursive:true});await rename(root+'.old',root);
  await rename(db,db+'.old');
  assert.equal((await runtime.report()).available,false);
  await rename(db+'.old',db);
  assert.equal((await runtime.report()).available,true);
  assert.equal((await runtime.requireReady()).get(workspace.id).name,'Recovery');
 }finally{await runtime.close();await rm(dir,{recursive:true,force:true});}
});

test('IntentSync alias accepts only same-origin browser POSTs on the matching Studio project',()=>{
 const studio='https://p-d87ef42af7474d3d9052614772425c67.lojasnova.com.br';
 const host='intentsync.lojasnova.com.br';
 const origin='https://'+host;
 const check=(headers={},configured=studio)=>allowedOrigin({method:'POST',
  headers:{cookie:'session',origin,host,'sec-fetch-site':'same-origin',...headers}},
  {NODE_ENV:'production',PUBLIC_ORIGIN:configured});
 assert.equal(check(),true);
 for(const invalid of [{origin:studio},{origin:origin+'.other.example'},
  {host:'other.lojasnova.com.br','x-forwarded-host':host},{origin:'http://'+host},
  {'sec-fetch-site':'same-site'},{'sec-fetch-site':'cross-site'},{'sec-fetch-site':undefined}])
  assert.equal(check(invalid),false);
 assert.equal(check({},'https://different.example'),false);
});
