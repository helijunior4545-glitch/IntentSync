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

export function authenticationDiagnostic(header,config=process.env.INTENTSYNC_TOKENS){
 if(!config)return 'workspace_not_configured';
 try{const users=JSON.parse(config);if(!users||typeof users!=='object'||Array.isArray(users)||!Object.keys(users).length) return 'workspace_configuration_invalid';authenticate('Bearer '+'x'.repeat(32),config);}catch{return 'workspace_configuration_invalid';}
 if(typeof header!=='string'||!header.startsWith('Bearer '))return 'authorization_header_missing';
 if(header.slice(7).length<32||header.slice(7).length>256)return 'token_length_invalid';
 return 'token_not_recognized';
}
