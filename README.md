# IntentSync

## Trusted Agent Workspace

The web application now opens directly into a responsive review desk. Visitors can try the structured workflow without credentials, or create a synthetic workspace, save its one-time random access key, and reopen it from another browser. The server stores only the access-key hash and enforces workspace scope for cases and receipt downloads. Workspace owners can configure currency and maximum review amount; the server overrides caller-supplied limits, binds the policy revision into the plan and receipt, and refuses confirmation under a changed policy. An access key is a local application credential, not a Terminal 3 DID, user token, multi-role account or enterprise SSO. Do not share it; lost keys cannot currently be recovered or rotated.

**Storage:** With the Studio-managed `DATABASE_URL` configured, PostgreSQL is authoritative for workspace access, policy revisions and scoped receipt records. The app initializes only its own `public.intentsync_workspaces` and `public.intentsync_receipts` tables and index, using an advisory lock to serialize initialization. It runs on a read-only container root without a volume. The database role must be able to create these objects in its dedicated database and read/write them. The connection URL is server-side only; no credentials or host information are returned by the readiness endpoint. If the variable is supplied but invalid, storage remains unavailable; the app never falls back to SQLite. Without `DATABASE_URL`, the local development SQLite/files adapter uses `WORKSPACE_DB_PATH` (default `EVIDENCE_DIR/workspaces.sqlite`) and `EVIDENCE_DIR`; use a persistent volume if deploying this adapter. Existing SQLite workspaces and receipt files are NOT automatically migrated or deleted. Back up before changing adapters; the current deployment has no mounted application data. `/health` is liveness; `/api/readiness` checks configured storage and reports a sanitized backend and HTTP 503 when unavailable. Review previews and integration checks remain available; access, confirmation and receipts are blocked. Authenticated workspaces can be recovered using their access keys after a process restart. Visitor sessions and unconfirmed plans remain process-local; real-user identity federation, team RBAC and durable execution reservations are subsequent work.

**Run:** `npm install && npm start`, then visit `http://127.0.0.1:3000/`. Set `HOST`, `PORT`, `PUBLIC_ORIGIN` and the managed `DATABASE_URL` for Studio deployment; `EVIDENCE_DIR` and `WORKSPACE_DB_PATH` are local adapter settings. Structured reviews need no API keys, AI compilation needs `OPENAI_API_KEY` and `OPENAI_MODEL`, and the read-only Trust & Agents check uses the existing server-side `T3N_API_KEY` and source-matched bundled contract. It verifies the service and deployed digest, observes map lifecycle, and optionally checks the configured agent DID. It never authenticates visitors, verifies ACLs from `active`, grants permissions, or calls review.

**Adoption:** the UI reports local workspace case and sandbox receipt counts separately. Verified user DIDs and credit consumption stay unknown until reconciled from Terminal 3. An organization administrator can export the official usage report using `T3N_PILOT_ORG_DID`, `T3N_USAGE_FROM_MS`, `T3N_USAGE_TO_MS` (Unix milliseconds, max 31 days), `T3N_API_KEY` (server only), and `node scripts/t3-org-usage.mjs --export`. The SDK must authorize the admin; the raw report is saved under `T3N_USAGE_REPORT_DIR` (default `data/operator-reports`) with mode 0600, outside public receipt paths. The command returns only metadata/checksum, does not independently validate the report signature or reconcile unique real-user DIDs/credits, and explicitly excludes unverified adoption. Never publish raw reports.

The private-review contract and map are not modified by these changes. Browser use is limited to fictional data. The browser implements owner authentication, scoped delegation and durable synthetic execution evidence. Live validation, independent ACL verification and actual user adoption remain required before real private processing.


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

### Private review component (CI-packaged; delegated execution verification pending)

A separate Rust component, `contracts/private-review`, is intended for the next owner-authorized pilot. It is independent of the integrity component. The Studio workflow builds, validates and packages it from the exact OCI source revision. The optional synthetic owner onboarding below uses the registered component; live owner authentication and delegated execution must be verified before claiming the flow works end to end.

