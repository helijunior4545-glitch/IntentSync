# Validation gates

Official reference: https://github.com/Terminal-3/z-tenant-flight
Official sandbox: https://terminal3.io/products/agent-developer-kit
Known historical SDK regression: https://github.com/Terminal-3/z-tenant-flight/issues/7

Install Node 22+, Rust, wasm32-wasip2 target and wasm-tools. Run `bash scripts/validate.sh`. This validates local tests and component structure, not Terminal 3 compatibility. Compare the generated WIT with the official host ABI before registration. Pin the SDK version only after verifying the sandbox probe and registration. No contract registration is attempted by this script. No tests or builds have been executed as of this commit.
