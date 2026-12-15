import { network } from 'hardhat';

// Deploy ShadowDuel and print its address.
//
// Sepolia (signed by the deployer whose key is in the Hardhat keystore —
// set it yourself, never paste a private key into chat or a file):
//   npx hardhat keystore set SEPOLIA_RPC_URL
//   npx hardhat keystore set SEPOLIA_PRIVATE_KEY
//   npx hardhat run scripts/deploy.ts --network sepolia
//
// Equivalent Ignition path (template style):
//   npx hardhat ignition deploy --network sepolia ignition/modules/ShadowDuel.ts
const connection = await network.create();
const shadowDuel = await connection.viem.deployContract('ShadowDuel');

console.log(`ShadowDuel deployed to: ${shadowDuel.address}`);
