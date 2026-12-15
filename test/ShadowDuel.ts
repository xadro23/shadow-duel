import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { network } from 'hardhat';
import { encodeAbiParameters, parseEventLogs, zeroAddress, zeroHash, type Address } from 'viem';

void describe('Shadow Duel with the Zama FHEVM local mock', async () => {
  const { fhevm, viem, networkHelpers } = await network.create();
  const [host, guest, spectator] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const send = async (hash: Promise<`0x${string}`>) => {
    const receipt = await publicClient.waitForTransactionReceipt({ hash: await hash });
    assert.equal(receipt.status, 'success');
    return receipt;
  };

  async function fixture(invite: Address = zeroAddress, join = true) {
    const contract = await viem.deployContract('ShadowDuel');
    const receipt = await send(contract.write.createDuel([invite], { account: host.account }));
    const events = parseEventLogs({ abi: contract.abi, eventName: 'DuelCreated', logs: receipt.logs });
    const id = events[0].args.duelId;
    if (join) await send(contract.write.joinDuel([id], { account: guest.account }));

    async function encrypt(wallet: typeof host, value: number) {
      return fhevm.helpers.encryptUint8({ value, contractAddress: contract.address, userAddress: wallet.account.address });
    }

    async function lock(wallet: typeof host, round: number, value: number) {
      const { externalEuint8, inputProof } = await encrypt(wallet, value);
      await send(contract.write.lockMove([id, round, externalEuint8, inputProof], { account: wallet.account }));
      return externalEuint8;
    }

    async function proof() {
      const state = await contract.read.getDuel([id]);
      return fhevm.helpers.decryptPublicUint8WithSignatures({ euint8: state[9] });
    }

    async function reveal(round: number, expected: number) {
      const { clearValue, checkSignaturesArgs } = await proof();
      assert.equal(clearValue, expected);
      const { abiEncodedCleartexts, decryptionProof } = checkSignaturesArgs;
      await send(contract.write.revealRound([id, round, abiEncodedCleartexts, decryptionProof], { account: spectator.account }));
      assert.equal(await contract.read.roundResults([id, round]), expected + 1);
      return checkSignaturesArgs;
    }
    return { contract, id, lock, proof, reveal, encrypt };
  }

  for (const [left, right, expected] of [[0, 0, 0], [0, 1, 1], [0, 2, 2], [1, 0, 2], [1, 1, 0], [1, 2, 1], [2, 0, 1], [2, 1, 2], [2, 2, 0]]) {
    void it(`resolves encrypted ${left} against ${right} as ${expected}`, async () => {
      const duel = await fixture();
      await duel.lock(host, 1, left);
      await duel.lock(guest, 1, right);
      await duel.reveal(1, expected);
    });
  }

  void it('plays five rounds, enforces each Trap budget, and doubles round three', async () => {
    const { contract, id, lock, reveal } = await fixture();
    const rounds = [[2, 0, 1], [2, 0, 2], [0, 1, 1], [0, 2, 2], [1, 2, 1]];
    for (const [index, [left, right, expected]] of rounds.entries()) {
      const round = index + 1;
      await lock(guest, round, right);
      await lock(host, round, left);
      await reveal(round, expected);
    }
    const state = await contract.read.getDuel([id]);
    assert.deepEqual(state.slice(3, 6), [5, 4, 2]);
    assert.equal(state[7], 3);
    assert.equal(state[8].toLowerCase(), host.account.address.toLowerCase());
  });

  void it('publishes only the result after both locks', async () => {
    const { contract, id, lock, reveal } = await fixture();
    const move = await lock(host, 1, 0);
    assert.equal((await contract.read.getDuel([id]))[9], zeroHash);
    await assert.rejects(contract.write.revealRound([id, 1, '0x', '0x']));
    const other = await lock(guest, 1, 1);
    const handle = (await contract.read.getDuel([id]))[9];
    assert.notEqual(handle, move);
    assert.notEqual(handle, other);
    await assert.rejects(fhevm.helpers.decryptPublicUint8({ euint8: move }));
    await assert.rejects(fhevm.helpers.decryptPublicUint8({ euint8: other }));
    await reveal(1, 1);
    assert.equal((await contract.read.getDuel([id]))[9], zeroHash);
  });

  void it('requires the result proof to match the current round and clear value', async () => {
    const { contract, id, lock, proof, reveal } = await fixture();
    await lock(host, 1, 0);
    await lock(guest, 1, 1);
    const { checkSignaturesArgs } = await proof();
    const { abiEncodedCleartexts, decryptionProof } = checkSignaturesArgs;
    const incorrect = encodeAbiParameters([{ type: 'uint8' }], [2]);
    await assert.rejects(contract.write.revealRound([id, 1, incorrect, decryptionProof]));
    await reveal(1, 1);
    await lock(host, 2, 0);
    await lock(guest, 2, 2);
    await assert.rejects(contract.write.revealRound([id, 1, abiEncodedCleartexts, decryptionProof]));
    await assert.rejects(contract.write.revealRound([id, 2, abiEncodedCleartexts, decryptionProof]));
    await reveal(2, 2);
  });

  void it('checks roles, rejects duplicate locks, and rejects stale turns', async () => {
    const { contract, id, lock, encrypt } = await fixture();
    const outsider = await encrypt(spectator, 0);
    await assert.rejects(contract.write.lockMove([id, 1, outsider.externalEuint8, outsider.inputProof], { account: spectator.account }));
    await assert.rejects(contract.write.lockMove([id, 1, outsider.externalEuint8, outsider.inputProof], { account: host.account }));
    await assert.rejects(lock(host, 2, 0));
    await lock(host, 1, 0);
    await assert.rejects(lock(host, 1, 1));
    assert.equal((await contract.read.getDuel([id]))[6], 1);
  });

  void it('treats out-of-domain encrypted inputs as forfeits without revealing the input', async () => {
    const { lock, reveal } = await fixture();
    await lock(host, 1, 255);
    await lock(guest, 1, 2);
    await reveal(1, 2);
    await lock(host, 2, 255);
    await lock(guest, 2, 9);
    await reveal(2, 0);
  });

  void it('reserves the guest seat and lets the host cancel an empty lobby', async () => {
    const { contract, id } = await fixture(guest.account.address, false);
    await assert.rejects(contract.write.joinDuel([id], { account: host.account }));
    await assert.rejects(contract.write.joinDuel([id], { account: spectator.account }));
    await assert.rejects(contract.write.cancelLobby([id], { account: guest.account }));
    await send(contract.write.cancelLobby([id], { account: host.account }));
    assert.equal((await contract.read.getDuel([id]))[7], 4);
    await assert.rejects(contract.write.joinDuel([id], { account: guest.account }));
  });

  void it('settles deadlines for one, zero, or two timely locks', async () => {
    const one = await fixture();
    await assert.rejects(one.contract.write.settleTimeout([one.id]));
    await one.lock(guest, 1, 0);
    await networkHelpers.time.increase(901);
    await assert.rejects(one.lock(host, 1, 1));
    await send(one.contract.write.settleTimeout([one.id], { account: spectator.account }));
    const state = await one.contract.read.getDuel([one.id]);
    assert.equal(state[8].toLowerCase(), guest.account.address.toLowerCase());
    assert.equal(state[7], 3);

    const zero = await fixture();
    await networkHelpers.time.increase(901);
    await send(zero.contract.write.settleTimeout([zero.id]));
    assert.equal((await zero.contract.read.getDuel([zero.id]))[7], 4);

    const both = await fixture();
    await both.lock(host, 1, 0);
    await both.lock(guest, 1, 1);
    await networkHelpers.time.increase(901);
    await assert.rejects(both.contract.write.settleTimeout([both.id]));
    await both.reveal(1, 1);
  });
});
