import fhevmPlugin from '@fhevm/hardhat-plugin-v3';
import hardhatToolboxViem from '@nomicfoundation/hardhat-toolbox-viem';
import { defineConfig } from 'hardhat/config';

export default defineConfig({
  plugins: [hardhatToolboxViem, fhevmPlugin],
  solidity: {
    profiles: {
      default: { version: '0.8.27' },
      production: {
        version: '0.8.27',
        settings: { optimizer: { enabled: true, runs: 200 } },
      },
    },
  },
  networks: {
    hardhatMainnet: { type: 'edr-simulated', chainType: 'l1' },
  },
});
