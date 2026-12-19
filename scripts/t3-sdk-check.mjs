import assert from 'node:assert/strict';
import * as sdk from '@terminal3/t3n-sdk';
for(const name of ['T3nClient','loadWasmComponent','setEnvironment','createEthAuthInput','eth_get_address','metamask_sign','fetchTrustedManifest']){
 assert.equal(typeof sdk[name],'function',`Missing SDK export: ${name}`);
}
sdk.setEnvironment('sandbox');
const component=await sdk.loadWasmComponent();
assert.ok(component,'WASM component unavailable');
console.log(JSON.stringify({architecture:process.arch,node:process.version,sdk:'5.15.2',wasmLoaded:true,authenticated:false,contractExecuted:false}));
