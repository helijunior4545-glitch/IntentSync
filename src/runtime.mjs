import {gzipSync} from 'node:zlib';

// Only the IntentSync Studio deployment has this public alias. Never trust
// forwarded headers, sibling tenants, or the Host header by itself.
const studioOrigin='https://p-d87ef42af7474d3d9052614772425c67.lojasnova.com.br';
const publicHost='intentsync.lojasnova.com.br';
export function allowedOrigin({method,headers},env=process.env){
 const origin=headers.origin,host=headers.host||'';
 if(headers['sec-fetch-site']==='cross-site')return false;
 if(method!=='POST')return true;
 // Preserve originless operator clients. Cookie-authenticated production
 // mutations must originate from the configured application.
 if(!origin)return !(env.NODE_ENV==='production'&&headers.cookie);
 if(env.PUBLIC_ORIGIN===studioOrigin&&host===publicHost){
  return origin==='https://'+publicHost&&headers['sec-fetch-site']==='same-origin';
 }
 if(env.PUBLIC_ORIGIN)return origin===env.PUBLIC_ORIGIN;
 if(env.NODE_ENV==='production')return false;
 return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)&&origin==='http://'+host;
}

export function publicAsset(type,body){
 return {type,body,gzip:gzipSync(body)};
}
export function serveAsset(req,res,asset){
 const formats=(req.headers['accept-encoding']||'').toLowerCase().split(',').map(s=>s.trim());
 const gzip=formats.some(s=>/^gzip(?:\s*;\s*q=(?:1(?:\.0{0,3})?|0?\.\d{1,3}))?$/.test(s)&&
  (!s.includes('=')||Number(s.split('=')[1])>0));
 const bytes=gzip?asset.gzip:asset.body;
 res.setHeader('Vary','Accept-Encoding');
 if(gzip)res.setHeader('Content-Encoding','gzip');
 res.setHeader('Content-Type',asset.type);
 res.setHeader('Content-Length',bytes.length);
 res.end(bytes);
}

// Track handler completion separately from HTTP connections. A browser can
// disconnect while a delegated call is still writing its durable outcome.
export function lifecycle(handle,closeStorage){
 const active=new Set();
 let stopping=false,draining;
 function request(req,res){
  if(stopping){res.writeHead(503,{'Connection':'close','Retry-After':'5'});res.end();return;}
  const job=Promise.resolve().then(()=>handle(req,res)).catch(()=>{
   if(!res.headersSent)res.writeHead(500,{'Cache-Control':'no-store'});
   res.end();
  }).finally(()=>active.delete(job));
  active.add(job);
 }
 function stop(server){
  if(draining)return draining;
  stopping=true;
  const closed=new Promise(resolve=>server.close(resolve));
  draining=Promise.all([closed,...active]).then(closeStorage);
  return draining;
 }
 return {request,stop};
}

export function startRuntime(server,service){
 server.headersTimeout=10000;
 server.requestTimeout=30000;
 server.keepAliveTimeout=5000;
 server.maxRequestsPerSocket=200;
 let stopping=false;
 const stop=()=>{
  if(stopping)return;
  stopping=true;
  const deadline=setTimeout(()=>process.exit(1),30000);
  service.stop(server).then(()=>{clearTimeout(deadline);process.exit(0);},()=>process.exit(1));
 };
 process.on('SIGTERM',stop);
 process.on('SIGINT',stop);
 server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1');
}
