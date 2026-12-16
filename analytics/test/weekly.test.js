// The weekly rankings report's counts and checks (lib/weekly-rankings.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { weekWindow, isWeek, onPageOne, weekChange, moveText, findMovers, weeklyCells, weeklyStory, weeklyCheck } from '../lib/weekly-rankings.js';

// A full week of made-up figures in the shape gatherWeeklyRankings returns.
function week(over = {}) {
  return {
    site: { clientName: 'Acme Vans' },
    period: { start: '2026-12-07', end: '2026-12-13', dataEnd: '2026-12-13', days: 7, partial: false },
    search: { clicks: 120, prevClicks: 100, nonBrandClicks: 70, prevNonBrandClicks: 60, brandClicks: 40, privateClicks: 10 },
    keywords: [
      { keyword: 'van hire', position: 3.2, prevPosition: 4.2, movement: 1, impressions: 80, prevImpressions: 70 },
      { keyword: 'van sales', position: 10, prevPosition: 10, movement: 0, impressions: 40, prevImpressions: 40 },
      { keyword: 'used vans', position: 14.6, prevPosition: 12.1, movement: -2.5, impressions: 30, prevImpressions: 30 },
      { keyword: 'minibus hire', position: null, prevPosition: null, movement: null, impressions: 0, prevImpressions: 0 },
    ],
    visits: { organic: 90, prevOrganic: 85 },
    enquiries: { source: 'fathom', count: 6, prevCount: 4, began: null },
    notes: ['Rewrote the van hire page'],
    warnings: [],
    ...over,
  };
}

test('a week is Monday to Sunday', () => {
  assert.ok(isWeek({ start: '2026-12-07', end: '2026-12-13' }));
  assert.equal(isWeek({ start: '2026-12-08', end: '2026-12-14' }), false);
  assert.equal(isWeek({ start: '2026-12-07', end: '2026-12-12' }), false);
});

test('a finished week is set against the whole week before', () => {
  const w = weekWindow('2026-12-07', '2026-12-13', '2026-12-16');
  assert.equal(w.partial, false);
  assert.equal(w.days, 7);
  assert.deepEqual(w.prev, { start: '2026-11-30', end: '2026-12-06' });
});

test('a part week runs to yesterday and is set against the same days', () => {
  const w = weekWindow('2026-12-14', '2026-12-20', '2026-12-17');
  assert.equal(w.partial, true);
  assert.equal(w.dataEnd, '2026-12-16');
  assert.equal(w.days, 3);
  assert.deepEqual(w.prev, { start: '2026-12-07', end: '2026-12-09' });
});

test('a week with no complete day yet cannot be reported', () => {
  assert.throws(() => weekWindow('2026-12-14', '2026-12-20', '2026-12-14'), /no complete day/);
});

test('page one: position 10 is on it, 11 and "not showing" are not', () => {
  assert.equal(onPageOne({ position: 1 }), true);
  assert.equal(onPageOne({ position: 10 }), true);
  assert.equal(onPageOne({ position: 11 }), false);
  assert.equal(onPageOne({ position: null }), false);
});

test('page one means position 10 or better as printed, not 10.5', () => {
  assert.equal(onPageOne({ position: 10.4 }), false);
  assert.equal(onPageOne({ position: 10.1 }), false);
  assert.equal(onPageOne({ position: 10.04 }), true); // prints as 10.0
});

test('small changes read as level, bigger ones as up or down', () => {
  assert.equal(weekChange(104, 100).kind, 'level');   // under 12%
  assert.equal(weekChange(12, 6).kind, 'level');      // under 8 either way
  assert.deepEqual(weekChange(120, 100), { kind: 'up', text: 'Up 20%' });
  assert.deepEqual(weekChange(60, 100), { kind: 'down', text: 'Down 40%' });
  assert.equal(weekChange(40, 20).text, 'Up from 20'); // small numbers show the number, not a percent
  assert.equal(weekChange(5, null), null);
});

test('ranking moves under half a place read as level', () => {
  assert.equal(moveText(0.4).kind, 'level');
  assert.deepEqual(moveText(2.5), { kind: 'up', text: 'Up 2.5' });
  assert.deepEqual(moveText(-3), { kind: 'down', text: 'Down 3' });
  assert.equal(moveText(null), null);
});

test('the story counts key searches on page one out of all of them', () => {
  const s = weeklyStory(week());
  assert.equal(s.total, 4);
  assert.equal(s.showing, 3);
  assert.equal(s.pageOne, 2);
  assert.match(s.standfirst, /page one of Google for 2 of your 4 key searches/);
  assert.match(s.standfirst, /up from 100 last week/);
});

test('the story says so when all, or none, are on page one', () => {
  const all = week({ keywords: [{ keyword: 'van hire', position: 2 }, { keyword: 'van sales', position: 9 }] });
  assert.match(weeklyStory(all).standfirst, /all 2 of your key searches/);
  const none = week({ keywords: [{ keyword: 'van hire', position: 22 }] });
  assert.match(weeklyStory(none).standfirst, /None of your 1 key searches/);
});

