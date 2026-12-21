// Network-only. Never cache HTML, credentials, API traffic or receipts.
self.addEventListener('fetch',event=>{
 const {request}=event;
 if(request.mode!=='navigate'||request.method!=='GET'||new URL(request.url).pathname!=='/')return;
 event.respondWith(fetch(request).catch(()=>new Response(
  '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0b121b"><title>IntentSync offline</title><style>body{background:#0b121b;color:white;padding:6vh 7vw;font:18px/1.5 system-ui}button{font:inherit;border:0;background:#55e6c2;color:#0b121b;padding:14px 20px;border-radius:30px}</style><h1>IntentSync</h1><p>You’re offline. Reconnect to check the latest review status before trying again.</p><button onclick="location.reload()">Try again</button></html>',
  {status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}}
 )));
});
