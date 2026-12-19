import {createHash,timingSafeEqual} from 'node:crypto';
const hash=x=>createHash('sha256').update(x).digest();
export function authenticate(header,config=process.env.INTENTSYNC_TOKENS){
 if(typeof header!=='string'||!header.startsWith('Bearer ')||!config)return null;
 const token=header.slice(7);if(token.length<32||token.length>256)return null;
 const users=JSON.parse(config);if(!users||typeof users!=='object'||Array.isArray(users))throw Error('Invalid token configuration');
 let identity=null;const seen=new Set();
 for(const [id,secret] of Object.entries(users)){
 if(!/^[a-zA-Z0-9_-]{1,64}$/.test(id)||typeof secret!=='string'||secret.length<32||secret.length>256||seen.has(secret))throw Error('Invalid token configuration');
 seen.add(secret);if(timingSafeEqual(hash(token),hash(secret)))identity=id;
 }
 return identity;
}
