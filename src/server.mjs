import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {releaseInfo} from './release-info.mjs';
import {startReview,reviewView,finalizeReview} from './review-workflow.mjs';
import {executionReadiness} from './execution-readiness.mjs';
import {clarify} from './conversation.mjs';
import {reason} from './intent-compiler.mjs';
import {compileWorkspacePayment} from './payment-policy.mjs';
import {visitor,allow} from './visitor.mjs';
import {record,retrieve,listReviewCases} from './evidence.mjs';
import {interpret} from './cognitive.mjs';
import {execute} from './engine.mjs';
import {terminal3Status} from './terminal3-status.mjs';
import {workspaceEvidenceScope,resetWorkspaceSession,summarizeWorkspace} from './workspaces.mjs';
import {createStorageGate,StorageUnavailable} from './storage.mjs';
import {workspaceIntegration} from './workspace-integration.mjs';
const release=await releaseInfo();
const storage=createStorageGate();
const assets=new Map(await Promise.all([['/','index.html','text/html; charset=utf-8'],['/workspace.css','workspace.css','text/css; charset=utf-8'],['/workspace.js','workspace.js','text/javascript; charset=utf-8']].map(async([url,file,type])=>[url,{type,body:await readFile(new URL('../public/'+file,import.meta.url))}])));
const writes=new Set(['/api/execute','/api/intent','/api/payment-review','/api/reason','/api/clarify','/api/review/finalize','/api/workspaces/create','/api/workspaces/restore','/api/workspaces/leave','/api/workspaces/policy','/api/workspace/check']);
const json=(res,status,data)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');return res.end(JSON.stringify(data));};
const bad=(res,status,error)=>json(res,status,{error});
function isOriginAllowed(req){
 const origin=req.headers.origin,host=req.headers.host||'';
 const local=process.env.NODE_ENV!=='production'&&/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)?'http://'+host:null;
 return req.headers['sec-fetch-site']!=='cross-site'&&!(req.method==='POST'&&origin&&origin!==process.env.PUBLIC_ORIGIN&&origin!=='https://'+host&&origin!==local);
}
async function body(req){
 if(req.headers['content-type']?.split(';')[0]!=='application/json')throw Error('Content type');
 const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>65536){const e=Error('Payload too large');e.status=413;throw e;}chunks.push(chunk);}
 const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid body');return value;
}
const evidenceDir=(session,workspace)=>join(storage.evidenceRoot,workspaceEvidenceScope(session,workspace));
function workspaceFor(session){
 if(!session.state.workspaceId)return null;
 const workspace=storage.requireReady().get(session.state.workspaceId);
 if(!workspace)throw new StorageUnavailable(); // Never silently rescope an authenticated workspace.
 return workspace;
}
function reviewChanged(session){return session.state.reviewBusy||session.state.review?.status==='executing';}
createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');
 res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
 if(req.method==='GET'&&req.url==='/health')return json(res,200,{status:'ok'});
 if(req.method==='GET'&&req.url==='/api/readiness'){const status=storage.report();return json(res,status.available?200:503,{status:status.available?'ready':'degraded',storage:status});}
 if(req.method==='GET'&&req.url==='/api/release')return json(res,200,release);
 if(req.method==='GET'&&assets.has(req.url)){const a=assets.get(req.url);res.setHeader('Content-Type',a.type);return res.end(a.body);}
 if(!['GET','POST'].includes(req.method))return bad(res,405,'Method not allowed');
 if(!isOriginAllowed(req))return bad(res,403,'Cross-origin request refused');
 const session=visitor(req.headers.cookie);
 if(!session)return bad(res,429,'Visitor capacity reached; try later');
 if(session.fresh)res.setHeader('Set-Cookie','intentsync='+session.id+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=3600');
 try{
  if(req.method==='GET'){
   if(req.url==='/api/workspace'){
    const status=storage.report();
    if(!status.available){const report=summarizeWorkspace([],null,session.state.integration||null);return json(res,200,{...report,caseTotals:null,storage:status,workspaceUnavailable:!!session.state.workspaceId});}
    const workspace=workspaceFor(session);return json(res,200,{...summarizeWorkspace(await listReviewCases(evidenceDir(session,workspace)),workspace,session.state.integration||null),storage:status});
   }
   if(req.url==='/api/terminal3/status'){
    if(!allow(session.state,'checks'))return bad(res,429,'Sandbox check limit reached');
    const {available,...report}=await terminal3Status();return json(res,report.authenticated?200:503,report);
   }
   const workspace=workspaceFor(session),dir=evidenceDir(session,workspace);
   if(req.url==='/api/review/current')return json(res,200,{workflow:reviewView(session.state.review),plan:session.state.review?.plan||null});
   if(req.url==='/api/review/cases'){storage.requireReady();return json(res,200,{cases:await listReviewCases(dir)});}
   if(req.url.startsWith('/api/evidence/')){storage.requireReady();try{return json(res,200,await retrieve(req.url.slice(14),dir));}catch{return bad(res,404,'Receipt unavailable or invalid');}}
   return bad(res,404,'Not found');
  }
  if(!writes.has(req.url))return bad(res,404,'Not found');
  const isAccess=req.url.startsWith('/api/workspaces/');
  const budget=isAccess?'access':req.url==='/api/workspace/check'?'checks':['/api/intent','/api/reason'].includes(req.url)?'ai':'local';
  if(!allow(session.state,budget))return bad(res,429,'Request limit reached; try later');
  const payload=await body(req);
  if(req.url==='/api/workspace/check'){
   if(Object.keys(payload).length)throw Error('Unexpected input');
   const currentScope=session.state.workspaceId||null;
   const report=await workspaceIntegration();if((session.state.workspaceId||null)===currentScope)session.state.integration=report;
   return json(res,200,report);
  }
  if(req.url==='/api/workspaces/leave'){
   if(Object.keys(payload).length)throw Error('Unexpected input');
   if(reviewChanged(session))return bad(res,409,'A review is in progress');
   resetWorkspaceSession(session.state,null);return json(res,200,{workspace:null});
  }
  let workspace=workspaceFor(session),policy=workspace?.policy,dir=evidenceDir(session,workspace);
  if(isAccess){
   const store=storage.requireReady();
   if(reviewChanged(session))return bad(res,409,'A review is in progress');
   if(req.url==='/api/workspaces/create'){
    const result=store.create(payload);resetWorkspaceSession(session.state,result.workspace);return json(res,201,result);
   }
   if(req.url==='/api/workspaces/restore'){
    const restored=store.restore(payload);if(!restored)return bad(res,401,'Invalid workspace access key');resetWorkspaceSession(session.state,restored);return json(res,200,{workspace:restored});
   }
   if(!workspace)return bad(res,401,'Open a workspace first');
   const updated=store.update(workspace.id,payload);if(!updated)return bad(res,409,'Policy changed; reload before editing');
   resetWorkspaceSession(session.state,updated);return json(res,200,{workspace:updated});
  }
  if(req.url==='/api/review/finalize'){
   storage.requireReady(dir); // Fail before any metered execution or receipt write.
   if(session.state.reviewBusy)return bad(res,409,'A review is in progress');
   const w=session.state.review;
   if(w?.status==='awaiting_confirmation'&&policy&&w.plan.policyRevision!==policy.revision)return bad(res,409,'Workspace policy changed; compile a new review');
   return json(res,200,await finalizeReview(w,payload,{dir,authorizeRemote:()=>allow(session.state,'checks')}));
  }
  if(['/api/reason','/api/clarify','/api/payment-review'].includes(req.url)){
   if(reviewChanged(session))return bad(res,409,'A review is in progress');
   session.state.reviewBusy=true;
   try{
    let result,source='agent';
    if(req.url==='/api/reason'){
     if(Object.keys(payload).join(',')!=='intent')throw Error('Invalid intent');
     if(!process.env.OPENAI_API_KEY||!process.env.OPENAI_MODEL)return bad(res,503,'AI provider not configured. Use structured review.');
     session.state.pendingIntent=null;session.state.review=null;
     try{result=await reason(payload.intent,{policy});}catch{return bad(res,422,'Intent could not be compiled. Revise the request or use structured review.');}
    }else if(req.url==='/api/clarify'){
     if((policy?.revision??null)!==(session.state.pendingPolicyRevision??null))return bad(res,409,'Workspace policy changed; compile a new review');
     result=clarify(session.state.pendingIntent,payload,policy);
    }else{source='structured';result={state:'preview_ready',plan:compileWorkspacePayment(payload,policy),executionAuthorized:false};}
    // A second authenticated session can change the policy while the AI is running.
    if(policy&&workspaceFor(session)?.policy.revision!==policy.revision)return bad(res,409,'Workspace policy changed; compile a new review');
    session.state.pendingIntent=result.state==='clarification_required'?result:null;session.state.pendingPolicyRevision=result.state==='clarification_required'?(policy?.revision??null):null;
    if(result.plan){result.readiness=executionReadiness(result.plan);session.state.review=startReview(result.plan,source);result.workflow=reviewView(session.state.review);}
    return json(res,200,source==='structured'?{...result.plan,workflow:result.workflow,readiness:result.readiness}:result);
   }finally{session.state.reviewBusy=false;}
  }
  storage.requireReady(dir); // Legacy utilities also issue stored receipts.
  if(req.url==='/api/intent'){
   if(typeof payload.intent!=='string'||Object.keys(payload).length!==1)throw Error('Invalid intent');
   if(!process.env.OPENAI_API_KEY||!process.env.OPENAI_MODEL)return bad(res,503,'AI provider not configured');
   try{const {result}=await interpret(payload.intent);return json(res,200,{result,receipt:await record(result,'ai',dir)});}catch{return bad(res,422,'Intent could not be executed safely');}
  }
  const result=execute(payload);return json(res,200,{result,receipt:await record(result,'direct',dir)});
 }catch(error){if(error instanceof StorageUnavailable)return bad(res,503,'Workspace storage unavailable. Configure writable persistent storage; no execution or receipt was recorded by this request.');return bad(res,error?.status===413?413:req.method==='GET'?503:400,error?.status===413?'Payload too large':req.method==='GET'?'Workspace data unavailable':'Invalid or unsupported request');}
}).listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1');
