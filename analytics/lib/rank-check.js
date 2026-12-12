// True rank: where a site really sits in Google's results for each key
// search, down to 100th, looked up once a day through Bright Data.
//
// Search Console only records a position when the site was actually
// shown, so it cannot tell 45th from nowhere. This can: it reads the
// results page itself, for Google UK, and finds the site in the list.
//
// At this volume it costs nothing (Bright Data gives every account 5,000
// free requests a month and one lookup of the top 100 is one request),
// but Bright Data does not stop an account that runs past its allowance.
// So the limits are kept here: LOOKUPS_A_DAY and LOOKUPS_A_MONTH. Nothing
// runs until the owner saves his key in Settings, the key is sent only
// to Bright Data, and it is never written to the repo or to a log.
import db, { getSetting, setSetting } from '../database.js';
import { getRankKey, getAppUrl } from './runtime-config.js';
import { todayISO, toISODate, addDays, formatDate } from './dates.js';
import { keySearchesOf, isWeeklyRankings } from './weekly-rankings.js';

const API = 'https://api.brightdata.com/datasets/v3';
const DATASET = 'gd_mfz5x93lmsjjjylob';   // Bright Data's "Google SERP 100 results"
// A site has up to 15 key searches, so 60 a day covers four sites, and
// 1,500 a month is under a third of the free allowance.
export const LOOKUPS_A_DAY = 60;
export const LOOKUPS_A_MONTH = 1500;
const WAIT_MS = 5 * 60_000;   // how long one lookup may take before it is given up

const dayName = iso => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const bareHost = host => String(host || '').toLowerCase().replace(/^www\./, '');
const short = (err, len = 200) => String(err?.message || err || '').replace(/\s*[\u2012-\u2015]\s*/g, ', ').replace(/\s+/g, ' ').slice(0, len);
export function ordinal(n) {
  const tens = n % 100, unit = n % 10;
  return `${n}${tens >= 11 && tens <= 13 ? 'th' : unit === 1 ? 'st' : unit === 2 ? 'nd' : unit === 3 ? 'rd' : 'th'}`;
}

