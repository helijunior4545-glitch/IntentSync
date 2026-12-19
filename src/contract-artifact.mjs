import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
export async function verifiedComponent(path,expected){
 if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))throw Error('Invalid expected digest');
 const bytes=await readFile(path);
 if(bytes.length<8||bytes.length>8*1024*1024||!bytes.subarray(0,8).equals(Buffer.from([0,97,115,109,13,0,1,0])))throw Error('Invalid WASM component');
 const digest=createHash('sha256').update(bytes).digest('hex');
 if(digest!==expected)throw Error('Component digest mismatch');
 return {bytes,digest};
}
