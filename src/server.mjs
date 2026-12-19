import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {execute} from './engine.mjs';
const page=await readFile(new URL('../public/index.html',import.meta.url));
createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Cache-Control','no-store');
 if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(page);}
 res.setHeader('Content-Type','application/json');
 if(req.method!=='POST'||req.url!=='/api/execute'){res.statusCode=404;return res.end('{"error":"Not found"}');}
 try {
 if(req.headers['content-type']!=='application/json')throw Error();
 let body='',size=0;
 for await(const chunk of req){size+=chunk.length;if(size>65536){res.statusCode=413;res.end('{"error":"Payload too large"}');return;}body+=chunk.toString('utf8');}
 res.end(JSON.stringify(execute(JSON.parse(body))));
 }catch{res.statusCode=400;res.end('{"error":"Invalid or unsupported plan"}');}
}).listen(3000,'127.0.0.1');
