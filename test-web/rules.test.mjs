import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outcomeForPractice, parseDuelId, rivalMove, roundPoints } from '../web/rules.mjs';

test('practice predicts all nine moves the same way as the contract', () => {
  const expected = [[0, 1, 2], [2, 0, 1], [1, 2, 0]];
  expected.forEach((row, host) => row.forEach((outcome, guest) => assert.equal(outcomeForPractice(host, guest), outcome)));
});

test('the practice rival respects its single trap inventory', () => {
  assert.equal(rivalMove([], false), 1);
  assert.equal(rivalMove([{ host: 0 }], false), 2);
  assert.equal(rivalMove([{ host: 0 }], true), 1);
});

test('round three alone pays double', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(roundPoints), [1, 1, 2, 1, 1]);
});

test('invite links accept only positive uint256 duel IDs', () => {
  const max = (2n ** 256n - 1n).toString();
  assert.equal(parseDuelId('3'), 3n);
  assert.equal(parseDuelId(max), BigInt(max));
  for (const invalid of ['', '-1', '0', '1e8', '1.5', ' 1', undefined, (2n ** 256n).toString()]) assert.equal(parseDuelId(invalid), null);
});
