export const ROUND_COUNT = 5;
export const MOVES = ['Strike', 'Guard', 'Trap'];
export const PHASE = Object.freeze({ lobby: 0, choosing: 1, reveal: 2, finished: 3, cancelled: 4 });

export function roundPoints(round) {
  return round === 3 ? 2 : 1;
}

export function outcomeForPractice(host, guest) {
  if (host === guest) return 0;
  return (host + 1) % MOVES.length === guest ? 1 : 2;
}

export function rivalMove(results, trapUsed) {
  // Start with Guard and respond to the last revealed practice move.
  const previous = results.at(-1);
  if (!previous) return 1;
  const counter = (previous.host + MOVES.length - 1) % MOVES.length;
  return counter === 2 && trapUsed ? 1 : counter;
}

export function parseDuelId(value) {
  if (!/^\d{1,78}$/.test(value ?? '')) return null;
  const id = BigInt(value);
  return id > 0n && id < 2n ** 256n ? id : null;
}
