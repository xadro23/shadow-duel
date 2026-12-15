# Shadow Duel — Frontend Notes

Stack: **Vite 8 + React 19 + TypeScript**, `ethers` v6, official
`@zama-fhe/relayer-sdk` v0.4.5 (`/web` entry). Pure static build output —
hostable free on GitHub Pages. No backend, no API keys, no private keys.

## Commands

```bash
cd frontend
npm install        # once
npm run dev        # local dev server (http://localhost:5173)
npm run build      # type-check + production build -> dist/
npm run preview    # serve the production build locally
```

## After the contract is deployed (ONE line to change)

1. Open `src/config.ts`.
2. Replace the placeholder:
   ```ts
   export const CONTRACT_ADDRESS = '0x0000000000000000000000000000000000000000';
   ```
   with the deployed `ShadowDuel` address on Sepolia.
3. `npm run build` and redeploy the static site.

That is all. While the placeholder is in place the UI shows a clear
"contract not deployed yet" banner, disables on-chain mode, and defaults
to the fully playable practice mode (local bot, identical rules). As soon
as a real address is set, the app defaults to on-chain mode automatically.

The ABI in `src/abi.ts` is copied verbatim from
`contract/abi/ShadowDuel.json`. If the contract changes, regenerate it
from that file — do not hand-edit signatures (locked by `INTERFACE.md`).

## Deploy to GitHub Pages (free)

The build uses a relative base (`base: './'` in `vite.config.ts`), so it
works on project sites (`https://<user>.github.io/<repo>/`) with no extra
configuration. Invite links (`?duel=ID`) work as plain query strings.

Option A — GitHub Actions (recommended, workflow included at
`.github/workflows/deploy.yml` — move it to the **repository root**
`.github/workflows/` if the frontend lives in a subfolder of a monorepo,
and adjust `working-directory` / artifact `path` accordingly):

1. Push the repo to GitHub.
2. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push to `main` — the workflow builds and publishes automatically.

Option B — manual: run `npm run build`, then publish the contents of
`dist/` to a `gh-pages` branch (or any static host: Netlify, Vercel,
Cloudflare Pages — build command `npm run build`, output dir `dist`).

Note: the relayer SDK ships ~5.4 MB of WASM (TFHE + KMS). It is
lazy-loaded only when a player encrypts a move or decrypts an outcome,
so first paint and practice mode stay light. GitHub Pages serves `.wasm`
with the correct MIME type.

## How the on-chain flow maps to the contract

| UI step | Contract / SDK call |
|---|---|
| Connect wallet | injected provider (`eth_requestAccounts`); prompts switch to Sepolia (chainId 11155111), adds the chain if missing |
| Create duel | `createDuel()` → duelId parsed from `DuelCreated` event; invite link `?duel=ID` |
| Join duel | `joinDuel(duelId)` |
| Pick Attack/Defense/Trap | `createEncryptedInput(CONTRACT_ADDRESS, user).add8(move).encrypt()` via `@zama-fhe/relayer-sdk/web` (`initSDK()` + `createInstance({ ...SepoliaConfig, network: window.ethereum })`) |
| Submit | `submitMove(duelId, handles[0], inputProof)` |
| Waiting | polls `getDuel` + `hasSubmitted` every 4 s |
| Resolve (both moves in) | `resolveRound(duelId)` — FHE-computes outcome, marks it publicly decryptable |
| Reveal | `getOutcomeHandle(duelId)` → relayer `publicDecrypt([handle])` → `finalizeRound(duelId, outcome, decryptionProof)` |
| Match end | `getDuel` state 3 + winner; "Play again" resets to the lobby |

Move encoding: 0=Attack, 1=Defense, 2=Trap. Outcome: 0=draw,
1=player1, 2=player2. First to 3 round wins.

## Known notes

- npm marks `@zama-fhe/relayer-sdk@0.4.5` as deprecated in favour of
  `@zama-fhe/sdk`, but the locked interface (`INTERFACE.md`) specifies the
  relayer SDK and its API (`createEncryptedInput` / `publicDecrypt` /
  `SepoliaConfig`) is verified against the installed package's type
  definitions. It works; migrating is a post-deadline task.
- On-chain play needs a wallet with Sepolia ETH for gas (testnet, free
  from a faucet). Practice mode needs nothing.
- Nothing in this frontend ever asks for a private key or seed phrase;
  signing happens in the player's own wallet.
