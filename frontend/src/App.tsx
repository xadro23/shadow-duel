import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserProvider, Contract, JsonRpcProvider, ZeroAddress } from 'ethers';
import {
  BLOCK_EXPLORER_URL,
  CHAIN_ID,
  CHAIN_ID_HEX,
  CHAIN_NAME,
  CONTRACT_ADDRESS,
  IS_CONTRACT_CONFIGURED,
  SEPOLIA_RPC_URL,
} from './config';
import { SHADOW_DUEL_ABI } from './abi';
import { decryptOutcome, encryptMove } from './fhe';

/* ------------------------------------------------------------------ */
/* Game constants                                                      */
/* ------------------------------------------------------------------ */

// Move encoding locked by INTERFACE.md: 0=Attack, 1=Defense, 2=Trap.
const MOVES = [
  { id: 0, name: 'Attack', beats: 'Trap', tagline: 'Strike through the snare', color: '#f5c542' },
  { id: 1, name: 'Defense', beats: 'Attack', tagline: 'Turn the blade aside', color: '#4cc9f0' },
  { id: 2, name: 'Trap', beats: 'Defense', tagline: 'Punish the cautious', color: '#b388ff' },
] as const;

const WIN_TARGET = 3;

/** Outcome matrix: Attack>Trap, Trap>Defense, Defense>Attack. 0=draw,1=a wins,2=b wins. */
function judge(a: number, b: number): 0 | 1 | 2 {
  if (a === b) return 0;
  return ((a - b + 3) % 3) === 1 ? 1 : 2;
}

const STATE_LABELS = ['Waiting for opponent', 'Active — pick your move', 'Round resolving', 'Match finished'];

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