- The actual owner submits a structured payment record from their own authenticated Terminal 3 session, without sending the values through IntentSync or an LLM. One active case per owner is supported in this pilot.
- The host supplies the authenticated actor and subject DIDs; direct owner calls alone may store or delete. The key is the subject's encoded DID and the contract rejects subjectless calls, spoofed input fields, overwrites, and mismatched references.
- A delegated agent receives only the UUID reference, policy decision and recommended route, schema, owner-asserted policy marker and a false payment-executed flag. The review accepts a reference only: no caller-defined thresholds, identity overrides, raw-value read, list, logging, or HTTP egress.
- The amount, limit, currency and verification flags are **owner assertions**, not verified invoice, vendor or authoritative enterprise policy data. The decision is not payment authorization. Do not submit actual financial or personal data while this is an unverified operator-only pilot.

The contract accepts the node-minted DynamicContext without treating it as identity or input. The contract uses the Terminal 3 host ABI versions from the official [agent-vault starter](https://github.com/Terminal-3/agent-vault-starter/tree/f6eb2ea55092c69f0fc3008848a4f6691c398c73), with minimal interface declarations and original IntentSync rule logic. The upstream starter declares Apache-2.0 in its Cargo manifest. See the [contract runbook](contracts/private-review/README.md) for the exact map, grant and verification conditions. CI compiles and validates the independent component and publishes its manifest and WASM as an artifact and in the OCI image. No live registration or calls are performed by CI.

**Operator sequence after redeploying the current OCI image:**

In the IntentSync application container, first confirm `/api/release` reflects the intended main revision and contains `privateContract`. Existing public demo behavior remains separate.

```sh
node scripts/t3-private-review.mjs --verify
node scripts/t3-preflight.mjs --trust-only
node scripts/t3-preflight.mjs --connect
node scripts/t3-private-review.mjs --inspect
```

If inspection confirms that version 0.1.0 is absent, make one explicit registration and map-creation call:
```sh
node scripts/t3-private-review.mjs --register=0.1.0
node scripts/t3-private-review.mjs --inspect
node scripts/t3-private-review.mjs --inspect-map
```
Save the returned numeric contract ID in `T3N_PRIVATE_CONTRACT_ID` and the canonical contract name in `T3N_PILOT_CONTRACT` (the private contract, not the old integrity contract). The map creation uses the ID returned by registration only. If the map or registration fails or the digest is wrong, reconcile through the tenant console; do not repeat registration or automatically change existing permissions. Confirm private visibility and exact one-contract read/write ACLs. On the deployed SDK 5.44.0 sandbox, `maps.getStatus` returned only the string `active` after a successful private map creation. This confirms lifecycle state, not visibility or ACLs. `--inspect-map` reports `mapAclReadable:false` and `mapAclVerified:false` for that response. Never re-create or modify an existing map merely to obtain a readback.

The **actual owner** uses their own private machine, with the same built release (download the source-matched CI artifact and put it in `contracts/private-release`; write the exact artifact source commit to `.build-revision`, then install the pinned SDK). They set their own `T3N_PILOT_OWNER_KEY` and `T3N_PILOT_OWNER_DID`, the separate `T3N_PILOT_AGENT_DID`, the reconciled canonical `T3N_PILOT_CONTRACT` and a new random reference (generate with `node -e "console.log(require('node:crypto').randomUUID())"`, save as `T3N_PRIVATE_REFERENCE`). They must not share their key with the operator or web app. The pilot uses fixed fictional facts; share only the opaque reference and owner DID with the authorized operator.

```sh
node scripts/t3-private-review.mjs --store-synthetic
node scripts/t3-private-review.mjs --review-synthetic
node scripts/t3-private-review.mjs --grant-review
node scripts/t3-private-review.mjs --check-owner
```

The last command reads the owner's existing delegation without modifying it or running the review. It must report `memberGrantVerified:true`; absent, expired, broader or different grants are not treated as authorization. The organisation grant is a separate boundary and is not verified by that command. Run owner CLI commands on the owner's own trusted machine only. The optional browser pilot below uses a separate registered first-party user session, never the CLI wallet key.

After the organisation administrator confirms the matching narrow organisation-level authorization and the real agent has its own credits, the **operator** sets their tenant credential, separate agent API key and expected DID, owner DID, contract name, registration ID and reference in private configuration, and runs:
```sh
node scripts/t3-private-review.mjs --check
# Proceed only after operatorChecksPassed:true and owner/org authorization.
node scripts/t3-private-review.mjs --execute-delegated
```
The operator check authenticates the tenant through the verified sandbox session, compares the registered WASM digest, checks the private map ACL against the reconciled registration ID, and resolves the agent DID through the node. It never invokes the contract or grants permissions and does not prove that the owner or organisation delegated access. The normal check and invocation fail closed on a lifecycle-only response (`private_map_acl_readback_unavailable`).

**Synthetic smoke only when ACL readback is unavailable.** If the operator has personally confirmed successful creation of a private map with the exact registered ID in both reader and writer ACLs, the separate read-only `--check-synthetic` command confirms the current contract digest, active map, separate agent identity, and scoped configuration. It returns `syntheticConfirmation` (a hash binding the sandbox, contract, version, ID, digest, owner, agent and synthetic reference), `operatorChecksPassed:false`, and `mapAclVerified:false`. A hash is an acknowledgement challenge, not an ACL receipt. Only after confirming the owner's exact synthetic record, narrow member delegation and organisation authorization, explicitly acknowledge that scope in an invocation:

```sh
node scripts/t3-private-review.mjs --check-synthetic
# Substitute the exact syntheticConfirmation from the read-only check.
node scripts/t3-private-review.mjs --execute-delegated-synthetic=<confirmation>
```

No default or automatic fallback is enabled. A non-active map, wrong scope, mismatched digest, or known broad ACL is refused. The resulting smoke proof reports `mapAclVerified:false`, `mapProvisioningAcknowledged:true`, `syntheticOnly:true`, and `countsTowardAdoption:false`. This path must not be used for actual private user information; independent ACL verification and real-user onboarding remain outstanding. Never repeat a metered call to obtain a receipt. The node must still authorize the explicit invocation. The agent receives only the reference; the result includes a bounded invocation time window and `activityLogReconciled:false` until a separate operator reconciliation is performed.

**Reconcile node activity without repeating the call.** Use the operator's authenticated session and the same tenant contract, agent and owner DIDs. The default query covers the previous 15 minutes; for a specific invocation, set `T3N_PILOT_AUDIT_FROM_MS` and `T3N_PILOT_AUDIT_TO_MS` to the Unix millisecond endpoints around the returned invocation window (allow for node clock skew). Both endpoints must be set together; the maximum window is 24 hours.

```sh
node scripts/t3-private-review.mjs --audit
```

This uses the documented [Terminal 3 activity log](https://docs.terminal3.io/developers/adk/tips/get-activity-log), follows `next_seq` until exhaustion even across empty pages, and refuses malformed rows or incomplete pagination. It returns only scoped review outcomes, timestamps, sequence numbers, entry hashes and hashed actor/subject identifiers (up to 50 matching rows shown, all scanned rows counted). The log may have limited visibility under the authenticated session. A match corroborates the contract, function, actor, subject and time window, not the exact private reference or historical WASM version. No match is not proof of absence. No audit command executes a contract review or retries an uncertain call. Keep these reports private to the operators until you have reviewed them for disclosure.

Verify negative authorization cases from the runbook. The owner may remove the synthetic case by running `node scripts/t3-private-review.mjs --forget-synthetic` locally; the member grant expires after at most one hour. Reconcile revocation through the owner-controlled platform, never replace unrelated grants. All commands remain operator smoke tests, excluded from adoption, including matched activity rows. No automatic payments, operator provisioning, credit funding, or automatic organisation delegation is performed. Verified activity is not a credit-usage report or evidence of real-user adoption.

### Optional browser Data Owner onboarding (sandbox only)

The **Trust & agents → Data owner** panel supports explicit email-code sign-in through the pinned Terminal 3 SDK, with no wallet key or agent API key entered in the browser. This is an integration implementation, not a confirmed live login. It is disabled by default. The Terminal 3 operator must first register an approved first-party OAuth client and its exact HTTPS redirect URI, and the deployed node must support attested TLS for user-token sessions.

Configure the following in Studio, then republish. The client ID and redirect URI must come from the actual registration; do not invent them.

| Variable | Purpose |
| --- | --- |
| `PUBLIC_ORIGIN` | Exact HTTPS app origin. |
| `T3N_OWNER_AUTH_ENABLED` | Set to `1` only when the client is enrolled. |
| `T3N_OWNER_CLIENT_ID` | Registered first-party client identifier. |
| `T3N_OWNER_REDIRECT_URI` | Registered HTTPS URI on the app origin. |
| `T3N_PILOT_AGENT_DID`, `T3N_PILOT_AGENT_API_KEY` | Existing separate sandbox agent identity and secret. |
| `T3N_PILOT_CONTRACT`, `T3N_PRIVATE_CONTRACT_ID`, `T3N_API_KEY` | Existing reconciled registered private contract and tenant credential. |
| `T3N_OWNER_ALLOW_STATUS_ONLY_SYNTHETIC` | Optional `1` only after the operator personally verifies original private-map provisioning against the exact registered contract ID. Permits fictional owner storage and execution when lifecycle status is active but independent ACL readback is unavailable. |
| `T3N_PILOT_ORG_DID` | Existing sandbox organisation that authorizes the configured agent. |
| `T3N_OWNER_DELEGATED_ENABLED` | Set to `1` to allow the explicitly confirmed, synthetic-only delegated review after configuring organisation authorization. |

Use a dedicated synthetic-only owner identity, separate from the tenant and agent. The panel sends the email with explicit consent, verifies the code via the SDK, verifies `whoami` against the authenticated session DID, and only then offers a fixed fictional contract record. The SDK user session uses the verified sandbox trust anchor and an attested-TLS fetch for all token requests; failure is closed, with no insecure fallback. Client enrollment, proxy compatibility, and actual node support have not been confirmed by local tests.

Once the record is acknowledged, the owner can explicitly grant the configured agent the exact review function and contract version for at most one hour. The member grant is read back; it applies to the contract function, **not just the reference**. Organisation authority remains separate. With delegated execution enabled and the independent organisation grant confirmed, select **Run delegated review**. Otherwise copy the opaque reference for the operator's delegated smoke run. You can reconcile ambiguous storage using the owner review read, and reconcile ambiguous grants using a read-only member-grant query. The owner can delete a confirmed fictional record; deletion does not revoke delegation. Ambiguous deletion requires operator reconciliation. Execution always requires explicit confirmation; no automatic credit funding is triggered by this panel.


### Delegated review and durable evidence

The organisation administrator can inspect the existing direct organisation grant without changing remote state:

```sh
node scripts/t3-org-delegation.mjs --inspect
```

If the administrator confirms that the configured agent belongs to the intended sandbox organisation and that this review-only permission is appropriate, `node scripts/t3-org-delegation.mjs --grant-review` explicitly checks that the agent remains on the organisation roster, adds the grant and reads it back. Live testnet `tee:org-data/contracts` 4.3.0 rejects an empty organisation scope list (`InvalidGrant: scopes must not be empty`), so the direct organisation edge uses exactly one reserved synthetic-only path, `intentsync/synthetic-review`, with `access: ["read"]`. IntentSync never writes data at that organisation path, the owner's separate member grant still has no profile scopes, and the registered private-review contract rejects a user-profile input channel. This does not grant general profile access, and the node must still accept the actual delegated invocation. No wildcard, existing broad scope, or extra access verb is accepted. It refuses to replace existing different grants; no organisation policy, unrelated permissions or credits are created or changed. An organisation grant readback confirms the recorded direct grant, not the node's effective authorization of a particular user; the node enforces the latter at invocation. If the grant or administrator is unavailable, resolve it in Terminal 3 before continuing.

The browser re-reads the owner's exact, unexpired member grant, checks the registered WASM digest and agent identity, verifies map ACLs (or requires the operator's explicit synthetic-only provisioning acknowledgement), then reads the direct organisation grant. Before calling Terminal 3 it atomically claims a reference-bound execution key in the configured workspace database. A pending claim, lost response or crash is never automatically repeated, even after restart. Completed correlated responses are persisted before the optional activity-log check. The log match is actor/subject/contract/function/time-window evidence, not an attestation of a specific reference or contract version. Pending or unconfirmed calls require operator reconciliation; a missing log is not evidence that a call did not occur.

Trust & agents lists the latest 50 scoped execution attempts, results and audit matches, with a JSON evidence view. The ledger stores synthetic references and proof metadata, not emails, credentials or private invoice facts. A workspace access key authorizes access to this workspace's evidence, not the owner's private vault. None of these synthetic runs count toward verified credits or unique real-user DIDs. The feature remains off by default until configured and tested against the live sandbox.

The email challenge expires after ten minutes, with at most three code attempts; a verified owner session lasts at most thirty minutes and cannot outlive the visitor session. Session data is kept in process memory, isolated by visitor and workspace, cleared on workspace switch or sign-out, and lost on redeploy. Neither OTPs, email addresses, nor token/key material are saved to the workspace database or returned as API diagnostics. Save the fictional reference before leaving if reconciliation is required. Signing out forgets local session material, not the remote OAuth connection or grant. A single active fictional case per owner is supported; reconcile an existing record before starting another.

All paths report `countsTowardAdoption:false` and `realDataAllowed:false`. A verified owner session or member grant is not evidence of organisation authorization, independent ACL verification, successful delegated execution, or real user traction. If first-party client enrollment or attested TLS is unavailable, continue with the existing owner-controlled CLI on the owner's device. No real customer information should be submitted through either path.

## Workspace experience

IntentSync uses an original compact interface for reviewing synthetic payment intent, with a five-destination mobile navigation bar and a two-column work surface on larger screens. It is an independent application integrating Terminal 3, not a Terminal 3 product or reproduction of its interface.

- **Preview sample** compiles a deterministic fictional request against the current workspace policy (no AI service call and no receipt yet). The user must confirm the exact plan separately.
- Review, case inbox, evidence, trust and workspace settings have shareable view fragments; no identity, access key or record identifier is placed in the URL.
- The one-time workspace recovery key is protected against accidental in-app navigation until acknowledged.
- Trust indicators distinguish service identity, data owner, member authorization and actual delegated execution. No mock adoption is counted.
- The responsive UI is tested at 1440, 390 and 320 CSS pixels, with real local HTTP request compilation, confirmation, evidence retrieval and workspace recovery. The Studio OCI image is built only after the browser-check job passes.

For a local browser check (isolated synthetic database, no credentials or live provider calls):

```sh
npm ci --ignore-scripts
python -m pip install playwright==1.51.0
python -m playwright install chromium
python scripts/ui-smoke.py
```

Set `UI_SCREENSHOT_DIR` to a local directory to capture review, case and trust screens using fictional fixtures.

## API lifecycle

- POST /api/reason: compile explicit payment-review facts via AI.
- POST /api/clarify: answer only outstanding fields.
- POST /api/payment-review: structured preview without AI.
- GET /api/review/cases: list session-isolated operational cases from verified receipt records.
- GET /api/review/current: recover the current session's compiled review.
- POST /api/review/finalize: exact current review ID, digest, confirmation and runtime. No arbitrary instructions. Creates a case in the internal inbox atomically with the receipt. Returns an idempotent result within the current session.
- GET /api/evidence/:id: current session's receipt, with checksum verification.

The demo limits metered operations and stores session state in process memory, so restart clears in-memory authorization and local review replay state. Receipts are scoped to the authenticated workspace or guest visitor session and stored in the selected persistent backend. Delegated execution claims and results are durable; local authentication still expires on restart. Guest authorization is not recoverable after restart. Checksums detect accidental corruption, not malicious rewriting. Production adoption requires verified enterprise policy/facts, organizational identity and delegation, durable multi-instance storage, retention controls, and integration with authoritative business systems.

See [Sandbox owner credits](docs/owner-credits.md) for balance checks and optional wallet enrollment.

See [Direct review access](docs/review-access.md) for owner identity checks, expiry and scoped revocation.

See [Review monitor](docs/review-monitor.md) for supervised sandbox checks and optional AI prioritization.

See [Production readiness and recovery](docs/production-readiness.md) for the deployment checks, storage probes and rollback procedure.

### Public review and Trust Center

Open `/#review` and select **Try a free review**. A fictional invoice goes through the deterministic policy compiler. No account, LLM prompt, remote execution or receipt write is required for the preview. Explicit confirmation creates a receipt. The receipt does not prove a user DID.

Opening `/#trust` triggers a read-only service check. Concurrent visitors share the same in-flight request and service-only result (180 seconds on connection, 30 seconds otherwise). Only a cache miss spends a check quota. The probe does not lock the session, sign in an owner or invoke a contract. The timestamp identifies the snapshot. Recheck after expiration. An active map alone never proves its ACL.

Workspace pilot statistics cover the latest 50 attempts. Only completed synthetic delegated reviews with matched activity and correlated owner and agent proofs enter the counts. Repeat owners have at least two matches in that window. These counts are workspace scoped, never grant traction. User adoption and spend remain unavailable until independently reconciled. Organisation usage exports require admin access.

For the custom domain set `PUBLIC_ORIGIN=https://intentsync.lojasnova.com.br` and register the exact matching HTTPS redirect before enabling owner login. During migration from this specific Studio URL the alias accepts browser POSTs with matching Host, Origin and same-origin Fetch Metadata only. Preserve Host through the reverse proxy. A change of hostname does not transfer session cookies. Keep the workspace recovery key private.