// ---------- reading Bright Data's answer ----------
// The organic results in an answer, in the order Google listed them.
// Bright Data's own documents show the list under more than one name and
// in more than one shape, so each of them is read:
//   [{ keyword, organic: [{ link, rank, ... }] }]
//   [{ keyword, results: [{ link, position, ... }] }]
//   [{ keyword, link, rank, ... }, ...]              one row per result
// Anything that is not a web address, or is not an organic result where
// the type is given, is left out. A page that appears twice (results are
// gathered a page at a time) counts once, at its first place.
export function organicResults(body) {
  const records = Array.isArray(body) ? body : body && typeof body === 'object' ? (Array.isArray(body.data) ? body.data : [body]) : [];
  const web = u => typeof u === 'string' && /^https?:\/\//i.test(u);
  const isGoogle = u => /^https?:\/\/([^/]+\.)?google\.[a-z.]+(\/|$)/i.test(u);
  const found = [];
  const take = (r, flat, mixed) => {
    if (!r || typeof r !== 'object') return;
    // A list called "results" can mix adverts in with the ordinary
    // results, each marked by type. A list called "organic" cannot.
    if (mixed && r.type != null && String(r.type).toLowerCase() !== 'organic') return;
    // In a flat row `url` is the search page that was asked for, so only
    // `link` is trusted there unless the address is plainly not Google's.
    const u = web(r.link) ? r.link : web(r.url) && !(flat && isGoogle(r.url)) ? r.url : web(r.href) ? r.href : null;
    if (!u) return;
    const rank = Number(r.rank ?? r.position ?? r.rank_absolute);
    found.push({ url: u, rank: Number.isFinite(rank) && rank > 0 ? rank : null });
  };
  // Results are gathered a page at a time. If the answer is one record
  // for each page and says which page each is, they are read in page
  // order whatever order they arrived in.
  const pageOf = rec => Number(rec?.page ?? rec?.page_number ?? rec?.current_page);
  const pages = records.filter(rec => rec && typeof rec === 'object');
  if (pages.length > 1 && pages.every(rec => Number.isFinite(pageOf(rec)))) pages.sort((a, b) => pageOf(a) - pageOf(b));
  for (const rec of pages) {
    const named = [rec.organic, rec.organic_results].find(Array.isArray);
    if (named) for (const r of named) take(r, false, false);
    else if (Array.isArray(rec.results)) for (const r of rec.results) take(r, false, true);
    else take(rec, true, true);
  }
  // Keep Google's order. If every result carries its own distinct place,
  // that is the order; otherwise (no places, or places that start again
  // on each page) it is the order they came in.
  const ranks = found.map(r => r.rank);
  if (ranks.every(r => r != null) && new Set(ranks).size === ranks.length) found.sort((a, b) => a.rank - b.rank);
  const seen = new Set(), out = [];
  for (const r of found) {
    const key = r.url.replace(/#.*$/, '');
    if (!seen.has(key)) { seen.add(key); out.push(r.url); }
  }
  return out;
}
// What an answer was made of, without any of its content: the names of
// its fields. Kept when nothing could be read from it, so the fault can
// be found from the owner's inbox.
export function shapeOf(body) {
  const keys = o => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o).slice(0, 25) : []);
  const rec = Array.isArray(body) ? body[0] : body;
  const inner = keys(rec).filter(k => Array.isArray(rec[k]) && rec[k].length && typeof rec[k][0] === 'object').map(k => `${k}[${keys(rec[k][0]).join(',')}]`);
  return `${Array.isArray(body) ? `list of ${body.length}` : typeof body}: ${keys(rec).join(',') || 'no fields'}${inner.length ? `; ${inner.join('; ')}` : ''}`.slice(0, 600);
}
// Where a site's own pages first appear in a list of result addresses.
export function placeOf(urls, domain) {
  const want = bareHost(String(domain || '').replace(/^https?:\/\//i, '').split('/')[0]);
  if (!want) return { position: null, url: null };
  const i = urls.findIndex(u => { const host = bareHost((u.match(/^https?:\/\/([^/?#:]+)/i) || [])[1]); return host === want || host.endsWith(`.${want}`); });
  return i < 0 ? { position: null, url: null } : { position: i + 1, url: urls[i] };
}

// ---------- asking Bright Data ----------
// One search, top 100, Google UK in English, as a desktop sees it with no
// town set. Bright Data answers at once if it finishes within a minute;
// otherwise it hands back a ticket and the answer is collected when ready.
export async function lookup(keyword, { key = getRankKey(), fetchImpl = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), waitMs = WAIT_MS } = {}) {
  if (!key) throw new Error('No Bright Data key is saved in Settings.');
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  // Whatever Bright Data or the network says back is quoted in messages
  // the owner reads, so the key is struck out of it first in case it is
  // ever echoed.
  const safe = (v, len) => short(String(v?.message ?? v ?? '').split(key).join('(key)'), len);
  const call = async (url, init = {}) => {
    let res;
    try { res = await fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(120_000) }); }
    catch (err) { throw new Error(`Bright Data could not be reached (${safe(err, 80)}).`); }
    const text = await res.text();
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('Bright Data refused the key. Check the key saved in Settings is the whole key and is still switched on in Bright Data.'), { refused: true });
    if (res.status === 402) throw Object.assign(new Error('Bright Data says the account has no credit left. The free credits come back on the 1st of the month.'), { refused: true });
    if (!res.ok && res.status !== 202) throw new Error(`Bright Data answered ${res.status}: ${safe(text, 160)}`);
    let body = null;
    try { body = JSON.parse(text); }
    catch { try { body = text.split('\n').filter(l => l.trim()).map(l => JSON.parse(l)); } catch { body = null; } }
    return { status: res.status, body, text };
  };
  const input = [{ url: 'https://www.google.com/', keyword, language: 'en', country: 'GB', start_page: 1, end_page: 10 }];
  let got = await call(`${API}/scrape?dataset_id=${DATASET}&format=json&include_errors=true`, { method: 'POST', body: JSON.stringify(input) });
  const ticket = got.body && !Array.isArray(got.body) ? got.body.snapshot_id : null;
  if (got.status === 202 || (ticket && !organicResults(got.body).length)) {
    if (!ticket) throw new Error('Bright Data took the search but gave no ticket to collect the answer with.');
    const until = Date.now() + waitMs;
    for (;;) {
      await wait(5000);
      const p = await call(`${API}/progress/${encodeURIComponent(ticket)}`);
      const state = String(p.body?.status || '').toLowerCase();
      if (state === 'ready') break;
      if (state === 'failed' || state === 'canceled' || state === 'cancelled') throw new Error(`Bright Data could not finish the search (${safe(p.body?.error_message || state, 120)}).`);
      if (Date.now() > until) throw new Error('Bright Data had not finished the search after 5 minutes.');
    }
    got = await call(`${API}/snapshot/${encodeURIComponent(ticket)}?format=json`);
  }
  const first = Array.isArray(got.body) ? got.body[0] : got.body;
  const urls = organicResults(got.body);
  if (!urls.length) {
    const said = first && typeof first === 'object' ? first.error || first.error_message || first.warning : null;
    throw Object.assign(new Error(said ? `Bright Data could not read Google's results for this search (${safe(said, 140)}).` : `Bright Data answered, but not in a form Pulse knows (${safe(shapeOf(got.body), 600)}).`), { shape: shapeOf(got.body) });
  }
  return urls;
}

// ---------- the count of lookups ----------
// Every request made is counted before it is sent, by day and by month,
// so a fault that repeats can never run past the limits.
function usage() {
  try { return JSON.parse(getSetting('rank_usage') || '{}') || {}; } catch { return {}; }
}
export function lookupsLeft(day = todayISO()) {
  const u = usage();
  return Math.max(0, Math.min(LOOKUPS_A_DAY - (u[day] || 0), LOOKUPS_A_MONTH - (u[day.slice(0, 7)] || 0)));
}
function countLookup(day) {
  const u = usage(), month = day.slice(0, 7);
  u[day] = (u[day] || 0) + 1;
  u[month] = (u[month] || 0) + 1;
  // Only this month and today matter; the rest is dropped.
  for (const k of Object.keys(u)) if (k !== day && k !== month) delete u[k];
  setSetting('rank_usage', JSON.stringify(u));
}

// ---------- what is kept ----------
const upsert = db.prepare(`INSERT INTO rank_checks (site_id, keyword, checked_on, position, depth, url, status, error)
  VALUES (@site_id, @keyword, @checked_on, @position, @depth, @url, @status, @error)
  ON CONFLICT(site_id, keyword, checked_on) DO UPDATE SET position = excluded.position, depth = excluded.depth, url = excluded.url, status = excluded.status, error = excluded.error, created_at = datetime('now')`);

// The latest good check of each key search for a site, with the check
// before it and the one nearest a week earlier, for "was 41st".
export function ranksFor(siteId, keywords) {
  const rows = db.prepare("SELECT keyword, checked_on, position, depth, url FROM rank_checks WHERE site_id = ? AND status = 'ok' ORDER BY checked_on").all(siteId);
  const by = new Map();
  for (const r of rows) (by.get(r.keyword) || by.set(r.keyword, []).get(r.keyword)).push(r);
  const out = {};
  for (const keyword of keywords) {
    const list = by.get(keyword);
    if (!list?.length) continue;
    const last = list.at(-1), before = list.at(-2) || null;
    const weekAgo = list.filter(r => r.checked_on <= addDays(last.checked_on, -6) && r.checked_on >= addDays(last.checked_on, -9)).at(-1) || null;
    const lean = r => (r ? { date: r.checked_on, label: dayName(r.checked_on), position: r.position, depth: r.depth } : null);
    out[keyword] = { ...lean(last), url: last.url, before: lean(before), weekAgo: lean(weekAgo) };
  }
  return out;
}
// "12th", or "not in the top 100" with the depth that was really read.
export function rankText(r) {
  if (!r) return '';
  if (r.position) return ordinal(r.position);
  if (r.depth < 10) return `not in the ${r.depth} ${r.depth === 1 ? 'result' : 'results'} Google gave`;
  return `not in the top ${r.depth >= 95 ? 100 : Math.floor(r.depth / 10) * 10}`;
}

// ---------- the daily run ----------
// Each key search of each site on the weekly rankings report, once a day.
// A search already checked today is not asked again. One run at a time.
let running = null;
export function runRankChecks(opts = {}) {
  if (!running) running = runOnce(opts).finally(() => { running = null; });
  return running;
}
async function runOnce({ now = new Date(), lookupImpl = lookup, notify = true } = {}) {
  const key = getRankKey();
  if (!key) return { ran: false, reason: 'no Bright Data key is saved' };
  const day = toISODate(now);
  // A site with no domain cannot be found in a list of results, and
  // looking would only ever say "not in the top 100".
  const sites = db.prepare('SELECT * FROM sites WHERE active = 1 ORDER BY client_name COLLATE NOCASE').all().filter(s => isWeeklyRankings(s) && String(s.domain || '').trim());
  if (!sites.length) return { ran: false, reason: 'no site is on the weekly rankings report' };
  const done = new Set(db.prepare("SELECT site_id || '|' || keyword AS k FROM rank_checks WHERE checked_on = ? AND status = 'ok'").all(day).map(r => r.k));
  const summary = { ran: true, day, checked: 0, failed: 0, skipped: 0, sites: [] };
  let stop = null;
  for (const site of sites) {
    const hadBefore = Boolean(db.prepare("SELECT 1 FROM rank_checks WHERE site_id = ? AND status = 'ok' LIMIT 1").get(site.id));
    const keywords = [...new Set(keySearchesOf(site).map(k => k.keyword))];
    const lines = [];
    let ok = 0, lastError = '';
    for (const keyword of keywords) {
      if (done.has(`${site.id}|${keyword}`)) { summary.skipped++; continue; }
      if (stop) { summary.skipped++; continue; }
      if (lookupsLeft(day) <= 0) { stop = `Pulse's own limit of ${LOOKUPS_A_DAY} lookups a day and ${LOOKUPS_A_MONTH} a month has been reached, so the rest wait.`; summary.skipped++; continue; }
      countLookup(day);
      const row = { site_id: site.id, keyword, checked_on: day, position: null, depth: 0, url: null, status: 'ok', error: null };
      try {
        const urls = await lookupImpl(keyword, { key });
        Object.assign(row, placeOf(urls, site.domain), { depth: urls.length });
        ok++; summary.checked++;
        lines.push(`- ${keyword}: ${rankText(row)}${row.url ? `, ${row.url.replace(/^https?:\/\/[^/]+/i, '') || '/'}` : ''}`);
      } catch (err) {
        Object.assign(row, { status: 'failed', error: short(err, 300) });
        lastError = row.error; summary.failed++;
        // A refused key or an empty account will fail every search the
        // same way: stop here and do not spend the day's lookups on it.
        if (err?.refused) stop = row.error;
      }
      upsert.run(row);
    }
    summary.sites.push({ id: site.id, name: site.client_name, ok, lastError });
    if (!notify) continue;
    const { sendAlert } = await import('./monitor.js');
    const link = `${getAppUrl()}/watch/${site.id}`;
    // The first set of results for a site is emailed to the owner, once.
    if (ok && !hadBefore) {
      await sendAlert(`rank-first:${site.id}`, `RANK CHECK: first results for ${site.client_name}`, [
        `Where ${site.domain} sits in Google UK's results today, for each key search (the top 100, as a desktop sees it with no town set):`, '', ...lines, '',
        `These are now on the Google watch page, and are checked once a day: ${link}`, '', 'This email goes to you only.',
      ].join('\n'), { once: true, now }).catch(e => console.error('[rank-check] first results email failed:', short(e)));
    }
    // A day when nothing could be checked is said once, with the reason.
    if (!ok && lastError) {
      await sendAlert(`rank-failed:${site.id}`, `RANK CHECK: could not check ${site.client_name} today`, [
        `Pulse tried to look up ${site.client_name}'s key searches on Google through Bright Data and none came back.`, '', `What it said: ${lastError}`, '',
        'Nothing else is affected: the Google watch page and the reports do not depend on this. Pulse tries again tomorrow morning.', '', 'This email goes to you only.',
      ].join('\n'), { now }).catch(e => console.error('[rank-check] failure email failed:', short(e)));
    }
  }
  if (stop) summary.stopped = stop;
  // Reaching Pulse's own limit is not normal at one site's size: say so,
  // once a day, rather than let the ranks go quietly out of date.
  if (notify && stop && summary.skipped && /own limit/.test(stop)) {
    const { sendAlert } = await import('./monitor.js');
    await sendAlert('rank-limit', 'RANK CHECK: today\'s limit was reached', [
      stop, '', `${summary.checked} ${summary.checked === 1 ? 'search was' : 'searches were'} checked today and ${summary.skipped} left for tomorrow. The limit is there so the free Bright Data allowance can never be overrun.`, '',
      'If more sites have gone on the weekly rankings report, the limit in lib/rank-check.js may need raising.', '', 'This email goes to you only.',
    ].join('\n'), { now }).catch(e => console.error('[rank-check] limit email failed:', short(e)));
  }
  return summary;
}
