import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

export default buildModule('ShadowDuelModule', (m) => {
  const shadowDuel = m.contract('ShadowDuel');

  return { shadowDuel };
});
