import { MOVES, PHASE, ROUND_COUNT, outcomeForPractice, parseDuelId, rivalMove, roundPoints } from './rules.mjs';

const $ = (id) => document.getElementById(id);
const moves = [...document.querySelectorAll('[data-move]')];
const currentUrl = new URL(location.href);
const deploymentPage = currentUrl.searchParams.get('deploy') === '1';
const addressParam = currentUrl.searchParams.get('contract');
let duelId = parseDuelId(currentUrl.searchParams.get('duel'));
let mode = 'practice';
let chain, contract, account, duel, action;
let busy = false;
let refreshing = false;
let chosen = null;
let practice = newPractice();
const sessionTraps = new Set();

function newPractice() {
  return { round: 1, hostScore: 0, guestScore: 0, results: [], hostTrap: false, guestTrap: false, resolved: false };
}

function notice(message = '', isError = false) {
  $('status').textContent = message;
  $('status').dataset.error = String(isError);
  $('status').hidden = !message;
}

function concise(error) {
  const message = error?.shortMessage ?? error?.message ?? String(error);
  return message.length <= 270 ? message : `${message.slice(0, 267)}…`;
}

function submitted(hash) {
  const id = `${hash.slice(0, 8)}…${hash.slice(-4)}`;
  notice(`Transaction ${id} submitted. Waiting for Sepolia confirmation.`);
}

function short(address) {
  return address && address !== chain?.emptyAddress ? `${address.slice(0, 6)}…${address.slice(-4)}` : 'Open seat';
}

function shareUrl(id = duelId, address = contract) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('contract', address);
  if (id !== null) url.searchParams.set('duel', String(id));
  return url;
}

function track(round, rounds) {
  $('round-track').replaceChildren(...Array.from({ length: ROUND_COUNT }, (_, index) => {
    const number = index + 1;
    const result = rounds[index] ?? 0;
    const pip = document.createElement('span');
    const resultLabel = ['Pending', 'Draw', 'Host win', 'Guest win'][result];
    pip.className = `pip ${['', 'draw', 'host', 'guest'][result]}${number === round && result === 0 ? ' active' : ''}${number === 3 ? ' double' : ''}`;
    pip.textContent = String(number);
    pip.title = `Round ${number}: ${resultLabel}${number === 3 ? ', double points' : ''}`;
    pip.setAttribute('aria-label', pip.title);
    return pip;
  }));
}

function trapKey(address = contract, player = account, id = duelId) {
  return `${address}/${player}/${id}`.toLowerCase();
}

function configureRound({ round, history, title, help, label, callback, enabled, showMoves = false, trapSpent = false }) {
  track(round, history);
  $('round-label').textContent = round ? `ROUND ${round} / ${ROUND_COUNT}` : 'DUEL LOBBY';
  $('round-title').textContent = title;
  $('bonus-label').textContent = round === 3 ? 'This round · double points' : 'Round 3 · double points';
  $('bonus-label').hidden = !round;
  $('move-list').hidden = !showMoves;
  $('play-help').textContent = help;
  $('main-action').textContent = label ?? '';
  $('main-action').hidden = !label;
  $('main-action').disabled = busy || !enabled;
  $('trap-caption').textContent = trapSpent ? 'Trap already used' : 'Defeats Strike · once per duel';
  for (const button of moves) {
    const move = Number(button.dataset.move);
    button.disabled = busy || (move === 2 && trapSpent);
    button.setAttribute('aria-pressed', String(move === chosen));
  }
  action = callback;
}