test('the story names the biggest climb, the biggest slip and what is not showing', () => {
  const lines = weeklyStory(week()).lines.join('\n');
  assert.match(lines, /40 searched for Acme Vans by name, 70 found you through other searches and 10 came from private searches/);
  assert.match(lines, /Biggest climb: "van hire", up 1\.0 places to position 3\.2/);
  assert.match(lines, /Biggest slip: "used vans", down 2\.5 places to position 14\.6/);
  assert.match(lines, /Not in Google's results yet: "minibus hire"/);
});

test('the business\'s own name is left out of the "x of y on page one" count', () => {
  const w = week();
  w.keywords.push({ keyword: 'acme vans', brand: true, position: 1, prevPosition: 1, movement: 0, impressions: 90, prevImpressions: 90 });
  const s = weeklyStory(w);
  assert.equal(s.total, 4);
  assert.equal(s.pageOne, 2);
  assert.match(s.standfirst, /page one of Google for 2 of your 4 key searches/);
});

test('the headline cells carry the figure and last week\'s beside it', () => {
  const cells = weeklyCells(week());
  assert.equal(cells.length, 4);
  assert.deepEqual(cells.map(c => c.value), ['120', '70', '90', '6']);
  assert.equal(cells[0].sub, '100 last week');
  assert.equal(cells.at(-1).label, 'Enquiries');
});

test('a part week compares with the same days last week', () => {
  const cells = weeklyCells(week({ period: { start: '2026-12-14', end: '2026-12-20', dataEnd: '2026-12-16', days: 3, partial: true } }));
  assert.equal(cells[0].sub, '100 same days last week');
});

test('cells are left out when Analytics or enquiries could not be read', () => {
  assert.equal(weeklyCells(week({ visits: null, enquiries: null })).length, 2);
});

test('the cells say "Clicks from Google" and "Search engine visits in Analytics"', () => {
  const labels = weeklyCells(week()).map(c => c.label);
  assert.ok(labels.includes('Clicks from Google'));
  assert.ok(labels.includes('Search engine visits in Analytics'));
});

test('enquiries that began part way through the week say "Counted from" that day', () => {
  const cells = weeklyCells(week({ enquiries: { source: 'fathom', count: 2, prevCount: null, began: '2026-12-09' } }));
  assert.equal(cells.at(-1).note.text, 'Counted from 9 Dec');
});

test('other searches on the move: needs 10 showings in both weeks', () => {
  const cur = [
    { query: 'transit van lease', impressions: 40, position: 8 },
    { query: 'rare search', impressions: 4, position: 2 },
    { query: 'new this week', impressions: 50, position: 5 },
  ];
  const prev = [
    { query: 'transit van lease', impressions: 30, position: 15 },
    { query: 'rare search', impressions: 3, position: 30 },
  ];
  const m = findMovers(cur, prev, () => false);
  assert.deepEqual(m.up.map(r => r.query), ['transit van lease']);
  assert.equal(m.up[0].movement, 7);
  assert.deepEqual(m.down, []);
});

test('other searches on the move: brand and key searches are left out, top three each way', () => {
  const row = (query, position) => ({ query, impressions: 20, position });
  const cur = [row('acme vans', 1), row('van hire derby', 2), row('a', 5), row('b', 6), row('c', 7), row('d', 8), row('e', 30)];
  const prev = [row('acme vans', 9), row('van hire derby', 9), row('a', 10), row('b', 20), row('c', 9), row('d', 30), row('e', 10)];
  const m = findMovers(cur, prev, q => q.includes('acme'), ['van hire']);
  assert.deepEqual(m.up.map(r => r.query), ['d', 'b', 'a']);
  assert.deepEqual(m.down.map(r => r.query), ['e']);
});

test('other searches on the move: searches judged not relevant are left out and listed', () => {
  const row = (query, position) => ({ query, impressions: 20, position });
  const cur = [row('transit van lease', 5), row('man with a van rochdale', 4)];
  const prev = [row('transit van lease', 9), row('man with a van rochdale', 17)];
  const m = findMovers(cur, prev, () => false, [], q => !q.includes('man with a van'));
  assert.deepEqual(m.up.map(r => r.query), ['transit van lease']);
  assert.deepEqual(m.leftOut, ['man with a van rochdale']);
});

test('a healthy week is not held', () => {
  assert.deepEqual(weeklyCheck(week()).holds, []);
});

test('a collapse in clicks over a full week holds the report', () => {
  const c = weeklyCheck(week({ search: { ...week().search, clicks: 20, prevClicks: 100 } }));
  assert.equal(c.holds.length, 1);
  assert.match(c.holds[0], /fell from 100 to 20/);
});

test('last week\'s notes left in place hold the report', () => {
  const c = weeklyCheck(week(), { staleNotes: true });
  assert.equal(c.holds.length, 1);
  assert.match(c.holds[0], /notes from an earlier week/);
});

test('enquiry tracking that looks stopped holds a full week', () => {
  const quiet = { source: 'ga4', count: 3, prevCount: 2, fathomQuiet: true, fathomPrevCount: 5 };
  assert.equal(weeklyCheck(week({ enquiries: quiet })).holds.length, 1);
});

test('enquiry tracking that looks stopped holds a part week once 3 days are in', () => {
  const quiet = { source: 'ga4', count: 3, prevCount: 2, fathomQuiet: true, fathomPrevCount: 5 };
  const part = days => week({ enquiries: quiet, period: { start: '2026-12-14', end: '2026-12-20', dataEnd: '2026-12-16', days, partial: true } });
  assert.equal(weeklyCheck(part(3)).holds.length, 1);
  assert.equal(weeklyCheck(part(1)).holds.length, 0); // a quiet Monday proves nothing
});
