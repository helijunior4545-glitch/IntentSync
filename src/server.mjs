import {releaseInfo} from './release-info.mjs';
import {startReview,reviewView,finalizeReview} from './review-workflow.mjs';
import {executionReadiness} from './execution-readiness.mjs';
import {clarify} from './conversation.mjs';
import {reason} from './intent-compiler.mjs';
import {compilePayment} from './payment-policy.mjs';
import {join} from 'node:path';
import {visitor,allow} from './visitor.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {record,retrieve,listReviewCases} from './evidence.mjs';
import {interpret} from './cognitive.mjs';
import {execute} from './engine.mjs';
import {terminal3Status} from './terminal3-status.mjs';
const release=await releaseInfo();
const page=await readFile(new URL('../public/index.html',import.meta.url));
createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Cache-Control','no-store');
 if(req.method==='GET'&&req.url==='/health'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({status:'ok'}));}
 if(req.method==='GET'&&req.url==='/api/release'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(release));}
 if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(page);}
 res.setHeader('Content-Type','application/json');
 if(!['GET','POST'].includes(req.method)){res.statusCode=405;return res.end('{}');}
 const origin=req.headers.origin,host=req.headers.host||'';
 const localOrigin=process.env.NODE_ENV!=='production'&&/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)?'http://'+host:null;
 if(req.headers['sec-fetch-site']==='cross-site'||(req.method==='POST'&&origin&&origin!==process.env.PUBLIC_ORIGIN&&origin!=='https://'+host&&origin!==localOrigin)){res.statusCode=403;return res.end('{"error":"Cross-origin request refused"}');}
 const session=visitor(req.headers.cookie);
 if(!session){res.statusCode=429;return res.end('{"error":"Visitor capacity reached; try later"}');}
 if(session.fresh)res.setHeader('Set-Cookie','intentsync='+session.id+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=3600');
 const identity=session.id;
 if(req.method==='GET'&&req.url==='/api/review/current')return res.end(JSON.stringify({workflow:reviewView(session.state.review),plan:session.state.review?.plan||null}));
 if(req.method==='GET'&&req.url==='/api/terminal3/status'){
 if(!allow(session.state,'checks')){res.statusCode=429;return res.end('{"error":"Sandbox check limit reached"}');}
 const {available,...report}=await terminal3Status();
 res.statusCode=report.authenticated?200:503;
 return res.end(JSON.stringify(report));
 }
 const evidenceDir=join(process.env.EVIDENCE_DIR||'data/evidence',identity);
 if(req.method==='GET'&&req.url==='/api/review/cases'){try{return res.end(JSON.stringify({cases:await listReviewCases(evidenceDir)}));}catch{res.statusCode=503;return res.end('{"error":"Case ledger unavailable"}');}}
 if(req.method==='GET'&&req.url.startsWith('/api/evidence/')){try{return res.end(JSON.stringify(await retrieve(req.url.slice(14),evidenceDir)));}catch{res.statusCode=404;return res.end(JSON.stringify({error:'Receipt unavailable or invalid'}));}}
 if(req.method!=='POST'||!['/api/execute','/api/intent','/api/payment-review','/api/reason','/api/clarify','/api/review/finalize'].includes(req.url)){res.statusCode=404;return res.end('{"error":"Not found"}');}
 if(!allow(session.state,['/api/intent','/api/reason'].includes(req.url)?'ai':'local')){res.statusCode=429;return res.end('{"error":"Execution limit reached"}');}
 try {
 if(req.headers['content-type']!=='application/json')throw Error();
 let chunks=[],size=0;
 for await(const chunk of req){size+=chunk.length;if(size>65536){res.statusCode=413;res.end('{"error":"Payload too large"}');return;}chunks.push(chunk);}
 const payload=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 if(req.url==='/api/review/finalize'){
 if(session.state.reviewBusy){res.statusCode=409;return res.end('{"error":"A review is in progress"}');}
 const result=await finalizeReview(session.state.review,payload,{dir:evidenceDir,authorizeRemote:()=>allow(session.state,'checks')});
 return res.end(JSON.stringify(result));
 }
 if(['/api/reason','/api/clarify','/api/payment-review'].includes(req.url)){
 if(session.state.reviewBusy||session.state.review?.status==='executing'){res.statusCode=409;return res.end('{"error":"A review is in progress"}');}
 session.state.reviewBusy=true;
 try {
 let result,source='agent';
 if(req.url==='/api/reason'){
 if(!payload||Object.keys(payload).join(',')!=='intent')throw Error();
 if(!process.env.OPENAI_API_KEY||!process.env.OPENAI_MODEL){res.statusCode=503;return res.end('{"error":"AI provider not configured. Use structured review."}');}
 session.state.pendingIntent=null;session.state.review=null;
 try{result=await reason(payload.intent);}catch{res.statusCode=422;return res.end('{"error":"Intent could not be compiled. Revise the request or use structured review."}');}
 }
 else if(req.url==='/api/clarify'){result=clarify(session.state.pendingIntent,payload);}
 else {source='structured';result={state:'preview_ready',plan:compilePayment(payload),executionAuthorized:false};}
 session.state.pendingIntent=result.state==='clarification_required'?result:null;
 if(result.plan){result.readiness=executionReadiness(result.plan);session.state.review=startReview(result.plan,source);result.workflow=reviewView(session.state.review);}
 if(source==='structured')return res.end(JSON.stringify({...result.plan,workflow:result.workflow,readiness:result.readiness}));
 return res.end(JSON.stringify(result));
 }finally{session.state.reviewBusy=false;}
 }
 if(req.url==='/api/intent'){
 if(!payload||typeof payload.intent!=='string'||Object.keys(payload).length!==1)throw Error();
 if(!process.env.OPENAI_API_KEY||!process.env.OPENAI_MODEL){res.statusCode=503;return res.end(JSON.stringify({error:'AI provider not configured'}));}
 try{const {result}=await interpret(payload.intent);return res.end(JSON.stringify({result,receipt:await record(result,'ai',evidenceDir)}));}catch{res.statusCode=422;return res.end(JSON.stringify({error:'Intent could not be executed safely'}));}
 }
 const result=execute(payload);
 res.end(JSON.stringify({result,receipt:await record(result,'direct',evidenceDir)}));
 }catch{res.statusCode=400;res.end('{"error":"Invalid or unsupported plan"}');}
}).listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1');
