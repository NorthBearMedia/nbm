// When a Clarity pull counts as a real calendar day (lib/clarity.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { nearMidnight } from '../lib/clarity.js';

test('a pull is on time only in the first 90 minutes of the UK day', () => {
  assert.equal(nearMidnight(new Date('2026-12-16T00:05:00Z')), true);
  assert.equal(nearMidnight(new Date('2026-12-16T01:15:00Z')), true);
  assert.equal(nearMidnight(new Date('2026-12-16T03:40:00Z')), false);
  assert.equal(nearMidnight(new Date('2026-12-16T13:40:00Z')), false);
});

test('in summer the window follows UK clock time, not UTC', () => {
  assert.equal(nearMidnight(new Date('2026-07-01T23:05:00Z')), true);  // 00:05 BST
  assert.equal(nearMidnight(new Date('2026-07-01T00:05:00Z')), true);  // 01:05 BST
  assert.equal(nearMidnight(new Date('2026-07-01T01:05:00Z')), false); // 02:05 BST
});
