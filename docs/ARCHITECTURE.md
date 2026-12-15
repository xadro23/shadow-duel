# Shadow Duel architecture

The app targets Ethereum Sepolia (chain ID 11155111). The Solidity contract also accepts Hardhat's local chain ID for mock testing. No token, wager, randomized game rule or trusted game operator is involved. ERC-7984 has no role in a duel since there are no balances or prizes inside the app.

```mermaid
flowchart TD
    A[Each wallet encrypts a move] --> B[Contract accepts two input proofs]
    B --> C[Zama FHE evaluates the matchup]
    C --> D[Only the result can be decrypted]
    D --> E[Client gets clear result and KMS proof]
    E --> F[Contract verifies proof and assigns points]
    F --> G{Five rounds complete?}
    G -->|Yes| H[Publish final result]
    G -->|No| A
```

## Data and access

| Data | Visibility and handling |
| --- | --- |
| Move | `euint8`, encrypted in the player's browser with the Zama SDK. Input proof binds the ciphertext to the wallet and contract. The raw move does not receive a public decryption grant. |
| Trap spent | `ebool` per player and duel. Only the contract is allowed to operate on it. The app can remember a confirmed Trap locally during the current page session. |
| Outcome | `euint8`. Only the derived outcome receives a public decryption grant after both locks. The contract verifies the KMS proof for that exact round's result handle. |
| Match metadata | Duel ID, participants, invited address if used, lock timing, phase, points and winner are public. |

The second lock computes an encrypted range check, a check against the encrypted Trap inventory, and the cyclic comparison. `FHE.select` chooses an encrypted outcome. An out-of-range input or repeated Trap loses against a valid move. Two invalid moves draw. A crucial fairness property is that the second player learns only that the first player locked, leaving their response unconditioned on the first player's clear move.

A player who knows their own move can often infer their opponent's move from the round result. A spectator sees the result and transaction metadata. Timing, out-of-game communication, and compromised wallets or browsers remain outside the confidentiality boundary.

## Match state

| Phase | Transitions |
| --- | --- |
| Lobby | Host can cancel. Another wallet joins. If the host reserves a seat, only that wallet can join. |
| Choosing | Each player can lock once for the current round. If the deadline passes before both lock, either wallet or a spectator can settle. |
| Reveal | The result handle is publicly decryptable. Any wallet can submit the Zama KMS proof. Last-round proofs cannot be applied to the next round. |
| Finished or cancelled | Match is terminal. Published results remain queryable. |

If the Zama relayer is still processing, the reveal can be retried. In Reveal, a prolonged Zama relayer or KMS outage can delay play. In a five-round match, the host creates, the guest joins, each locks five moves, and a wallet reveals five results. That is 17 Sepolia transactions. Timeouts end play earlier.

## Tests and verification boundaries

The Hardhat suite runs through the Zama plugin's local mock. It tests each legal matchup, encrypted access permissions, a full five-round match, both Trap budgets, double scoring, order-independent locking, proof integrity, round binding, input and role checks, invite reservations, and deadline transitions. The browser Practice is a plaintext rules simulation and skips blockchain and FHE. Polished rendering and local mock results are separate from a live Sepolia relayer and KMS check.

For the live check, capture deployment and exact source verification, play a duel using two wallet addresses, record both lock hashes and the reveal hash for a sample round, and finish the duel. Use the demo URL with a configured address. For a reusable judge link share the base configured demo and let judges create their own duel. The competition judge does not need a claim key or any personal communication to play.
