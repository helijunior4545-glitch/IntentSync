# Private review pilot — live verification pending
The objective is to evaluate a fixed payment-review policy within Terminal 3, rather than disclosing the private record to an AI agent. The Studio workflow builds and packages this component with its current CI provenance. It must be registered and verified on testnet before use. See the root README for the operator, owner and agent CLI sequence.

## Interface contract

Use the authenticated subject DID, never a DID provided in the JSON. The private map is named `z:<tenant hex DID>:intentsync-private-review`. The map key is the lowercase ASCII hex of the 20-byte host-supplied subject DID. The host performs its own delegation and storage gates; the guest additionally requires authenticated identity and rejects delegated writes/deletes.

- `store`: owner-only; exact object with `reference` (random lowercase UUID v4), `amountCents`, `limitCents` (positive safe integers), `currency` (USD/EUR/GBP/BRL), `invoiceVerified` and `vendorVerified` (booleans). One active case per owner; another store is refused until the owner deletes it.
- `review`: authenticated owner or properly delegated agent; exact object with `reference`. Returns only the reference, schema, decision, route, owner-asserted policy marker and `paymentExecuted:false`. No arbitrary rule predicates or raw-value read.
- `forget`: owner-only, exact reference. Removes the current record if the reference matches. This is a logical deletion, not a claim of cryptographic erasure of all historical ledger data.

Consume only the generic-input `input` channel. Ignore node-minted DynamicContext; authorization uses only host identity functions. No personal values or private facts in errors or logs. The three recommended routes match the existing IntentSync policy; no payment or downstream queue action occurs inside the contract.

## Provisioning gates
1. Build and test with `cargo test --lib`, `cargo build --release --target wasm32-wasip2` and `wasm-tools validate`. Inspect the emitted WIT and record the immutable artifact digest and source commit from CI.
2. Register the reviewed artifact under a separate contract name/version; reconcile its remote digest before issuing invitations or grants. Use the exact tenant contract ID for the map ACL.
3. Through the tenant administration API, create a private map with the tail above, reader and writer ACLs restricted to that exact contract. Inspect existing ACLs; never silently replace them. Tenant-level administrators may still have control-plane access; the ACL is not a claim of protection against a malicious tenant administrator.
4. The actual data owner must authenticate privately and store a synthetic record. The agent has a separate authenticated identity and only the member's explicit, expiring `review` delegation and applicable organisation authorization. Never grant `store`, `forget`, wildcard functions, extra scopes or egress to the agent.
5. Verify owner store, owner review, authorized delegated review, a different owner's inability to access the record, denied agent store/delete, denied altered reference/threshold, denied revoked/expired delegation, owner forget, and denial after forget. Test whether the SDK and host accept the exact ABI and map ACLs, and record genuine node logs. Abort on uncertain writes; never retry automatically.
6. Keep synthetic/operator calls outside traction reporting. Real-user onboarding and usage reporting remain separate work. Never use this pilot for real payment execution.

The operator can run `node scripts/t3-private-review.mjs --check` before execution; the data owner independently runs `--check-owner` with their own credential. These are read-only checks, not proof of successful delegated execution. After an explicitly requested smoke review, `--audit` reads matching activity-log metadata for the authenticated session's visibility scope. Activity matches are time-window corroboration, not reference-level attestation, historical artifact verification or a user-adoption metric. The runtime never automatically repeats a metered call to obtain a receipt.

The host interface signatures are abridged from the public Terminal 3 agent-vault-starter WIT packages at tree `f6eb2ea55092c69f0fc3008848a4f6691c398c73` (host:interfaces@2.4.0, host:tenant@2.0.0; upstream Cargo manifest declares Apache-2.0). Only the required imports are declared. The live component compatibility, storage atomicity, and delegated-read behavior must be demonstrated on the pinned target network; native unit tests alone do not prove them.

SDK 5.44.0 returned lifecycle string `active` for the deployed map; this is not an ACL readback. The default check and execution fail closed in this case. The separate `--check-synthetic` / `--execute-delegated-synthetic=<confirmation>` path is for the fixed fictional smoke record only, requires explicit operator acknowledgement of the original narrow map creation and binds the acknowledgement to the exact sandbox configuration. Its proof expressly marks ACL verification false and excludes adoption. Independent ACL verification is required before processing real user data.
