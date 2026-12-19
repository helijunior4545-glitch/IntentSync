use sha2::{Digest, Sha256};
wit_bindgen::generate!({path:"wit",world:"integrity"});
struct Integrity;
fn verify_bytes(input:&[u8],expected:&[u8])->Result<bool,String>{
 if input.len()>65536 || expected.len()!=32 {return Err("Invalid input size".into());}
 let digest=Sha256::digest(input);
 Ok(digest.iter().zip(expected).fold(0u8,|acc,(a,b)|acc|(*a^*b))==0)
}
impl Guest for Integrity {
 fn verify(input:Vec<u8>,expected:Vec<u8>)->Result<bool,String>{verify_bytes(&input,&expected)}
}
export!(Integrity);
#[cfg(test)]
mod tests {
 use super::*;
 #[test] fn match_and_mismatch(){let expected=Sha256::digest(b"abc");assert_eq!(verify_bytes(b"abc",&expected),Ok(true));assert_eq!(verify_bytes(b"abd",&expected),Ok(false));}
 #[test] fn invalid(){assert!(verify_bytes(b"abc",&[]).is_err());assert!(verify_bytes(&vec![0;65537],&[0;32]).is_err());}
}
