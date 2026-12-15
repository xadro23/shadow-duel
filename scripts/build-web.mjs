import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { getAddress } from 'viem';

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
const deployment = JSON.parse(await readFile('web/deployment.json', 'utf8'));
const contract = process.env.SHADOW_DUEL_SEPOLIA_ADDRESS ?? deployment.address;
let html = await readFile('web/index.html', 'utf8');
if (contract) {
  await writeFile('dist/config.js', `window.SHADOW_DUEL_CONTRACT = '${getAddress(contract)}';\n`);
  html = html.replace('<script type="module"', '<script src="./config.js"></script>\n  <script type="module"');
}
await Promise.all([
  writeFile('dist/index.html', html),
  copyFile('web/style.css', 'dist/style.css'),
  copyFile('web/arena.webp', 'dist/arena.webp'),
  build({
    entryPoints: { app: 'web/app.mjs' }, bundle: true, format: 'esm', splitting: true,
    platform: 'browser', external: ['node:url'], target: 'es2022', outdir: 'dist', minify: true,
  }),
]);
