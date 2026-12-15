<!-- DRAFT README untuk repo GitHub Shadow Duel. Ganti semua [PLACEHOLDER] sebelum publish.
     Catatan internal (hapus sebelum publish): script deploy di contract/package.json saat ini masih
     menunjuk ignition/modules/FHECounter.ts (bawaan template) — sesuaikan ke modul ShadowDuel
     dan verifikasi perintah deploy final sebelum README ini dipublish. -->

# Shadow Duel — Encrypted Strategy Game

**A two-player strategy game where your move stays secret, even on a public blockchain.**

Shadow Duel is built on [Zama's FHEVM](https://docs.zama.org/protocol) for the
Zama Developer Program Mainnet Season 5 — Confidential Gaming.
Each round, both players secretly choose **Attack**, **Defense**, or **Trap**.
Moves are encrypted in the browser and stored on-chain as ciphertext; the smart
contract computes the round winner directly on the encrypted values.
Only the round result ever becomes public — the moves themselves are never revealed.

🎮 **Live demo:** https://xadro23.github.io/shadow-duel/
📜 **Contract (Ethereum Sepolia):** `0xadb3a8dbeb0feea7a99b56572d36d8092515b55d`

## How to play

1. Player 1 creates a duel and shares the duel ID.
2. Player 2 joins the duel.
3. Each round, both players secretly pick one move:
   - ⚔️ **Attack** beats 🪤 **Trap**
   - 🪤 **Trap** beats 🛡️ **Defense**
   - 🛡️ **Defense** beats ⚔️ **Attack**
   - Same move = draw, replay the round.
4. When both encrypted moves are in, anyone can trigger round resolution.
   The contract computes the outcome under encryption; only the outcome
   (draw / player 1 / player 2) is decrypted, with a cryptographic proof.
5. First player to win **3 rounds** wins the match.

You can see *that* your opponent submitted a move. You can never see *what*.

## Why FHE? What is secret, what is public

A strategy game breaks on a transparent blockchain: if moves are submitted in
plaintext, the second player (or anyone watching the mempool) sees the first
move and simply plays the counter. The classic workaround, commit–reveal, adds
extra rounds and stalls if a player refuses to reveal.

Shadow Duel removes the reveal entirely using Fully Homomorphic Encryption (FHE):

| Secret (encrypted forever) | Public (on-chain, verifiable) |
|---|---|
| Each player's move, every round | Duel existence, player addresses |
| — | That a move was submitted, and when |
| — | Round outcome (draw / P1 / P2), with decryption proof |
| — | Scores, round number, match winner |

- Moves are `euint8` ciphertexts. The contract validates and compares them
  with FHE operations — there is no plaintext move on-chain at any point,
  before or after the round.
- Access control (ACL) grants decryption rights on a move only to the contract
  itself and the player who submitted it. The opponent gets no access.
- Only the computed outcome handle is made publicly decryptable. Finalizing a
  round requires presenting the outcome together with its decryption proof,
  which the contract verifies (`FHE.checkSignatures`) before updating scores —
  so nobody can fake a result.
- There is no randomness and no trusted server: the outcome is a deterministic
  function of the two encrypted moves, computed on-chain and verifiable by anyone.

If the moves were public, the game would not exist. Confidentiality is not a
feature added on top — it is the game mechanic.

## Architecture

```
Browser (React + Vite + ethers v6)
  │  encrypt move with Zama relayer SDK (@zama-fhe/relayer-sdk)
  ▼
ShadowDuel.sol  (@fhevm/solidity, Ethereum Sepolia, chain ID 11155111)
  createDuel()            → player 1 opens a duel
  joinDuel(duelId)        → player 2 joins
  submitMove(duelId, encryptedMove, proof)
                          → FHE.fromExternal, move validated (≤ 2) under encryption,
                            ACL: contract + submitting player only
  resolveRound(duelId)    → outcome computed with FHE ops on ciphertext,
                            outcome made publicly decryptable
  finalizeRound(duelId, outcome, decryptionProof)
                          → proof verified on-chain, scores updated,
                            next round or match winner at 3 round wins
  getDuel / getOutcomeHandle / hasSubmitted / duelCount   (views)
```

Repository layout:

```
contract/    Hardhat + @fhevm/solidity — ShadowDuel.sol, tests, deploy scripts
frontend/    React + Vite + ethers v6 + @zama-fhe/relayer-sdk
```

## Run it locally

Prerequisites: Node.js ≥ 22, npm ≥ 10, a browser wallet (e.g. MetaMask),
and Sepolia test ETH for deployment / playing on testnet.

### Contract

```bash
cd contract
npm install
npm run compile     # hardhat build
npm test            # hardhat test
```

Deploy to Sepolia (set your deployer key / RPC in the Hardhat config or `.env`
as described in `contract/` — never commit a private key):

```bash
npx hardhat ignition deploy --network sepolia ignition/modules/ShadowDuel.ts
```


Deployed contract (Sepolia): `0xadb3a8dbeb0feea7a99b56572d36d8092515b55d`
Explorer: https://sepolia.etherscan.io/address/0xadb3a8dbeb0feea7a99b56572d36d8092515b55d

### Frontend

```bash
cd frontend
npm install
npm run dev         # local dev server
npm run build       # production build
```

Set the deployed contract address and chain (Sepolia, 11155111) in
`frontend/src/config.ts`, then open the app, connect your wallet, create a
duel, and share the duel ID with your opponent. To try a full match solo,
open a second browser profile with a second wallet as player 2.

## Built with

- [Zama Protocol / FHEVM](https://docs.zama.org/protocol) — `@fhevm/solidity`, `@zama-fhe/relayer-sdk`
- Hardhat, Solidity, React, Vite, ethers v6
- Ethereum Sepolia testnet

## License

BSD-3-Clause-Clear — see [LICENSE](LICENSE).
