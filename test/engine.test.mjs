import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execute} from '../src/engine.mjs';
test('known digest',()=>assert.equal(execute({operation:'sha256',text:'abc'}).digest,'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'));
test('repeatable',()=>assert.deepEqual(execute({operation:'sha256',text:'x'}),execute({operation:'sha256',text:'x'})));
for(const plan of [null,{}, {operation:'shell',text:'ls'}, {operation:'sha256',text:42},{operation:'sha256',text:'x',extra:true},{operation:'sha256',text:'x'.repeat(8193)}]) test('reject '+JSON.stringify(plan).slice(0,60),()=>assert.throws(()=>execute(plan)));
