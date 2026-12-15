import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';

// Shadow Duel full-flow tests against the FHEVM mock from @fhevm/hardhat-plugin-v3.
// Moves: 0=Attack, 1=Defense, 2=Trap. Attack>Trap, Trap>Defense, Defense>Attack.
// Outcome: 0=draw, 1=player1 wins round, 2=player2 wins round. First to 3.

void describe('ShadowDuel', async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;
  const [alice, bob, carol] = await viem.getWalletClients();

  type Duel = Awaited<ReturnType<typeof viem.deployContract<'ShadowDuel'>>>;

  async function deploy(): Promise<Duel> {
    return viem.deployContract('ShadowDuel');
  }

  async function createAndJoin(duel: Duel): Promise<bigint> {
    await duel.write.createDuel({ account: alice.account });
    const duelId = await duel.read.duelCount();
    await duel.write.joinDuel([duelId], { account: bob.account });
    return duelId;
  }

  async function submit(duel: Duel, duelId: bigint, wallet: typeof alice, move: number) {
    const enc = await fhevm.helpers.encryptUint8({
      value: move,
      contractAddress: duel.address,
      userAddress: wallet.account.address,
    });
    await duel.write.submitMove([duelId, enc.externalEuint8, enc.inputProof], {
      account: wallet.account,
    });
  }

  /**
   * Public-decrypt the outcome handle and return { outcome, decryptionProof }
   * for finalizeRound. The plugin-v3 helper surface for public decryption is
   * not exercised by the template's own tests, so this adapter accepts the
   * known shapes (helpers.publicDecrypt*, fhevm.publicDecrypt) and throws
   * with the actual keys if none match — fix the adapter, not the contract.
   */
  async function publicDecryptOutcome(
    duel: Duel,
    duelId: bigint,
  ): Promise<{ outcome: number; decryptionProof: `0x${string}` }> {
    const handle = (await duel.read.getOutcomeHandle([duelId])) as `0x${string}`;
    const { clearValue, checkSignaturesArgs } =
      await fhevm.helpers.decryptPublicUint8WithSignatures({ euint8: handle });
    return { outcome: Number(clearValue), decryptionProof: checkSignaturesArgs.decryptionProof };
  }

  /** Play one full round and finalize it. Returns the decrypted outcome. */
  async function playRound(
    duel: Duel,
    duelId: bigint,
    move1: number,
    move2: number,
  ): Promise<number> {
    await submit(duel, duelId, alice, move1);
    await submit(duel, duelId, bob, move2);
    await duel.write.resolveRound([duelId], { account: alice.account });
    const { outcome, decryptionProof } = await publicDecryptOutcome(duel, duelId);
    await duel.write.finalizeRound([duelId, outcome, decryptionProof], {
      account: alice.account,
    });
    return outcome;
  }

  async function scores(duel: Duel, duelId: bigint) {
    const [, , score1, score2, round, state, winner] = await duel.read.getDuel([duelId]);
    return { score1, score2, round, state, winner };
  }

  void it('player1 wins a round: Attack (0) beats Trap (2)', async function () {
    const duel = await deploy();
    const duelId = await createAndJoin(duel);
    const outcome = await playRound(duel, duelId, 0, 2);
    assert.equal(outcome, 1);
    const s = await scores(duel, duelId);
    assert.equal(s.score1, 1);
    assert.equal(s.score2, 0);
    assert.equal(s.round, 2);
    assert.equal(s.state, 1); // active again
  });

  void it('player2 wins a round: Defense (1) beats Attack (0)', async function () {
    const duel = await deploy();
    const duelId = await createAndJoin(duel);
    const outcome = await playRound(duel, duelId, 0, 1);
    assert.equal(outcome, 2);
    const s = await scores(duel, duelId);
    assert.equal(s.score1, 0);
    assert.equal(s.score2, 1);
  });

  void it('trap beats defense and same move draws, scores accumulate', async function () {
    const duel = await deploy();
    const duelId = await createAndJoin(duel);
    // Round 1: Trap (2) beats Defense (1) -> player1.
    assert.equal(await playRound(duel, duelId, 2, 1), 1);
    // Round 2: Defense vs Defense -> draw, no score change.
    assert.equal(await playRound(duel, duelId, 1, 1), 0);
    const s = await scores(duel, duelId);
    assert.equal(s.score1, 1);
    assert.equal(s.score2, 0);
    assert.equal(s.round, 3);
    assert.equal(s.state, 1);
  });

  void it('match finishes at 3 round wins', async function () {
    const duel = await deploy();
    const duelId = await createAndJoin(duel);
    for (let i = 0; i < 3; i++) {
      assert.equal(await playRound(duel, duelId, 0, 2), 1);
    }
    const s = await scores(duel, duelId);
    assert.equal(s.score1, 3);
    assert.equal(s.score2, 0);
    assert.equal(s.state, 3); // finished
    assert.equal(s.winner.toLowerCase(), alice.account.address.toLowerCase());
    // No further moves after the match ends.
    await assert.rejects(submit(duel, duelId, alice, 0));
  });

  void it('rejects double submit in the same round', async function () {
    const duel = await deploy();
    const duelId = await createAndJoin(duel);
    await submit(duel, duelId, alice, 0);
    assert.equal(await duel.read.hasSubmitted([duelId, alice.account.address]), true);
    await assert.rejects(submit(duel, duelId, alice, 1));
  });

  void it('rejects submit from a non-player', async function () {
    const duel = await deploy();
    const duelId = await createAndJoin(duel);
    await assert.rejects(submit(duel, duelId, carol, 0));
  });

  void it('rejects resolve before both moves are in', async function () {
    const duel = await deploy();
    const duelId = await createAndJoin(duel);
    await assert.rejects(duel.write.resolveRound([duelId], { account: alice.account }));
    await submit(duel, duelId, alice, 0);
    await assert.rejects(duel.write.resolveRound([duelId], { account: alice.account }));
  });

  void it('rejects self-join and double-join', async function () {
    const duel = await deploy();
    await duel.write.createDuel({ account: alice.account });
    const duelId = await duel.read.duelCount();
    await assert.rejects(duel.write.joinDuel([duelId], { account: alice.account }));
    await duel.write.joinDuel([duelId], { account: bob.account });
    await assert.rejects(duel.write.joinDuel([duelId], { account: carol.account }));
  });

  void it('out-of-range move is clamped to Attack (0) without leaking', async function () {
    const duel = await deploy();
    const duelId = await createAndJoin(duel);
    // 7 clamps to 0 (Attack); Attack beats Trap (2) -> player1.
    assert.equal(await playRound(duel, duelId, 7, 2), 1);
  });
});
