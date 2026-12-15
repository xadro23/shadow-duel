# Shadow Duel — contract notes

## ⚠️ BLOCKER (15 Des 2026): compile/test belum dijalankan

Template resmi berhasil di-clone, tetapi hasil clone kena **execution-risk
check sistem**: isi clone tidak boleh di-install/build/test/dijalankan tanpa
persetujuan eksplisit user. Jadi `npm install`, `npm run compile`, dan
`npm test` **belum dijalankan** dan hasil hijau **belum terverifikasi**.
Semua file di bawah sudah ditulis; yang tersisa hanya menjalankan perintah
di bagian "Perintah persis" setelah user menyetujui menjalankan kode dari
clone template resmi `zama-ai/fhevm-hardhat-template`.

## Stack (dari package.json template, dibaca sebagai teks)

- Hardhat 3 (`hardhat ^3.20.0`), viem `2.55.19`, `node:test`
- `@fhevm/solidity ^0.14.9`, `encrypted-types ^0.0.4`
- `@fhevm/hardhat-plugin-v3 ^0.14.1`, `@fhevm/sdk ^0.14.9`
- Solidity `0.8.27` (config template), jaringan `sepolia` chainId 11155111
  dengan `SEPOLIA_RPC_URL` + `SEPOLIA_PRIVATE_KEY` dari Hardhat keystore

## File yang ditulis

- `contracts/ShadowDuel.sol` — kontrak sesuai `../INTERFACE.md`
- `test/ShadowDuel.ts` — 9 test: P1 menang, P2 menang, Trap>Defense+draw,
  match selesai di 3, double-submit ditolak, bukan pemain ditolak, resolve
  sebelum 2 move ditolak, self-join/double-join ditolak, move di luar
  rentang di-clamp
- `scripts/deploy.ts` — deploy + cetak alamat
- `ignition/modules/ShadowDuel.ts` — jalur deploy gaya template
- `abi/ShadowDuel.json` — ABI ditulis tangan dari interface
  (`externalEuint8` = `bytes32` di ABI). **Regenerate dari artifact setelah
  compile** dan bandingkan; jangan percaya buta.

## Keputusan desain FHE

- Move `euint8` (0=Attack, 1=Defense, 2=Trap). Validasi tanpa bocor:
  `FHE.select(FHE.le(move, 2), move, 0)` — move >2 jadi Attack, tx tidak
  revert berdasarkan nilai rahasia.
- ACL: `FHE.allowThis(clamped)` + `FHE.allow(clamped, msg.sender)` saja.
  Lawan tidak pernah dapat ACL atas move pemain lain.
- Outcome dihitung murni `eq`/`select` (0=draw, 1=P1, 2=P2), lalu
  `FHE.allowThis(outcome)` + `FHE.makePubliclyDecryptable(outcome)`.
  Hanya outcome yang publik; move tidak pernah didekripsi.
- `finalizeRound` memverifikasi `FHE.checkSignatures(handles,
  abi.encode(outcomePlain), decryptionProof)` — tipe cleartext `uint8`
  harus persis cocok dengan `euint8`. State langsung keluar dari
  RESOLVING sehingga proof tidak bisa di-replay.
- Duel id mulai dari 1 (0 = tidak ada). Ronde mulai dari 1.
- `resolveRound`/`finalizeRound` boleh dipanggil siapa saja (keeper).
- API yang diverifikasi dari template: `FHE.fromExternal`, `allowThis`,
  `allow`, `ZamaEthereumConfig`, helper test `fhevm.helpers.encryptUint32`
  (pola yang sama dipakai untuk `encryptUint8`). Helper public-decrypt
  plugin v3 tidak dipakai di test template, jadi test memakai adapter
  fleksibel (`publicDecryptOutcome`) yang menerima beberapa bentuk API
  yang dikenal dan melempar error berisi keys asli kalau tidak cocok —
  perbaiki adapter-nya, bukan kontraknya, bila itu terjadi.

## Perintah persis (setelah persetujuan menjalankan clone)

```bash
cd ~/workspace/zama-season5/contract
npm install
npm run compile
npm test
```

Regenerate ABI dari artifact setelah compile hijau:

```bash
node -e "const a=require('./artifacts/contracts/ShadowDuel.sol/ShadowDuel.json');require('fs').writeFileSync('abi/ShadowDuel.json',JSON.stringify(a.abi,null,2))"
```

(Cek path artifact aktual dari output compile; sesuaikan bila beda.)

## Deploy Sepolia — ditandatangani user sendiri

Tidak ada private key yang diminta/dipakai agent. User mengisi keystore
sendiri di terminalnya (key tidak pernah lewat chat):

```bash
cd ~/workspace/zama-season5/contract
npx hardhat keystore set SEPOLIA_RPC_URL
npx hardhat keystore set SEPOLIA_PRIVATE_KEY
npx hardhat ignition deploy --network sepolia ignition/modules/ShadowDuel.ts
```

Alternatif script:

```bash
npx hardhat run scripts/deploy.ts --network sepolia
```

Keduanya mencetak alamat kontrak. Butuh Sepolia ETH testnet untuk gas
(gratis dari faucet). Setelah deploy: masukkan alamat ke config frontend
(chain 11155111) dan pakai `abi/ShadowDuel.json`.

## Hasil test

Belum dijalankan — lihat BLOCKER di atas. Target: 9 test ShadowDuel +
3 test FHECounter bawaan template hijau semua.
