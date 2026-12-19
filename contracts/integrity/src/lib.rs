use sha2::{Digest, Sha256};
wit_bindgen::generate!({path:"wit",world:"integrity"});
struct Integrity;
fn verify_bytes(input:&[u8],expected:&[u8])->Result<bool,String>{
 if input.len()>65536 || expected.len()!=32 {return Err("Invalid input size".into());}
 let digest=Sha256::digest(input);
 Ok(digest.iter().zip(expected).fold(0u8,|acc,(a,b)|acc|(*a^*b))==0)
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct VerifyInput { input: Vec<u8>, expected: Vec<u8> }
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
struct PaymentFacts { amount_cents:u64, limit_cents:u64, currency:String, invoice_verified:bool, vendor_verified:bool }
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase", deny_unknown_fields)]
struct ReviewInput { review_id:String, plan_digest:String, facts:PaymentFacts }
fn evaluate_review(raw:&[u8])->Result<Vec<u8>,String>{
 if raw.len()>4096{return Err("Input envelope too large".into());}
 let args:ReviewInput=serde_json::from_slice(raw).map_err(|_|"Invalid review input")?;
 let f=args.facts;
 if args.review_id.len()!=36 || !args.review_id.bytes().enumerate().all(|(i,b)|if [8,13,18,23].contains(&i){b==b'-'}else{b.is_ascii_hexdigit()}) ||
 args.plan_digest.len()!=64 || !args.plan_digest.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)) ||
 f.amount_cents==0||f.limit_cents==0||f.amount_cents>9007199254740991||f.limit_cents>9007199254740991||
 !["USD","EUR","GBP","JPY","BRL"].contains(&f.currency.as_str()){return Err("Invalid payment facts".into());}
 let (decision,route)=if !f.invoice_verified||!f.vendor_verified{("blocked","reject_request")}
 else if f.amount_cents>f.limit_cents{("review_required","escalate_exception")}
 else{("eligible_for_review","queue_for_finance_review")};
 serde_json::to_vec(&serde_json::json!({"reviewId":args.review_id,"planDigest":args.plan_digest,"decision":decision,"route":route})).map_err(|_|"Encoding failed".into())
}
impl exports::intentsync::integrity::contracts::Guest for Integrity {
 fn review(req:exports::intentsync::integrity::contracts::GenericInput)->Result<Vec<u8>,String>{
 evaluate_review(&req.input.ok_or("Missing input")?)
 }
 fn verify(req:exports::intentsync::integrity::contracts::GenericInput)->Result<Vec<u8>,String>{
 let raw=req.input.ok_or("Missing input")?;
 if raw.len()>524288{return Err("Input envelope too large".into());}
 let args:VerifyInput=serde_json::from_slice(&raw).map_err(|_|"Invalid JSON input")?;
 let valid=verify_bytes(&args.input,&args.expected)?;
 serde_json::to_vec(&serde_json::json!({"valid":valid})).map_err(|_|"Encoding failed".into())
 }
}
export!(Integrity);
#[cfg(test)]
mod tests {
 use super::*;
 #[test] fn match_and_mismatch(){let expected=Sha256::digest(b"abc");assert_eq!(verify_bytes(b"abc",&expected),Ok(true));assert_eq!(verify_bytes(b"abd",&expected),Ok(false));}
 #[test] fn payment_routes(){
 for (amount,invoice,decision) in [(100,true,"eligible_for_review"),(300,true,"review_required"),(100,false,"blocked")]{
 let input=serde_json::json!({"reviewId":"00000000-0000-4000-8000-000000000000","planDigest":"a".repeat(64),"facts":{"amountCents":amount,"limitCents":200,"currency":"USD","invoiceVerified":invoice,"vendorVerified":true}});
 let result:serde_json::Value=serde_json::from_slice(&evaluate_review(&serde_json::to_vec(&input).unwrap()).unwrap()).unwrap();assert_eq!(result["decision"],decision);
 }
 }
 #[test] fn invalid(){assert!(verify_bytes(b"abc",&[]).is_err());assert!(verify_bytes(&vec![0;65537],&[0;32]).is_err());}
}
