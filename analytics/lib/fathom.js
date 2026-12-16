// Fathom Analytics API (api.usefathom.com/v1). Real, bot-filtered visitor
// data with history — used as Pulse's primary web-analytics source when a
// Fathom API key is configured. The data is mapped into the same shape the
// PDF and dashboard already expect for GA4, so everything renders for free.
import { getFathomToken } from './runtime-config.js';
import { bareHost, aiLabelFor } from './ai-traffic.js';
import { previousPeriod } from './dates.js';

const BASE = 'https://api.usefathom.com/v1';

// Fathom allows only 5 CONCURRENT API requests per account. Pulse checks
// ~21 sites at once and each site's gather fires six calls, so an
// unthrottled sweep meant ~126 simultaneous requests and every single one
// came back 429 api_concurrency_limit_reached — Fathom looked "broken" on
// the whole fleet when nothing was wrong with it. A process-wide gate of 3
// (headroom under 5 for any other caller) plus polite retry on 429 fixes
// the entire column.
const MAX_CONCURRENT = 3;
let active = 0;
const waiting = [];
function acquire() {
  if (active < MAX_CONCURRENT) { active++; return Promise.resolve(); }
  return new Promise(resolve => waiting.push(resolve));
}
function release() {
  const next = waiting.shift();
  if (next) next(); else active--;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fathomGet(path, params) {
  const token = getFathomToken();
  if (!token) throw new Error('Fathom is not connected yet — add your Fathom API key in Settings');
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params || {})) if (v != null && v !== '') url.searchParams.set(k, v);
  await acquire();
  try {
    // Up to 4 attempts, backing off, so a brief burst never surfaces as a
    // connection failure to the owner or a client.
    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25_000);
      try {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: controller.signal });
        if (res.status === 401) throw new Error('Fathom rejected the API key — generate a new one in Fathom → Settings → API');
        if (res.status === 429 && attempt < 3) { clearTimeout(timer); await sleep(700 * (attempt + 1) ** 2); continue; }
        if (!res.ok) throw new Error(`Fathom API ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
        return await res.json();
      } finally { clearTimeout(timer); }
    }
  } finally { release(); }
}

// Fathom responses are { object:"list", data:[...] }; be tolerant of shapes.
const rows = d => Array.isArray(d?.data) ? d.data : (Array.isArray(d) ? d : (d?.data ? [d.data] : []));
const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };

// Create a Fathom site (returns its ID) — lets Pulse wire Fathom onto
// every client automatically instead of stopping at the 4 hand-connected
// ones. Requires the API key to have write access; a read-only key gets a
// clear 403 the caller surfaces.
export async function createSite(name) {
  const token = getFathomToken();
  if (!token) throw new Error('Fathom API key not set');
  const res = await fetch(BASE + '/sites', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`Fathom create ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`);
  const j = await res.json();
  const id = j?.id || j?.data?.id;
  if (!id) throw new Error('Fathom create: no site id in response');
  return String(id);
}

export async function listSites() {
  const all = [];
  let after = null, guard = 0;
  do {
    const d = await fathomGet('/sites', { limit: 100, starting_after: after });
    const items = rows(d);
    items.forEach(s => all.push({ id: s.id || s.object_id || s.site_id, name: s.name || '' }));
    after = d?.has_more && items.length ? (items[items.length - 1].id || items[items.length - 1].object_id) : null;
  } while (after && ++guard < 20);
  return all.filter(s => s.id);
}

function dt(iso, end = false) { return `${iso} ${end ? '23:59:59' : '00:00:00'}`; }

async function agg(entityId, opts) {
  const d = await fathomGet('/aggregations', {
    entity: 'pageview',
    entity_id: entityId,
    aggregates: opts.aggregates,
    date_from: dt(opts.date_from),
    date_to: dt(opts.date_to, true),
    date_grouping: opts.date_grouping,
    field_grouping: opts.field_grouping,
    sort_by: opts.sort_by,
    limit: opts.limit,
    timezone: 'Europe/London',
  });
  return rows(d);
}

const AGG = 'visits,uniques,pageviews,avg_duration,bounce_rate';

function overviewFrom(row) {
  if (!row) return null;
  let bounce = num(row.bounce_rate);
  if (bounce > 1) bounce = bounce / 100; // some responses give a percentage
  return {
    sessions: num(row.visits),
    totalUsers: num(row.uniques),
    newUsers: null,
    screenPageViews: num(row.pageviews),
    engagementRate: Math.max(0, 1 - bounce),
    averageSessionDuration: num(row.avg_duration),
  };
}

function friendlyRef(host, ownHost = '') {
  if (!host) return 'Direct';
  // Hosts arrive scheme-prefixed from Fathom; label the bare host. AI
  // assistants are named before anything else: the old social-media rule
  // used the t.co shortener as a substring, and "chatgpt.com" contains
  // "t.co", so ChatGPT referrals were being labelled Social media.
  const h = bareHost(host);
  if (!h) return 'Direct';
  // A visit that "came from" the site's own address is someone already
  // on it (a new tab, a form or payment page handing them back), not a
  // site that sent them: IWPG's November report listed iwpg.co.uk as the
  // source of 9% of its own visits. Those are Direct.
  if (ownHost && (h === ownHost || h.endsWith('.' + ownHost))) return 'Direct';
  const ai = aiLabelFor(h);
  if (ai) return `${ai} (AI)`;
  if (/google\./.test(h)) return 'Google search';
  if (/bing\./.test(h)) return 'Bing';
  if (/duckduckgo/.test(h)) return 'DuckDuckGo';
  // search.yahoo.com, uk.search.yahoo.com, r.search.yahoo.com: one name.
  if (/(^|\.)yahoo\./.test(h)) return 'Yahoo';
  // Name the platform: several hosts all labelled "Social media" printed
  // as three identical rows in Richford's report.
  if (/facebook|^fb\.(com|me)$/.test(h)) return 'Facebook';
  if (/instagram/.test(h)) return 'Instagram';
  if (/linkedin|^lnkd\.in$/.test(h)) return 'LinkedIn';
  if (/tiktok/.test(h)) return 'TikTok';
  if (h === 't.co' || /twitter|^x\.com$/.test(h)) return 'X (Twitter)';
  return h;
}

// Many referrer hosts share one label (google.com and google.co.uk,
// m.facebook.com and l.facebook.com); report each label once.
function mergeChannels(list) {
  const by = new Map();
  for (const c of list) by.set(c.channel, (by.get(c.channel) || 0) + c.sessions);
  return [...by].map(([channel, sessions]) => ({ channel, sessions })).sort((a, b) => b.sessions - a.sessions);
}

// Returns a block in the same shape report-data builds for GA4, tagged with
// a sourceLabel so the report can say where the numbers came from.
// `domain` is the site's own address, so visits it "referred" to itself
// are counted as Direct.
export async function gatherFathom(fathomSiteId, start, end, domain = '') {
  const ownHost = bareHost(domain);
  const prev = previousPeriod(start, end);
  const [cur, prv, ts, pages, refs, devices, prvDays] = await Promise.all([
    agg(fathomSiteId, { aggregates: AGG, date_from: start, date_to: end }),
    agg(fathomSiteId, { aggregates: AGG, date_from: prev.start, date_to: prev.end }),
    agg(fathomSiteId, { aggregates: 'visits,uniques', date_from: start, date_to: end, date_grouping: 'day' }),
    agg(fathomSiteId, { aggregates: 'pageviews,visits', date_from: start, date_to: end, field_grouping: 'pathname', sort_by: 'pageviews:desc', limit: 10 }),
    agg(fathomSiteId, { aggregates: 'visits', date_from: start, date_to: end, field_grouping: 'referrer_hostname', sort_by: 'visits:desc', limit: 30 }),
    agg(fathomSiteId, { aggregates: 'visits', date_from: start, date_to: end, field_grouping: 'device_type', sort_by: 'visits:desc' }),
    // Only to learn the first recorded day of the period before (see
    // the partly-tracked check in report-data.js). Never fatal.
    agg(fathomSiteId, { aggregates: 'visits', date_from: prev.start, date_to: prev.end, date_grouping: 'day' }).catch(() => []),
  ]);

  // All-zero Fathom (quiet period or stale site ID) returns null so the
  // caller can fall back to GA4 — real numbers from either source beat a
  // "0 visits" report, and a dead GA4 is caught by its own zero-guard.
  const overview = overviewFrom(cur[0]);
  if (!overview || overview.sessions === 0) return null;

  // Fathom leaves out days with no visits. Put them back as zeros from
  // the first recorded day onwards, so a quiet site's chart shows its
  // quiet days instead of a line drawn straight between three busy ones.
  const byDay = new Map(ts.map(r => [String(r.date || r.date_formatted || '').slice(0, 10), r]).filter(([d]) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  const days = [...byDay.keys()].sort();
  const timeseries = [];
  if (days.length) {
    for (let t = Date.parse(days[0] + 'T12:00:00Z'); t <= Date.parse(end + 'T12:00:00Z'); t += 86400000) {
      const date = new Date(t).toISOString().slice(0, 10);
      const r = byDay.get(date);
      timeseries.push({ date, sessions: r ? num(r.visits) : 0, users: r ? num(r.uniques) : 0 });
    }
  }

  return {
    sourceLabel: 'Fathom Analytics',
    overview,
    prevOverview: overviewFrom(prv[0]),
    prevFirstDay: prvDays.map(r => String(r.date || r.date_formatted || '').slice(0, 10)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()[0] || null,
    timeseries,
    topPages: pages.map(r => ({ path: r.pathname || '/', title: '', views: num(r.pageviews), sessions: num(r.visits) })),
    channels: mergeChannels(refs.map(r => ({ channel: friendlyRef(r.referrer_hostname, ownHost), sessions: num(r.visits) }))),
    devices: devices.map(r => ({ device: r.device_type || 'unknown', sessions: num(r.visits) })),
  };
}

// Visits per calendar month, for the report's long-view chart. Returns
// [{ month: 'YYYY-MM', visits }] oldest first; months with no row are
// simply absent (the caller decides what a gap means).
export async function fathomMonthly(fathomSiteId, start, end) {
  const byMonth = rows => {
    const m = new Map();
    for (const x of rows) {
      const month = String(x.date || x.date_formatted || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(month)) m.set(month, (m.get(month) || 0) + num(x.visits));
    }
    return [...m].map(([month, visits]) => ({ month, visits })).sort((a, b) => a.month.localeCompare(b.month));
  };
  const monthly = byMonth(await agg(fathomSiteId, { aggregates: 'visits', date_from: start, date_to: end, date_grouping: 'month' }));
  if (monthly.length) return monthly;
  // Fathom does not document what a month row's date looks like. If it
  // is not one this can read, add up the daily rows instead: their
  // format is the one the daily chart already relies on.
  return byMonth(await agg(fathomSiteId, { aggregates: 'visits', date_from: start, date_to: end, date_grouping: 'day', limit: 400 }));
}

// Which hostnames actually produced this Fathom site's pageviews — the
// ground truth for "is this really <domain>'s data?" A mis-matched site ID
// would otherwise feed another business's numbers into a client report.
export async function fathomHostnames(fathomSiteId, start, end) {
  const d = await fathomGet('/aggregations', {
    entity: 'pageview', entity_id: fathomSiteId, aggregates: 'pageviews',
    field_grouping: 'hostname', sort_by: 'pageviews:desc', limit: 10,
    date_from: dt(start), date_to: dt(end, true), timezone: 'Europe/London',
  });
  return rows(d)
    // Fathom reports hostnames WITH the scheme ("https://example.co.uk"),
    // seen live on every site the first time the integrity check actually
    // ran: stripping only "www." left the scheme on, no hostname ever
    // matched its own domain, and 14 healthy Fathom connections were
    // flagged as carrying another site's traffic. Strip scheme, port and
    // path down to the bare host before comparing.
    .map(r => ({ host: String(r.hostname || '').toLowerCase().replace(/^[a-z+.-]+:\/\//, '').replace(/[/:?#].*$/, '').replace(/^www\./, ''), n: num(r.pageviews) }))
    .filter(r => r.host);
}

// Raw referrer hosts and visit counts, for the AI-assistant counter.
export async function fathomReferrers(fathomSiteId, start, end, limit = 100) {
  const d = await fathomGet('/aggregations', {
    entity: 'pageview', entity_id: fathomSiteId, aggregates: 'visits',
    field_grouping: 'referrer_hostname', sort_by: 'visits:desc', limit,
    date_from: dt(start), date_to: dt(end, true), timezone: 'Europe/London',
  });
  return rows(d).map(r => ({ host: String(r.referrer_hostname || ''), visits: num(r.visits) })).filter(r => r.host);
}

// ---- Events (enquiries), for the weekly rankings report ----
// Fathom knows an event by its name within a site ("Phone tap"). These
// need no cookies, so they count every visitor, including the ones who
// turn Google Analytics down.

// Every event name this site has ever recorded, exactly as Fathom holds
// it. Fathom lists them by name, up to 1,000 at a time, and the last name
// on a page is the marker for the next page.
export async function listEvents(fathomSiteId) {
  const names = [];
  let after = null, guard = 0;
  do {
    const d = await fathomGet(`/sites/${encodeURIComponent(fathomSiteId)}/events`, { starting_after: after });
    const page = rows(d).map(e => String(e?.name ?? '')).filter(n => n.trim());
    names.push(...page);
    after = d?.has_more && page.length ? page[page.length - 1] : null;
  } while (after && ++guard < 10);
  return names;
}

// How many times one event happened on each day from `from` to `to`.
// Days with none are left out by Fathom. Returns [{ date, count }],
// oldest first.
export async function eventDaily(fathomSiteId, name, from, to) {
  const d = await fathomGet('/aggregations', {
    entity: 'event', site_id: fathomSiteId, entity_name: name, aggregates: 'conversions',
    date_from: dt(from), date_to: dt(to, true), date_grouping: 'day', limit: 1000, timezone: 'Europe/London',
  });
  const all = rows(d);
  const days = all
    .map(r => ({ date: String(r.date || r.date_formatted || r.timestamp || '').slice(0, 10), count: num(r.conversions) }))
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.count > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  // Counts that arrive without a day Pulse can read must not pass for
  // "no enquiries": say so, and the report falls back with a warning.
  if (!days.length && all.some(r => num(r.conversions) > 0)) throw new Error(`Fathom sent counts for "${name}" without dates Pulse can read`);
  return days;
}

export async function testConnection() {
  await listSites();
  return true;
}

// For the tests only (test/referrers.test.js).
export { friendlyRef, mergeChannels };
