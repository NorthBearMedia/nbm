// Google Analytics 4 Data API (v1beta). Live queries — GA4 keeps the
// history, so nothing needs caching in our database.
import { googleRequest } from './google.js';

async function runReport(propertyId, body) {
  return googleRequest({
    url: `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`,
    method: 'POST',
    data: body,
  });
}

const OVERVIEW_METRICS = [
  'sessions', 'totalUsers', 'newUsers', 'screenPageViews',
  'engagementRate', 'averageSessionDuration',
];

function metricRow(report) {
  const row = report.rows?.[0];
  const out = {};
  OVERVIEW_METRICS.forEach((m, i) => { out[m] = Number(row?.metricValues?.[i]?.value || 0); });
  return out;
}

export async function fetchOverview(propertyId, start, end) {
  const report = await runReport(propertyId, {
    dateRanges: [{ startDate: start, endDate: end }],
    metrics: OVERVIEW_METRICS.map(name => ({ name })),
  });
  return metricRow(report);
}

export async function fetchTimeseries(propertyId, start, end) {
  const report = await runReport(propertyId, {
    dateRanges: [{ startDate: start, endDate: end }],
    dimensions: [{ name: 'date' }],
    metrics: [{ name: 'sessions' }, { name: 'totalUsers' }],
    orderBys: [{ dimension: { dimensionName: 'date' } }],
    limit: 400,
    // Without this GA omits zero-visit days entirely, so the daily chart
    // silently skips quiet days and distorts the shape of the line.
    keepEmptyRows: true,
  });
  return (report.rows || []).map(r => ({
    date: r.dimensionValues[0].value.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3'),
    sessions: Number(r.metricValues[0].value),
    users: Number(r.metricValues[1].value),
  }));
}

export async function fetchTopPages(propertyId, start, end, limit = 10) {
  const report = await runReport(propertyId, {
    dateRanges: [{ startDate: start, endDate: end }],
    dimensions: [{ name: 'pagePath' }, { name: 'pageTitle' }],
    metrics: [{ name: 'screenPageViews' }, { name: 'sessions' }],
    orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
    limit,
  });
  return (report.rows || []).map(r => ({
    path: r.dimensionValues[0].value,
    title: r.dimensionValues[1].value,
    views: Number(r.metricValues[0].value),
    sessions: Number(r.metricValues[1].value),
  }));
}

// Sessions per calendar month, for the report's long-view chart.
export async function fetchMonthly(propertyId, start, end) {
  const report = await runReport(propertyId, {
    dateRanges: [{ startDate: start, endDate: end }],
    dimensions: [{ name: 'yearMonth' }],
    metrics: [{ name: 'sessions' }],
    orderBys: [{ dimension: { dimensionName: 'yearMonth' } }],
    limit: 24,
  });
  return (report.rows || []).map(r => ({
    month: r.dimensionValues[0].value.replace(/(\d{4})(\d{2})/, '$1-$2'),
    visits: Number(r.metricValues[0].value),
  }));
}

export async function fetchChannels(propertyId, start, end, limit = 8) {
  const report = await runReport(propertyId, {
    dateRanges: [{ startDate: start, endDate: end }],
    dimensions: [{ name: 'sessionDefaultChannelGroup' }],
    metrics: [{ name: 'sessions' }],
    orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
    limit,
  });
  return (report.rows || []).map(r => ({
    channel: r.dimensionValues[0].value,
    sessions: Number(r.metricValues[0].value),
  }));
}

export async function fetchDevices(propertyId, start, end) {
  const report = await runReport(propertyId, {
    dateRanges: [{ startDate: start, endDate: end }],
    dimensions: [{ name: 'deviceCategory' }],
    metrics: [{ name: 'sessions' }],
    orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
  });
  return (report.rows || []).map(r => ({
    device: r.dimensionValues[0].value,
    sessions: Number(r.metricValues[0].value),
  }));
}

