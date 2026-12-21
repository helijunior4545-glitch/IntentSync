# Direct review access

Open Trust and sign in with the sandbox owner. Check the owner, configured agent,
contract tenant and contract version before proceeding. The tenant is derived
from the contract name. It is not necessarily the agent's organisation.
Configured agent identity is checked remotely during pilot preflight.

Use **Check direct grant** after sign-in, including after a previous session
expired. The result is a snapshot of the direct member policy. An active grant
covers review for all references on that version. Execution independently checks
the member and organisation policies. Signing out and deleting a record leave
the grant intact.

**Revoke review access** requires confirmation. The SDK removes a grantee and
contract pair. IntentSync reads the policy first and accepts only a single
review grant for the exact pilot version, empty scopes and hosts, and a window
of at most one hour. An expired grant may be removed before granting again.
Conflicting, wildcard or broader grants require manual policy review.
Avoid concurrent policy edits: the SDK does not provide an atomic conditional
delete. Removal is followed by another read. If confirmation fails, check
the direct grant again before deciding what to do. Revocation leaves the
record, other contracts, organisation roles and historical evidence intact.

For the local wallet, load the same owner environment as in owner-credits.md.
Run the first command to inspect. Run the second only to explicitly revoke.

```bash
node scripts/t3-private-review.mjs --access
node scripts/t3-private-review.mjs --revoke-review
```

Neither operation invokes the private contract. A conflict stops the command.
The CLI needs the owner key, owner DID, agent DID and contract in the environment.
Never configure the owner wallet key on the public server.