function renderPractice() {
  const { round, results, resolved, hostScore, guestScore, hostTrap } = practice;
  const completed = round === ROUND_COUNT && resolved;
  const last = results.at(-1);
  let title = 'Choose your move';
  let help = 'Learn the rules against a practice rival. No wallet needed.';
  let label = 'Lock move';
  let callback = playPractice;
  if (resolved) {
    const winningSide = hostScore === guestScore ? 0 : hostScore > guestScore ? 1 : 2;
    title = completed ? ['Draw', 'You win the duel', 'Your rival wins'][winningSide]
      : ['Round drawn', 'You win the round', 'Your rival wins the round'][last.outcome];
    help = `You played ${MOVES[last.host]}. Your rival played ${MOVES[last.guest]}.`;
    label = completed ? 'Play again' : 'Next round';
    callback = () => {
      if (completed) practice = newPractice();
      else {
        practice.round++;
        practice.resolved = false;
      }
      chosen = null;
      render();
    };
  }
  $('host-name').textContent = 'You';
  $('guest-name').textContent = 'Sparring rival';
  $('host-state').textContent = resolved ? 'Move resolved' : 'Ready';
  $('guest-state').textContent = resolved ? 'Move resolved' : 'Ready';
  $('host-score').textContent = hostScore;
  $('guest-score').textContent = guestScore;
  configureRound({ round, history: results.map((result) => result.outcome + 1), title, help, label, callback,
    enabled: resolved || chosen !== null, showMoves: !resolved, trapSpent: hostTrap });
}

function playPractice() {
  const guest = rivalMove(practice.results, practice.guestTrap);
  const outcome = outcomeForPractice(chosen, guest);
  const points = roundPoints(practice.round);
  practice.results.push({ host: chosen, guest, outcome });
  practice.hostTrap ||= chosen === 2;
  practice.guestTrap ||= guest === 2;
  if (outcome === 1) practice.hostScore += points;
  if (outcome === 2) practice.guestScore += points;
  practice.resolved = true;
  chosen = null;
  render();
}