// Session sources by raw referrer host ("chatgpt.com", "google",
// "perplexity.ai"), the input for counting visits from AI assistants.
export async function fetchSources(propertyId, start, end, limit = 250) {
  const report = await runReport(propertyId, {
    dateRanges: [{ startDate: start, endDate: end }],
    dimensions: [{ name: 'sessionSource' }],
    metrics: [{ name: 'sessions' }],
    orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
    limit,
  });
  return (report.rows || []).map(r => ({
    source: r.dimensionValues[0].value,
    sessions: Number(r.metricValues[0].value),
  }));
}

// The weekly rankings report: this week and last week in one request
// each. Returns visits that arrived from a search engine (the Organic
// Search channel) and key events by name, as { cur, prev } pairs.
//
// Read as the robot first, like every other report. A property the robot
// was never added to is then read as the owner (the same delegated,
// read-only access Search Console uses), so a site whose Analytics the
// owner can open works without anyone granting anything. When both are
// refused the error names the two addresses, so the owner knows exactly
// who needs access.
//
// since: a date well before both weeks. Key events are then also added up
// from that date to the end of this week ("recent"), which is how a
// property that has no key events set up at all is told apart from one
// that simply had a week without any.
export async function fetchWeekPair(propertyId, cur, prev, { owner = '', since = '' } = {}) {
  const dateRanges = [{ startDate: cur.start, endDate: cur.end, name: 'cur' }, { startDate: prev.start, endDate: prev.end, name: 'prev' }];
  const eventRanges = since ? [...dateRanges, { startDate: since, endDate: cur.end, name: 'recent' }] : dateRanges;
  const bodies = [
    { dateRanges, dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }], limit: 100 },
    { dateRanges: eventRanges, dimensions: [{ name: 'eventName' }], metrics: [{ name: 'keyEvents' }], limit: 250 },
  ];
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;
  const run = auth => Promise.all(bodies.map(data => googleRequest({ url, method: 'POST', data }, auth)));
  let reports;
  try {
    reports = await run(undefined);
  } catch (err) {
    if (!owner) throw err;
    try {
      reports = await run({ scopes: ['https://www.googleapis.com/auth/analytics.readonly'], subject: owner });
    } catch (second) {
      throw new Error(`as the robot: ${String(err.message || err).slice(0, 140)}; as ${owner}: ${String(second.message || second).slice(0, 140)}`);
    }
  }
  // With more than one date range Google adds a "dateRange" column to
  // every row.
  const table = rep => {
    const at = (rep.dimensionHeaders || []).findIndex(h => h.name === 'dateRange');
    return (rep.rows || []).map(r => ({
      name: r.dimensionValues?.[0]?.value || '',
      range: r.dimensionValues?.[at < 0 ? 1 : at]?.value || 'cur',
      value: Number(r.metricValues?.[0]?.value || 0),
    }));
  };
  const sum = (rows, range, test = () => true) => rows.filter(r => r.range === range && test(r.name)).reduce((a, r) => a + r.value, 0);
  const channels = table(reports[0]), events = table(reports[1]);
  const organic = name => name === 'Organic Search';
  // One entry per key event, with its count in each stretch of days. The
  // caller decides which of them are enquiries: a property can mark
  // anything as a key event, a button press included.
  const byName = new Map();
  for (const e of events) {
    const row = byName.get(e.name) || { name: e.name, cur: 0, prev: 0, recent: since ? 0 : null };
    if (e.range === 'cur' || e.range === 'prev' || (since && e.range === 'recent')) row[e.range] += e.value;
    byName.set(e.name, row);
  }
  return {
    organic: { cur: sum(channels, 'cur', organic), prev: sum(channels, 'prev', organic) },
    sessions: { cur: sum(channels, 'cur'), prev: sum(channels, 'prev') },
    // Every key event added together. recent is null when no longer look
    // back was asked for.
    keyEvents: { cur: sum(events, 'cur'), prev: sum(events, 'prev'), recent: since ? sum(events, 'recent') : null },
    keyEventList: [...byName.values()].filter(e => e.name),
  };
}

// Quick connectivity check used by the admin "test connection" button.
export async function testConnection(propertyId) {
  await fetchOverview(propertyId, '7daysAgo', 'yesterday');
  return true;
}
