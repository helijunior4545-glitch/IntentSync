import {pilotAnalytics} from './pilot-analytics.mjs';
import {allowedOrigin,publicAsset,serveAsset,lifecycle,startRuntime} from './runtime.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {releaseInfo} from './release-info.mjs';
import {startReview,reviewView,finalizeReview} from './review-workflow.mjs';
import {executionReadiness} from './execution-readiness.mjs';
import {clarify} from './conversation.mjs';
import {reason} from './intent-compiler.mjs';
import {compileWorkspacePayment} from './payment-policy.mjs';
import {visitor,allow} from './visitor.mjs';
import {interpret} from './cognitive.mjs';
import {execute} from './engine.mjs';
import {terminal3Status} from './terminal3-status.mjs';
import {workspaceEvidenceScope,resetWorkspaceSession,summarizeWorkspace} from './workspaces.mjs';
import {createRuntimeStorage,StorageUnavailable} from './storage.mjs';
import {serviceCache} from './workspace-integration.mjs';
const probeCache=serviceCache();
import {createOwnerOnboarding,OwnerFlowError} from './owner-onboarding.mjs';
const release=await releaseInfo();
const storage=createRuntimeStorage();
const owner=createOwnerOnboarding({storage});
const workspaceMutations=new Set();
const assets=new Map(await Promise.all([
 ['/manifest.webmanifest','manifest.webmanifest','application/manifest+json'],
 ['/sw.js','sw.js','text/javascript; charset=utf-8'],
 ...['icon-192.png','icon-512.png','maskable-512.png'].map(file=>['/'+file,file,'image/png']),
 ['/logo.svg','logo.svg','image/svg+xml'],['/favicon.svg','favicon.svg','image/svg+xml'],['/','index.html','text/html; charset=utf-8'],['/workspace.css','workspace.css','text/css; charset=utf-8'],['/workspace.js','workspace.js','text/javascript; charset=utf-8']].map(async([url,file,type])=>[url,publicAsset(type,await readFile(new URL('../public/'+file,import.meta.url)))])));
const writes=new Set(['/api/review/return','/api/execute','/api/intent','/api/payment-review','/api/reason','/api/clarify','/api/review/finalize','/api/workspaces/create','/api/workspaces/restore','/api/workspaces/leave','/api/workspaces/policy','/api/workspace/check',...['start','finish','monitor','prioritize','credits','access','revoke','store','grant','execute','reconcile','forget','leave'].map(op=>'/api/owner/'+op)]);
const json=(res,status,data)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');return res.end(JSON.stringify(data));};
const bad=(res,status,error)=>json(res,status,{error});
async function body(req){
 if(req.headers['content-type']?.split(';')[0]!=='application/json')throw Error('Content type');
 const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>65536){const e=Error('Payload too large');e.status=413;throw e;}chunks.push(chunk);}
 const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid body');return value;
}
const evidenceScope=workspaceEvidenceScope;
async function workspaceFor(session){
 const id=session.state.workspaceId;if(!id)return null;
 const workspace=await (await storage.requireReady()).get(id);
 if(!workspace)throw new StorageUnavailable(); // Never silently rescope an authenticated workspace.
 return workspace;
}
function reviewChanged(session){return session.state.reviewBusy||session.state.review?.status==='executing';}
if(process.env.NODE_ENV==='production'&&process.env.T3N_PILOT_OWNER_KEY)
 throw Error('Owner wallet credentials must stay outside the web service.');
