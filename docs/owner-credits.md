# Sandbox owner credits

Under Trust, sign in and choose **Check credits**. The number is a snapshot in
SDK base units for the signed-in owner. It excludes the agent and tenant.
The application discards usage entries. Sign-out clears the snapshot.
After funding, refresh the balance to make the store action available again.

For the separate local wallet flow, use Bash on the owner's computer.
Only source trusted configuration files outside version control.

```bash
(
  set +x
  set -e
  source ./owner-pilot.env
  source "$HOME/.config/intentsync/owner-new.env"
  node scripts/t3-owner.mjs --balance
)
```

To request testnet admission, replace `--balance` with `--enroll`. This is
optional and writes to the sandbox. When the balance is zero it requests
one email code, binds the email to this wallet upon verification and
submits the developer profile. Use only the latest code in this terminal.
A merge suggestion stops the flow. No accounts are merged automatically.
Admission and welcome credits depend on cluster settings. A positive
balance skips enrollment. If already admitted with zero credits, ask the
sandbox operator to fund the owner DID. Never send wallet keys or OTPs.

Each owner store, review or deletion checks the current balance before
dispatch. A blocked result requires resolving the cause manually. A positive
balance does not guarantee sufficient funds. Unknown dispatch errors still
require remote reconciliation before another write. A verification error
with RPC code -32602 means invalid parameters, with no further inference
about expiry. There are no automatic retries, purchases or agent grants.
