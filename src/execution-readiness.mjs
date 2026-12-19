export function executionReadiness(plan,runtime){
 if(!plan||plan.schema!=='intentsync.payment-review.v1'||!['blocked','review_required','eligible_for_review'].includes(plan.decision))throw Error('Invalid review');
 return {schema:'intentsync.execution-readiness.v1',operation:'payment_review',planDigest:plan.digest,steps:[{id:'intent',state:'compiled'},{id:'policy',state:plan.decision},{id:'identity',state:'not_verified'},{id:'runtime',state:runtime?.authenticated===true?'sandbox_authenticated':'not_verified'},{id:'contract',state:'not_executed'},{id:'approval',state:'not_authorized'},{id:'execution',state:'blocked'}],executionAuthorized:false,confidential:false};
}
