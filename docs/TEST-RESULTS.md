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
| Signed Sepolia deployment and exact source match | [Receipt confirmed](https://sepolia.etherscan.io/tx/0xb9384277bea33714024fe7ec716bd9ecc4e36367496602ba6827ed8c61aac589) at block `12340845`. Deployment and runtime bytecode match the build. [Sourcify](https://repo.sourcify.dev/11155111/0x5e92305E0aa523971Dedbc1d1e9977016C6cD6eC) returned `exact_match` for both. Live calls returned Zama protocol ID `10001` and duel count `0` at the initial check. Gas used `12,597,460` units, fee `0.0000119359673754` Sepolia ETH. |
| Live encrypted match | **Duel #1 finished after five rounds.** Two wallets, ten encrypted locks, five accepted result proofs, and a final 1–3 score (host–guest). [Final reveal and duel closure](https://sepolia.etherscan.io/tx/0xa32be5c771b7e40ea99e3161e35e78fefcbe53165c766fd9be2ecebb75a4117b). |

The public demo defaults to the verified Sepolia deployment. Practice remains available through the mode selector.

## Live Sepolia evidence

[Replay the completed duel](https://shadow-duel-zama.anzceelalldex.chatgpt.site/?contract=0x5e92305E0aa523971Dedbc1d1e9977016C6cD6eC&duel=1). [Create duel](https://sepolia.etherscan.io/tx/0xe95a2af72e8166c8036b468ccfddbfeb82358cf8338eb2820b04e0a9db496d0c) and [Join duel](https://sepolia.etherscan.io/tx/0xe1c2a3fe33d3d1603b61fb9c22e28036002500d5e31d02663022c9d665f72862) confirmed distinct host and guest wallets.

| Round | Encrypted locks in transaction order | Result proof | Score (host–guest) |
| --- | --- | --- | --- |
| 1 | [Lock 1](https://sepolia.etherscan.io/tx/0xb9790e6d99a617cd3e21c129f9880e11924c0882a78333fb2ddcae18833b276b) and [Lock 2](https://sepolia.etherscan.io/tx/0x3b3c0e9074fd69b927014136c78dcfe7d8badfea4a35cb62e718d28366089233) | [Draw](https://sepolia.etherscan.io/tx/0x9875d24175a7f7d9a2118f2a845e95e7befc2432571e9dd68a43847bc5d3fb1b) | 0–0 |
| 2 | [Lock 1](https://sepolia.etherscan.io/tx/0x41632cb5c9da2aee5df89698c66f8271c795008c43fb0fe388d32a84b1542b6b) and [Lock 2](https://sepolia.etherscan.io/tx/0x71978af65f33132e1481adc66e28455839f6a5897e3eb12bf940f93575a2949d) | [Draw](https://sepolia.etherscan.io/tx/0xd92764c0b8df4df7c677b049016b7116b75c3028e2a9a9291d94b6d44163548c) | 0–0 |
| 3 | [Lock 1](https://sepolia.etherscan.io/tx/0x3240bf41fd66f196fac819bdb6abc5925739cddfefacca614e51f8ba58484ef0) and [Lock 2](https://sepolia.etherscan.io/tx/0x18ee9eab6ae3aef6b942cfeefdd1b603abaa2c1cc557cf3b5e01a274ee5dca29) | [Guest win](https://sepolia.etherscan.io/tx/0x233a15e9eba16c8da894eaca95a38dd5a40145080e6250de1a38a43a98f1094d) | 0–2 |
| 4 | [Lock 1](https://sepolia.etherscan.io/tx/0xfec198baad123d8978cf80315a3ca36500ca6ffe62510fb96c69239b406be4de) and [Lock 2](https://sepolia.etherscan.io/tx/0x02fd80d19a512a9e881cb6f7585017da2e5ae75a490b3ad11df1052eecc557be) | [Host win](https://sepolia.etherscan.io/tx/0x560548670217d91d05aedceb4bcb13c0249d8c9e965c40d652c8fc951565d479) | 1–2 |
| 5 | [Lock 1](https://sepolia.etherscan.io/tx/0xbf4c9c4a426edfa152ff231e40370b4c89dd73202d61ef9cd485154145488d7c) and [Lock 2](https://sepolia.etherscan.io/tx/0x84092ed86f9656e25fc94866a465e1c0fd11a89e014fecbcd5587cb0dbff74d0) | [Guest win](https://sepolia.etherscan.io/tx/0xa32be5c771b7e40ea99e3161e35e78fefcbe53165c766fd9be2ecebb75a4117b) | 1–3 |

[Final reveal and duel closure](https://sepolia.etherscan.io/tx/0xa32be5c771b7e40ea99e3161e35e78fefcbe53165c766fd9be2ecebb75a4117b) finished the match. The guest won **1–3 (host–guest)**. All 17 gameplay transactions succeeded. Gas was **0.000013180905838917 Sepolia ETH** for play and **0.000025116873214317 Sepolia ETH** including deployment.
