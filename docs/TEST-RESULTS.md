# Verification record

Run on 15 December 2026 (WIB).

| Check | Result |
| --- | --- |
| Optimized Solidity build | Compiled Shadow Duel with Solidity 0.8.27, Cancun target, 200 optimizer runs. |
| FHEVM Hardhat tests | **16 passed** with Zama's local FHEVM mock. Covered all nine matchups, score and Trap rules, valid and invalid input cases, access permissions, proof binding, role checks, and timeouts. |
| Frontend rules tests | **4 passed**. Covered matchups, scoring, rival Trap limits, and invite ID parsing. |
| Frontend bundles | Built website and lazy-loaded viem and Zama SDK modules successfully with esbuild. |
| Live website | Played five Practice rounds in the browser. The result was 5–0 with a double-point third round. Checked deployment route shows the wallet requirement in a browser without an injected wallet. |
| Read-only Sepolia RPC | Chain ID `11155111`. The deployment-estimate sample returned `12,513,550` gas at `974,896` wei per gas, about `0.00001220` Sepolia ETH. No transaction ran for the estimate. |
| Real Sepolia input-proof smoke test | The official WASM SDK encrypted a synthetic move and the Zama testnet relayer returned a 32-byte handle and a 230-byte verified input proof in roughly 54 seconds. This check did not send a transaction. |
| Signed Sepolia deployment and exact source match | Pending wallet transaction and source verification. |
| Live encrypted match | Pending creation, two-wallet play, and proof verification on the deployed contract. |

The public demo currently runs Practice. A full testnet match should verify both wallet lock transactions and all five round proofs using the Zama network. Track actual Sepolia gas from the receipts.
