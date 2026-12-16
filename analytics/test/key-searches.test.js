// Key search matching (lib/weekly-rankings.js). The weekly and the monthly
// report (lib/report-data.js) both use these rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKeySearch, keySearchesOf, phraseMatches, matchesKeySearch, brandMatcher, scoreKeywords } from '../lib/weekly-rankings.js';
import { isJunkSearch } from '../lib/report-data.js';

test('a key search is tidied, and [brackets] or "quotes" make it exact', () => {
  assert.deepEqual(parseKeySearch('  Man   TGE '), { keyword: 'man tge', exact: false });
  assert.deepEqual(parseKeySearch('[man tge]'), { keyword: 'man tge', exact: true });
  assert.deepEqual(parseKeySearch('"man tge"'), { keyword: 'man tge', exact: true });
  assert.equal(parseKeySearch('   '), null);
});

test('the key search list splits on commas and new lines and drops repeats', () => {
  const site = { target_keywords: 'man tge, MAN TGE\nvan hire; [man tge]' };
  assert.deepEqual(keySearchesOf(site), [
    { keyword: 'man tge', exact: false },
    { keyword: 'van hire', exact: false },
    { keyword: 'man tge', exact: true },
  ]);
});

test('a longer search that contains the whole phrase still counts', () => {
  assert.ok(phraseMatches('man tge for sale burnley', 'man tge burnley'));
  assert.ok(phraseMatches('burnley man tge', 'man tge burnley'));
});

test('plurals and filler words do not stop a match', () => {
  assert.ok(phraseMatches('used vans near me', 'used van'));
  assert.ok(phraseMatches('van hire derby', 'van hire in derby'));
});

test('matching is on whole words, not parts of words', () => {
  assert.equal(phraseMatches('caravan hire', 'van hire'), false);
  assert.equal(phraseMatches('man tge', 'man tge burnley'), false);
  assert.equal(phraseMatches('anything', 'for the'), false);
});

test('an exact key search takes only the search itself', () => {
  const exact = { keyword: 'man tge', exact: true };
  assert.ok(matchesKeySearch('Man  TGE', exact));
  assert.equal(matchesKeySearch('man tge for sale', exact), false);
  assert.ok(matchesKeySearch('man tge for sale', 'man tge'));
});

test('brand searches are spotted, with a small typo allowed', () => {
  const isBrand = brandMatcher({ client_name: 'Steadplan', domain: 'www.steadplan.co.uk' });
  assert.ok(isBrand('steadplan vans'));
  assert.ok(isBrand('stead plan burnley'));
  assert.ok(isBrand('steadplann'));
  assert.equal(isBrand('man tge burnley'), false);
});

test('a very short business name is never treated as a brand', () => {
  const isBrand = brandMatcher({ client_name: 'IWPG', domain: 'iwpg.co.uk' });
  assert.equal(isBrand('iwpg'), false);
});

test('a search naming the business is kept out of the other key searches', () => {
  const isBrand = brandMatcher({ client_name: 'Steadplan', domain: 'steadplan.co.uk' });
  const cur = [
    { query: 'man tge', clicks: 2, impressions: 100, position: 12 },
    { query: 'steadplan man tge', clicks: 9, impressions: 100, position: 1 },
  ];
  const [row] = scoreKeywords({ keywords: ['man tge'], isBrand, cur, prev: [] });
  assert.equal(row.position, 12);
  assert.equal(row.clicks, 2);
});

test('a key search position is the average weighted by times shown', () => {
  const cur = [
    { query: 'van hire', clicks: 1, impressions: 90, position: 10 },
    { query: 'van hire derby', clicks: 1, impressions: 10, position: 20 },
  ];
  const prev = [{ query: 'van hire', clicks: 0, impressions: 50, position: 14 }];
  const [row] = scoreKeywords({ keywords: ['van hire'], isBrand: () => false, cur, prev });
  assert.equal(row.position, 11);
  assert.equal(row.prevPosition, 14);
  assert.equal(row.movement, 3); // positive means it moved up the page
  assert.equal(row.impressions, 100);
});

test('a key search nobody was shown for has no position', () => {
  const [row] = scoreKeywords({ keywords: ['skip hire'], isBrand: () => false, cur: [], prev: [] });
  assert.equal(row.position, null);
  assert.equal(row.movement, null);
});

test('the key search for the business\'s own name is marked as brand', () => {
  const isBrand = brandMatcher({ client_name: 'Steadplan', domain: 'steadplan.co.uk' });
  const rows = scoreKeywords({ keywords: ['steadplan', 'man tge'], isBrand, cur: [], prev: [] });
  assert.deepEqual(rows.map(r => r.brand), [true, false]);
});

test('junk searches such as "443" are hidden from the top searches table', () => {
  assert.equal(isJunkSearch('443'), true);
  assert.equal(isJunkSearch('b12'), false);
  assert.equal(isJunkSearch('van hire derby'), false);
});
