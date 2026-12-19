# Sandbox activation in Studio

Configure server-side secrets in the IntentSync project, not in the browser or Git repository:

- T3N_API_KEY: sandbox signing credential accepted by the official SDK.
- INTENTSYNC_TOKENS: JSON object mapping authorized workspace identities to unique random tokens (32–256 characters).

Redeploy, open the workspace over HTTPS, enter the workspace token and select Check Terminal 3. Never enter the Terminal 3 signing credential in the workspace.

The expected successful response is authenticated:true, environment:sandbox, status:connected, available:<provider balance>, contractExecuted:false. This is a provider connectivity check only, not proof of attestation or contract execution. The balance belongs to the configured server identity, not the workspace user.

If unavailable, verify credentials, SDK trust configuration and outbound network policy. Do not disable attestation or TLS verification.
