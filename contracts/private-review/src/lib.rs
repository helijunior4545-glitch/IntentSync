//! Private, owner-scoped review. The public web service is not a data owner.
use serde::{Deserialize, Serialize};

const MAX_INPUT: usize = 1024;
const MAX_MINOR_UNITS: u64 = 9_007_199_254_740_991;
pub const MAP_TAIL: &str = "intentsync-private-review";

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Record {
    reference: String,
    amount_cents: u64,
    limit_cents: u64,
    currency: Currency,
    invoice_verified: bool,
    vendor_verified: bool,
}

#[derive(Deserialize, Serialize)]
enum Currency { USD, EUR, GBP, BRL }

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reference { reference: String }

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Decision { Blocked, ReviewRequired, EligibleForReview }
#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Route { RejectRequest, EscalateException, QueueForFinanceReview }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outcome<'a> {
    schema: &'static str,
    reference: &'a str,
    decision: Decision,
    route: Route,
    policy_source: &'static str,
    payment_executed: bool,
}

fn valid_reference(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 36 && b.iter().enumerate().all(|(i, c)| match i {
        8 | 13 | 18 | 23 => *c == b'-',
        14 => *c == b'4',
        19 => matches!(*c, b'8' | b'9' | b'a' | b'b'),
        _ => c.is_ascii_digit() || (b'a'..=b'f').contains(c),
    })
}
fn decode<T: serde::de::DeserializeOwned>(bytes: &[u8]) -> Result<T, &'static str> {
    if bytes.is_empty() || bytes.len() > MAX_INPUT { return Err("invalid_input"); }
    // Do not return parser messages: they may contain private input.
    serde_json::from_slice(bytes).map_err(|_| "invalid_input")
}
pub fn parse_record(bytes: &[u8]) -> Result<Record, &'static str> {
    let record: Record = decode(bytes)?;
    if !valid_reference(&record.reference) ||
        !(1..=MAX_MINOR_UNITS).contains(&record.amount_cents) ||
        !(1..=MAX_MINOR_UNITS).contains(&record.limit_cents) {
        return Err("invalid_input");
    }
    Ok(record)
}
pub fn parse_reference(bytes: &[u8]) -> Result<Reference, &'static str> {
    let req: Reference = decode(bytes)?;
    if !valid_reference(&req.reference) { return Err("invalid_input"); }
    Ok(req)
}
fn hex_id(did: &[u8]) -> String {
    const HEX: &[u8;16] = b"0123456789abcdef";
    did.iter().flat_map(|b| [HEX[(b >> 4) as usize] as char, HEX[(b & 15) as usize] as char]).collect()
}
pub fn owner_key(subject: Option<&[u8]>, actor: Option<&[u8]>, delegated: bool, owner_only: bool) -> Result<Vec<u8>, &'static str> {
    let subject = subject.filter(|v| v.len() == 20).ok_or("authenticated_session_required")?;
    let actor = actor.filter(|v| v.len() == 20).ok_or("authenticated_session_required")?;
    if delegated != (subject != actor) || (owner_only && delegated) { return Err("permission_denied"); }
    // Exactly the host subject DID key. Never use a caller-supplied identifier.
    Ok(hex_id(subject).into_bytes())
}
pub fn decide<'a>(record: &'a Record, reference: &Reference) -> Result<Outcome<'a>, &'static str> {
    if record.reference != reference.reference { return Err("record_unavailable"); }
    let (decision, route) = if !record.invoice_verified || !record.vendor_verified {
        (Decision::Blocked, Route::RejectRequest)
    } else if record.amount_cents > record.limit_cents {
        (Decision::ReviewRequired, Route::EscalateException)
    } else {
        (Decision::EligibleForReview, Route::QueueForFinanceReview)
    };
    Ok(Outcome {
        schema: "intentsync.private-review.v1", reference: &record.reference,
        decision, route, policy_source: "owner_asserted", payment_executed: false,
    })
}

#[cfg(target_arch = "wasm32")]
mod guest {
    use super::*;
    use serde_json::json;
    wit_bindgen::generate!({world: "private-review", path: "wit", generate_all});
    use exports::intentsync::private_review::contracts::{GenericInput, Guest};
    use host::interfaces::kv_store;
    use host::tenant::tenant_context;

