# IntentSync

**Human Intent. Machine Precision.**

IntentSync is a public reasoning-middleware demo for payment exception review. It compiles explicit human facts into a deterministic policy plan, requests clarification, binds visitor confirmation to the plan digest, records the decision as a case in its own inbox and offers the receipt for download. It never transfers funds or updates an external queue, verifies invoice/vendor assertions, or treats demo confirmation as enterprise authorization.

## Start

Node 22+: `npm install`, `npm test`, `npm start`. Open http://localhost:3000. The public demo uses a temporary browser session; no visitor token is required. Use synthetic data only. For AI set `OPENAI_API_KEY` and `OPENAI_MODEL` in the server environment. Structured review is available without OpenAI.

## Terminal 3 sandbox

The sandbox service key is server-only. Set `T3N_API_KEY` privately; inspect Developer diagnostics for a sanitized status. No credential should be pasted into the browser or committed. SDK 5.15.2 is pinned. If the installed SDK exposes the current trust-anchor resolver, the server requests a sandbox trust anchor; otherwise the receipt does not claim verified attestation. The public visitor is not a Terminal 3 data owner or delegated agent.

The Rust component exports `verify` (SHA-256 verification) and `review` (independent payment policy evaluation). The latter returns a correlated decision and recommended route, not a payment or an externally persisted queue item.

1. Open a terminal in the deployed application container. The OCI image includes the exact component built and validated by GitHub Actions run 50545669467, with its source commit and SHA-256 pinned in `contracts/release/manifest.json`. Run `node scripts/t3-register-bundled.mjs` to verify it locally without using credits.
2. Once the service key is configured and the tenant has been provisioned, execute `node scripts/t3-register-bundled.mjs --register=0.2.0`. This is a one-time metered tenant operation, not a public route. Save the returned contract ID and name; reconcile before retrying an uncertain result. The key remains in the server environment. No additional manual artifact upload is required.
3. Only after registration succeeds, set `T3N_REVIEW_VERSION=0.2.0` in the server secrets/environment and redeploy. The server derives the contract name from the authenticated service DID; the browser cannot select another contract/function.
4. Compile a synthetic review and choose **Confirm in Terminal 3**. The server compares the returned review ID, digest, decision and route to its own plan. Errors fail closed without local fallback or automatic retries. Use the receipt and Terminal 3 activity log to validate the live call. The currently pinned SDK's live response has not yet been verified against the deployed sandbox.
5. Check the local route separately; it never marks a Terminal 3 contract as executed.

## API lifecycle

- POST /api/reason: compile explicit payment-review facts via AI.
- POST /api/clarify: answer only outstanding fields.
- POST /api/payment-review: structured preview without AI.
- GET /api/review/cases: list session-isolated operational cases from verified receipt records.
- GET /api/review/current: recover the current session's compiled review.
- POST /api/review/finalize: exact current review ID, digest, confirmation and runtime. No arbitrary instructions. Creates a case in the internal inbox atomically with the receipt. Returns an idempotent result within the current session.
- GET /api/evidence/:id: current session's receipt, with checksum verification.

The demo limits metered operations and stores session state in process memory, so restart clears authorization and replay state. Receipt files are scoped to the visitor session, with persistence determined by deployment storage. Checksums detect accidental corruption, not malicious rewriting. Production adoption requires verified enterprise policy/facts, organizational identity and delegation, durable multi-instance storage, retention controls, and integration with authoritative business systems.
