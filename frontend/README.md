# Shadow Duel — Frontend

Encrypted strategy game on **Zama FHEVM (Ethereum Sepolia)**. Two players
pick Attack / Defense / Trap; each move is FHE-encrypted in the browser,
the contract compares the ciphertexts, and only the round outcome is
publicly decrypted. First to 3 round wins takes the match.

- Attack beats Trap · Trap beats Defense · Defense beats Attack · same = draw
- **On-chain mode**: wallet connect (MetaMask), create/join a duel by ID or
  invite link (`?duel=ID`), encrypted move submission via the official
  `@zama-fhe/relayer-sdk`, FHE resolution, public decryption + on-chain
  proof verification.
- **Practice mode**: identical rules against a local bot — no wallet
  needed. Active automatically while the contract address in
  `src/config.ts` is still the placeholder.

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static output in dist/ (GitHub Pages ready)
```

See [NOTES.md](./NOTES.md) for deployment (GitHub Pages) and the one-line
contract-address swap after deploying `ShadowDuel` to Sepolia.
