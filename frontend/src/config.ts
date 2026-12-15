/**
 * Shadow Duel — single configuration file.
 *
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │  AFTER DEPLOYING ShadowDuel.sol TO SEPOLIA, REPLACE THE ONE LINE     │
 * │  BELOW (CONTRACT_ADDRESS) WITH THE DEPLOYED ADDRESS, THEN REBUILD.   │
 * │  Nothing else needs to change — the UI switches from practice mode  │
 * │  to on-chain mode automatically.                                     │
 * └──────────────────────────────────────────────────────────────────────┘
 */

// Deployed ShadowDuel address on Sepolia (EIP-55 checksummed — the Zama
// relayer SDK rejects non-checksummed addresses in createEncryptedInput).
export const CONTRACT_ADDRESS = '0xaDb3a8dBeb0FeeA7a99B56572d36d8092515b55d';

export const CHAIN_ID = 11155111; // Ethereum Sepolia
export const CHAIN_ID_HEX = '0xaa36a7'; // 11155111 in hex, for wallet_switchEthereumChain
export const CHAIN_NAME = 'Sepolia';

export const SEPOLIA_RPC_URL = 'https://ethereum-sepolia-rpc.publicnode.com';
export const BLOCK_EXPLORER_URL = 'https://sepolia.etherscan.io';

/**
 * Zama relayer configuration (official Sepolia preset).
 *
 * The official preset ships inside the SDK as `SepoliaConfig` from
 * `@zama-fhe/relayer-sdk/web` — it carries the official Sepolia ACL /
 * KMS verifier / input verifier addresses, gateway chain id and relayer
 * URL. `src/fhe.ts` instantiates it exactly as documented:
 *
 *   const { initSDK, createInstance, SepoliaConfig } =
 *     await import('@zama-fhe/relayer-sdk/web');
 *   await initSDK();
 *   const instance = await createInstance({ ...SepoliaConfig, network: window.ethereum });
 *
 * The values below mirror that preset's intent so this file stays the one
 * place to look; the SDK preset itself is the source of truth at runtime.
 */
export const RELAYER_CONFIG = {
  sdkPackage: '@zama-fhe/relayer-sdk',
  sdkEntry: '@zama-fhe/relayer-sdk/web',
  sdkPreset: 'SepoliaConfig',
  chainId: CHAIN_ID,
  network: SEPOLIA_RPC_URL,
} as const;

/** True once a real (non-placeholder) contract address is configured. */
export const IS_CONTRACT_CONFIGURED =
  /^0x[0-9a-fA-F]{40}$/.test(CONTRACT_ADDRESS) &&
  CONTRACT_ADDRESS.toLowerCase() !== '0x0000000000000000000000000000000000000000';
