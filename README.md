# IntentSync

Human Intent. Machine Precision.

Local development workspace for deterministic SHA-256 execution, optional OpenAI intent interpretation, and per-identity receipts. Terminal 3 is not integrated. Do not enter sensitive data or expose publicly.

Node 22+: run `node --test`. Configure `INTENTSYNC_TOKENS` as a JSON object mapping unique workspace IDs to independently generated random tokens (at least 32 characters). Generate each token with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Export the configuration privately in your shell; never commit it. Set OPENAI_API_KEY and OPENAI_MODEL for optional AI mode. Run `node src/server.mjs` and open http://localhost:3000. Enter the workspace token in the form. Receipts are isolated by identity; old unscoped receipts are not exposed. Checksums are not signatures. No live integration or test results have been verified yet.
