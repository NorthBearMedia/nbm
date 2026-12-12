// True rank: where a site really sits in Google's results for each key
// search, down to 100th, looked up once a day through Bright Data.
//
// Search Console only records a position when the site was actually
// shown, so it cannot tell 45th from nowhere. This can: it reads the
// results page itself, for Google UK, and finds the site in the list.
//
// At this volume it costs nothing (Bright Data gives every account 5,000
// free credits a month, and one search of the top 100 comes back as one
// record, which is one credit), but Bright Data does not stop an account
// that runs past its allowance. So the limits are kept here, in credits:
// CREDITS_A_DAY and CREDITS_A_MONTH. Nothing runs until the owner saves
// his key in Settings, the key is sent only to Bright Data, and it is
// never written to the repo, to a log or to an email.
import db, { getSetting, setSetting } from '../database.js';
import { getRankKey, getAppUrl } from './runtime-config.js';
import { todayISO, toISODate, addDays, daysBetween, formatDate } from './dates.js';
import { keySearchesOf, isWeeklyRankings } from './weekly-rankings.js';

const API = 'https://api.brightdata.com/datasets/v3';
const DATASET = 'gd_mfz5x93lmsjjjylob';   // Bright Data's "Google SERP 100 results"
// A site has up to 15 key searches, so 60 a day covers four sites, and
// 1,500 a month is under a third of the free allowance.
export const CREDITS_A_DAY = 60;
export const CREDITS_A_MONTH = 1500;
const WAIT_MS = 10 * 60_000;   // how long one search is waited for, as Bright Data's own example does

const dayName = iso => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const bareHost = host => String(host || '').toLowerCase().replace(/^www\./, '');
// Older messages in Pulse carry long dashes; they become commas here so
// nothing new shows one. The characters are named by number so that none
// sits in this file.
const LONG_DASH = new RegExp(`\\s*[${String.fromCharCode(0x2012)}-${String.fromCharCode(0x2015)}]\\s*`, 'g');
const short = (err, len = 200) => {
  const said = err?.message ?? err ?? '';
  return (typeof said === 'object' ? JSON.stringify(said) : String(said)).replace(LONG_DASH, ', ').replace(/\s+/g, ' ').slice(0, len);
};
export function ordinal(n) {
  const tens = n % 100, unit = n % 10;
  return `${n}${tens >= 11 && tens <= 13 ? 'th' : unit === 1 ? 'st' : unit === 2 ? 'nd' : unit === 3 ? 'rd' : 'th'}`;
}

// A site the daily run looks up: live, on the weekly rankings report, and
// with a domain to find in the results. Without a domain a lookup could
// only ever say "not in the top 100".
export function isRankSite(site) {
  return Boolean(site) && site.active !== 0 && isWeeklyRankings(site) && Boolean(String(site.domain || '').trim());
}

