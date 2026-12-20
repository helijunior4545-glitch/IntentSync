import {compileIntent} from './intent-compiler.mjs';
export function clarify(previous,answers,policy){
 if(!previous||previous.state!=='clarification_required'||!answers||typeof answers!=='object'||Array.isArray(answers))throw Error('No pending clarification');
 const allowed=new Set(previous.questions.map(q=>q.field));
 if(!Object.keys(answers).length||Object.keys(answers).some(k=>!allowed.has(k)))throw Error('Unexpected answer');
 for(const [k,v] of Object.entries(answers)){
 if(k==='currency'? !['USD','EUR','GBP','JPY','BRL'].includes(v):k.endsWith('Verified')?typeof v!=='boolean':!Number.isSafeInteger(v)||v<=0)throw Error('Invalid answer');
 }
 return compileIntent({operation:'payment_review',facts:{...previous.facts,...answers}},policy);
}
