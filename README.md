# Shadow Duel

Shadow Duel is a five-round, two-player strategy game. Each player locks an encrypted Strike, Guard, or Trap. Zama FHEVM resolves the matchup while both moves are encrypted, and the contract verifies the Zama KMS proof before assigning points. Each player has one Trap per duel. Round three is worth double.

This project is not audited, endorsed or operated by Zama. Use at your own risk.

## Play

Open the [public demo](https://shadow-duel-zama.anzceelalldex.chatgpt.site/). It opens the deployed Sepolia game. Switch to **Practice** for a wallet-free match.

- **Practice** runs a deterministic sparring rival in your browser. It uses the same matchup and scoring rules and shows both choices after every round.
- **Sepolia** uses two wallets and the deployed game. Create an open duel or enter an opponent's public address to reserve their seat. Share the invite. Both players choose and approve **Encrypt & lock**. The first proof may take about a minute while the SDK loads the Zama public parameters. Once both lock, anyone can request and post the verified result with **Reveal round**. Repeat through round five.
- Strike beats Guard. Guard beats Trap. Trap beats Strike. Identical valid moves draw. A repeated Trap or invalid move forfeits the round against a valid move. The higher score after five rounds wins.
- Each round allows 15 minutes to lock a choice. If one player locks and the other misses the deadline, use **Settle timeout** to award the duel to the player who locked. If neither locks, anyone can close the abandoned duel.

## Sepolia deployment

- Contract `0x5e92305E0aa523971Dedbc1d1e9977016C6cD6eC`
- [Deployment transaction](https://sepolia.etherscan.io/tx/0xb9384277bea33714024fe7ec716bd9ecc4e36367496602ba6827ed8c61aac589) confirmed at block `12340845` on 15 December 2026 at 12:39:12 WIB.
- [Source verification](https://repo.sourcify.dev/11155111/0x5e92305E0aa523971Dedbc1d1e9977016C6cD6eC) returned an exact match for both creation and runtime bytecode.
- [Completed Sepolia duel #1](https://shadow-duel-zama.anzceelalldex.chatgpt.site/?contract=0x5e92305E0aa523971Dedbc1d1e9977016C6cD6eC&duel=1) ran all five rounds and ended 1–3 (host–guest). [Transaction evidence](docs/TEST-RESULTS.md#live-sepolia-evidence).

## Development

Use a cloud environment with Node.js 22.23.4+ and npm 10+. The contract setup is based on Zama's [FHEVM Hardhat 3 template](https://github.com/zama-ai/fhevm-hardhat-template/tree/81cf5b61136a2106a45383da0f5f15bf26889a9e). The frontend uses Zama's `@fhevm/sdk`, viem and esbuild.

```sh
npm ci --ignore-scripts
npm test
npm run test:ui
npm run compile
npm run build:web
```

Serve `dist/` over HTTP for local Practice or HTTPS for wallet use. Keep all generated JS chunks together. The build loads the verified Sepolia address from `web/deployment.json`. For another deployment that matches the build, set `SHADOW_DUEL_SEPOLIA_ADDRESS` when running `npm run build:web`, or use `?contract=0x…` on the app URL.

## Deploy and verify on Sepolia

1. Open the hosted frontend with `?deploy=1` in a browser with an injected Ethereum wallet. On mobile use the wallet's built-in browser.
2. Connect your wallet and switch to **Sepolia**. Select **Deploy on Sepolia** and approve the contract creation. Transaction value is **0 Sepolia ETH** plus testnet gas. Shadow Duel has no deposit, entry fee or mainnet deployment.
3. After confirmation, open the generated game link. Keep the public transaction hash and contract address for source verification.
4. Check the published source matches the optimized build with the verification command below. It uses Sourcify and the exact Standard JSON input from Hardhat. It requires public addresses and a public transaction hash.

```sh
npm run compile
npm run verify:sepolia -- <contract-address> <creation-transaction-hash>
```

See [architecture](docs/ARCHITECTURE.md), [test results](docs/TEST-RESULTS.md), [release checklist and form](docs/SUBMISSION.md), [pitch script](docs/PITCH.md), and [X thread draft](docs/X-THREAD.md).
