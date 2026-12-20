import {compilePayment,compileWorkspacePayment} from './payment-policy.mjs';
const fields={amountCents:'What is the requested amount in minor currency units?',currency:'Which currency (USD, EUR, GBP, JPY or BRL)?',limitCents:'What is the applicable policy limit in minor currency units?',invoiceVerified:'Has the invoice been independently verified?',vendorVerified:'Has the vendor been independently verified?'};
export function compileIntent(raw,policy){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!['operation','facts'].includes(k)))throw Error('Invalid intent');
 if(raw.operation==='unsupported')return {state:'unsupported',executionAuthorized:false};
 if(raw.operation!=='payment_review'||!raw.facts||typeof raw.facts!=='object'||Array.isArray(raw.facts)||Object.keys(raw.facts).some(k=>!Object.hasOwn(fields,k)))throw Error('Invalid operation');
 for(const [k,v] of Object.entries(raw.facts)){
 if(v==null)continue;
 if(k==='currency'? !['USD','EUR','GBP','JPY','BRL'].includes(v):k.endsWith('Verified')?typeof v!=='boolean':!Number.isSafeInteger(v)||v<=0)throw Error('Invalid intent facts');
 }
 if(policy){if(raw.facts.currency!=null&&raw.facts.currency!==policy.currency)throw Error('Workspace policy currency mismatch');raw={...raw,facts:{...raw.facts,currency:policy.currency,limitCents:policy.limitCents}};}
 const missing=Object.keys(fields).filter(k=>raw.facts[k]==null);
 if(missing.length)return {state:'clarification_required',facts:Object.fromEntries(Object.keys(fields).filter(k=>raw.facts[k]!=null).map(k=>[k,raw.facts[k]])),questions:missing.map(field=>({field,question:fields[field]})),executionAuthorized:false};
 return {state:'preview_ready',plan:compileWorkspacePayment(raw.facts,policy),executionAuthorized:false};
}
export async function reason(intent,{key=process.env.OPENAI_API_KEY,model=process.env.OPENAI_MODEL,request=fetch,policy}={}){
 if(typeof intent!=='string'||!intent.trim()||Buffer.byteLength(intent)>8192||!key||!model)throw Error('Reasoning unavailable');
 const response=await request('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},signal:AbortSignal.timeout(20000),body:JSON.stringify({model,messages:[{role:'system',content:'Use English for all human-facing communication. Extract only explicitly supplied public or synthetic payment-review facts. Never infer verification or policy limits. Return JSON {operation:"payment_review",facts:{amountCents,currency,limitCents,invoiceVerified,vendorVerified}} with null for missing facts. Amounts are integer ISO 4217 minor units (JPY has zero decimal places; USD, EUR, GBP and BRL have two). Never assume currency. For other requests return {operation:"unsupported"}. Do not execute or authorize anything.'},{role:'user',content:intent}],response_format:{type:'json_object'},max_completion_tokens:500})});
 if(!response.ok)throw Error('Reasoning provider unavailable');
 const data=await response.json();return compileIntent(JSON.parse(data.choices[0].message.content),policy);
}
