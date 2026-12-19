# Terminal 3 sandbox probe

Reference: https://terminal3.io/products/agent-developer-kit

Install the official SDK with `npm install --no-save --package-lock=false @terminal3/t3n-sdk`. Provision a sandbox key from the official portal and export T3N_API_KEY privately. Run `node scripts/t3-probe.mjs`. The script opens a session, authenticates and queries usage using the vendor's documented API. No contract execution or attestation is claimed. Never share the key; it is used for signing. The SDK version must be pinned after compatibility testing. No live probe has been performed.