type Eth = {
  request: (args: { method: string; params?: unknown }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
};
const getEthereum = (): Eth | undefined =>
  (window as unknown as { ethereum?: Eth }).ethereum;

const shortAddr = (a: string) => (a && a !== ZeroAddress ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');

function errMsg(e: unknown): string {
  const anyE = e as { shortMessage?: string; reason?: string; message?: string; code?: number };
  if (anyE?.code === 4001) return 'Request rejected in wallet.';
  return anyE?.shortMessage || anyE?.reason || anyE?.message || String(e);
}

function MoveIcon({ move, size = 44 }: { move: number; size?: number }) {
  const stroke = MOVES[move].color;
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 48 48',
    fill: 'none',
    stroke,
    strokeWidth: 2.4,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (move === 0)
    return (
      <svg {...common}>
        <path d="M36 6 L18 28" />
        <path d="M36 6 l2 8 -8 -2 z" fill={stroke} />
        <path d="M14 26 l8 8" />
        <path d="M16 32 l-6 8" />
        <circle cx="9" cy="41" r="2.4" fill={stroke} />
      </svg>
    );
  if (move === 1)
    return (
      <svg {...common}>
        <path d="M24 5 l14 5 v12 c0 10 -6 17 -14 21 c-8 -4 -14 -11 -14 -21 V10 z" />
        <path d="M24 13 v20" opacity=".55" />
        <path d="M17 20 h14" opacity=".55" />
      </svg>
    );
  return (
    <svg {...common}>
      <circle cx="24" cy="26" r="13" />
      <circle cx="24" cy="26" r="4" fill={stroke} />
      <path d="M24 6 v7 M24 39 v7 M4 26 h7 M37 26 h7" />
      <path d="M10 12 l5 5 M38 12 l-5 5 M10 40 l5 -5 M38 40 l-5 -5" opacity=".6" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11 V7 a4 4 0 0 1 8 0 v4" />
      <circle cx="12" cy="16" r="1.6" fill="currentColor" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type DuelState = {
  p1: string;
  p2: string;
  score1: number;
  score2: number;
  round: number;
  state: number;
  winner: string;
};

type LogEntry = { id: number; text: string; kind: 'info' | 'ok' | 'err' };

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

export default function App() {
  const [mode, setMode] = useState<'onchain' | 'practice'>(IS_CONTRACT_CONFIGURED ? 'onchain' : 'practice');
  const [log, setLog] = useState<LogEntry[]>([]);
  const logId = useRef(0);
  const pushLog = useCallback((text: string, kind: LogEntry['kind'] = 'info') => {
    logId.current += 1;
    const id = logId.current;
    setLog((prev) => [{ id, text, kind }, ...prev].slice(0, 8));
  }, []);

  return (
    <div className="page">
      <div className="bg-glow" aria-hidden />
      <header className="hero">
        <img className="hero-img" src="./hero-arena.webp" alt="" aria-hidden />
        <div className="hero-shade" aria-hidden />
        <div className="hero-content">
          <p className="hero-eyebrow">The Veiled Arena · Zama FHEVM</p>
          <h1 className="hero-title">Shadow <span>Duel</span></h1>
          <p className="hero-sub">
            Encrypted strategy on Zama FHEVM — your move stays secret, even on-chain.
          </p>
          <div className="hero-badges">
            <span className="hero-badge">Ethereum Sepolia</span>
            <span className="hero-badge">First to {WIN_TARGET} round wins</span>
            <span className="hero-badge">Moves never revealed</span>
          </div>
          <div className="mode-switch" role="tablist" aria-label="Game mode">
          <button
            role="tab"
            aria-selected={mode === 'onchain'}
            className={mode === 'onchain' ? 'active' : ''}
            onClick={() => setMode('onchain')}
          >
            On-chain duel
          </button>
          <button
            role="tab"
            aria-selected={mode === 'practice'}
            className={mode === 'practice' ? 'active' : ''}
            onClick={() => setMode('practice')}
          >
            Practice vs bot
          </button>
          </div>
        </div>
      </header>

      {!IS_CONTRACT_CONFIGURED && (
        <div className="banner banner-warn" role="status">
          <strong>Contract not deployed yet.</strong> <code>CONTRACT_ADDRESS</code> in{' '}
          <code>src/config.ts</code> is still the placeholder, so on-chain duels are disabled.
          Practice mode below is fully playable with the exact same rules — once the contract is
          deployed, paste its address into the config and rebuild to go live.
        </div>
      )}
      {IS_CONTRACT_CONFIGURED && mode === 'practice' && (
        <div className="banner banner-info" role="status">
          Practice mode: local game against a bot. No wallet, no transactions — switch to{' '}
          <strong>On-chain duel</strong> for the real encrypted match.
        </div>
      )}

      <main>
        {mode === 'onchain' ? (
          <OnChainGame pushLog={pushLog} />
        ) : (
          <PracticeGame pushLog={pushLog} />
        )}

        <section className="how card-panel">
          <h2>How the encryption works</h2>
          <ol>
            <li>
              <strong>You pick a move.</strong> It is encrypted in your browser with the Zama
              relayer SDK (<code>createEncryptedInput(...).add8(move).encrypt()</code>) — only a
              ciphertext handle and a proof ever leave your device.
            </li>
            <li>
              <strong>The contract computes on ciphertext.</strong> Attack / Defense / Trap are
              compared with FHE operations, so neither player — nor anyone watching the chain —
              can see the other's move.
            </li>
            <li>
              <strong>Only the outcome is revealed.</strong> The result handle is marked publicly
              decryptable; anyone can <code>publicDecrypt</code> it and finalize the round with
              the decryption proof, which the contract verifies on-chain.
            </li>
          </ol>
          <p className="matrix-line">
            Attack beats Trap · Trap beats Defense · Defense beats Attack · same move = draw ·
            first to {WIN_TARGET} round wins takes the match.
          </p>
        </section>

        {log.length > 0 && (
          <section className="log card-panel" aria-live="polite">
            <h2>Activity</h2>
            <ul>
              {log.map((e) => (
                <li key={e.id} className={`log-${e.kind}`}>{e.text}</li>
              ))}
            </ul>
          </section>
        )}
      </main>

      <footer>
        Shadow Duel — Zama Season 5 · FHEVM on Ethereum Sepolia (chain {CHAIN_ID}) ·{' '}
        {IS_CONTRACT_CONFIGURED ? (
          <a href={`${BLOCK_EXPLORER_URL}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer">
            Contract {shortAddr(CONTRACT_ADDRESS)}
          </a>
        ) : (
          'contract address pending deploy'
        )}
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Shared UI bits                                                      */
/* ------------------------------------------------------------------ */

function ScoreBoard({
  leftName, rightName, leftScore, rightScore, round,
}: { leftName: string; rightName: string; leftScore: number; rightScore: number; round: number }) {
  const pips = (n: number) => (
    <span className="pips" aria-label={`${n} of ${WIN_TARGET}`}>
      {Array.from({ length: WIN_TARGET }, (_, i) => (
        <span key={i} className={i < n ? 'pip on' : 'pip'} />
      ))}
    </span>
  );
  return (
    <div className="scoreboard">
      <div className="score-side">
        <span className="score-name">{leftName}</span>
        <span className="score-num">{leftScore}</span>
        {pips(leftScore)}
      </div>
      <div className="score-mid">
        <span className="vs">VS</span>
        <span className="round-label">Round {round}</span>
        <span className="round-label dim">first to {WIN_TARGET}</span>
      </div>
      <div className="score-side right">
        <span className="score-name">{rightName}</span>
        <span className="score-num">{rightScore}</span>
        {pips(rightScore)}
      </div>
    </div>
  );
}

function MoveCards({
  selected, onSelect, disabled,
}: { selected: number | null; onSelect: (m: number) => void; disabled?: boolean }) {
  return (
    <div className="move-cards">
      {MOVES.map((m) => (
        <button
          key={m.id}
          type="button"
          disabled={disabled}
          className={`move-card${selected === m.id ? ' selected' : ''}`}
          style={{ ['--accent' as string]: m.color }}
          onClick={() => onSelect(m.id)}
          aria-pressed={selected === m.id}
        >
          <MoveIcon move={m.id} />
          <span className="move-name">{m.name}</span>
          <span className="move-tag">{m.tagline}</span>
          <span className="move-beats">beats {m.beats}</span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* On-chain game                                                       */
/* ------------------------------------------------------------------ */

function OnChainGame({ pushLog }: { pushLog: (t: string, k?: LogEntry['kind']) => void }) {
  const [account, setAccount] = useState<string>('');
  const [chainId, setChainId] = useState<number | null>(null);
  const [busy, setBusy] = useState<string>('');
  const [duelIdInput, setDuelIdInput] = useState<string>(() => {
    const q = new URLSearchParams(window.location.search).get('duel');
    return q && /^\d+$/.test(q) ? q : '';
  });
  const [duelId, setDuelId] = useState<bigint | null>(() => {
    const q = new URLSearchParams(window.location.search).get('duel');
    return q && /^\d+$/.test(q) ? BigInt(q) : null;
  });
  const [duel, setDuel] = useState<DuelState | null>(null);
  const [submitted, setSubmitted] = useState<{ me: boolean; opponent: boolean }>({ me: false, opponent: false });
  const [selectedMove, setSelectedMove] = useState<number | null>(null);
  const [myMoveRound, setMyMoveRound] = useState<{ round: number; move: number } | null>(null);
  const [lastOutcome, setLastOutcome] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const prevStateRef = useRef<string>('');

  const wrongNetwork = chainId !== null && chainId !== CHAIN_ID;
  const isP1 = !!account && !!duel && duel.p1.toLowerCase() === account.toLowerCase();
  const isP2 = !!account && !!duel && duel.p2.toLowerCase() === account.toLowerCase();
  const isPlayer = isP1 || isP2;
  const opponentAddr = duel ? (isP1 ? duel.p2 : duel.p1) : ZeroAddress;
  const inviteLink = duelId !== null
    ? `${window.location.origin}${window.location.pathname}?duel=${duelId.toString()}`
    : '';

  const readContract = useCallback(() => {
    const eth = getEthereum();
    if (eth && account) {
      return new Contract(CONTRACT_ADDRESS, SHADOW_DUEL_ABI, new BrowserProvider(eth as never));
    }
    return new Contract(CONTRACT_ADDRESS, SHADOW_DUEL_ABI, new JsonRpcProvider(SEPOLIA_RPC_URL));
  }, [account]);

  const writeContract = useCallback(async () => {
    const eth = getEthereum();
    if (!eth) throw new Error('No injected wallet found. Install MetaMask to play on-chain.');
    const provider = new BrowserProvider(eth as never);
    const signer = await provider.getSigner();
    return new Contract(CONTRACT_ADDRESS, SHADOW_DUEL_ABI, signer);
  }, []);

  /* Wallet wiring */
  useEffect(() => {
    const eth = getEthereum();
    if (!eth) return;
    eth.request({ method: 'eth_accounts' }).then((accs) => {
      const list = accs as string[];
      if (list?.length) setAccount(list[0]);
    }).catch(() => undefined);
    eth.request({ method: 'eth_chainId' }).then((id) => setChainId(parseInt(id as string, 16))).catch(() => undefined);
    const onAccounts = (...args: unknown[]) => {
      const list = args[0] as string[];
      setAccount(list?.length ? list[0] : '');
    };
    const onChain = (...args: unknown[]) => setChainId(parseInt(args[0] as string, 16));
    eth.on?.('accountsChanged', onAccounts);
    eth.on?.('chainChanged', onChain);
    return () => {
      eth.removeListener?.('accountsChanged', onAccounts);
      eth.removeListener?.('chainChanged', onChain);
    };
  }, []);

  const connect = async () => {
    const eth = getEthereum();
    if (!eth) {
      pushLog('No injected wallet found — install MetaMask (or open this page in a wallet browser).', 'err');
      return;
    }
    try {
      setBusy('Connecting wallet…');
      const accs = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
      if (accs?.length) setAccount(accs[0]);
      const id = (await eth.request({ method: 'eth_chainId' })) as string;
      setChainId(parseInt(id, 16));
      pushLog(`Wallet connected: ${shortAddr(accs[0])}`, 'ok');
    } catch (e) {
      pushLog(errMsg(e), 'err');
    } finally {
      setBusy('');
    }
  };

  const switchNetwork = async () => {
    const eth = getEthereum();
    if (!eth) return;
    try {
      await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_ID_HEX }] });
    } catch (e) {
      if ((e as { code?: number }).code === 4902) {
        try {
          await eth.request({
            method: 'wallet_addEthereumChain',
            params: [{
              chainId: CHAIN_ID_HEX,
              chainName: CHAIN_NAME,
              nativeCurrency: { name: 'Sepolia ETH', symbol: 'ETH', decimals: 18 },
              rpcUrls: [SEPOLIA_RPC_URL],
              blockExplorerUrls: [BLOCK_EXPLORER_URL],
            }],
          });
        } catch (e2) {
          pushLog(errMsg(e2), 'err');
        }
      } else {
        pushLog(errMsg(e), 'err');
      }
    }
  };

  /* Duel state polling */
  const refresh = useCallback(async () => {
    if (!IS_CONTRACT_CONFIGURED || duelId === null) return;
    try {
      const c = readContract();
      const [p1, p2, s1, s2, round, state, winner] = await c.getDuel(duelId);
      const next: DuelState = {
        p1, p2,
        score1: Number(s1), score2: Number(s2),
        round: Number(round), state: Number(state), winner,
      };
      setDuel(next);
      const key = `${next.state}-${next.round}-${next.score1}-${next.score2}`;
      if (prevStateRef.current && prevStateRef.current !== key) {
        if (next.state === 1 && next.p2 !== ZeroAddress) pushLog('Opponent joined — the duel is live.', 'ok');
        if (next.state === 2) pushLog('Both moves are in. The encrypted outcome is ready to decrypt.', 'ok');
        if (next.state === 3) pushLog(`Match finished. Winner: ${shortAddr(next.winner)}`, 'ok');
      }
      prevStateRef.current = key;
      if (account && (next.p1.toLowerCase() === account.toLowerCase() || next.p2.toLowerCase() === account.toLowerCase())) {
        const opp = next.p1.toLowerCase() === account.toLowerCase() ? next.p2 : next.p1;
        const [me, opponent] = await Promise.all([
          c.hasSubmitted(duelId, account) as Promise<boolean>,
          opp !== ZeroAddress ? (c.hasSubmitted(duelId, opp) as Promise<boolean>) : Promise.resolve(false),
        ]);
        setSubmitted({ me, opponent });
      } else {
        setSubmitted({ me: false, opponent: false });
      }
    } catch {
      /* transient RPC errors during polling are ignored */
    }
  }, [duelId, account, readContract, pushLog]);

  useEffect(() => {
    refresh();
    if (duelId === null) return;
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [refresh, duelId]);

  /* Actions */
  const runTx = async (label: string, fn: () => Promise<void>) => {
    try {
      setBusy(label);
      await fn();
      await refresh();
    } catch (e) {
      pushLog(errMsg(e), 'err');
    } finally {
      setBusy('');
    }
  };

  const createDuel = () =>
    runTx('Creating duel on Sepolia…', async () => {
      const c = await writeContract();
      const tx = await c.createDuel();
      pushLog('createDuel sent — waiting for confirmation…');
      const receipt = await tx.wait();
      let id: bigint | null = null;
      for (const logEntry of receipt.logs ?? []) {
        try {
          const parsed = c.interface.parseLog(logEntry);
          if (parsed?.name === 'DuelCreated') id = parsed.args.duelId as bigint;
        } catch { /* not our event */ }
      }
      if (id === null) {
        const count = (await readContract().duelCount()) as bigint;
        id = count > 0n ? count - 1n : 0n;
      }
      setDuelId(id);
      setDuelIdInput(id.toString());
      setLastOutcome('');
      window.history.replaceState(null, '', `?duel=${id.toString()}`);
      pushLog(`Duel #${id.toString()} created. Share the invite link with your opponent.`, 'ok');
    });

  const joinDuel = () => {
    if (!/^\d+$/.test(duelIdInput.trim())) {
      pushLog('Enter a numeric duel ID first.', 'err');
      return;
    }
    const id = BigInt(duelIdInput.trim());
    return runTx(`Joining duel #${id.toString()}…`, async () => {
      const c = await writeContract();
      const tx = await c.joinDuel(id);
      await tx.wait();
      setDuelId(id);
      window.history.replaceState(null, '', `?duel=${id.toString()}`);
      pushLog(`Joined duel #${id.toString()}. Pick your first move.`, 'ok');
    });
  };

  const loadDuel = () => {
    if (!/^\d+$/.test(duelIdInput.trim())) {
      pushLog('Enter a numeric duel ID first.', 'err');
      return;
    }
    const id = BigInt(duelIdInput.trim());
    setDuelId(id);
    setDuel(null);
    window.history.replaceState(null, '', `?duel=${id.toString()}`);
  };

  const submitMove = () => {
    if (duelId === null || selectedMove === null || !duel) return;
    const move = selectedMove;
    const round = duel.round;
    return runTx('Encrypting your move in the browser…', async () => {
      const { handle, inputProof } = await encryptMove(CONTRACT_ADDRESS, account, move);
      pushLog(`Move encrypted locally (${MOVES[move].name} is now just a ciphertext handle). Sending submitMove…`);
      setBusy('Sending encrypted move…');
      const c = await writeContract();
      const tx = await c.submitMove(duelId, handle, inputProof);
      await tx.wait();
      setMyMoveRound({ round, move });
      setSelectedMove(null);
      pushLog('Encrypted move submitted. Your opponent sees only that you moved — never what.', 'ok');
    });
  };

  const resolveRound = () => {
    if (duelId === null) return;
    return runTx('Resolving round on encrypted moves…', async () => {
      const c = await writeContract();
      const tx = await c.resolveRound(duelId);
      await tx.wait();
      pushLog('Outcome computed under FHE and marked publicly decryptable.', 'ok');
    });
  };

  const decryptAndFinalize = () => {
    if (duelId === null || !duel) return;
    return runTx('Decrypting outcome via the Zama relayer…', async () => {
      const c = await writeContract();
      const handle = (await c.getOutcomeHandle(duelId)) as string;
      const { outcome, decryptionProof } = await decryptOutcome(handle);
      const label = outcome === 0 ? 'Draw' : outcome === 1 ? 'Player 1 wins the round' : 'Player 2 wins the round';
      pushLog(`Outcome decrypted: ${label}. Finalizing on-chain with the decryption proof…`);
      setBusy('Finalizing round…');
      const tx = await c.finalizeRound(duelId, outcome, decryptionProof);
      await tx.wait();
      setLastOutcome(label);
      pushLog(`Round finalized: ${label}.`, 'ok');
    });
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      pushLog('Copy failed — select the link and copy it manually.', 'err');
    }
  };

  const playAgain = () => {
    setDuelId(null);
    setDuel(null);
    setDuelIdInput('');
    setLastOutcome('');
    setMyMoveRound(null);
    prevStateRef.current = '';
    window.history.replaceState(null, '', window.location.pathname);
  };

  /* Render */
  if (!IS_CONTRACT_CONFIGURED) {
    return (
      <section className="card-panel center">
        <h2>On-chain mode is waiting for deployment</h2>
        <p className="muted">
          The ShadowDuel contract has not been deployed to Sepolia yet (config still holds the
          placeholder address). The full on-chain flow — wallet connect, encrypted moves,
          FHE resolution, public decryption — is wired and activates the moment the real address
          lands in <code>src/config.ts</code>. Until then, play the identical game in{' '}
          <strong>Practice vs bot</strong> mode.
        </p>
      </section>
    );
  }

  const bothSubmitted = submitted.me && submitted.opponent;
  const myTurnToMove = duel?.state === 1 && isPlayer && !submitted.me;
  const iWon = duel?.state === 3 && account && duel.winner.toLowerCase() === account.toLowerCase();

  return (
    <section className="card-panel">
      <div className="wallet-row">
        {account ? (
          <>
            <span className="wallet-chip"><span className="dot" /> {shortAddr(account)}</span>
            <span className={wrongNetwork ? 'net-chip bad' : 'net-chip ok'}>
              {chainId === CHAIN_ID ? CHAIN_NAME : `Chain ${chainId ?? '…'}`}
            </span>
            {wrongNetwork && (
              <button className="btn btn-warn" onClick={switchNetwork}>Switch to Sepolia</button>
            )}
          </>
        ) : (
          <button className="btn btn-primary" onClick={connect} disabled={!!busy}>
            Connect wallet (MetaMask)
          </button>
        )}
        {busy && <span className="busy"><span className="spinner" /> {busy}</span>}
      </div>

      {wrongNetwork && account && (
        <div className="banner banner-warn">
          Shadow Duel lives on <strong>Sepolia</strong> (chain {CHAIN_ID}). Switch networks to play.
        </div>
      )}

      <div className="lobby">
        <div className="lobby-box">
          <h3>Create a duel</h3>
          <p className="muted">You become Player 1. Share the invite link with your opponent.</p>
          <button className="btn btn-primary" disabled={!account || wrongNetwork || !!busy} onClick={createDuel}>
            Create duel
          </button>
        </div>
        <div className="lobby-box">
          <h3>Join / spectate a duel</h3>
          <div className="join-row">
            <input
              inputMode="numeric"
              placeholder="Duel ID"
              value={duelIdInput}
              onChange={(e) => setDuelIdInput(e.target.value.replace(/[^\d]/g, ''))}
              aria-label="Duel ID"
            />
            <button className="btn" onClick={loadDuel} disabled={!!busy}>Load</button>
            <button className="btn btn-primary" onClick={joinDuel} disabled={!account || wrongNetwork || !!busy}>
              Join as Player 2
            </button>
          </div>
          <p className="muted">Got an invite link? It loads the duel automatically.</p>
        </div>
      </div>

      {duelId !== null && (
        <div className="duel-area">
          <div className="duel-head">
            <h3>Duel #{duelId.toString()}</h3>
            {duel && <span className="state-chip">{STATE_LABELS[duel.state] ?? `State ${duel.state}`}</span>}
            <button className="btn btn-ghost" onClick={refresh}>Refresh</button>
          </div>

          {inviteLink && duel?.state === 0 && (
            <div className="invite">
              <span>Invite link:</span>
              <code>{inviteLink}</code>
              <button className="btn btn-small" onClick={copyInvite}>{copied ? 'Copied' : 'Copy'}</button>
            </div>
          )}

          {!duel ? (
            <p className="muted center">Loading duel state from Sepolia…</p>
          ) : (
            <>
              <ScoreBoard
                leftName={`Player 1 · ${shortAddr(duel.p1)}${isP1 ? ' (you)' : ''}`}
                rightName={duel.p2 === ZeroAddress ? 'Player 2 · waiting…' : `Player 2 · ${shortAddr(duel.p2)}${isP2 ? ' (you)' : ''}`}
                leftScore={duel.score1}
                rightScore={duel.score2}
                round={duel.round}
              />

              {lastOutcome && duel.state !== 3 && (
                <p className="outcome-banner">Last round: {lastOutcome}</p>
              )}

              {duel.state === 0 && (
                <p className="muted center">
                  {isP1
                    ? 'Waiting for your opponent to join. Send them the invite link above.'
                    : 'This duel is waiting for Player 2. Join above to start.'}
                </p>
              )}

              {duel.state === 1 && !isPlayer && (
                <p className="muted center">
                  You are spectating. Moves are encrypted — even spectators learn nothing until
                  the outcome is decrypted.
                </p>
              )}

              {duel.state === 1 && isPlayer && (
                <>
                  <div className="submission-status">
                    <span className={submitted.me ? 'sub done' : 'sub'}>
                      <LockIcon /> You: {submitted.me ? 'move encrypted & submitted' : 'not submitted yet'}
                    </span>
                    <span className={submitted.opponent ? 'sub done' : 'sub'}>
                      <LockIcon /> Opponent ({shortAddr(opponentAddr)}):{' '}
                      {submitted.opponent ? 'move encrypted & submitted' : 'still choosing…'}
                    </span>
                  </div>

                  {myTurnToMove ? (
                    <>
                      <MoveCards selected={selectedMove} onSelect={setSelectedMove} disabled={!!busy} />
                      <div className="action-row">
                        <button
                          className="btn btn-primary btn-big"
                          disabled={selectedMove === null || !!busy || wrongNetwork}
                          onClick={submitMove}
                        >
                          <LockIcon /> Encrypt &amp; submit move
                        </button>
                      </div>
                      <p className="muted center small">
                        Your move is encrypted in this browser before it is sent. The chain only
                        ever sees a ciphertext handle.
                      </p>
                    </>
                  ) : submitted.me && !submitted.opponent ? (
                    <p className="waiting center">
                      <span className="spinner" /> Your encrypted move is locked in
                      {myMoveRound && myMoveRound.round === duel.round
                        ? ` (${MOVES[myMoveRound.move].name} — visible only to you)`
                        : ''}
                      . Waiting for your opponent…
                    </p>
                  ) : null}

                  {bothSubmitted && (
                    <div className="action-row">
                      <button className="btn btn-primary btn-big" disabled={!!busy || wrongNetwork} onClick={resolveRound}>
                        Resolve round (FHE)
                      </button>
                      <p className="muted center small">
                        Both moves are in. Anyone can trigger resolution — the contract compares
                        the ciphertexts without decrypting them.
                      </p>
                    </div>
                  )}
                </>
              )}

              {duel.state === 2 && (
                <div className="action-row">
                  <p className="center">
                    The encrypted outcome is ready. Decrypt it publicly and finalize the round —
                    the contract verifies the decryption proof on-chain.
                  </p>
                  <button className="btn btn-primary btn-big" disabled={!!busy || !account || wrongNetwork} onClick={decryptAndFinalize}>
                    Decrypt outcome &amp; finalize
                  </button>
                  {!account && <p className="muted center small">Connect a wallet to finalize (anyone can).</p>}
                </div>
              )}

              {duel.state === 3 && (
                <div className="winner-screen">
                  <div className="trophy" aria-hidden>
                    <svg width="64" height="64" viewBox="0 0 48 48" fill="none" stroke="#f5c542" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14 6 h20 v10 a10 10 0 0 1 -20 0 z" />
                      <path d="M14 10 H7 a7 7 0 0 0 8 7 M34 10 h7 a7 7 0 0 1 -8 7" />
                      <path d="M24 26 v7 M15 40 h18 M18 33 h12 l1 7 H17 z" />
                    </svg>
                  </div>
                  <h3>{isPlayer ? (iWon ? 'Victory — the shadows are yours' : 'Defeat — the shadow wins this time') : 'Match finished'}</h3>
                  <p className="muted">
                    Winner: {shortAddr(duel.winner)} · Final score {duel.score1} – {duel.score2}
                  </p>
                  <button className="btn btn-primary btn-big" onClick={playAgain}>Play again</button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Practice game (local bot, same matrix)                              */
/* ------------------------------------------------------------------ */

type PracticeRound = { round: number; me: number; bot: number; outcome: 0 | 1 | 2 };

function PracticeGame({ pushLog }: { pushLog: (t: string, k?: LogEntry['kind']) => void }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [phase, setPhase] = useState<'pick' | 'encrypting' | 'reveal' | 'finished'>('pick');
  const [scores, setScores] = useState({ me: 0, bot: 0 });
  const [round, setRound] = useState(1);
  const [reveal, setReveal] = useState<PracticeRound | null>(null);
  const [history, setHistory] = useState<PracticeRound[]>([]);
  const timer = useRef<number | null>(null);

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  const play = () => {
    if (selected === null || phase !== 'pick') return;
    const myMove = selected;
    setPhase('encrypting');
    // Simulate the encrypt -> resolve -> decrypt beat of the real flow.
    timer.current = window.setTimeout(() => {
      // Bot: mostly random, occasionally counters your most-played move.
      let botMove = Math.floor(Math.random() * 3);
      if (history.length >= 2 && Math.random() < 0.45) {
        const counts = [0, 0, 0];
        history.forEach((h) => { counts[h.me] += 1; });
        const favourite = counts.indexOf(Math.max(...counts));
        botMove = (favourite + 1) % 3; // the move that beats your favourite
      }
      const outcome = judge(myMove, botMove);
      const entry: PracticeRound = { round, me: myMove, bot: botMove, outcome };
      const next = {
        me: scores.me + (outcome === 1 ? 1 : 0),
        bot: scores.bot + (outcome === 2 ? 1 : 0),
      };
      setReveal(entry);
      setHistory((h) => [...h, entry]);
      setScores(next);
      const finished = next.me >= WIN_TARGET || next.bot >= WIN_TARGET;
      setPhase(finished ? 'finished' : 'reveal');
      pushLog(
        `Practice round ${round}: you ${MOVES[myMove].name} vs bot ${MOVES[botMove].name} — ${
          outcome === 0 ? 'draw' : outcome === 1 ? 'you win the round' : 'bot wins the round'
        }.`,
        outcome === 1 ? 'ok' : 'info',
      );
    }, 1100);
  };

  const nextRound = () => {
    setRound((r) => r + 1);
    setSelected(null);
    setReveal(null);
    setPhase('pick');
  };

  const rematch = () => {
    setScores({ me: 0, bot: 0 });
    setRound(1);
    setHistory([]);
    setReveal(null);
    setSelected(null);
    setPhase('pick');
  };

  const revealText = useMemo(() => {
    if (!reveal) return '';
    if (reveal.outcome === 0) return `Both chose ${MOVES[reveal.me].name} — draw. No score.`;
    const winnerMove = reveal.outcome === 1 ? reveal.me : reveal.bot;
    const loserMove = reveal.outcome === 1 ? reveal.bot : reveal.me;
    return `${MOVES[winnerMove].name} beats ${MOVES[loserMove].name} — ${reveal.outcome === 1 ? 'you take' : 'the bot takes'} the round.`;
  }, [reveal]);

  return (
    <section className="card-panel">
      <div className="practice-head">
        <h2>Practice duel <span className="tag">local bot · no wallet</span></h2>
        <p className="muted">
          Same matrix, same first-to-{WIN_TARGET} match as on-chain. In the real game your move
          would be FHE-encrypted before the bot — or anyone — could react to it.
        </p>
      </div>

      <ScoreBoard leftName="You" rightName="Shadow Bot" leftScore={scores.me} rightScore={scores.bot} round={round} />

      {phase === 'finished' ? (
        <div className="winner-screen">
          <div className="trophy" aria-hidden>
            <svg width="64" height="64" viewBox="0 0 48 48" fill="none" stroke={scores.me >= WIN_TARGET ? '#f5c542' : '#8b7cf6'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 6 h20 v10 a10 10 0 0 1 -20 0 z" />
              <path d="M14 10 H7 a7 7 0 0 0 8 7 M34 10 h7 a7 7 0 0 1 -8 7" />
              <path d="M24 26 v7 M15 40 h18 M18 33 h12 l1 7 H17 z" />
            </svg>
          </div>
          <h3>{scores.me >= WIN_TARGET ? 'Victory — you out-read the shadow' : 'The Shadow Bot wins this match'}</h3>
          {reveal && <p className="muted">{revealText}</p>}
          <p className="muted">Final score {scores.me} – {scores.bot} over {history.length} rounds.</p>
          <button className="btn btn-primary btn-big" onClick={rematch}>Play again</button>
        </div>
      ) : (
        <>
          <div className="arena">
            <div className={`arena-slot${phase === 'reveal' && reveal?.outcome === 1 ? ' won' : ''}`}>
              <span className="arena-label">You</span>
              {phase === 'encrypting' && selected !== null ? (
                <div className="sealed-card"><LockIcon /><span>Encrypting…</span></div>
              ) : phase === 'reveal' && reveal ? (
                <div className="revealed-card" style={{ ['--accent' as string]: MOVES[reveal.me].color }}>
                  <MoveIcon move={reveal.me} size={52} />
                  <span>{MOVES[reveal.me].name}</span>
                </div>
              ) : (
                <div className="sealed-card dim"><span>{selected === null ? 'Pick a card' : MOVES[selected].name}</span></div>
              )}
            </div>
            <div className="arena-vs">VS</div>
            <div className={`arena-slot${phase === 'reveal' && reveal?.outcome === 2 ? ' won' : ''}`}>
              <span className="arena-label">Shadow Bot</span>
              {phase === 'reveal' && reveal ? (
                <div className="revealed-card" style={{ ['--accent' as string]: MOVES[reveal.bot].color }}>
                  <MoveIcon move={reveal.bot} size={52} />
                  <span>{MOVES[reveal.bot].name}</span>
                </div>
              ) : (
                <div className="sealed-card"><LockIcon /><span>Move sealed</span></div>
              )}
            </div>
          </div>

          {phase === 'reveal' && reveal ? (
            <div className="action-row">
              <p className="outcome-banner">{revealText}</p>
              <button className="btn btn-primary btn-big" onClick={nextRound}>Next round</button>
            </div>
          ) : (
            <>
              <MoveCards selected={selected} onSelect={setSelected} disabled={phase !== 'pick'} />
              <div className="action-row">
                <button className="btn btn-primary btn-big" disabled={selected === null || phase !== 'pick'} onClick={play}>
                  <LockIcon /> {phase === 'encrypting' ? 'Encrypting move…' : 'Seal & play move'}
                </button>
              </div>
            </>
          )}
        </>
      )}

      {history.length > 0 && (
        <div className="history">
          <h3>Round history</h3>
          <ul>
            {[...history].reverse().map((h) => (
              <li key={h.round}>
                <span>R{h.round}</span>
                <span>You: {MOVES[h.me].name}</span>
                <span>Bot: {MOVES[h.bot].name}</span>
                <strong>{h.outcome === 0 ? 'Draw' : h.outcome === 1 ? 'You +1' : 'Bot +1'}</strong>
              </li>
            ))}
          </ul>
          <button className="btn btn-ghost" onClick={rematch}>Reset match</button>
        </div>
      )}
    </section>
  );
}
