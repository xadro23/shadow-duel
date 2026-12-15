/**
 * Zama FHE helpers — official relayer SDK (@zama-fhe/relayer-sdk/web).
 *
 * Verified API (docs + package v0.4.x):
 *   import { initSDK, createInstance, SepoliaConfig } from '@zama-fhe/relayer-sdk/web';
 *   await initSDK();
 *   const instance = await createInstance({ ...SepoliaConfig, network: window.ethereum });
 *   const enc = await instance.createEncryptedInput(contract, user).add8(move).encrypt();
 *   // enc.handles[0] -> externalEuint8 handle, enc.inputProof -> bytes proof
 *   const res = await instance.publicDecrypt([outcomeHandle]);
 *   // res.clearValues[handle] -> cleartext, res.decryptionProof -> bytes for checkSignatures
 *
 * The SDK is loaded lazily (dynamic import) so the practice-mode demo and
 * first paint stay light; the WASM only downloads when a player actually
 * encrypts a move or decrypts an outcome on-chain.
 */

import { getAddress } from 'ethers';

type FhevmInstance = {
  createEncryptedInput: (
    contractAddress: string,
    userAddress: string,
  ) => { add8: (value: number | bigint) => { encrypt: () => Promise<{ handles: Uint8Array[]; inputProof: Uint8Array }> } };
  publicDecrypt: (
    handles: string[],
  ) => Promise<{ clearValues: Record<string, unknown>; decryptionProof: Uint8Array | string }>;
};

let instancePromise: Promise<FhevmInstance> | null = null;

export function getFheInstance(): Promise<FhevmInstance> {
  if (!instancePromise) {
    instancePromise = (async () => {
      const sdk = await import('@zama-fhe/relayer-sdk/web');
      await sdk.initSDK();
      const instance = await sdk.createInstance({
        ...sdk.SepoliaConfig,
        network: (window as unknown as { ethereum: never }).ethereum,
      });
      return instance as unknown as FhevmInstance;
    })();
    // Allow a retry if initialization failed (e.g. wallet not ready yet).
    instancePromise.catch(() => {
      instancePromise = null;
    });
  }
  return instancePromise;
}

/** Encrypt a move (0=Attack, 1=Defense, 2=Trap) for submitMove. */
export async function encryptMove(
  contractAddress: string,
  userAddress: string,
  move: number,
): Promise<{ handle: Uint8Array; inputProof: Uint8Array }> {
  const instance = await getFheInstance();
  // The relayer SDK requires EIP-55 checksummed addresses for both args.
  const encrypted = await instance
    .createEncryptedInput(getAddress(contractAddress), getAddress(userAddress))
    .add8(move)
    .encrypt();
  return { handle: encrypted.handles[0], inputProof: encrypted.inputProof };
}

/**
 * Publicly decrypt the round outcome handle (marked publicly decryptable
 * by resolveRound via FHE.makePubliclyDecryptable). Returns the cleartext
 * outcome (0=draw, 1=player1, 2=player2) and the decryption proof that
 * finalizeRound verifies on-chain with FHE.checkSignatures.
 */
export async function decryptOutcome(
  outcomeHandle: string,
): Promise<{ outcome: number; decryptionProof: Uint8Array | string }> {
  const instance = await getFheInstance();
  const result = await instance.publicDecrypt([outcomeHandle]);
  const clearValues = result.clearValues ?? {};
  // Handle keys may come back checksummed/lowercased differently — match loosely.
  const key =
    Object.keys(clearValues).find(
      (k) => k.toLowerCase() === outcomeHandle.toLowerCase(),
    ) ?? Object.keys(clearValues)[0];
  const raw = key !== undefined ? clearValues[key] : undefined;
  if (raw === undefined) {
    throw new Error('Relayer returned no clear value for the outcome handle.');
  }
  return { outcome: Number(raw), decryptionProof: result.decryptionProof };
}
