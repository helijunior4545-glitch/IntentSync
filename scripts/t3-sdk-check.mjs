import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as sdk from '@terminal3/t3n-sdk';
for(const name of ['T3nClient','TenantClient','loadWasmComponent','setEnvironment','createEthAuthInput','eth_get_address','metamask_sign','fetchTrustedManifest','resolveTrustAnchor','getNodeUrl','discoverWhoami','invoke']){
 assert.equal(typeof sdk[name],'function',`Missing SDK export: ${name}`);
}
assert.equal(typeof sdk.T3nClient.prototype.executeAndDecode,'function','Missing contract execution API');
assert.equal(typeof sdk.T3nClient.prototype.getMemberDelegation,'function','Missing member delegation read API');
assert.equal(typeof sdk.T3nClient.prototype.updateMemberDelegation,'function','Missing scoped member delegation API');
assert.equal(typeof sdk.T3nClient.prototype.getActivityLog,'function','Missing organization activity log API');
sdk.setEnvironment('sandbox');
const sandboxUrl=sdk.getNodeUrl();
sdk.setEnvironment('testnet');
assert.equal(sdk.getNodeUrl(),sandboxUrl,'Sandbox and testnet aliases do not resolve to the same node');
const component=await sdk.loadWasmComponent();
assert.ok(component,'WASM component unavailable');
console.log(JSON.stringify({architecture:process.arch,node:process.version,sdk:JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).dependencies['@terminal3/t3n-sdk'],wasmLoaded:true,authenticated:false,contractExecuted:false}));