// ---------- reading Bright Data's answer ----------
// A result's own address. Google sometimes wraps one in a redirect of its
// own (google.com/url?q=...); the address inside is the one that counts.
function target(u) {
  const m = String(u).match(/^https?:\/\/(?:www\.)?google\.[a-z.]+\/url\?(.*)$/i);
  if (!m) return u;
  try {
    const inner = new URLSearchParams(m[1]);
    const to = inner.get('q') || inner.get('url');
    return to && /^https?:\/\//i.test(to) ? to : u;
  } catch { return u; }
}
// The organic results in an answer, in the order Google listed them.
// Bright Data documents one record for each search with the results in a
// list called "organic", but its pages also show the list under other
// names and shapes, so each of them is read:
//   [{ keyword, organic: [{ link, rank, ... }] }]
//   [{ keyword, results: [{ link, position, ... }] }]
//   [{ keyword, link, rank, ... }, ...]              one row per result
// Anything that is not a web address, is marked as an advert, or is not
// an organic result where a mixed list gives the type, is left out. A
// page that appears twice (results are gathered a page at a time) counts
// once, at its first place.
export function organicResults(body) {
  const records = Array.isArray(body) ? body : body && typeof body === 'object' ? (Array.isArray(body.data) ? body.data : [body]) : [];
  const web = u => typeof u === 'string' && /^https?:\/\//i.test(u);
  // Google's own search and redirect pages are never a result. Its other
  // sites (support, play, maps, a site built on sites.google.com) can be,
  // and count like any other.
  // (google.com, google.co.uk, google.com.au and the like: a site that
  // only starts with the word, such as google.github.io, is not Google's
  // search.)
  const isSearchPage = u => /^https?:\/\/(?:www\.)?google\.(?:[a-z]{2,3}|com?\.[a-z]{2})(?:\/(?:search|url|webhp)?)?(?:[?#].*)?$/i.test(u);
  const yes = v => v === true || v === 1 || /^(?:true|1|yes)$/i.test(String(v));
  const found = [];
  const take = (r, flat, mixed) => {
    if (!r || typeof r !== 'object') return;
    // A list called "results" can mix adverts in with the ordinary
    // results, each marked by type. A list called "organic" cannot.
    if (mixed && r.type != null && String(r.type).toLowerCase() !== 'organic') return;
    if (yes(r.is_ad) || yes(r.sponsored) || yes(r.ad)) return;
    // In a flat row `url` is the search page that was asked for, so
    // `link` is preferred and a search page is never taken as a result.
    const given = web(r.link) ? r.link : web(r.url) && !(flat && isSearchPage(r.url)) ? r.url : web(r.href) ? r.href : null;
    const u = given ? target(given) : null;
    if (!u || isSearchPage(u)) return;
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
// otherwise it hands back a ticket and the answer is collected when
// ready. Only the search itself is charged for: asking how a ticket is
// getting on, and collecting its answer, are free. Given a ticket from an
// earlier try, no new search is asked for: the old one is collected.
// Returns { urls, records }: records is how many records the answer held,
// because that, not the number of searches, is what Bright Data bills.
// An error carries what the run needs to know: `records` when an answer
// came but could not be read, `ticket` when the search can still be
// collected later, `dead` when it cannot, `refused` when every search
// would fail the same way.
export async function lookup(keyword, { key = getRankKey(), ticket = null, fetchImpl = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), waitMs = WAIT_MS } = {}) {
  key = String(key || '').trim();
  if (!key) throw new Error('No Bright Data key is saved in Settings.');
  // A key with a space or a line break in it was pasted wrongly. It is
  // refused here, unsent and unquoted.
  if (/\s/.test(key)) throw Object.assign(new Error('The saved Bright Data key has a space or a line break in it. Remove it in Settings and paste the key again.'), { refused: true });
  const collecting = Boolean(ticket);
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  // Whatever Bright Data or the network says back is quoted in messages
  // the owner reads, so the key (or the start of it) is struck out of it
  // in case it is ever echoed: once as it came, and again once tidied.
  const start = key.length >= 12 ? new RegExp(`${key.slice(0, 8).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[A-Za-z0-9_.-]*`, 'g') : null;
  const strike = t => { const out = String(t).split(key).join('(key)'); return start ? out.replace(start, '(key)') : out; };
  const words = v => { const said = v?.message ?? v ?? ''; return typeof said === 'object' ? JSON.stringify(said) : String(said); };
  const safe = (v, len) => strike(short(strike(words(v)), 2000)).slice(0, len);
  const call = async (url, init = {}) => {
    let res, text;
    try { res = await fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(120_000) }); }
    catch (err) { throw new Error(`Bright Data could not be reached (${safe(err, 80)}).`); }
    try { text = await res.text(); }
    catch { throw new Error('Bright Data\'s answer broke off part way.'); }
    if (res.status === 401) throw Object.assign(new Error('Bright Data refused the key. Check the key saved in Settings is the whole key and is still switched on in Bright Data.'), { refused: true });
    if (res.status === 403) throw Object.assign(new Error('Bright Data refused the request. Either the key is wrong or switched off, or the account has been suspended: check both in Bright Data.'), { refused: true });
    if (res.status === 402) throw Object.assign(new Error('Bright Data says the account has no credit left. The free credits come back on the 1st of the month.'), { refused: true });
    if (!res.ok && res.status !== 202) throw Object.assign(new Error(`Bright Data answered ${res.status}: ${safe(text, 160)}`), { status: res.status });
    let body = null;
    try { body = JSON.parse(text); }
    catch { try { body = text.split('\n').filter(l => l.trim()).map(l => JSON.parse(l)); } catch { body = null; } }
    return { status: res.status, body, text };
  };
  let got = null;
  if (!ticket) {
    const input = [{ url: 'https://www.google.com/', keyword, language: 'en', country: 'GB', start_page: 1, end_page: 10 }];
    got = await call(`${API}/scrape?dataset_id=${DATASET}&format=json&include_errors=true`, { method: 'POST', body: JSON.stringify(input) });
    const handed = got.body && !Array.isArray(got.body) ? got.body.snapshot_id : null;
    if (got.status === 202 || (handed && !organicResults(got.body).length)) {
      if (!handed) throw new Error('Bright Data took the search but gave no ticket to collect the answer with.');
      ticket = String(handed);
    }
  }
  if (ticket && !(got && got.status === 200 && organicResults(got.body).length)) {
    // A ticket Bright Data no longer knows is dead: the search has to be
    // asked for again. A refused key drops the ticket too, because the
    // key that replaces it may belong to another account, which could
    // never collect it. Any other fault while collecting (the network, a
    // busy server) is passing, so the ticket is handed back and the next
    // run collects the same search without paying for it twice.
    const collect = async url => {
      try { return await call(url); }
      catch (err) { throw Object.assign(err, err.status === 404 || err.status === 410 ? { dead: true } : err.refused ? {} : { ticket }); }
    };
    const until = Date.now() + waitMs;
    for (;;) {
      await wait(5000);
      const p = await collect(`${API}/progress/${encodeURIComponent(ticket)}`);
      const state = String(p.body?.status || '').toLowerCase();
      if (state === 'ready') break;
      if (state === 'failed' || state === 'canceled' || state === 'cancelled') throw Object.assign(new Error(`Bright Data could not finish the search (${safe(p.body?.error_message || state, 120)}).`), { dead: true });
      // Still running when time is up: the ticket is handed back.
      if (Date.now() > until) {
        const mins = Math.round(waitMs / 60_000);
        throw Object.assign(new Error(collecting ? 'Bright Data has still not finished this search.' : `Bright Data had not finished the search after ${mins} ${mins === 1 ? 'minute' : 'minutes'}.`), { ticket });
      }
    }
    got = await collect(`${API}/snapshot/${encodeURIComponent(ticket)}?format=json`);
    // "Not ready yet" on the download itself: the ticket is handed back.
    if (got.status === 202) throw Object.assign(new Error('Bright Data said the search was ready, but its answer was not there to collect yet.'), { ticket });
  }
  const list = Array.isArray(got.body) ? got.body : Array.isArray(got.body?.data) ? got.body.data : null;
  const first = list ? list[0] : got.body;
  const urls = organicResults(got.body);
  // How many records came back is what Bright Data bills, whether or not
  // Pulse could read them, so it goes on the error as well.
  const records = list ? Math.max(1, list.length) : 1;
  if (!urls.length) {
    const said = first && typeof first === 'object' ? first.error || first.error_message || first.warning : null;
    // A list of results that is there with nothing in it is a search
    // that failed (Google always has something for these searches). A
    // list with things in it that Pulse could not read, or no list at
    // all, is an answer in a form Pulse does not know.
    const lists = (list || [got.body]).filter(r => r && typeof r === 'object').flatMap(r => [r.organic, r.organic_results, r.results].filter(Array.isArray));
    const empty = lists.length > 0 && lists.every(l => !l.length);
    const why = said ? `Bright Data could not read Google's results for this search (${safe(said, 140)}).`
      : empty ? 'Bright Data came back with an empty list of results for this search.'
      : `Bright Data answered, but not in a form Pulse knows (${safe(shapeOf(got.body), 600)}).`;
    throw Object.assign(new Error(why), { shape: shapeOf(got.body), records, unknown: !said && !empty });
  }
  return { urls, records };
}

// ---------- the count of credits ----------
// A search is counted before it is sent, by day and by month, so a fault
// that repeats can never run past the limits. If an answer turns out to
// hold more than one record, the extra records are counted too, because
// records are what Bright Data bills.
function usage() {
  try { return JSON.parse(getSetting('rank_usage') || '{}') || {}; } catch { return {}; }
}
export function creditsLeft(day = todayISO()) {
  const u = usage();
  return Math.max(0, Math.min(CREDITS_A_DAY - (u[day] || 0), CREDITS_A_MONTH - (u[day.slice(0, 7)] || 0)));
}
function countCredits(day, n = 1) {
  const u = usage(), month = day.slice(0, 7);
  u[day] = (u[day] || 0) + n;
  u[month] = (u[month] || 0) + n;
  // Only this month and today matter; the rest is dropped.
  for (const k of Object.keys(u)) if (k !== day && k !== month) delete u[k];
  setSetting('rank_usage', JSON.stringify(u));
}

// ---------- what is kept ----------
const upsert = db.prepare(`INSERT INTO rank_checks (site_id, keyword, checked_on, position, depth, url, status, error, ticket)
  VALUES (@site_id, @keyword, @checked_on, @position, @depth, @url, @status, @error, @ticket)
  ON CONFLICT(site_id, keyword, checked_on) DO UPDATE SET position = excluded.position, depth = excluded.depth, url = excluded.url, status = excluded.status, error = excluded.error, ticket = excluded.ticket, created_at = datetime('now')`);

// The latest good check of each key search for a site, with the check
// before it and the one nearest a week earlier, for "was 41st". If the
// search has failed since its last good check, that is given too.
export function ranksFor(siteId, keywords) {
  const rows = db.prepare("SELECT keyword, checked_on, position, depth, url, status FROM rank_checks WHERE site_id = ? AND checked_on >= date('now', '-60 day') ORDER BY checked_on").all(siteId);
  const by = new Map();
  for (const r of rows) (by.get(r.keyword) || by.set(r.keyword, []).get(r.keyword)).push(r);
  const out = {};
  for (const keyword of keywords) {
    const all = by.get(keyword) || [], list = all.filter(r => r.status === 'ok');
    if (!list.length) continue;
    const last = list.at(-1), before = list.at(-2) || null;
    // The check nearest seven days earlier, within two days either side.
    const weekAgo = list.map(r => ({ r, gap: Math.abs(daysBetween(r.checked_on, last.checked_on) - 7) })).filter(x => x.gap <= 2 && x.r !== last).sort((x, y) => x.gap - y.gap)[0]?.r || null;
    const failed = all.filter(r => r.status === 'failed' && r.checked_on > last.checked_on).at(-1) || null;
    const lean = r => (r ? { date: r.checked_on, label: dayName(r.checked_on), position: r.position, depth: r.depth } : null);
    out[keyword] = { ...lean(last), url: last.url, before: lean(before), weekAgo: lean(weekAgo), failedOn: failed ? dayName(failed.checked_on) : null };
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
// A search already checked today is not asked again. Runs never overlap:
// a call made while one is running waits for it and then runs in its
// turn, so a retry is not lost by landing on top of the run it follows,
// and any further calls in the meantime share that one waiting run.
let active = null, queued = null;
export function runRankChecks(opts = {}) {
  if (!active) {
    active = runOnce(opts).finally(() => { active = null; });
    return active;
  }
  if (!queued) queued = active.catch(() => {}).then(() => { queued = null; return runRankChecks(opts); });
  return queued;
}
async function runOnce({ now = new Date(), lookupImpl = lookup, notify = true } = {}) {
  const key = getRankKey();
  if (!key) return { ran: false, reason: 'no Bright Data key is saved' };
  const day = toISODate(now), month = day.slice(0, 7);
  const sites = db.prepare('SELECT * FROM sites WHERE active = 1 ORDER BY client_name COLLATE NOCASE').all().filter(isRankSite);
  if (!sites.length) return { ran: false, reason: 'no site is on the weekly rankings report' };
  const today = db.prepare('SELECT site_id, keyword, status, ticket FROM rank_checks WHERE checked_on = ?').all(day);
  const done = new Set(today.filter(r => r.status === 'ok').map(r => `${r.site_id}|${r.keyword}`));
  const tickets = new Map(today.filter(r => r.status === 'failed' && r.ticket).map(r => [`${r.site_id}|${r.keyword}`, r.ticket]));
  const summary = { ran: true, day, checked: 0, failed: 0, skipped: 0, sites: [] };
  const mail = async (...args) => { const { sendAlert } = await import('./monitor.js'); return sendAlert(...args); };
  let stop = null, heavy = 0, unknowns = 0;
  for (const site of sites) {
    const keywords = [...new Set(keySearchesOf(site).map(k => k.keyword))];
    let lastError = '';
    for (const keyword of keywords) {
      const id = `${site.id}|${keyword}`;
      if (done.has(id)) { summary.skipped++; continue; }
      if (stop) { summary.skipped++; continue; }
      // The key is read afresh for each search, so Remove key stops a run
      // that is already going, before anything more is counted or sent.
      const keyNow = getRankKey();
      if (!keyNow) { stop = 'off'; summary.skipped++; continue; }
      // A search still running when the last try gave up is collected
      // with its ticket, which costs nothing. Anything else is a new
      // search, counted before it is sent.
      let ticket = tickets.get(id) || null;
      if (!ticket) {
        if (creditsLeft(day) <= 0) { stop = 'limit'; summary.skipped++; continue; }
        countCredits(day);
      }
      const row = { site_id: site.id, keyword, checked_on: day, position: null, depth: 0, url: null, status: 'ok', error: null, ticket: null };
      // More than one record for one search means Bright Data is billing
      // more than one credit for it. They are all counted, and the run
      // stops: the limits were set for one credit a search.
      const bill = records => { if (records > 1) { countCredits(day, records - 1); heavy = Math.max(heavy, records); stop = 'records'; } };
      try {
        // A search being collected has had its ten minutes: one more is
        // enough to see whether it is ready now.
        const got = await lookupImpl(keyword, ticket ? { key: keyNow, ticket, waitMs: 60_000 } : { key: keyNow });
        const urls = Array.isArray(got) ? got : got.urls, records = Array.isArray(got) ? 1 : got.records || 1;
        Object.assign(row, placeOf(urls, site.domain), { depth: urls.length });
        summary.checked++;
        bill(records);
      } catch (err) {
        // A ticket that can still be collected is kept for the next run.
        // One Bright Data has given up on is dropped, and the next run
        // asks for the search afresh.
        Object.assign(row, { status: 'failed', error: short(err, 300), ticket: err?.ticket ? String(err.ticket).slice(0, 120) : null });
        lastError = row.error; summary.failed++;
        // An answer Pulse could not read was still billed, by the record.
        bill(err?.records || 1);
        // A refused key or an empty account will fail every search the
        // same way: stop here and do not spend the day's credits finding
        // out again.
        if (!stop && err?.refused) stop = 'refused';
        // So will an answer in a form Pulse does not know. One could be a
        // single odd search, so the run goes on to the next; two, with
        // nothing read today, stop it.
        if (err?.unknown) unknowns++;
        if (!stop && unknowns >= 2 && !summary.checked && !done.size) stop = 'unknown';
      }
      upsert.run(row);
    }
    const okToday = db.prepare("SELECT keyword, position, depth, url FROM rank_checks WHERE site_id = ? AND checked_on = ? AND status = 'ok' ORDER BY id").all(site.id, day);
    summary.sites.push({ id: site.id, name: site.client_name, ok: okToday.length, lastError });
    if (!notify) continue;
    const link = `${getAppUrl()}/watch/${site.id}`;
    // The first set of results for a site is emailed to the owner, once.
    // It is marked as sent only when the email has really gone, so a
    // mail fault on the first day does not lose it.
    let sent = {};
    try { sent = JSON.parse(getSetting('rank_first_sent') || '{}') || {}; } catch { sent = {}; }
    if (okToday.length && !sent[site.id]) {
      const lines = okToday.map(r => `- ${r.keyword}: ${rankText(r)}${r.url ? `, ${r.url.replace(/^https?:\/\/[^/]+/i, '') || '/'}` : ''}`);
      const waiting = keywords.length - okToday.length, counted = usage()[day] || 0;
      await mail(`rank-first:${site.id}:${day}`, `RANK CHECK: first results for ${site.client_name}`, [
        `Where ${site.domain} sits in Google UK's results today, for each key search (the top 100, as a desktop sees it with no town set):`, '', ...lines,
        ...(waiting > 0 ? ['', `${waiting} more ${waiting === 1 ? 'search has' : 'searches have'} not come back yet and will follow on the page.`] : []), '',
        `These are now on the Google watch page, and are checked once a day: ${link}`, '',
        `One check to make on Bright Data's Billing page: Pulse has counted ${counted} ${counted === 1 ? 'credit' : 'credits'} today, one for each search it sent. If Bright Data shows many more than that, switch the check off with Remove key in Pulse's Settings and say so.`, '',
        'This email goes to you only.',
      ].join('\n'), { now }).then(r => { if (r?.sent) setSetting('rank_first_sent', JSON.stringify({ ...sent, [site.id]: day })); })
        .catch(e => console.error('[rank-check] first results email failed:', short(e)));
    }
    // A day when nothing at all has been checked for a site is said once,
    // with the reason. One search failing while the rest come back is not.
    if (!okToday.length && lastError) {
      await mail(`rank-failed:${site.id}`, `RANK CHECK: could not check ${site.client_name} today`, [
        `Pulse tried to look up ${site.client_name}'s key searches on Google through Bright Data and none has come back today.`, '', `What it said: ${lastError}`, '',
        'Nothing else is affected: the Google watch page and the reports do not depend on this. Pulse will try again.', '', 'This email goes to you only.',
      ].join('\n'), { now }).catch(e => console.error('[rank-check] failure email failed:', short(e)));
    }
  }
  if (summary.checked || summary.failed) setSetting('rank_stamp', String(Date.now()));
  if (!stop) return summary;
  // Why the run stopped early, in words, and the owner told once.
  const left = sites.reduce((n, s) => n + [...new Set(keySearchesOf(s).map(k => k.keyword))].filter(k => !db.prepare("SELECT 1 FROM rank_checks WHERE site_id = ? AND keyword = ? AND checked_on = ? AND status = 'ok'").get(s.id, k, day)).length, 0);
  const checkedToday = db.prepare("SELECT COUNT(*) AS n FROM rank_checks WHERE checked_on = ? AND status = 'ok'").get(day).n;
  const monthly = (usage()[month] || 0) >= CREDITS_A_MONTH;
  const foot = 'This email goes to you only.';
  if (stop === 'records') {
    summary.stopped = `Bright Data sent ${heavy} records for one search, and it bills by the record, so Pulse counted all ${heavy} and has stopped for now.`;
    if (notify) await mail(`rank-records:${day}`, 'RANK CHECK: Bright Data is charging more than expected', [
      summary.stopped, '', 'The check was built on one credit for each search. Pulse will not run past its own limits, so the free allowance is safe, but far fewer searches can be checked this way.', '',
      'Please look at the Billing page in Bright Data to see what today has used, and tell me. To switch the check off, use Remove key in Pulse\'s Settings.', '', foot,
    ].join('\n'), { now }).catch(e => console.error('[rank-check] records email failed:', short(e)));
  } else if (stop === 'limit') {
    summary.stopped = monthly
      ? `Pulse's own limit of ${CREDITS_A_MONTH} lookups a month has been reached, so the rest wait until the 1st.`
      : `Pulse's own limit of ${CREDITS_A_DAY} lookups a day has been reached, so the rest wait until tomorrow.`;
    if (notify) await mail(monthly ? `rank-limit:${month}` : 'rank-limit', monthly ? 'RANK CHECK: this month\'s limit was reached' : 'RANK CHECK: today\'s limit was reached', [
      summary.stopped, '', `${checkedToday} ${checkedToday === 1 ? 'search has' : 'searches have'} been checked today and ${left} ${left === 1 ? 'is' : 'are'} still to do. The limit is there so the free Bright Data allowance can never be overrun.`, '',
      'If more sites have gone on the weekly rankings report, the limit in lib/rank-check.js may need raising.', '', foot,
    ].join('\n'), { once: monthly, now }).catch(e => console.error('[rank-check] limit email failed:', short(e)));
  } else if (stop === 'off') {
    summary.stopped = 'The Bright Data key was removed while the check was running, so it stopped.';
  } else {
    summary.stopped = summary.sites.map(s => s.lastError).filter(Boolean).at(-1) || 'Bright Data refused the request.';
  }
  return summary;
}
