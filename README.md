# IntentSync

**Human Intent. Machine Precision.**

IntentSync is a public reasoning-middleware demo for payment exception review. It compiles explicit human facts into a deterministic policy plan, requests clarification, binds visitor confirmation to the plan digest, records the decision as a case in its own inbox and offers the receipt for download. It never transfers funds or updates an external queue, verifies invoice/vendor assertions, or treats demo confirmation as enterprise authorization.

## Start

Node 22+: `npm install`, `npm test`, `npm start`. Open http://localhost:3000. The public demo uses a temporary browser session; no visitor token is required. Use synthetic data only. For AI set `OPENAI_API_KEY` and `OPENAI_MODEL` in the server environment. Structured review is available without OpenAI.

## Terminal 3 sandbox

The sandbox service key is server-only. Set `T3N_API_KEY` privately; inspect Developer diagnostics for a sanitized status. No credential should be pasted into the browser or committed. SDK 5.44.0 is pinned to the documented testnet-v1.0.14-compatible release. The SDK documents sandbox as an alias of testnet; the server resolves its signed manifest by the canonical testnet name. The pinned SDK must fetch a verified trust manifest before creating its client, through `resolveTrustAnchor` (current SDK) or `fetchTrustedManifest` (legacy API). There is no insecure fallback or automatic network switch. The public visitor is not a Terminal 3 data owner or delegated agent.

The Rust component exports `verify` (SHA-256 verification) and `review` (independent payment policy evaluation). The latter returns a correlated decision and recommended route, not a payment or an externally persisted queue item.

1. Open a terminal in the deployed application container. The OCI image includes the exact component built and validated by GitHub Actions run 50545669467, with its source commit and SHA-256 pinned in `contracts/release/manifest.json`. Run `node scripts/t3-register-bundled.mjs` to verify it locally without using credits. The public `GET /api/release` reports the exact OCI source revision and bundled component digest; it does not access Terminal 3.

   Before registration, run `node scripts/t3-preflight.mjs --trust-only` to verify the sandbox's signed trust manifest without using credentials; then run `node scripts/t3-preflight.mjs --connect` to authenticate the configured service and check usage. These commands report only sanitized status and the stage of a failure. If the sandbox manifest is unavailable, stop and reconcile the environment with the credential issuer; do not bypass verification.
2. Once the service key is configured and the tenant has been provisioned, execute `node scripts/t3-register-bundled.mjs --register=0.2.0`. This is a one-time metered tenant operation, not a public route. Save the returned contract ID and name; reconcile before retrying an uncertain result. The key remains in the server environment. No additional manual artifact upload is required.
3. After registration, run `node scripts/t3-register-bundled.mjs --inspect` and require `registered:true` and `artifactMatches:true` before enabling public contract execution. This read-only SDK call compares the registered version's remote WASM SHA-256 to the verified bundled artifact and never registers or executes anything. Only then set `T3N_REVIEW_VERSION=0.2.0` in the server secrets/environment and redeploy. The server derives the contract name from the authenticated service DID; the browser cannot select another contract/function.
4. Compile a synthetic review and choose **Confirm in Terminal 3**. The server compares the returned review ID, digest, decision and route to its own plan. Errors fail closed without local fallback or automatic retries. Use the receipt and Terminal 3 activity log to validate the live call. The currently pinned SDK's live response has not yet been verified against the deployed sandbox.
5. Check the local route separately; it never marks a Terminal 3 contract as executed.

### Operator verification and delegated pilot

The current public review mode is a synthetic service-identity demonstration. Each real review now rechecks the registered WASM digest against the bundled artifact using the authenticated tenant session before calling the pinned function. Configuration alone is not proof of execution.

In the freshly deployed **IntentSync** container (confirm its revision at `/api/release`):

```sh
node scripts/t3-preflight.mjs --trust-only
node scripts/t3-preflight.mjs --connect
node scripts/t3-register-bundled.mjs --inspect
node scripts/t3-live-proof.mjs --check
# Only after registered:true and artifactMatches:true:
T3N_REVIEW_VERSION=0.2.0 node scripts/t3-live-proof.mjs --execute-synthetic
```

If inspection proves the version is absent, follow the one-time registration instructions above, then inspect again. Stop if an existing version has a different digest. If a write or call returns an uncertain result, consult Terminal 3 activity before retrying. No command automatically registers a contract or funds an agent.

