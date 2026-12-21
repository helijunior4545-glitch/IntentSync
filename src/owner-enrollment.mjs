import {ownerBalance} from './owner-credits.mjs';

// One authenticated wallet session. Never log SDK messages, contact or OTP.
export async function ownerEnrollment({env,session,prompt,mode}) {
 let stage='identity';
 const blocked=reason=>({status:'blocked',stage,reason,retryAllowed:false});
 try {
  if(!['balance','enroll'].includes(mode))return blocked('invalid_command');
  const expected=env.T3N_PILOT_OWNER_DID;
  if(!/^did:t3n:[0-9a-f]{40}$/.test(expected)||!env.T3N_PILOT_OWNER_KEY||
     expected===env.T3N_PILOT_AGENT_DID||expected==='did:t3n:'+env.T3N_PILOT_CONTRACT?.slice(2,42))
   return blocked('owner_configuration');
  const {did,client,trustAnchorConfigured}=await session({key:env.T3N_PILOT_OWNER_KEY});
  if(trustAnchorConfigured!==true||did?.value!==expected)return blocked('identity_mismatch');
  stage='balance';
  const availableCredits=await ownerBalance(client);
  if(mode==='balance'||availableCredits!=='0')return {status:'ok',stage,availableCredits};
  stage='otp_request';
  const email=(await prompt('Email for this sandbox owner: ')).trim();
  if(email.length>254||!/^\S+@[^@\s]+\.[^@\s]+$/.test(email))return blocked('invalid_email');
  const request={emailChannel:{emailAddress:email}};
  const pending=await client.otpRequest(request);
  if(pending.channel!=='email')return blocked('unexpected_channel');
  stage='otp_verify';
  const otpCode=(await prompt('Latest email code (hidden): ',true)).trim();
  if(!/^\d{4,10}$/.test(otpCode))return blocked('invalid_format');
  if(pending.expiresAtSec!=null&&pending.expiresAtSec<=Date.now()/1000)return blocked('expired');
  const verified=await client.otpVerify({request,otpCode});
  if(verified.mergeSuggestion||verified.did!==expected||verified.channel!=='email')
   return blocked('identity_conflict');
  stage='admission';
  const result=await client.submitUserInput({profile:{email_address:email},becomeDevTenant:true});
  if(result.mergeSuggestion)return blocked('identity_conflict');
  const admission=result.tenantAdmit;
  if(admission?.status==='refused')
   return blocked(['not_testnet','self_admit_disabled','not_eth_derived'].includes(admission.reason)?admission.reason:'refused');
  if(!['admitted','already-admitted'].includes(admission?.status))return blocked('admission_unconfirmed');
  stage='balance_after_admission';
  const after=await ownerBalance(client);
  return {status:after==='0'?'blocked':'ok',stage,admission:admission.status,availableCredits:after,
   ...(after==='0'?{reason:'insufficient_credits',action:'fund_owner'}:{})};
 } catch(error) {
  if(error instanceof Error && error.name==='InsufficientCreditError')return blocked('insufficient_credits');
  if(error?.httpStatus===-32602)return blocked('rpc_invalid_params');
  if(error?.kind==='EmailNotVerified')return blocked('email_not_verified');
  return {status:'unconfirmed',stage,retryAllowed:false};
 }
}
