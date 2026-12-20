import {randomUUID,createHash} from 'node:crypto';
import {mkdir,open,readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export function makeReceipt(result,mode){
 if(!['direct','ai'].includes(mode)||result.operation!=='sha256'||!/^[a-f0-9]{64}$/.test(result.digest)||result.confidential!==false)throw Error('Invalid evidence');
 const body={id:randomUUID(),timestamp:new Date().toISOString(),mode,operation:'sha256',digest:result.digest,runtime:'local',confidential:false};
 return {...body,checksum:digest(body)};
}
async function writeReceipt(receipt,dir){
 await mkdir(dir,{recursive:true,mode:0o700});
 const file=await open(join(dir,receipt.id+'.json'),'wx',0o600);
 try{await file.writeFile(JSON.stringify(receipt));await file.sync();}finally{await file.close();}
 return receipt;
}
export async function record(result,mode,dir=process.env.EVIDENCE_DIR||'data/evidence'){
 return writeReceipt(makeReceipt(result,mode),dir);
}
export const validReceiptId=id=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
export function verifyReceipt(id,receipt){
 if(!validReceiptId(id)||!receipt||typeof receipt!=='object')throw Error('Invalid receipt');

 const {checksum,...body}=receipt;
 if(body.id!==id||digest(body)!==checksum)throw Error('Receipt integrity check failed');
 return receipt;
}

export async function retrieve(id,dir=process.env.EVIDENCE_DIR||'data/evidence'){
 if(!validReceiptId(id))throw Error('Invalid receipt ID');
 return verifyReceipt(id,JSON.parse(await readFile(join(dir,id+'.json'),'utf8')));
}
export function makeReviewReceipt({reviewId,source,plan,approval,outcome}){
 const statusByRoute={reject_request:'rejected',escalate_exception:'exception_pending',queue_for_finance_review:'finance_pending'};
 const status=statusByRoute[outcome.route];if(!status)throw Error('Unknown case route');
 const body={schema:'intentsync.review-receipt.v1',id:randomUUID(),timestamp:new Date().toISOString(),
  reviewId,source,operation:'payment_review',planDigest:plan.digest,policySource:plan.policySource,...(plan.policyRevision?{policyRevision:plan.policyRevision}:{}),
  facts:plan.input,checks:plan.checks,approval,outcome,case:{id:reviewId,status},internalCaseRecorded:true,paymentExecuted:false,externalQueueUpdated:false,
  confidential:false,evidenceType:'application_checksum'};
 return {...body,checksum:digest(body)};
}
export async function recordReview(input,dir=process.env.EVIDENCE_DIR||'data/evidence'){
 return writeReceipt(makeReviewReceipt(input),dir);
}
export function reviewCase(receipt){
 if(receipt.schema!=='intentsync.review-receipt.v1'||receipt.internalCaseRecorded!==true||!receipt.case)return null;
 return {id:receipt.case.id,status:receipt.case.status,receiptId:receipt.id,createdAt:receipt.timestamp,
    decision:receipt.outcome.decision,route:receipt.outcome.route,runtime:receipt.outcome.runtime,
    amountCents:receipt.facts.amountCents,currency:receipt.facts.currency};
}
export function sortCases(cases){return cases.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));}

// Receipts are the authoritative demo case records: one write, no dual-write gap.
export async function listReviewCases(dir=process.env.EVIDENCE_DIR||'data/evidence'){
 let entries;
 try{entries=await readdir(dir,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return [];throw error;}
 const cases=[];
 for(const entry of entries){
  if(!entry.isFile()||!/^[a-f0-9-]{36}\.json$/.test(entry.name))continue;
  try{
   const receipt=await retrieve(entry.name.slice(0,-5),dir);
   const item=reviewCase(receipt);if(item)cases.push(item);
  }catch{/* Invalid evidence cannot become an operational case. */}
 }
 return sortCases(cases);
}
