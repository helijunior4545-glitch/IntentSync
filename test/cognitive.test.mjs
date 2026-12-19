import {test} from 'node:test';
import assert from 'node:assert/strict';
import {interpret} from '../src/cognitive.mjs';
const transport=plan=>async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(plan)}}]})});
test('valid provider plan',async()=>assert.equal((await interpret('hash abc',{key:'test',model:'test',transport:transport({operation:'sha256',text:'abc'})})).result.digest,'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'));
test('reject unsupported plan',async()=>assert.rejects(interpret('run shell',{key:'test',model:'test',transport:transport({operation:'shell',text:'ls'})})));
test('missing credentials',async()=>assert.rejects(interpret('hash abc',{key:'',model:''})));
