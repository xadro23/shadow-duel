import { sepolia } from '@fhevm/sdk/chains';
import { createFhevmBaseClient, createFhevmEncryptClient, initFhevmEncryptRuntime, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';

// A single WASM thread also runs on mobile wallet browsers without cross-origin isolation.
setFhevmRuntimeConfig({ singleThread: true, wasmAssetLoadMode: 'embedded-base64' });
let encryptRuntime;

export async function encryptMove(publicClient, contractAddress, userAddress, move) {
  encryptRuntime ??= initFhevmEncryptRuntime().catch((error) => {
    encryptRuntime = undefined;
    throw error;
  });
  await encryptRuntime;
  const client = createFhevmEncryptClient({ publicClient, chain: sepolia });
  const { encryptedValue, inputProof } = await client.encryptValue({
    value: { type: 'euint8', value: move }, contractAddress, userAddress,
  });
  return [encryptedValue, inputProof];
}

export async function decryptOutcome(publicClient, handle) {
  const client = createFhevmBaseClient({ publicClient, chain: sepolia });
  const { checkSignaturesArgs } = await client.decryptPublicValuesWithSignatures({ encryptedValues: [handle] });
  return [checkSignaturesArgs.abiEncodedCleartexts, checkSignaturesArgs.decryptionProof];
}
