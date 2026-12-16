// Report periods and send dates (lib/dates.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, daysBetween, periodFor, previousPeriod, nextRunAt } from '../lib/dates.js';

// Run fn with the clock set to midday UTC on the given day.
function on(t, iso) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(`${iso}T12:00:00Z`) });
}
const at = iso => new Date(`${iso}T12:00:00Z`);

test('addDays crosses months, years and leap days', () => {
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('daysBetween counts whole days, including across a clock change', () => {
  assert.equal(daysBetween('2026-11-01', '2026-11-30'), 29);
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2);
});

test('monthly report covers the previous calendar month', t => {
  on(t, '2026-12-03');
  const p = periodFor('monthly');
  assert.deepEqual([p.start, p.end, p.label], ['2026-11-01', '2026-11-30', 'November 2026']);
});

test('monthly report in January covers December of the year before', t => {
  on(t, '2027-01-03');
  const p = periodFor('monthly');
  assert.deepEqual([p.start, p.end], ['2026-12-01', '2026-12-31']);
});

test('weekly report covers the Monday to Sunday before', t => {
  on(t, '2026-12-16'); // a Wednesday
  const p = periodFor('weekly');
  assert.deepEqual([p.start, p.end], ['2026-12-07', '2026-12-13']);
});

test('quarterly report covers the previous quarter', t => {
  on(t, '2027-01-03');
  const p = periodFor('quarterly');
  assert.deepEqual([p.start, p.end], ['2026-10-01', '2026-12-31']);
});

test('a report asked for by hand covers the 30 days to yesterday', t => {
  on(t, '2026-12-16');
  const p = periodFor('monthly', 'requested');
  assert.deepEqual([p.start, p.end], ['2026-11-16', '2026-12-15']);
  assert.equal(daysBetween(p.start, p.end) + 1, 30);
});

test('a 30 day period is compared with the 30 days before it', () => {
  assert.deepEqual(previousPeriod('2026-11-16', '2026-12-15'), { start: '2026-10-17', end: '2026-11-15' });
});

test('a week is compared with the week before', () => {
  assert.deepEqual(previousPeriod('2026-12-07', '2026-12-13'), { start: '2026-11-30', end: '2026-12-06' });
});

// Item 14 of the 16 Dec 2026 list. Remove the todo once that fix is in.
test('a calendar month is compared with the real month before', { todo: 'item 14: previous calendar month' }, () => {
  assert.deepEqual(previousPeriod('2026-11-01', '2026-11-30'), { start: '2026-10-01', end: '2026-10-31' });
  assert.deepEqual(previousPeriod('2026-03-01', '2026-03-31'), { start: '2026-02-01', end: '2026-02-28' });
});

test('monthly reports go out on the 3rd at 07:00', () => {
  assert.equal(nextRunAt('monthly', at('2026-12-02')), '2026-12-03 07:00');
  assert.equal(nextRunAt('monthly', at('2026-12-03')), '2027-01-03 07:00');
  assert.equal(nextRunAt('monthly', at('2026-12-16')), '2027-01-03 07:00');
});

test('weekly reports go out on the next Wednesday at 07:00', () => {
  assert.equal(nextRunAt('weekly', at('2026-12-15')), '2026-12-16 07:00'); // Tuesday
  assert.equal(nextRunAt('weekly', at('2026-12-16')), '2026-12-23 07:00'); // Wednesday: never today
  assert.equal(nextRunAt('weekly', at('2026-12-20')), '2026-12-23 07:00'); // Sunday
});

test('quarterly reports go out on the 3rd of Jan, Apr, Jul and Oct', () => {
  assert.equal(nextRunAt('quarterly', at('2026-12-16')), '2027-01-03 07:00');
  assert.equal(nextRunAt('quarterly', at('2027-01-02')), '2027-01-03 07:00');
  assert.equal(nextRunAt('quarterly', at('2027-01-03')), '2027-04-03 07:00');
});

test('a site with reports switched off has no next send', () => {
  assert.equal(nextRunAt('none'), null);
});
