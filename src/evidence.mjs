import {randomUUID,createHash} from 'node:crypto';
import {mkdir,open,readFile} from 'node:fs/promises';
import {join} from 'node:path';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export async function record(result,mode,dir=process.env.EVIDENCE_DIR||'data/evidence'){
 if(!['direct','ai'].includes(mode)||result.operation!=='sha256'||!/^[a-f0-9]{64}$/.test(result.digest)||result.confidential!==false)throw Error('Invalid evidence');
 const body={id:randomUUID(),timestamp:new Date().toISOString(),mode,operation:'sha256',digest:result.digest,runtime:'local',confidential:false};
 const receipt={...body,checksum:digest(body)};
 await mkdir(dir,{recursive:true,mode:0o700});
 const file=await open(join(dir,body.id+'.json'),'wx',0o600);
 try{await file.writeFile(JSON.stringify(receipt));await file.sync();}finally{await file.close();}
 return receipt;
}
export async function retrieve(id,dir=process.env.EVIDENCE_DIR||'data/evidence'){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))throw Error('Invalid receipt ID');
 const receipt=JSON.parse(await readFile(join(dir,id+'.json'),'utf8'));
 const {checksum,...body}=receipt;
 if(body.id!==id||digest(body)!==checksum)throw Error('Receipt integrity check failed');
 return receipt;
}

export async function recordReview({reviewId,source,plan,approval,outcome},dir=process.env.EVIDENCE_DIR||'data/evidence'){
 const body={schema:'intentsync.review-receipt.v1',id:randomUUID(),timestamp:new Date().toISOString(),
  reviewId,source,operation:'payment_review',planDigest:plan.digest,policySource:plan.policySource,
  facts:plan.input,checks:plan.checks,approval,outcome,paymentExecuted:false,externalQueueUpdated:false,
  confidential:false,evidenceType:'application_checksum'};
 const receipt={...body,checksum:digest(body)};
 await mkdir(dir,{recursive:true,mode:0o700});
 const file=await open(join(dir,body.id+'.json'),'wx',0o600);
 try{await file.writeFile(JSON.stringify(receipt));await file.sync();}finally{await file.close();}
 return receipt;
}