The optional delegated pilot uses the official [agent onboarding](https://docs.terminal3.io/developers/agents/provision-org-agent) and [member delegation](https://docs.terminal3.io/developers/adk/get-started/member-delegation) APIs. It is an **operator-only test with synthetic data**, not a public user sign-in flow, private vault, or adoption metric:

1. Use your existing organisation, or create one through Terminal 3. Provision one genuinely needed organisation-owned agent, fund it for a bounded pilot and save its own opaque API key directly in private operator secrets. Do not reuse the tenant key. Set `T3N_PILOT_AGENT_API_KEY` and its registered `T3N_PILOT_AGENT_DID`, then run `node scripts/t3-live-proof.mjs --check-agent` to resolve the identity from the node.
2. Set the non-secret, exact contract name returned by the verified release check as `T3N_PILOT_CONTRACT` (form: `z:<authenticated-tenant-id>:intentsync-integrity`). The actual data owner runs `node scripts/t3-live-proof.mjs --grant-review` on their own trusted machine with their own `T3N_PILOT_OWNER_KEY`, authenticated `T3N_PILOT_OWNER_DID`, the agreed `T3N_PILOT_AGENT_DID` and `T3N_PILOT_CONTRACT`. They must never give their key to IntentSync, the tenant operator, a browser form, or a judge. The command adds only the exact review function, version, no data scopes or egress, and a one-hour expiry. It reads the grant back without replacing unrelated grants. An existing different grant requires reconciliation; it is never overwritten automatically.
3. The organisation administrator must also authorize the agent's narrow review function through the separate organisation-delegation mechanism described by Terminal 3. Fund only the needed legitimate pilot calls. A missing grant or balance can cause a 403; neither boundary may be disabled.
4. On the operator's trusted container, configure the tenant key, agent API key, expected agent DID, exact contract name and the authorized owner's DID (not the owner's key). Run:

```sh
node scripts/t3-live-proof.mjs --execute-delegated
```

The SDK uses `discoverWhoami` to verify the agent's identity and `invoke` with the authorized owner's `pii_did`. The node must accept the delegated call, and its decoded decision, route, review ID and plan digest must match before the application reports success. No local fallback or retries are permitted. The proof omits credentials, hashes operator-supplied DIDs, reports `countsTowardAdoption:false`, and is an application-correlated response, not a separately signed attestation.

This path does **not** store any private customer record inside a vault yet. Do not use real invoices, personal data or commercial payment instructions until data-owner onboarding, private data storage and selective-disclosure contract behavior are implemented and verified. Reconcile real pilot adoption with the Terminal 3 activity log, distinguishing developer smoke calls from real participant use.

### Private review component (source and CI only; not registered)

A separate Rust component, `contracts/private-review`, is intended for the next owner-authorized pilot. It is not the already-released integrity component and is not yet enabled in the web UI, bundled in the OCI image, or verified on a live Terminal 3 node.

- The actual owner submits a structured payment record from their own authenticated Terminal 3 session, without sending the values through IntentSync or an LLM. One active case per owner is supported in this pilot.
- The host supplies the authenticated actor and subject DIDs; direct owner calls alone may store or delete. The key is the subject's encoded DID and the contract rejects subjectless calls, spoofed input fields, overwrites, and mismatched references.
- A delegated agent receives only the UUID reference, policy decision and recommended route, schema, owner-asserted policy marker and a false payment-executed flag. The review accepts a reference only: no caller-defined thresholds, identity overrides, raw-value read, list, logging, or HTTP egress.
- The amount, limit, currency and verification flags are **owner assertions**, not verified invoice, vendor or authoritative enterprise policy data. The decision is not payment authorization. Do not submit actual financial or personal data while this is a source-only pilot.

The contract uses the Terminal 3 host ABI versions from the official [agent-vault starter](https://github.com/Terminal-3/agent-vault-starter/tree/f6eb2ea55092c69f0fc3008848a4f6691c398c73), with minimal interface declarations and original IntentSync rule logic. The upstream starter declares Apache-2.0 in its Cargo manifest. See the [contract runbook](contracts/private-review/README.md) for the exact map, grant and verification conditions. CI compiles and validates the independent component; no live registration or calls are performed by CI.

## API lifecycle

- POST /api/reason: compile explicit payment-review facts via AI.
- POST /api/clarify: answer only outstanding fields.
- POST /api/payment-review: structured preview without AI.
- GET /api/review/cases: list session-isolated operational cases from verified receipt records.
- GET /api/review/current: recover the current session's compiled review.
- POST /api/review/finalize: exact current review ID, digest, confirmation and runtime. No arbitrary instructions. Creates a case in the internal inbox atomically with the receipt. Returns an idempotent result within the current session.
- GET /api/evidence/:id: current session's receipt, with checksum verification.

The demo limits metered operations and stores session state in process memory, so restart clears authorization and replay state. Receipt files are scoped to the visitor session, with persistence determined by deployment storage. Checksums detect accidental corruption, not malicious rewriting. Production adoption requires verified enterprise policy/facts, organizational identity and delegation, durable multi-instance storage, retention controls, and integration with authoritative business systems.
