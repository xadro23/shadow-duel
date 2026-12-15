import { readFile } from 'node:fs/promises';
import { getAddress, isAddress, isHash } from 'viem';

const [rawAddress, hash] = process.argv.slice(2);
if (!rawAddress || !isAddress(rawAddress) || !hash || !isHash(hash)) {
  throw new Error('Usage: npm run verify:sepolia -- <Sepolia contract address> <deployment transaction hash>');
}
const chainId = 11155111;
const address = getAddress(rawAddress);
const server = 'https://sourcify.dev/server/v2';
const file = 'contracts/ShadowDuel.sol';
const artifact = JSON.parse(await readFile(`artifacts/${file}/ShadowDuel.json`, 'utf8'));
const build = JSON.parse(await readFile(`artifacts/build-info/${artifact.buildInfoId}.json`, 'utf8'));

async function request(path, options) {
  const headers = { 'User-Agent': 'ShadowDuel/0.1.0 (https://shadow-duel-zama.anzceelalldex.chatgpt.site)', ...options?.headers };
  const response = await fetch(`${server}/${path}`, { ...options, headers, signal: AbortSignal.timeout(20000) });
  const data = await response.json();
  if (response.status === 409 && options?.method === 'POST') return request(`contract/${chainId}/${address}?fields=creationMatch,runtimeMatch`);
  if (!response.ok) throw new Error(`Sourcify HTTP ${response.status}: ${JSON.stringify(data)}`);
  return data;
}

const result = await request(`verify/${chainId}/${address}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    stdJsonInput: build.input,
    compilerVersion: build.solcLongVersion,
    contractIdentifier: `${build.userSourceNameMap[file]}:ShadowDuel`,
    creationTransactionHash: hash,
  }),
});

if (result.verificationId) {
  for (let attempt = 0; attempt < 15; attempt++) {
    const job = await request(`verify/${result.verificationId}`);
    if (job.isJobCompleted) {
      const value = job.contract ?? job;
      console.log(JSON.stringify({ runtimeMatch: value.runtimeMatch, creationMatch: value.creationMatch, job }, null, 2));
      if (value.runtimeMatch !== 'exact_match' || value.creationMatch !== 'exact_match') process.exitCode = 1;
      break;
    }
    if (attempt === 14) throw new Error(`Verification is still processing. Check Sourcify job ${result.verificationId}.`);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
} else {
  console.log(JSON.stringify(result, null, 2));
  if (result.runtimeMatch !== 'exact_match' || result.creationMatch !== 'exact_match') process.exitCode = 1;
}
console.log(`Source: https://repo.sourcify.dev/${chainId}/${address}`);
