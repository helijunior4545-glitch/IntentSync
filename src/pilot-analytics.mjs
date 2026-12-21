// Only the authenticated workspace's bounded evidence window. A matched
// synthetic invocation does not prove a customer or billable consumption.
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export function pilotAnalytics(runs){
 const owners=new Map(),agents=new Set();
 let matched=0;
 for(const run of runs){
  const proof=run.proof;
  if(run.status!=='completed'||run.activityLogReconciled!==true||
     run.delegatedInvocationVerified!==true||proof?.contractExecuted!==true||
     proof.delegatedInvocationAccepted!==true||proof.syntheticOnly!==true||
     proof.paymentExecuted!==false||proof.countsTowardAdoption!==false||
     !digest(proof.ownerDidHash)||!digest(proof.agentDidHash)||
     proof.ownerDidHash===proof.agentDidHash)continue;
  matched++;
  owners.set(proof.ownerDidHash,(owners.get(proof.ownerDidHash)||0)+1);
  agents.add(proof.agentDidHash);
 }
 return {windowSize:runs.length,matched,ownerCount:owners.size,agentCount:agents.size,
  repeatOwners:[...owners.values()].filter(n=>n>1).length,countsTowardAdoption:false};
}
