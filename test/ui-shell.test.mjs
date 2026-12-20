import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
const script=await readFile(new URL('../public/workspace.js',import.meta.url),'utf8');
const css=await readFile(new URL('../public/workspace.css',import.meta.url),'utf8');
test('workspace shell preserves unique selectors, accessible tabs and functional symbol references',()=>{
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]),known=new Set(ids);
 assert.equal(ids.length,known.size,'duplicate IDs');
 for(const match of script.matchAll(/\$\(['"]#([\w-]+)['"]\)/g))assert.ok(known.has(match[1]),'missing selector: '+match[1]);
 for(const match of html.matchAll(/(?:aria-controls|aria-labelledby)="([^"]+)"|<use href="#([^"]+)"/g)){for(const id of (match[1]||match[2]).split(' '))assert.ok(known.has(id),'missing reference: '+id);}
 for(const view of ['review','cases','evidence','trust','settings'])assert.ok(known.has('view-'+view));
 assert.match(html,/id="sample-preview"/);
 assert.match(html,/id="workspace-next"/);
 assert.match(html,/Independent application/);
});
test('compact mobile layout keeps review confirmation next and preserves safety disclosures',()=>{
 assert.match(css,/grid-template-areas:\s*"compose"\s*"decision"\s*"policy"\s*"evidence"/);
 assert.match(css,/repeat\(5,minmax\(0,1fr\)\)/);
 assert.match(html,/AI input goes to OpenAI/);
 assert.match(html,/No payments or real private records/);
 assert.match(html,/Signing out does not revoke a delegation/);
 assert.match(html,/synthetic smoke tests do not count as verified adoption/);
 assert.match(script,/if\(state\.keyPending&&view!==['"]settings['"]\)/);
});
