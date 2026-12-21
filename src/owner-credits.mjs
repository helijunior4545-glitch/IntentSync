import {SandboxStageError} from './terminal3.mjs';

export class CreditBlock extends SandboxStageError {
 constructor(stage, reason, available = null) {
  super(stage);
  this.report = {
   status:'blocked', stage, reason, availableCredits:available, retryAllowed:false,
   action:reason === 'insufficient_credits' ? 'fund_owner' : 'check_balance'
  };
 }
}

export async function ownerBalance(client) {
 try {
  const {balance} = await client.getUsage();
  const n = balance.available;
  if ((typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) ||
      (typeof n === 'string' && /^(0|[1-9]\d*)$/.test(n))) return String(n);
 } catch { /* Never forward RPC payloads to the UI. */ }
 throw new CreditBlock('usage_query','balance_unavailable');
}

export async function meteredOwnerCall(client, stage, invoke, onBalance) {
 const available = await ownerBalance(client);
 onBalance?.(available);
 if (available === '0') throw new CreditBlock(stage,'insufficient_credits',available);
 try {
  return await invoke();
 } catch (err) {
  // A positive preflight balance does not guarantee the cost is covered.
  if (err?.name === 'InsufficientCreditError')
   throw new CreditBlock(stage,'insufficient_credits',available);
  throw new SandboxStageError(stage);
 }
}
