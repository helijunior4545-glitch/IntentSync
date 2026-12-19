import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authenticate} from '../src/auth.mjs';
const a='a'.repeat(32),b='b'.repeat(32),config=JSON.stringify({alice:a,bob:b});
test('separate identities',()=>{assert.equal(authenticate('Bearer '+a,config),'alice');assert.equal(authenticate('Bearer '+b,config),'bob');});
test('reject absent or wrong token',()=>{assert.equal(authenticate(undefined,config),null);assert.equal(authenticate('Bearer '+'c'.repeat(32),config),null);});
test('reject unsafe identity and duplicate token',()=>{assert.throws(()=>authenticate('Bearer '+a,JSON.stringify({'../x':a})));assert.throws(()=>authenticate('Bearer '+a,JSON.stringify({alice:a,bob:a})));});
