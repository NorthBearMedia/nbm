// Google Search Console API — search rankings, clicks and impressions.
// Accepts either a URL-prefix property ("https://example.com/") or a
// domain property ("sc-domain:example.com").
//
// Reads always delegate as the owner (explicit "Search Console reader"
// setting, falling back to norton@ — the same default every WRITE path in
// ops.js already uses to verify/register properties). Without this
// fallback, a property registered via delegated auth (which works because
// the owner already has access in his own Search Console) would then fail
// every read with "insufficient permission", because the bare robot
// service account was never individually granted that specific property —
// a real bug that broke every newly onboarded site until a human noticed
// and manually granted the robot. Domain-wide delegation covers every
// property the owner can see, so this needs no per-site grant, ever.
import { googleRequest } from './google.js';
import { getGscReaderEmail } from './runtime-config.js';

export function gscAuth() {
  return { scopes: ['https://www.googleapis.com/auth/webmasters.readonly'], subject: getGscReaderEmail() || 'norton@northbearmedia.co.uk' };
}

async function query(siteUrl, body) {
  return googleRequest({
    url: `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    method: 'POST',
    data: body,
  }, gscAuth());
}

export async function fetchSummary(siteUrl, start, end) {
  const data = await query(siteUrl, { startDate: start, endDate: end, dimensions: [], rowLimit: 1 });
  const row = data.rows?.[0];
  return {
    clicks: row?.clicks || 0,
    impressions: row?.impressions || 0,
    ctr: row?.ctr || 0,
    position: row?.position || 0,
  };
}

export async function fetchTopQueries(siteUrl, start, end, limit = 10) {
  const data = await query(siteUrl, {
    startDate: start, endDate: end,
    dimensions: ['query'],
    rowLimit: limit,
  });
  return (data.rows || []).map(r => ({
    query: r.keys[0],
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: r.ctr,
    position: r.position,
  }));
}

// Which pages Google sent people to, most clicked first.
export async function fetchTopPages(siteUrl, start, end, limit = 25) {
  const data = await query(siteUrl, { startDate: start, endDate: end, dimensions: ['page'], rowLimit: limit });
  return (data.rows || []).map(r => ({
    page: r.keys[0],
    clicks: r.clicks,
    impressions: r.impressions,
    position: r.position,
  }));
}

// Clicks and impressions per calendar month, for the report's long-view
// chart. Search Console has no month dimension, so the daily rows (at
// most about 400 for a year) are summed here.
export async function fetchMonthly(siteUrl, start, end) {
  const data = await query(siteUrl, { startDate: start, endDate: end, dimensions: ['date'], rowLimit: 500 });
  const by = new Map();
  for (const r of data.rows || []) {
    const month = String(r.keys[0]).slice(0, 7);
    const m = by.get(month) || { month, clicks: 0, impressions: 0 };
    m.clicks += r.clicks || 0;
    m.impressions += r.impressions || 0;
    by.set(month, m);
  }
  return [...by.values()].sort((a, b) => a.month.localeCompare(b.month));
}

// Every row for a period, for the weekly rankings report. Asks for fresh
// data as well as settled data (dataState 'all'), so a week that ended
// three days ago is complete, and pages through the result 5,000 rows at
// a time. dimensions [] gives the one totals row, which also counts the
// searches Google keeps private and never lists by name.
export async function fetchRows(siteUrl, start, end, dimensions = []) {
  const out = [];
  for (let startRow = 0; startRow < 50_000; startRow += 5000) {
    const data = await query(siteUrl, { startDate: start, endDate: end, dimensions, rowLimit: 5000, startRow, dataState: 'all' });
    const rows = data.rows || [];
    for (const r of rows) {
      const row = { clicks: r.clicks || 0, impressions: r.impressions || 0, position: r.position || 0 };
      dimensions.forEach((d, i) => { row[d] = r.keys?.[i]; });
      out.push(row);
    }
    if (rows.length < 5000 || !dimensions.length) break;
  }
  return out;
}

// Hour by hour, for the Google watch page. Google publishes these about
// six hours behind, in Pacific time, for the last ten days, and says
// which hour is the first that is still being counted. Returns { rows:
// [{ at, clicks, impressions, position }], firstIncompleteHour }, oldest
// first, where `at` is the start of the hour as Google gave it (an ISO
// time with its offset). Google's reference writes the marker's name two
// ways, so both are read.
export async function fetchHours(siteUrl, start, end) {
  const data = await query(siteUrl, { startDate: start, endDate: end, dimensions: ['hour'], rowLimit: 5000, dataState: 'hourly_all' });
  const rows = (data.rows || [])
    .map(r => ({ at: String(r.keys?.[0] || ''), clicks: r.clicks || 0, impressions: r.impressions || 0, position: r.position || 0 }))
    .filter(r => !Number.isNaN(Date.parse(r.at)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { rows, firstIncompleteHour: data.metadata?.firstIncompleteHour || data.metadata?.first_incomplete_hour || null };
}

// Day by day totals, private searches included, with the first day Google
// is still counting: figures for that day and any after it can still rise.
// The days are Google's own, on Pacific time, and the day still running
// comes back as a row of noughts. Returns { rows: [{ date, clicks,
// impressions, position }], firstIncompleteDate }.
export async function fetchDays(siteUrl, start, end) {
  const data = await query(siteUrl, { startDate: start, endDate: end, dimensions: ['date'], rowLimit: 5000, dataState: 'all' });
  const rows = (data.rows || [])
    .map(r => ({ date: String(r.keys?.[0] || ''), clicks: r.clicks || 0, impressions: r.impressions || 0, position: r.position || 0 }))
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date))
    .sort((a, b) => a.date.localeCompare(b.date));
  return { rows, firstIncompleteDate: data.metadata?.firstIncompleteDate || data.metadata?.first_incomplete_date || null };
}

export async function testConnection(siteUrl) {
  await query(siteUrl, { startDate: '2024-01-01', endDate: '2024-01-02', dimensions: [], rowLimit: 1 });
  return true;
}
