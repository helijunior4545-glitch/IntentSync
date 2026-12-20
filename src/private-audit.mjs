// Operator-only, metadata-only reconciliation against the node's activity log.
// A log match is not a reference-level attestation or an adoption event.
import {createHash} from 'node:crypto';
import {sandboxSession,SandboxStageError} from './terminal3.mjs';
import {step} from './private-release.mjs';

const DID=/^did:t3n:[a-f0-9]{40}$/;
const CONTRACT=/^z:[a-f0-9]{40}:intentsync-private-review$/;
const SHA=/^[a-f0-9]{64}$/;
const LIMIT=200,MAX_PAGES=20,REPORT_LIMIT=50;
const DAY=86400000;
const fail=stage=>{throw new SandboxStageError(stage);};
const hash=value=>createHash('sha256').update(value).digest('hex');
const sequence=value=>Number.isSafeInteger(value)&&value>=0;

function windowFrom(env,now){
 const rawFrom=env.T3N_PILOT_AUDIT_FROM_MS,rawTo=env.T3N_PILOT_AUDIT_TO_MS;
 const supplied=rawFrom!==undefined||rawTo!==undefined;
 if(supplied&&(!/^[1-9][0-9]*$/.test(rawFrom||'')||!/^[1-9][0-9]*$/.test(rawTo||'')))fail('invalid_audit_window');
 const to=supplied?Number(rawTo):now;
 const from=supplied?Number(rawFrom):to-900000;
 if(!sequence(from)||!sequence(to)||from>=to||to-from>DAY)fail('invalid_audit_window');
 return {fromMs:from,toMs:to};
}

export async function auditPrivatePilot({env=process.env,session=sandboxSession,now=()=>Date.now()}={}){
 const owner=env.T3N_PILOT_OWNER_DID,agent=env.T3N_PILOT_AGENT_DID,contract=env.T3N_PILOT_CONTRACT;
 if(!DID.test(owner||'')||!DID.test(agent||'')||!CONTRACT.test(contract||''))fail('audit_identity_configuration_required');
 const tenant='did:t3n:'+contract.slice(2,42);
 if(new Set([owner,agent,tenant]).size!==3)fail('identity_separation_required');
 if(!env.T3N_API_KEY)fail('credentials_missing');
 const window=windowFrom(env,now());
 const auth=await session({key:env.T3N_API_KEY});
 if(auth.trustAnchorConfigured!==true||auth.did?.value!==tenant)fail('audit_tenant_identity_mismatch');
 if(typeof auth.client?.getActivityLog!=='function')fail('activity_log_api_unavailable');

 let cursor=null,last=Infinity,pages=0,scanned=0;
 const outcomes={success:0,denied:0,error:0},entries=[];
 for(;;){
  if(pages===MAX_PAGES)fail('audit_window_too_large');
  const page=await step('activity_log_read',()=>auth.client.getActivityLog({
   from_ms:window.fromMs,to_ms:window.toMs,limit:LIMIT,...(cursor!==null?{before_seq:cursor}:{})
  }));
  pages++;
  if(!Array.isArray(page?.entries)||page.entries.length>LIMIT||
     !(page.next_seq===null||sequence(page.next_seq)))fail('activity_log_schema_unconfirmed');
  for(const row of page.entries){
   if(!row||!sequence(row.seq_no)||row.seq_no>=last||!sequence(row.timestamp_ms)||
      row.timestamp_ms<window.fromMs||row.timestamp_ms>window.toMs||typeof row.contract!=='string'||
      typeof row.function!=='string'||!DID.test(row.actor||'')||!DID.test(row.on_behalf_of||'')||
      !['agent','service','human'].includes(row.caller_type)||!Object.hasOwn(outcomes,row.outcome))fail('activity_entry_unconfirmed');
   last=row.seq_no;scanned++;
   if(row.caller_type!=='agent'||row.actor!==agent||row.on_behalf_of!==owner||row.contract!==contract||row.function!=='review')continue;
   if(!SHA.test(row.hash||''))fail('activity_entry_unconfirmed');
   outcomes[row.outcome]++;
   if(entries.length<REPORT_LIMIT)entries.push({sequence:row.seq_no,hash:row.hash,timestampMs:row.timestamp_ms,outcome:row.outcome});
  }
  // Empty and short pages are legitimate. Only null marks exhaustion.
  if(page.next_seq===null)break;
  if(cursor!==null&&page.next_seq>=cursor)fail('activity_cursor_not_advancing');
  cursor=page.next_seq;
 }
 const matched=outcomes.success+outcomes.denied+outcomes.error;
 return {schema:'intentsync.private-audit.v1',mode:'private_operator_activity_reconciliation',
  source:'terminal3_activity_log',window,contract,ownerDidHash:hash(owner),agentDidHash:hash(agent),
  pagesScanned:pages,rowsScanned:scanned,completeWithinSessionScope:true,matched,outcomes,entries,
  evidenceTruncated:matched>entries.length,contractExecutedByThisCommand:false,
  correlatesExactReference:false,contractVersionVerifiedByLog:false,countsTowardAdoption:false,
  note:'Matches actor, subject, contract, function and window only. Session visibility can be partial; zero matches does not prove absence. Activity rows do not identify the private reference or version.'};
}