const service=lifecycle(async(req,res)=>{
 res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');
 res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 res.setHeader('Cross-Origin-Opener-Policy','same-origin');
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');
 res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
 if(req.method==='GET'&&req.url==='/health')return json(res,200,{status:'ok'});
 if(req.method==='GET'&&req.url==='/api/readiness'){const status=await storage.report();return json(res,status.available?200:503,{status:status.available?'ready':'degraded',storage:status});}
 if(req.method==='GET'&&req.url==='/api/release')return json(res,200,release);
 if(req.method==='GET'&&assets.has(req.url)){return serveAsset(req,res,assets.get(req.url));}
 if(!['GET','POST'].includes(req.method))return bad(res,405,'Method not allowed');
 if(!allowedOrigin(req))return bad(res,403,'Cross-origin request refused');
 const session=visitor(req.headers.cookie);
 if(!session)return bad(res,429,'Visitor capacity reached; try later');
 if(session.fresh)res.setHeader('Set-Cookie','intentsync='+session.id+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=3600');
 // PostgreSQL operations yield to the event loop. Serialize mutations within
 // a visitor session so workspace switching cannot race review compilation.
 const mutation=req.method==='POST'&&req.url!=='/api/workspace/check';
 if(mutation&&session.state.mutationBusy)return bad(res,409,'Another workspace operation is in progress');
 if(mutation)session.state.mutationBusy=true;
 let lockedWorkspace;
 try{
  if(req.method==='GET'){
   if(req.url==='/api/owner/status')return json(res,200,owner.status(session.state,session.state.workspaceId||null));
   if(req.url==='/api/workspace'){
    const status=await storage.report();
    if(!status.available){const report=summarizeWorkspace([],null,probeCache.peek());return json(res,200,{...report,caseTotals:null,storage:status,workspaceUnavailable:!!session.state.workspaceId});}
    const workspace=await workspaceFor(session);return json(res,200,{...summarizeWorkspace(await storage.listReviewCases(evidenceScope(session,workspace)),workspace,probeCache.peek()),storage:status});
   }
   if(req.url==='/api/terminal3/status'){
    if(!allow(session.state,'checks'))return bad(res,429,'Sandbox check limit reached');
    const {available,...report}=await terminal3Status();return json(res,report.authenticated?200:503,report);
   }
   const workspace=await workspaceFor(session),scope=evidenceScope(session,workspace);
   if(req.url==='/api/owner/evidence'){
    if(!workspace)return bad(res,401,'Open a workspace first.');
    const runs=await (await storage.requireReady()).listPilotRuns(workspace.id);
    return json(res,200,{schema:'intentsync.delegated-evidence.v1',syntheticOnly:true,countsTowardAdoption:false,analytics:pilotAnalytics(runs),runs});
   }
   if(req.url==='/api/review/current')return json(res,200,{workflow:reviewView(session.state.review),plan:session.state.review?.plan||null});
   if(req.url==='/api/review/cases'){await storage.requireReady();return json(res,200,{cases:await storage.listReviewCases(scope)});}
   if(req.url.startsWith('/api/evidence/')){await storage.requireReady();try{return json(res,200,await storage.retrieve(req.url.slice(14),scope));}catch(error){if(error instanceof StorageUnavailable)throw error;return bad(res,404,'Receipt unavailable or invalid');}}
   return bad(res,404,'Not found');
  }
  if(!writes.has(req.url))return bad(res,404,'Not found');
  const isAccess=req.url.startsWith('/api/workspaces/');
  const budget=req.url==='/api/owner/monitor'?'monitor':req.url==='/api/owner/prioritize'?'ai':req.url==='/api/owner/start'?'ownerStart':req.url==='/api/owner/finish'?'ownerFinish':req.url.startsWith('/api/owner/')?'ownerAction':isAccess?'access':req.url==='/api/workspace/check'?'checks':['/api/intent','/api/reason'].includes(req.url)?'ai':'local';
  if(req.url!=='/api/workspace/check'&&req.url!=='/api/owner/leave'&&!allow(session.state,budget))return bad(res,429,'Request limit reached; try later');
  const payload=await body(req);
  if(req.url.startsWith('/api/owner/')){
   const operation=req.url.slice('/api/owner/'.length);
   const workspace=operation==='leave'?null:await workspaceFor(session);
   return json(res,200,await owner.act(session.state,workspace?.id||null,operation,payload));
  }
  if(req.url==='/api/workspace/check'){
   if(Object.keys(payload).length)throw Error('Unexpected input');
   const report=await probeCache.read(()=>allow(session.state,'checks'));
   if(!report)return bad(res,429,'Service check limit reached. Try again later.');
   return json(res,200,report);
  }
  if(req.url==='/api/workspaces/leave'){
   if(Object.keys(payload).length)throw Error('Unexpected input');
   if(reviewChanged(session))return bad(res,409,'A review is in progress');
   owner.drop(session.state);resetWorkspaceSession(session.state,null);return json(res,200,{workspace:null});
  }
  let workspace=await workspaceFor(session),policy=workspace?.policy,scope=evidenceScope(session,workspace);
  // This deployment is single-instance. Prevent another session with the same
  // workspace key from changing its policy during a confirmation. Re-read
  // after acquiring the lock to catch policy changes during the initial lookup.
  if(workspace&&['/api/workspaces/policy','/api/review/finalize'].includes(req.url)){
   if(workspaceMutations.has(workspace.id))return bad(res,409,'Another workspace operation is in progress');
   lockedWorkspace=workspace.id;workspaceMutations.add(lockedWorkspace);
   workspace=await workspaceFor(session);policy=workspace.policy;
  }
  if(isAccess){
   const store=await storage.requireReady();
   if(reviewChanged(session))return bad(res,409,'A review is in progress');
   if(req.url==='/api/workspaces/create'){
    const result=await store.create(payload);owner.drop(session.state);resetWorkspaceSession(session.state,result.workspace);return json(res,201,result);
   }
   if(req.url==='/api/workspaces/restore'){
    const restored=await store.restore(payload);if(!restored)return bad(res,401,'Invalid workspace access key');owner.drop(session.state);resetWorkspaceSession(session.state,restored);return json(res,200,{workspace:restored});
   }
   if(!workspace)return bad(res,401,'Open a workspace first');
   const updated=await store.update(workspace.id,payload);if(!updated)return bad(res,409,'Policy changed; reload before editing');
   resetWorkspaceSession(session.state,updated);return json(res,200,{workspace:updated});
  }
  if(req.url==='/api/review/return'){
   const w=session.state.review;
   if(!w||session.state.reviewBusy||w.status!=='awaiting_confirmation'||
      payload?.id!==w.id||payload.planDigest!==w.plan.digest)
    return bad(res,409,'Review changed. Reload before deciding.');
   if(!['declined','clarification_requested'].includes(payload.status)||
      Object.keys(payload).sort().join(',')!=='id,planDigest,status')
    return bad(res,400,'Invalid review action');
   // Session-only disposition. Never execute a contract or create a receipt.
   w.status=payload.status;
   return json(res,200,reviewView(w));
  }
  if(req.url==='/api/review/finalize'){
   await storage.requireReady(scope); // Fail before any metered execution or receipt write.
   if(session.state.reviewBusy)return bad(res,409,'A review is in progress');
   const w=session.state.review;
   if(w?.status==='awaiting_confirmation'&&policy&&w.plan.policyRevision!==policy.revision)return bad(res,409,'Workspace policy changed; compile a new review');
   return json(res,200,await finalizeReview(w,payload,{dir:scope,record:storage.recordReview,authorizeRemote:()=>allow(session.state,'checks')}));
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
    if(policy&&(await workspaceFor(session))?.policy.revision!==policy.revision)return bad(res,409,'Workspace policy changed; compile a new review');
    session.state.pendingIntent=result.state==='clarification_required'?result:null;session.state.pendingPolicyRevision=result.state==='clarification_required'?(policy?.revision??null):null;
    if(result.plan){result.readiness=executionReadiness(result.plan);session.state.review=startReview(result.plan,source);result.workflow=reviewView(session.state.review);}
    return json(res,200,source==='structured'?{...result.plan,workflow:result.workflow,readiness:result.readiness}:result);
   }finally{session.state.reviewBusy=false;}
  }
  await storage.requireReady(scope); // Legacy utilities also issue stored receipts.
  if(req.url==='/api/intent'){
   if(typeof payload.intent!=='string'||Object.keys(payload).length!==1)throw Error('Invalid intent');
   if(!process.env.OPENAI_API_KEY||!process.env.OPENAI_MODEL)return bad(res,503,'AI provider not configured');
   try{const {result}=await interpret(payload.intent);return json(res,200,{result,receipt:await storage.record(result,'ai',scope)});}catch(error){if(error instanceof StorageUnavailable)throw error;return bad(res,422,'Intent could not be executed safely');}
  }
  const result=execute(payload);return json(res,200,{result,receipt:await storage.record(result,'direct',scope)});
 }catch(error){if(error instanceof OwnerFlowError)return bad(res,error.status,error.message);if(error instanceof StorageUnavailable)return bad(res,503,'Workspace storage unavailable. Confirm storage and reconcile any unconfirmed operation before retrying.');return bad(res,error?.status===413?413:req.method==='GET'?503:400,error?.status===413?'Payload too large':req.method==='GET'?'Workspace data unavailable':'Invalid or unsupported request');}finally{if(lockedWorkspace)workspaceMutations.delete(lockedWorkspace);if(mutation)session.state.mutationBusy=false;}
},()=>storage.close());
startRuntime(createServer({connectionsCheckingInterval:2000},service.request),service);
