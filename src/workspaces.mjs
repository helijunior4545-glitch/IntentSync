import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,statSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {validPilotScope} from './delegated-review.mjs';
export const hashWorkspaceKey=value=>createHash('sha256').update(value).digest('hex');
const currencies=new Set(['USD','EUR','GBP','JPY','BRL']);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys;
export function workspacePolicy(input){
 if(!exact(input,'currency,limitCents')||!currencies.has(input.currency)||!Number.isSafeInteger(input.limitCents)||input.limitCents<1)throw Error('Invalid workspace policy');
 return {currency:input.currency,limitCents:input.limitCents};
}
export const workspaceView=row=>row?{id:row.id,name:row.name,createdAt:row.created_at,policy:{currency:row.currency,limitCents:Number(row.limit_cents),revision:Number(row.revision)},identity:{type:'workspace_access_key',terminal3UserVerified:false},mode:'synthetic_only'}:null;
export function newWorkspace(input){
 if(!exact(input,'name,policy')||typeof input.name!=='string'||input.name.trim().length<2||input.name.trim().length>64||/[\x00-\x1f\x7f]/.test(input.name))throw Error('Invalid workspace name');
 return {name:input.name.trim(),policy:workspacePolicy(input.policy),id:randomUUID(),accessKey:'isw_'+randomBytes(32).toString('hex')};
}
export const validWorkspaceKey=input=>!!exact(input,'accessKey')&&typeof input.accessKey==='string'&&/^isw_[a-f0-9]{64}$/.test(input.accessKey);
export function workspaceUpdate(input){
 if(!exact(input,'currency,limitCents,revision')||!Number.isSafeInteger(input.revision)||input.revision<1)throw Error('Invalid policy revision');
 return workspacePolicy({currency:input.currency,limitCents:input.limitCents});
}
export function openWorkspaceStore(path=process.env.WORKSPACE_DB_PATH||join(process.env.EVIDENCE_DIR||'data/evidence','workspaces.sqlite')){
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true,mode:0o700});
 const db=new DatabaseSync(path);
 try{db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT UNIQUE NOT NULL,
 created_at TEXT NOT NULL,currency TEXT NOT NULL,limit_cents INTEGER NOT NULL,revision INTEGER NOT NULL CHECK(revision>0));
 CREATE TABLE IF NOT EXISTS pilot_runs(id TEXT PRIMARY KEY,workspace TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('pending','completed','unconfirmed')),created_at TEXT NOT NULL,payload TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS pilot_runs_workspace ON pilot_runs(workspace,created_at DESC);
 BEGIN IMMEDIATE; ROLLBACK;`);}
 catch(error){db.close();throw error;}
 const original=path===':memory:'?null:statSync(path);
 const get=id=>workspaceView(db.prepare('SELECT id,name,created_at,currency,limit_cents,revision FROM workspaces WHERE id=?').get(id));
 const scope=(workspace,key)=>{if(!validPilotScope(workspace,key))throw Error('Invalid pilot scope');};
 return {get,close:()=>db.close(),
 checkFile(){
  if(!original)return;
  const current=statSync(path);
  if(current.dev!==original.dev||current.ino!==original.ino)throw Error('Workspace database changed');
 },
 probe(){db.exec('BEGIN IMMEDIATE; ROLLBACK;');},
 getPilotRun(workspace,key){scope(workspace,key);const row=db.prepare('SELECT payload FROM pilot_runs WHERE workspace=? AND id=?').get(workspace,key);return row?JSON.parse(row.payload):null;},
 listPilotRuns(workspace){scope(workspace,'0'.repeat(64));return db.prepare('SELECT payload FROM pilot_runs WHERE workspace=? ORDER BY created_at DESC,id LIMIT 50').all(workspace).map(row=>JSON.parse(row.payload));},
 claimPilotRun(workspace,key,payload){scope(workspace,key);return db.prepare("INSERT INTO pilot_runs VALUES(?,?,'pending',?,?) ON CONFLICT(id) DO NOTHING").run(key,workspace,payload.createdAt,JSON.stringify(payload)).changes===1;},
 finishPilotRun(workspace,key,payload){scope(workspace,key);if(!['completed','unconfirmed'].includes(payload.status))throw Error('Invalid pilot state');return db.prepare("UPDATE pilot_runs SET status=?,payload=? WHERE workspace=? AND id=? AND status='pending'").run(payload.status,JSON.stringify(payload),workspace,key).changes===1;},
 auditPilotRun(workspace,key,payload){scope(workspace,key);return db.prepare("UPDATE pilot_runs SET payload=? WHERE workspace=? AND id=? AND status='completed'").run(JSON.stringify(payload),workspace,key).changes===1;},
 create(input){
  const {name,policy,id,accessKey}=newWorkspace(input);
  if(db.prepare('SELECT count(*) AS n FROM workspaces').get().n>=5000)throw Error('Workspace capacity reached');
  db.prepare('INSERT INTO workspaces VALUES(?,?,?,?,?,?,?)').run(id,name,hashWorkspaceKey(accessKey),new Date().toISOString(),policy.currency,policy.limitCents,1);
  return {workspace:get(id),accessKey};
 },restore(input){
  if(!validWorkspaceKey(input))return null;
  const row=db.prepare('SELECT id FROM workspaces WHERE key_hash=?').get(hashWorkspaceKey(input.accessKey));return row?get(row.id):null;
 },update(id,input){
  const policy=workspaceUpdate(input);
  const result=db.prepare('UPDATE workspaces SET currency=?,limit_cents=?,revision=revision+1 WHERE id=? AND revision=?').run(policy.currency,policy.limitCents,id,input.revision);
  return result.changes===1?get(id):null;
 }};
}
export function workspaceEvidenceScope(session,workspace){return workspace?'workspace-'+workspace.id:session.id;}
export function resetWorkspaceSession(state,workspace){
 if(state.reviewBusy||state.review?.status==='executing')throw Error('Review in progress');
 state.workspaceId=workspace?.id||null;state.review=null;state.pendingIntent=null;state.pendingPolicyRevision=null;state.integration=null;
}
export function summarizeWorkspace(cases,workspace,integration=null){
 const totals={recorded:cases.length,local:0,terminal3:0,rejected:0,exceptionPending:0,financePending:0};
 for(const item of cases){if(item.runtime==='local')totals.local++;else if(item.runtime==='terminal3_sandbox')totals.terminal3++;
  if(item.status==='rejected')totals.rejected++;if(item.status==='exception_pending')totals.exceptionPending++;if(item.status==='finance_pending')totals.financePending++;}
 return {workspace,mode:'synthetic_only',visitorIdentityVerified:false,caseTotals:totals,integration,
  adoption:{verifiedUniqueDids:null,creditsConsumed:null,source:'not_reconciled',countsTowardAdoption:false},paymentsExecuted:0};
}
