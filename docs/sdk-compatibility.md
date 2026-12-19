# Terminal 3 SDK compatibility gate

Candidate: 5.15.2, selected for a fixed-version compatibility experiment, not certified for production. The separate ARM64 workflow installs it without lifecycle scripts and checks exports and WASM loading without credentials. The existing Studio deployment workflow is unchanged.

A successful check is not proof of authentication, attestation or contract execution. Before adding the SDK to the production image, review the resolved dependency lockfile, trust anchor requirements and sandbox authentication against official documentation. Do not disable attestation to make a probe pass.

References: https://terminal3.io/products/agent-developer-kit and https://github.com/Terminal-3/z-tenant-flight/issues/7.
