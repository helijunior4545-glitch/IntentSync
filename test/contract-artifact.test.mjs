import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {verifiedComponent} from '../src/contract-artifact.mjs';
test('component digest must match trusted expectation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'intent-wasm-'));
 try{
 const path=join(dir,'test.wasm'),bytes=Buffer.from([0,97,115,109,13,0,1,0]);
 await writeFile(path,bytes);
 const digest=createHash('sha256').update(bytes).digest('hex');
 assert.equal((await verifiedComponent(path,digest)).digest,digest);
 await assert.rejects(verifiedComponent(path,'0'.repeat(64)),/mismatch/);
 await assert.rejects(verifiedComponent(path,'invalid'),/digest/);
 await writeFile(path,Buffer.alloc(8));
 await assert.rejects(verifiedComponent(path,digest),/component/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