    fn location(owner_only: bool) -> Result<(String, Vec<u8>), String> {
        let subject = tenant_context::calling_user_did();
        let actor = tenant_context::authenticated_did();
        let key = owner_key(subject.as_deref(), actor.as_deref(), tenant_context::is_delegated(), owner_only)?;
        let tenant = tenant_context::tenant_did();
        if tenant.len() != 20 { return Err("invalid_tenant".into()); }
        Ok((format!("z:{}:{}", hex_id(&tenant), MAP_TAIL), key))
    }
    fn input(req: &GenericInput) -> Result<&[u8], String> {
        // The node may supply trusted DynamicContext; it is not needed here.
        // Authorization comes only from tenant-context host functions.
        if req.user_profile.is_some() { return Err("unexpected_input_channel".into()); }
        req.input.as_deref().ok_or_else(|| "invalid_input".into())
    }
    fn encode<T: Serialize>(value: &T) -> Result<Vec<u8>, String> {
        serde_json::to_vec(value).map_err(|_| "encoding_failed".into())
    }
    fn load(map: &str, key: &[u8]) -> Result<Record, String> {
        let bytes = kv_store::get(map, key).map_err(|_| "storage_unavailable")?.ok_or("record_unavailable")?;
        parse_record(&bytes).map_err(|_| "record_unavailable".into())
    }
    struct Component;
    impl Guest for Component {
        fn store(req: GenericInput) -> Result<Vec<u8>, String> {
            let (map, key) = location(true)?;
            let record = parse_record(input(&req)?)?;
            // One immutable active case per owner; explicitly forget before replacing.
            if kv_store::get(&map, &key).map_err(|_| "storage_unavailable")?.is_some() {
                return Err("active_record_exists".into());
            }
            kv_store::put(&map, &key, &encode(&record)?).map_err(|_| "storage_unavailable")?;
            encode(&json!({"stored":true,"reference":record.reference}))
        }
        fn review(req: GenericInput) -> Result<Vec<u8>, String> {
            let (map, key) = location(false)?;
            let reference = parse_reference(input(&req)?)?;
            let record = load(&map, &key)?;
            encode(&decide(&record, &reference)?)
        }
        fn forget(req: GenericInput) -> Result<Vec<u8>, String> {
            let (map, key) = location(true)?;
            let reference = parse_reference(input(&req)?)?;
            let record = load(&map, &key)?;
            if record.reference != reference.reference { return Err("record_unavailable".into()); }
            let deleted = kv_store::delete(&map, &key).map_err(|_| "storage_unavailable")?;
            encode(&json!({"deleted":deleted,"reference":record.reference}))
        }
    }
    export!(Component);
}

#[cfg(test)]
mod tests {
    use super::*;
    const REF: &str = "9e3c4abc-4f00-4d2a-9be4-6e7864e1f013";
    fn record(amount: u64, invoice: bool, vendor: bool) -> Record {
        Record {reference: REF.into(), amount_cents: amount, limit_cents: 100,
            currency: Currency::USD, invoice_verified: invoice, vendor_verified: vendor}
    }
    fn reference() -> Reference { Reference {reference: REF.into()} }
    #[test] fn policy_routes() {
        for (amount, invoice, vendor, decision, route) in [
            (101,true,true,Decision::ReviewRequired,Route::EscalateException),
            (100,true,true,Decision::EligibleForReview,Route::QueueForFinanceReview),
            (1,false,true,Decision::Blocked,Route::RejectRequest),
            (101,true,false,Decision::Blocked,Route::RejectRequest),
            (1,false,false,Decision::Blocked,Route::RejectRequest),
        ] {
            let r = record(amount, invoice, vendor);
            let out = decide(&r, &reference()).unwrap();
            assert_eq!(out.decision, decision);
            assert_eq!(out.route, route);
            assert!(!out.payment_executed);
        }
    }
    #[test] fn output_allowlist() {
        let r = record(876543,true,true);
        let value = serde_json::to_value(decide(&r,&reference()).unwrap()).unwrap();
        let object = value.as_object().unwrap();
        assert_eq!(object.len(), 6);
        for k in ["schema","reference","decision","route","policySource","paymentExecuted"] { assert!(object.contains_key(k)); }
        assert!(!value.to_string().contains("876543"));
    }
    #[test] fn strict_input() {
        let raw = serde_json::to_vec(&record(100,true,true)).unwrap();
        assert!(parse_record(&raw).is_ok());
        let mut value: serde_json::Value = serde_json::from_slice(&raw).unwrap();
        value["ownerDid"] = serde_json::json!("forged");
        assert!(parse_record(&serde_json::to_vec(&value).unwrap()).is_err());
        assert!(parse_record(&serde_json::to_vec(&record(0,true,true)).unwrap()).is_err());
        assert!(parse_record(&serde_json::to_vec(&record(MAX_MINOR_UNITS+1,true,true)).unwrap()).is_err());
        assert!(parse_record(&vec![b' '; MAX_INPUT+1]).is_err());
        assert!(parse_reference(br#"{"reference":"invalid"}"#).is_err());
        let bad = serde_json::json!({"reference":REF,"limitCents":10});
        assert!(parse_reference(&serde_json::to_vec(&bad).unwrap()).is_err());
    }
    #[test] fn owner_vs_agent_permission() {
        let owner = [1u8;20]; let agent = [2u8;20];
        let key = owner_key(Some(&owner),Some(&owner),false,true).unwrap();
        assert_eq!(key.len(),40);
        assert_eq!(key,owner_key(Some(&owner),Some(&agent),true,false).unwrap());
        assert_ne!(key,owner_key(Some(&agent),Some(&agent),false,false).unwrap());
        assert!(owner_key(Some(&owner),Some(&agent),true,true).is_err());
        assert!(owner_key(Some(&owner),Some(&agent),false,false).is_err());
        assert!(owner_key(Some(&owner),Some(&owner),true,false).is_err());
        assert!(owner_key(None,Some(&agent),false,false).is_err());
        assert!(owner_key(Some(&owner),None,false,true).is_err());
        assert!(owner_key(Some(&[1u8;19]),Some(&agent),true,false).is_err());
    }
    #[test] fn reference_mismatch_is_not_disclosed() {
        let r = record(100,true,true);
        let other = Reference {reference:"9e3c4abc-4f00-4d2a-9be4-6e7864e1f014".into()};
        assert!(matches!(decide(&r,&other),Err("record_unavailable")));
    }
}
