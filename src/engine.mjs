import { createHash } from 'node:crypto';
export function execute(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan) || Object.keys(plan).sort().join(',') !== 'operation,text' || plan.operation !== 'sha256' || typeof plan.text !== 'string' || Buffer.byteLength(plan.text) > 8192) throw new Error('Invalid or unsupported plan');
  return {operation:'sha256', digest:createHash('sha256').update(plan.text,'utf8').digest('hex'), runtime:'local', confidential:false};
}