function renderChain() {
  const summary = $('contract-meta');
  summary.replaceChildren();
  if (contract) {
    const link = document.createElement('a');
    link.href = `${chain.explorer}/address/${contract}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `Contract ${short(contract)}`;
    summary.append(link);
    if (duelId) summary.append(` · Duel #${duelId}`);
  }
  $('lobby-copy').textContent = contract
    ? 'Create or open a duel. An opponent address reserves the guest seat.'
    : 'A verified build address is required for onchain play. Open a duel invite or use Practice.';
  $('create').disabled = busy || !contract;
  $('join-form').querySelector('button').disabled = busy || !contract;
  if (!duel) return;

  const { host, guest, phase, locked, round, history, winner, deadline, invitedGuest, resultHandle } = duel;
  const isHost = chain.sameAccount(host, account);
  const isGuest = phase !== PHASE.lobby && chain.sameAccount(guest, account);
  $('host-name').textContent = isHost ? 'You · Host' : short(host);
  $('guest-name').textContent = isGuest ? 'You · Guest' : short(guest);
  $('host-state').textContent = locked & 1 ? 'Move locked' : phase === PHASE.choosing ? 'Choosing' : 'Host';
  $('guest-state').textContent = locked & 2 ? 'Move locked' : phase === PHASE.choosing ? 'Choosing' : 'Guest';
  $('host-score').textContent = duel.hostScore;
  $('guest-score').textContent = duel.guestScore;
  $('copy').hidden = false;
  $('copy').disabled = busy;
  $('cancel').hidden = phase !== PHASE.lobby || !isHost;
  $('cancel').disabled = busy;

  const selectedId = duelId;
  const run = (functionName, args) => transact(async (user) => {
    await chain.send(contract, user, functionName, args, submitted);
  });
  const trapSpent = sessionTraps.has(trapKey());
  const config = { round, history, trapSpent, enabled: true };

  if (phase === PHASE.lobby) {
    const reserved = invitedGuest !== chain.emptyAddress;
    const canJoin = !isHost && (!reserved || !account || chain.sameAccount(invitedGuest, account));
    return configureRound({ ...config, title: 'Awaiting a challenger', help: reserved ? `Guest seat reserved for ${short(invitedGuest)}.` : 'Share the invite link so your opponent can join.',
      label: canJoin ? 'Join duel' : '', callback: () => run('joinDuel', [selectedId]) });
  }
  if (phase === PHASE.reveal) {
    return configureRound({ ...config, title: 'Both moves locked', help: 'Publish the verified outcome. The choices stay encrypted.', label: 'Reveal round', callback: () => transact(async (user) => {
      notice('Requesting the result and proof from Zama. If it is still processing, retry after a few seconds.');
      await chain.revealRound(contract, user, selectedId, round, resultHandle, submitted);
    }) });
  }
  if (phase === PHASE.finished || phase === PHASE.cancelled) {
    const title = phase === PHASE.cancelled ? 'Duel cancelled' : winner === chain.emptyAddress ? 'The duel ends in a draw'
      : chain.sameAccount(winner, account) ? 'You win the duel' : `${short(winner)} wins the duel`;
    const roundsPlayed = history.filter(Boolean).length;
    return configureRound({ ...config, title, help: roundsPlayed === ROUND_COUNT ? 'All five outcomes are recorded on Sepolia.' : `Ended after ${roundsPlayed} verified ${roundsPlayed === 1 ? 'round' : 'rounds'}.`, enabled: false });
  }
  if (Date.now() >= deadline * 1000) {
    return configureRound({ ...config, title: 'Turn timer expired', help: 'Settle the timeout to close the duel.', label: 'Settle timeout', callback: () => run('settleTimeout', [selectedId]) });
  }
  const time = new Date(deadline * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const yourLock = isHost ? locked & 1 : isGuest ? locked & 2 : false;
  const previous = history[round - 2];
  const recap = previous ? ` Last round: ${['', 'draw', 'host won', 'guest won'][previous]}.` : '';
  if (yourLock || (account && !isHost && !isGuest)) {
    return configureRound({ ...config, title: yourLock ? 'Your move is locked' : 'Watching the duel', help: `Lock deadline ${time}.${recap}`, enabled: false });
  }
  if (!account) {
    return configureRound({ ...config, title: 'Round in progress', help: `Lock deadline ${time}.${recap}`, label: 'Connect wallet', callback: requestWallet });
  }
  return configureRound({ ...config, title: 'Choose your move', help: `Lock deadline ${time}.${recap}`, label: 'Encrypt & lock', enabled: chosen !== null, showMoves: true,
    callback: () => {
      const move = chosen;
      return transact(async (user) => {
        notice('Encrypting your move in this browser. Wallet approval follows.');
        await chain.lockMove(contract, user, selectedId, round, move, submitted);
        if (move === 2) sessionTraps.add(trapKey(contract, user, selectedId));
        chosen = null;
      });
    } });
}

function render() {
  $('practice-tab').setAttribute('aria-pressed', String(mode === 'practice'));
  $('sepolia-tab').setAttribute('aria-pressed', String(mode === 'sepolia'));
  $('arena-mode').textContent = mode === 'practice' ? 'Practice mode' : 'Ethereum Sepolia';
  $('lobby').hidden = mode !== 'sepolia';
  $('deploy-panel').hidden = mode !== 'sepolia' || !deploymentPage;
  $('deploy').disabled = busy;
  $('duel').hidden = mode !== 'practice' && !duel;
  $('wallet').textContent = account ? short(account) : 'Connect wallet';
  $('wallet').disabled = busy;
  $('copy').hidden = true;
  $('cancel').hidden = true;
  if (mode === 'practice') renderPractice();
  else renderChain();
}

async function refresh(showError = true) {
  const id = duelId;
  const address = contract;
  if (!address || id === null || mode !== 'sepolia') return;
  if (!showError && (refreshing || busy)) return;
  refreshing = true;
  try {
    const next = await chain.readDuel(address, id);
    if (address !== contract || id !== duelId || mode !== 'sepolia') return;
    if (next.round !== duel?.round || next.phase !== duel?.phase) chosen = null;
    duel = next;
    render();
  } catch (error) {
    if (showError && id === duelId) notice(concise(error), true);
  } finally {
    refreshing = false;
  }
}

async function setMode(target) {
  if (busy) return;
  notice();
  chosen = null;
  mode = target;
  if (mode === 'sepolia' && !chain) {
    try {
      chain = await import('./chain.mjs');
      contract = chain.parseAddress(addressParam) ?? chain.parseAddress(window.SHADOW_DUEL_CONTRACT);
      window.ethereum?.on?.('accountsChanged', ([next]) => {
        account = chain.parseAddress(next);
        chosen = null;
        render();
      });
    } catch (error) {
      notice(concise(error), true);
      mode = 'practice';
    }
  }
  render();
  await refresh();
}

async function transact(task, successMessage = 'Confirmed on Sepolia.') {
  if (busy) return;
  busy = true;
  notice();
  render();
  try {
    account ??= await chain.connectWallet();
    await task(account);
    notice(successMessage);
    await refresh();
  } catch (error) {
    notice(concise(error), true);
  } finally {
    busy = false;
    render();
  }
}

async function requestWallet() {
  if (!chain) await setMode('sepolia');
  if (!chain) return;
  await transact(async () => { account = await chain.connectWallet(); }, 'Sepolia wallet connected.');
}

$('practice-tab').addEventListener('click', () => void setMode('practice'));
$('sepolia-tab').addEventListener('click', () => void setMode('sepolia'));
$('wallet').addEventListener('click', () => void requestWallet());
$('main-action').addEventListener('click', () => void action?.());
for (const button of moves) button.addEventListener('click', () => {
  chosen = Number(button.dataset.move);
  render();
});
$('create-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const raw = $('invitee').value.trim();
  const invite = raw ? chain.parseAddress(raw) : chain.emptyAddress;
  if (!invite) return notice('Enter a valid Ethereum opponent address or leave it blank.', true);
  void transact(async (user) => {
    duelId = await chain.createDuel(contract, user, invite, submitted);
    duel = undefined;
    $('duel-id').value = String(duelId);
    history.replaceState(null, '', shareUrl());
  }, 'Duel created. Copy the invite for your opponent.');
});
$('join-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const id = parseDuelId($('duel-id').value);
  if (id === null) return notice('Enter a valid positive duel number.', true);
  duelId = id;
  chosen = null;
  duel = undefined;
  history.replaceState(null, '', shareUrl());
  notice();
  render();
  void refresh();
});
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(String(shareUrl()));
    notice('Invite link copied.');
  } catch {
    notice(`Copy this invite link: ${shareUrl()}`);
  }
});
$('cancel').addEventListener('click', () => void transact(async (user) => {
  await chain.send(contract, user, 'cancelLobby', [duelId], submitted);
}));
$('deploy').addEventListener('click', () => void transact(async (user) => {
  $('deploy').hidden = true;
  let sent = false;
  try {
    const receipt = await chain.deploy(user, (hash) => {
      sent = true;
      $('tx-link').href = `${chain.explorer}/tx/${hash}`;
      $('tx-link').hidden = false;
      submitted(hash);
    });
    $('game-link').href = shareUrl(null, receipt.contractAddress);
    $('game-link').textContent = `Play at ${short(receipt.contractAddress)}`;
    $('game-link').hidden = false;
  } catch (error) {
    // If a tx was broadcast, use its receipt link before initiating another deployment.
    $('deploy').hidden = sent;
    throw error;
  }
}, 'Deployment confirmed. Open the game link to use this contract.'));

if (duelId) $('duel-id').value = String(duelId);
render();
if (addressParam || deploymentPage || window.SHADOW_DUEL_CONTRACT) void setMode('sepolia');
setInterval(() => { if (duelId !== null) void refresh(false); }, 5500);
setInterval(() => {
  if (mode === 'sepolia' && duel?.phase === PHASE.choosing && Date.now() >= duel.deadline * 1000) render();
}, 1000);
