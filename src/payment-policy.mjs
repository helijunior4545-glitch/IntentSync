import {createHash} from 'node:crypto';
export function compilePayment(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='amountCents,currency,invoiceVerified,limitCents,vendorVerified')throw Error('Invalid payment input');
 const {amountCents,limitCents,currency,invoiceVerified,vendorVerified}=input;
 if(!Number.isSafeInteger(amountCents)||amountCents<=0||!Number.isSafeInteger(limitCents)||limitCents<=0||!['USD','EUR','GBP','JPY','BRL'].includes(currency)||typeof invoiceVerified!=='boolean'||typeof vendorVerified!=='boolean')throw Error('Invalid payment input');
 const checks=[{id:'invoice',passed:invoiceVerified},{id:'vendor',passed:vendorVerified},{id:'limit',passed:amountCents<=limitCents}];
 const decision=!invoiceVerified||!vendorVerified?'blocked':amountCents>limitCents?'review_required':'eligible_for_review';
 const plan={schema:'intentsync.payment-review.v1',input:{amountCents,limitCents,currency,invoiceVerified,vendorVerified},checks,decision,execution:'local',confidential:false,paymentExecuted:false,policySource:'visitor_supplied'};
 return {...plan,digest:createHash('sha256').update(JSON.stringify(plan)).digest('hex')};
}
