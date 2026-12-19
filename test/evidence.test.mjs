import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {record,retrieve} from '../src/evidence.mjs';
import {execute} from '../src/engine.mjs';
test('persist and retrieve without raw input',async()=>{const dir=await mkdtemp(join(tmpdir(),'intent-'));try{const r=await record(execute({operation:'sha256',text:'private example'}),'direct',dir);assert.deepEqual(await retrieve(r.id,dir),r);assert.ok(!JSON.stringify(r).includes('private example'));await writeFile(join(dir,r.id+'.json'),JSON.stringify({...r,mode:'ai'}));await assert.rejects(retrieve(r.id,dir));}finally{await rm(dir,{recursive:true,force:true});}});
test('reject traversal',async()=>assert.rejects(retrieve('../secret')));
