# Terminal 3 integration

Official reference: https://terminal3.io/products/agent-developer-kit

SDK: @terminal3/t3n-sdk. Sandbox credentials and DID must be provisioned by the operator. The vendor describes authenticated TEE sessions and DID-bound permissions. No SDK session, contract deployment, attestation or confidential operation has been verified by IntentSync yet. Never use the local digest as evidence of TEE execution.

Next: verify SDK version and API signatures, authenticate in sandbox, execute a minimal protected contract, capture real receipts and negative tests. Keep credentials outside Git and model context.
