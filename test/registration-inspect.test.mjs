import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {inspectIntegrityRegistration} from '../src/contract-registration.mjs';
const manifest=JSON.parse(await readFile(new URL('../contracts/release/manifest.json',import.meta.url),'utf8'));
const path=fileURLToPath(new URL('../contracts/release/'+manifest.file,import.meta.url));
const did={value:'did:t3n:'+'a'.repeat(40)};
const name='z:'+'a'.repeat(40)+':intentsync-integrity';
function setup(rows){
 const calls=[];
 const session=async()=>({client:{},did,sdk:{getNodeUrl:()=> 'mock',TenantClient:class{
  tenant={me:async()=>{calls.push('tenant')}};
  contracts={versions:async tail=>{calls.push(tail);return rows},register:async()=>{throw Error('Forbidden write')}};
 }}});
 return {session,calls};
}
for(const [label,rows,registered,matches] of [
 ['matching release',[{name,version:manifest.version,wasm_sha256:manifest.sha256}],true,true],
 ['wrong digest',[{name,version:manifest.version,wasm_sha256:'b'.repeat(64)}],true,false],
 ['no matching version',[],false,false]
]){
 test('inspect '+label+' without writes',async()=>{
  const {session,calls}=setup(rows);
  const result=await inspectIntegrityRegistration({path,digest:manifest.sha256,version:manifest.version,session});
  assert.equal(result.registered,registered);assert.equal(result.artifactMatches,matches);assert.equal(result.contractExecuted,false);
  assert.deepEqual(calls,['tenant','intentsync-integrity']);
 });
}
test('inspect rejects ambiguous/mismatched identity and malformed metadata',async()=>{
 const row={name,version:manifest.version,wasm_sha256:manifest.sha256};
 for(const rows of [[row,row],[{...row,name:'other'}],[{...row,wasm_sha256:'invalid'}],{versions:[row]}]){
  const {session}=setup(rows);
  await assert.rejects(inspectIntegrityRegistration({path,digest:manifest.sha256,version:manifest.version,session}));
 }
});
