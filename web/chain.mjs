import { createPublicClient, createWalletClient, custom, fallback, getAddress, http, isAddress, parseEventLogs, zeroAddress } from 'viem';
import { sepolia } from 'viem/chains';
import artifact from '../artifacts/contracts/ShadowDuel.sol/ShadowDuel.json';
import { ROUND_COUNT } from './rules.mjs';

export const explorer = 'https://sepolia.etherscan.io';
export const emptyAddress = zeroAddress;
const chainHex = '0xaa36a7';
const rpcUrls = ['https://ethereum-sepolia-rpc.publicnode.com', ...sepolia.rpcUrls.default.http];
const publicClient = createPublicClient({
  chain: sepolia,
  transport: fallback(rpcUrls.map((url) => http(url, { retryCount: 0, timeout: 9000 }))),
});
const validated = new Set();

export function parseAddress(value) {
  return typeof value === 'string' && isAddress(value.trim()) ? getAddress(value.trim()) : null;
}

export function sameAccount(left, right) {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

function provider() {
  if (!window.ethereum?.request) throw new Error('Open this page inside a Sepolia-compatible wallet browser, or use a browser with an Ethereum wallet extension.');
  return window.ethereum;
}

async function ensureSepolia() {
  const wallet = provider();
  if (await wallet.request({ method: 'eth_chainId' }) === chainHex) return;
  try {
    await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainHex }] });
  } catch (error) {
    if (error.code !== 4902 && error.data?.originalError?.code !== 4902) throw error;
    await wallet.request({ method: 'wallet_addEthereumChain', params: [{
      chainId: chainHex, chainName: 'Sepolia', nativeCurrency: sepolia.nativeCurrency,
      rpcUrls, blockExplorerUrls: [explorer],
    }] });
    if (await wallet.request({ method: 'eth_chainId' }) !== chainHex) {
      await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainHex }] });
    }
  }
  if (await wallet.request({ method: 'eth_chainId' }) !== chainHex) throw new Error('Switch the wallet to Sepolia and try again.');
}

export async function connectWallet() {
  const [account] = await provider().request({ method: 'eth_requestAccounts' });
  if (!parseAddress(account)) throw new Error('Select an account in your wallet.');
  await ensureSepolia();
  return getAddress(account);
}

async function walletFor(account) {
  const transport = provider();
  await ensureSepolia();
  const [current] = await transport.request({ method: 'eth_accounts' });
  if (!sameAccount(current, account)) throw new Error('The active wallet account changed. Retry with the active account.');
  return createWalletClient({ account, chain: sepolia, transport: custom(transport) });
}

async function checkContract(address) {
  if (validated.has(address)) return;
  const code = await publicClient.getCode({ address });
  if (code?.toLowerCase() !== artifact.deployedBytecode.toLowerCase()) {
    throw new Error('This Sepolia address does not match the Shadow Duel contract shipped with this app.');
  }
  validated.add(address);
}

function read(address, functionName, args, blockNumber) {
  return publicClient.readContract({ address, abi: artifact.abi, functionName, args, blockNumber });
}

export async function readDuel(address, id) {
  await checkContract(address);
  const block = await publicClient.getBlockNumber();
  const [host, guest, deadline, round, hostScore, guestScore, locked, phase, winner, resultHandle, invitedGuest] = await read(address, 'getDuel', [id], block);
  const last = Math.min(ROUND_COUNT, round);
  const history = await Promise.all(Array.from({ length: last }, (_, index) => read(address, 'roundResults', [id, index + 1], block)));
  return { host, guest, deadline: Number(deadline), round, hostScore, guestScore, locked, phase, winner, resultHandle, history, invitedGuest };
}

async function receiptFor(hash) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 120000 });
  if (receipt.status !== 'success') throw new Error('The Sepolia transaction reverted. Refresh the duel before retrying.');
  return receipt;
}

export async function send(address, account, functionName, args, onSubmitted) {
  await checkContract(address);
  const wallet = await walletFor(account);
  // Simulate against the same window, account and bytecode before opening a wallet prompt.
  const { request } = await publicClient.simulateContract({ address, account, abi: artifact.abi, functionName, args });
  const hash = await wallet.writeContract(request);
  onSubmitted?.(hash);
  return receiptFor(hash);
}

export async function createDuel(address, account, guest, onSubmitted) {
  const receipt = await send(address, account, 'createDuel', [guest], onSubmitted);
  return parseEventLogs({ abi: artifact.abi, logs: receipt.logs, eventName: 'DuelCreated' })[0].args.duelId;
}

export async function lockMove(address, account, id, round, move, onSubmitted) {
  const { encryptMove } = await import('./fhe.mjs');
  const [handle, proof] = await encryptMove(publicClient, address, account, move);
  return send(address, account, 'lockMove', [id, round, handle, proof], onSubmitted);
}

export async function revealRound(address, account, id, round, handle, onSubmitted) {
  const { decryptOutcome } = await import('./fhe.mjs');
  const [values, proof] = await decryptOutcome(publicClient, handle);
  return send(address, account, 'revealRound', [id, round, values, proof], onSubmitted);
}

export async function deploy(account, onSubmitted) {
  const wallet = await walletFor(account);
  const hash = await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, value: 0n });
  onSubmitted(hash);
  const receipt = await receiptFor(hash);
  if (!receipt.contractAddress) throw new Error('Sepolia returned no contract address for the deployment.');
  await checkContract(receipt.contractAddress);
  return receipt;
}
