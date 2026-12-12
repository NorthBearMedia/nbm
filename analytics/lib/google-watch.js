// The Google watch: is a site moving the right way on Google, almost as
// it happens? One private page per site for the owner, fed live from
// Search Console, and one short email to him on weekday mornings.
//
// Search Console is the only source, and it sets the pace:
//   - Hour by hour totals arrive about six hours behind, and Google says
//     which hour is the first it is still counting. Only finished hours
//     are compared, so today is never set against a fuller yesterday.
//   - Day by day figures, and the figures for each search, come in
//     Google's own days, which run on Pacific time (for the UK, 8am to
//     8am). The day still running is left out of every comparison, and a
//     day that has ended goes in only once Google has counted most of it.
//   - A position is only recorded when the site was actually shown. A
//     search the site is never shown for has no position here at all,
//     and the page says so rather than guess.
import db, { getSetting } from '../database.js';
import { config } from '../config.js';
import { addDays, toISODate, formatDate } from './dates.js';
import * as gscApi from './gsc.js';
import { getAppUrl, getRankKey } from './runtime-config.js';
import { keySearchesOf, matchesKeySearch, brandMatcher, weekChange, spanText, isWeeklyRankings } from './weekly-rankings.js';
import { ranksFor, rankText, ordinal, isRankSite } from './rank-check.js';

const HOUR = 3_600_000;
const GOOGLE_ZONE = 'America/Los_Angeles';
// A day that has ended goes into the seven day totals once Google has
// finished counting this many of its 24 hours. The hours still to come
// are the end of Google's day, which for a UK site is the small hours.
const HOURS_TO_COUNT_A_DAY = 14;
// A key search that has started, come back or stopped showing counts in
// the verdict only on this many showings. One or two are chance, and the
// bar is the same for and against.
const SHOWINGS_TO_COUNT = 3;

const nf = new Intl.NumberFormat('en-GB');
const n0 = v => nf.format(Math.round(v || 0));
const p1 = v => (v == null ? '' : v.toFixed(1));
// An error in a few plain words. Older messages in Pulse carry long
// dashes; they become commas here so nothing new shows one.
const short = (err, len = 160) => String(err?.message || err || '').replace(/\s*[\u2012-\u2015]\s*/g, ', ').replace(/\s+/g, ' ').slice(0, len);
const within = (date, w) => date >= w.start && date <= w.end;
const dayName = iso => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n0(n)} times`);
const placesText = n => { const size = Math.abs(n).toFixed(1).replace(/\.0$/, ''); return `${size} ${size === '1' ? 'place' : 'places'}`; };

// Clicks, showings and the position weighted by how often each row was shown.
function roll(rows) {
  let clicks = 0, shown = 0, weighted = 0;
  for (const r of rows) {
    clicks += r.clicks || 0;
    shown += r.impressions || 0;
    weighted += (r.position || 0) * (r.impressions || 0);
  }
  return { clicks, shown, position: shown ? weighted / shown : null };
}

// The date and hour an instant falls in, on the clock the business keeps.
function localHour(at) {
  const s = new Date(at).toLocaleString('sv-SE', { timeZone: config.timezone, hour12: false });
  return { date: s.slice(0, 10), hour: Number(s.slice(11, 13)) % 24 };
}

// One page can reach Google under several addresses: http and https,
// with and without www. Here they are one page, so an old page seen
// under a second address is not called new.
const bareHost = host => String(host || '').toLowerCase().replace(/^www\./, '');
const urlParts = url => String(url || '').match(/^https?:\/\/([^/?#]+)([^?#]*)(.*)$/i);
function pageKey(url) {
  const m = urlParts(url);
  return m ? `${bareHost(m[1])}${m[2] || '/'}${m[3]}` : String(url || '');
}
// What a reader sees: the path, with the host in front only when it is
// not the site's own (a shop. or blog. address on a domain property).
function pageLabel(url, site) {
  const m = urlParts(url);
  if (!m) return String(url || '');
  let path = (m[2] || '/') + m[3];
  try { path = decodeURI(path); } catch { /* keep it as it came */ }
  if (bareHost(m[1]) !== bareHost(site.domain)) return `${bareHost(m[1])}${path}`;
  return path === '/' ? 'Homepage' : path;
}
// Of the addresses in these rows, the one shown most.
function mostShown(rows) {
  const by = new Map();
  for (const r of rows) by.set(r.page, (by.get(r.page) || 0) + (r.impressions || 0));
  return [...by].sort((x, y) => y[1] - x[1] || String(x[0]).localeCompare(String(y[0])))[0]?.[0] || null;
}

// Something the owner can put right in the site form, as opposed to a
// read of Google that failed.
const notReady = message => Object.assign(new Error(message), { status: 409 });

// The UK clock hour at which Google's day begins: 8 for nearly all of the
// year, 7 in the few weeks when the UK and US clocks are out of step.
export function googleDayStart(now) {
  const [hh, mm, ss] = now.toLocaleString('sv-SE', { timeZone: GOOGLE_ZONE, hour12: false }).slice(11).split(':').map(Number);
  const hour = localHour(now.getTime() - ((hh % 24) * 3600 + mm * 60 + ss) * 1000).hour;
  const name = hour === 0 ? 'midnight' : hour === 12 ? 'midday' : hour < 12 ? `${hour}am` : `${hour - 12}pm`;
  return `${name} to ${name}`;
}

// How many of a Google day's 24 hours Google has finished counting, by
// its hourly marker. null when there are no hourly figures to go by.
// Google writes its own clock offset on every hour it reports, so its
// midnight for a date is read from the nearest of those.
function hoursCounted(hours, date) {
  if (!hours?.rows?.length) return null;
  const offset = at => (String(at).match(/([+-]\d{2}:\d{2}|Z)$/) || [])[1] || 'Z';
  const near = hours.rows.findLast(r => String(r.at).slice(0, 10) <= date) || hours.rows[0];
  const midnight = Date.parse(`${date}T00:00:00${offset(near.at)}`);
  const done = hours.firstIncompleteHour ? Date.parse(hours.firstIncompleteHour) : Date.parse(hours.rows.at(-1).at) + HOUR;
  if (Number.isNaN(midnight) || Number.isNaN(done)) return null;
  return Math.max(0, Math.min(24, (done - midnight) / HOUR));
}

// Which way one key search moved between two runs of seven days.
//
// Position: at least ten showings on both sides and a full place, the
// same bar as the weekly report, because under that a "jump" is noise.
// Reach: shown markedly more or less often, by the same rule the reports
// use for any count. Google shows a page more as it comes to trust it, so
// reach is usually the first thing to move.
//
// The two can disagree. A family of searches that starts to show for new,
// longer searches lower down the page is shown more and averages lower,
// and that is progress, not a slip. So a disagreement is called neither
// up nor down: the row says what happened and the verdict leaves it out.
//
// A search with nothing in the seven days before is "newly showing" only
// if it had nothing in the weeks before that either (`prior` is its
// showings in those weeks). Otherwise it is showing again after a gap.
export function directionOf(a, b, prior = 0) {
  if (!a.shown && !b.shown) return { state: 'none', text: 'Not shown' };
  if (!b.shown) return prior > 0 ? { state: 'back', text: 'Showing again' } : { state: 'new', text: 'Newly showing' };
  if (!a.shown) return { state: 'gone', text: 'Not shown this week' };
  const places = b.position - a.position;   // positive: it moved up the page
  const moved = a.shown >= 10 && b.shown >= 10 && Math.abs(places) >= 1 ? (places > 0 ? 'up' : 'down') : null;
  const reach = weekChange(a.shown, b.shown)?.kind;
  if (moved && reach && reach !== 'level' && reach !== moved) {
    return { state: 'level', by: 'mixed', places, text: moved === 'down' ? 'Shown more, lower down' : 'Higher up, shown less' };
  }
  if (moved) return { state: moved, by: 'position', places, text: `${moved === 'up' ? 'Up' : 'Down'} ${placesText(places)}` };
  if (reach === 'up' || reach === 'down') return { state: reach, by: 'reach', places, text: reach === 'up' ? 'Shown more' : 'Shown less' };
  return { state: 'level', places, text: 'Level' };
}

// An early sign: a key search that has sat well away from its usual
// place on each of the last two days Google has counted. The seven day
// comparison is slow to show a sharp move, and a search that drops three
// places should not wait a week to be noticed.
//
// One odd day must not set it off, either as the day itself or, the day
// after, as the thing the next two days are measured against. So:
//   - both of the last two days must have at least five showings, and
//     each must be two places or more away, the same way;
//   - what they are measured against is the middle value (the median) of
//     the five days before, which one odd day cannot move, and at least
//     four of those days must have five showings, or the "usual" place
//     would rest on too little.
// `days` is the search's last seven counted days, oldest first, each
// { shown, position }. It is a prompt to look, not part of the verdict.
export function earlySign(days) {
  if (!Array.isArray(days) || days.length < 7) return null;
  const enough = d => d && d.shown >= 5 && d.position != null;
  const lastTwo = days.slice(-2), before = days.slice(-7, -2).filter(enough).map(d => d.position).sort((a, b) => a - b);
  if (!lastTwo.every(enough) || before.length < 4) return null;
  const usual = before.length % 2 ? before[(before.length - 1) / 2] : (before[before.length / 2 - 1] + before[before.length / 2]) / 2;
  const gaps = lastTwo.map(d => usual - d.position);   // positive: higher up than usual
  const kind = gaps.every(g => g >= 2) ? 'up' : gaps.every(g => g <= -2) ? 'down' : null;
  if (!kind) return null;
  const shown = lastTwo[0].shown + lastTwo[1].shown;
  const now = (lastTwo[0].position * lastTwo[0].shown + lastTwo[1].position * lastTwo[1].shown) / shown;
  return { kind, now, was: usual, text: `${kind === 'up' ? 'Higher' : 'Lower'} on each of the last 2 days: about ${p1(now)}, against a usual ${p1(usual)} in the 5 days before` };
}

// A true rank from the daily check, ready for the page: where the site
// sits in Google's own results for the search as written, and how that
// compares with the check a week before (or the last one, until there
// is a week of them).
export function rankView(r, site) {
  if (!r) return null;
  const ref = r.weekAgo || r.before;
  // `places` is how far it moved, for putting the biggest moves first:
  // into or out of the top 100 counts as the biggest move there is.
  let change = { kind: 'first', places: 0, text: 'First check' };
  if (ref) {
    const when = `on ${ref.label}`;
    if (r.position && ref.position) {
      const diff = ref.position - r.position;
      change = diff === 0 ? { kind: 'level', places: 0, text: `The same as ${when}` } : { kind: diff > 0 ? 'up' : 'down', places: Math.abs(diff), text: `${diff > 0 ? 'Up' : 'Down'} ${Math.abs(diff)} from ${ordinal(ref.position)} ${when}` };
    } else if (r.position) change = { kind: 'up', places: 100, text: `Was ${rankText(ref)} ${when}` };
    else if (ref.position) change = { kind: 'down', places: 100, text: `Was ${ordinal(ref.position)} ${when}` };
    else change = { kind: 'level', places: 0, text: `The same as ${when}` };
  }
  return { date: r.date, label: r.label, position: r.position, depth: r.depth, text: rankText(r), page: r.url ? pageLabel(r.url, site) : null, change, failedOn: r.failedOn || null };
}

// Hour by hour, on the UK clock. Only hours Google has finished counting
// go into "so far", and each earlier day is cut at the same hour.
function hourly(hours, now, today) {
  if (!hours?.rows?.length) return null;
  const cut = hours.firstIncompleteHour ? Date.parse(hours.firstIncompleteHour) : NaN;
  const finished = t => Number.isNaN(cut) || t < cut;
  const rows = hours.rows.map(r => {
    const t = Date.parse(r.at);
    return { ...localHour(t), t, clicks: r.clicks, shown: r.impressions };
  });
  // The last hour Google has finished. A quiet hour can have no row of
  // its own, so this comes from Google's marker when it gives one.
  const edge = Number.isNaN(cut) ? rows.at(-1).t : cut - HOUR;
  if (edge < rows[0].t) return null;
  const latest = localHour(edge);
  const covered = rows[0].date;   // the first day is only part there
  const sum = list => list.reduce((a, r) => ({ clicks: a.clicks + r.clicks, shown: a.shown + r.shown }), { clicks: 0, shown: 0 });
  const tag = date => (date === today ? 'today' : date === addDays(today, -1) ? 'yesterday' : '');
  const row = (date, note, list) => ({ date, label: dayName(date), tag: tag(date), note, ...sum(list) });
  const upTo = (date, note) => row(date, note, rows.filter(r => r.date === date && r.hour <= latest.hour && r.t <= edge));
  const whole = (date, note) => row(date, note, rows.filter(r => r.date === date));
  const keep = list => list.filter(r => r.date > covered);
  // A day is whole once Google has finished its last hour.
  const lastWhole = latest.hour === 23 ? latest.date : addDays(latest.date, -1);
  // The last 48 hours as one unbroken run, so a quiet hour with no row
  // of its own still has its place and the chart's days line up.
  const at = new Map(rows.map(r => [r.t, r])), end = rows.at(-1).t;
  const strip = [];
  for (let t = Math.max(rows[0].t, end - 47 * HOUR); t <= end; t += HOUR) {
    const r = at.get(t), when = localHour(t);
    strip.push({ date: when.date, label: dayName(when.date), hour: when.hour, clicks: r?.clicks || 0, shown: r?.shown || 0, complete: finished(t) });
  }
  return {
    latest: { date: latest.date, label: dayName(latest.date), tag: tag(latest.date), hour: latest.hour, to: `${String(latest.hour).padStart(2, '0')}:59` },
    behindHours: Math.max(0, Math.round((now.getTime() - (edge + HOUR)) / HOUR)),
    soFar: latest.hour === 23 ? [] : keep([upTo(latest.date, ''), upTo(addDays(latest.date, -1), 'the day before'), upTo(addDays(latest.date, -7), 'a week before')]),
    wholeDays: keep([whole(lastWhole, ''), whole(addDays(lastWhole, -1), 'the day before'), whole(addDays(lastWhole, -7), 'a week before')]),
    strip,
  };
}

// The verdict, by rule, with reasons a reader can check against the
// table under it. Two things are weighed, each on its own.
//
// The key searches: one counts for when it is up, or has started or come
// back on at least three showings; one counts against when it is down,
// or has stopped showing after at least three showings the week before.
// Two or more either way decides it. A row where position and showings
// disagree counts for neither side.
//
// Visitors: clicks from Google, up or down by the reports' usual rule.
//
// The page prints this rule, so the two must be changed together.
export function watchVerdict(w) {
  const ups = [], downs = [], asides = [];
  const tally = { up: 0, new: 0, back: 0, level: 0, down: 0, gone: 0, none: 0 };
  const few = 'Too few showings to count yet.';
  let score = 0;
  for (const k of w.keys) {
    const d = k.direction, a = k.now, b = k.before;
    const name = `"${k.keyword}"${k.exact ? ' (that exact search)' : ''}`;
    tally[d.state]++;
    if (d.state === 'up' && d.by === 'position') { score++; ups.push(`${name} is up ${placesText(d.places)}, to position ${p1(a.position)}.`); }
    else if (d.state === 'up') { score++; ups.push(`${name} was shown ${times(a.shown)}, up from ${n0(b.shown)}, at about position ${n0(a.position)}.`); }
    else if (d.state === 'down' && d.by === 'position') { score--; downs.push(`${name} is down ${placesText(d.places)}, to position ${p1(a.position)}.`); }
    else if (d.state === 'down') { score--; downs.push(`${name} was shown ${times(a.shown)}, down from ${n0(b.shown)}.`); }
    else if (d.state === 'new' || d.state === 'back') {
      const what = `${name} ${d.state === 'new' ? 'has started to show' : 'is showing again after a week of nothing'}: shown ${times(a.shown)}, most recently at position ${n0(k.lastSeen?.position ?? a.position)}.`;
      if (a.shown >= SHOWINGS_TO_COUNT) { score++; ups.push(what); } else asides.push(`${what} ${few}`);
    } else if (d.state === 'gone') {
      const what = `${name} was not shown at all. It was shown ${times(b.shown)} in the 7 days before, at position ${p1(b.position)}.`;
      if (b.shown >= SHOWINGS_TO_COUNT) { score--; downs.push(what); } else asides.push(`${what} Too few showings to count.`);
    }
  }
  const t = w.totals, visitors = weekChange(t.now.clicks, t.before.clicks)?.kind || 'level';
  const clicks = `Visitors from Google: ${n0(t.now.clicks)} in the last 7 days`;
  const clickLine = visitors === 'up' ? `${clicks}, up from ${n0(t.before.clicks)}.` : visitors === 'down' ? `${clicks}, down from ${n0(t.before.clicks)}.` : `${clicks}, much the same as the ${n0(t.before.clicks)} before.`;
  // Showings for searches that do not name the business: worth a line
  // when they move, but not part of the rule, which is about the key
  // searches the work is aimed at.
  const reach = weekChange(w.nonBrand.now.shown, w.nonBrand.before.shown)?.kind;
  const reachLine = reach === 'up' || reach === 'down' ? `Searches that do not name ${w.site.clientName}: shown ${n0(w.nonBrand.now.shown)} times, ${reach} from ${n0(w.nonBrand.before.shown)}.` : null;

  const seen = score >= 2 ? 'up' : score <= -2 ? 'down' : 'level';
  const kind = seen === 'level' ? visitors : visitors === 'level' || visitors === seen ? seen : 'mixed';
  const headline = { up: 'Moving the right way', down: 'Slipping back', mixed: 'Mixed picture', level: 'Holding steady' }[kind];
  const detail = [
    seen === 'up' ? 'The key searches are gaining ground.' : seen === 'down' ? 'The key searches are losing ground.' : 'The key searches are much where they were.',
    visitors === 'up' ? 'Visitors from Google are up.' : visitors === 'down' ? 'Visitors from Google are down.' : 'Visitors from Google are level.',
  ].join(' ');
  const parts = [[tally.up, 'up'], [tally.new, 'newly showing'], [tally.back, 'showing again'], [tally.level, 'level'], [tally.down, 'down'], [tally.gone, 'no longer showing'], [tally.none, 'not showing']]
    .filter(([n]) => n > 0).map(([n, word]) => `${n0(n)} ${word}`);
  // The reasons lead with the side the sentence above describes, and the
  // other side always gets a say: four lines and two, then whatever room
  // is left. When visitors alone decide the headline, their line is first.
  const lead = seen === 'down' ? downs : ups, other = seen === 'down' ? ups : downs;
  const keyLines = [...lead.slice(0, 4), ...other.slice(0, 2), ...lead.slice(4), ...other.slice(2)].slice(0, 6);
  const unlisted = lead.length + other.length - keyLines.length;
  const visitorsFirst = seen === 'level' && visitors !== 'level';
  const reasons = [...(visitorsFirst ? [clickLine] : []), ...keyLines, ...(visitorsFirst ? [] : [clickLine]), ...(reachLine ? [reachLine] : []), ...asides].slice(0, 8);
  if (unlisted > 0) reasons.push(`${n0(unlisted)} more key ${unlisted === 1 ? 'search' : 'searches'} moved: the table on the page has them all.`);
  // Early signs: sharp moves in the last two days, slips first. Said
  // beside the verdict, never counted in it.
  const signs = w.keys.filter(k => k.recent).sort((x, y) => (x.recent.kind === 'down' ? 0 : 1) - (y.recent.kind === 'down' ? 0 : 1))
    .map(k => ({ kind: k.recent.kind, text: `"${k.keyword}"${k.exact ? ' (that exact search)' : ''} has sat ${k.recent.kind === 'down' ? 'lower' : 'higher'} on each of the last 2 days: about position ${p1(k.recent.now)}, against a usual ${p1(k.recent.was)} in the 5 days before.` })).slice(0, 4);
  return { kind, headline, detail, score, visitors, tally: `Key searches: ${parts.join(', ')}.`, reasons, signs };
}

// opts.now and opts.sources exist for tests; a real run reads Search
// Console directly.
export async function gatherGoogleWatch(site, opts = {}) {
  const gsc = opts.sources?.gsc || gscApi;
  const now = opts.now ? new Date(opts.now) : new Date();
  const today = toISODate(now);
  const googleToday = now.toLocaleDateString('en-CA', { timeZone: GOOGLE_ZONE });
  const url = String(site.gsc_site_url || '').trim();
  if (!url) throw notReady('Search Console is not connected for this site. Add its Search Console property in the site form.');
  const keySearches = keySearchesOf(site);
  if (!keySearches.length) throw notReady('This site has no key searches yet. Add them in the site form.');
  const isBrand = brandMatcher(site);
  // Only a refusal is answered with "add the address": a timeout or a
  // busy Google passes by itself.
  const cannotRead = err => {
    const why = short(err, 120);
    const fix = /permission|forbidden|not authori[sz]ed|\b403\b/i.test(why)
      ? `Pulse reads it as ${gscApi.gscAuth().subject}: add that address as a user on the property in Search Console.`
      : 'This usually passes by itself: the next read tries again.';
    return new Error(`Pulse could not read Search Console for ${url} (${why}). ${fix}`);
  };
  const from = addDays(googleToday, -45);
  const notes = [];

  const [dayRead, hourRead] = await Promise.allSettled([gsc.fetchDays(url, from, googleToday), gsc.fetchHours(url, addDays(googleToday, -9), googleToday)]);
  if (dayRead.status === 'rejected') throw cannotRead(dayRead.reason);
  const days = dayRead.value, hours = hourRead.status === 'fulfilled' ? hourRead.value : null;
  if (!hours) notes.push(`Google did not give hour by hour figures this time (${short(hourRead.reason, 80)}), so today so far is left out.`);

  // Which days go into the seven day totals. Never Google's day still
  // running: Google hands it back as a row of noughts. A day that has
  // ended goes in once Google has finished counting most of its hours;
  // before that it would sit in the total as a short day and drag the
  // comparison down, which is how a delay at Google would otherwise read
  // as a fall. With no hourly figures to go by, a day Google marks as
  // unfinished is left out only while it is still empty.
  const ended = days.rows.filter(r => r.date < googleToday);
  const settled = r => {
    const done = hoursCounted(hours, r.date);
    if (done != null) return done >= HOURS_TO_COUNT_A_DAY;
    return r.impressions > 0 || !days.firstIncompleteDate || r.date < days.firstIncompleteDate;
  };
  const counted = ended.slice();
  while (counted.length && !settled(counted.at(-1))) counted.pop();
  if (!counted.some(r => r.impressions > 0)) throw notReady('Google has not shown this site in any search in the last six weeks, so there is nothing to watch yet.');
  const last = counted.at(-1).date;
  const win = back => ({ start: addDays(last, -6 - back), end: addDays(last, -back) });
  const windows = { now: win(0), before: win(7), earlier: win(14) };

  let byQuery, byPage, queryPages;
  try {
    [byQuery, byPage, queryPages] = await Promise.all([
      gsc.fetchRows(url, from, last, ['date', 'query']),
      gsc.fetchRows(url, from, last, ['date', 'page']),
      gsc.fetchRows(url, windows.now.start, last, ['query', 'page']),
    ]);
  } catch (err) { throw cannotRead(err); }

  const stripDays = Array.from({ length: 14 }, (_, i) => addDays(last, i - 13));
  const totalOf = w => roll(counted.filter(r => within(r.date, w)));
  const nonBrandOf = w => roll(byQuery.filter(r => within(r.date, w) && !isBrand(r.query)));
  const three = name => ({ now: name(windows.now), before: name(windows.before), earlier: name(windows.earlier) });

  // True ranks from the daily check, when there is one (lib/rank-check.js).
  const ranks = opts.ranks !== undefined ? opts.ranks : ranksFor(site.id, keySearches.map(k => k.keyword));
  const lastSeven = Array.from({ length: 7 }, (_, i) => addDays(last, i - 6));
  const keys = keySearches.map(k => {
    // A search that names the business is kept out of the other key
    // searches, as in the weekly report.
    const mine = r => matchesKeySearch(r.query, k) && (k.exact || isBrand(k.keyword) || !isBrand(r.query));
    const rows = byQuery.filter(mine);
    const of = w => roll(rows.filter(r => within(r.date, w)));
    const a = of(windows.now), b = of(windows.before);
    const prior = roll(rows.filter(r => r.date < windows.before.start)).shown;
    const lastDate = rows.reduce((d, r) => (r.impressions > 0 && r.date > d ? r.date : d), '');
    // The page Google shows most for it, whichever address it used.
    const pages = new Map();
    for (const r of queryPages) {
      if (!mine(r)) continue;
      const key = pageKey(r.page), e = pages.get(key) || { shown: 0, rows: [] };
      e.shown += r.impressions || 0;
      e.rows.push(r);
      pages.set(key, e);
    }
    const top = [...pages.values()].sort((x, y) => y.shown - x.shown)[0];
    const pageUrl = top ? mostShown(top.rows) : null;
    // The early sign is looked for on the search exactly as written when
    // it has the showings: a family's average also moves when new, longer
    // searches join it, which is not the site moving. Otherwise the family.
    const daily = pick => lastSeven.map(d => roll(rows.filter(r => r.date === d && pick(r))));
    const itself = daily(r => String(r.query).toLowerCase().replace(/\s+/g, ' ').trim() === k.keyword), family = daily(() => true);
    return {
      keyword: k.keyword, exact: k.exact,
      now: a, before: b, earlier: of(windows.earlier),
      direction: directionOf(a, b, prior),
      pageOne: a.position != null && a.position <= 10.5,
      strip: stripDays.map(d => { const x = roll(rows.filter(r => r.date === d)); return { date: d, label: dayName(d), shown: x.shown, clicks: x.clicks, position: x.position }; }),
      lastSeen: lastDate ? { date: lastDate, label: dayName(lastDate), position: roll(rows.filter(r => r.date === lastDate)).position } : null,
      page: pageUrl ? pageLabel(pageUrl, site) : null,
      recent: earlySign(itself.slice(-2).every(d => d.shown >= 5) ? itself : family),
      rank: rankView(ranks?.[k.keyword], site),
    };
  });

  // Pages and searches Google has only just started to show: first seen
  // in the last seven days, with nothing in the month before. That needs
  // four weeks of earlier figures to be there, or a property Google has
  // only just begun counting would have everything called new. Without
  // them the page says it cannot tell yet.
  const haveHistory = counted[0].date <= addDays(windows.now.start, -28);
  const firstSeen = (rows, keyOf) => {
    const seen = new Map();
    for (const r of rows) {
      if (!(r.impressions > 0)) continue;
      const key = keyOf(r), e = seen.get(key) || { key, first: r.date, rows: [] };
      if (r.date < e.first) e.first = r.date;
      e.rows.push(r);
      seen.set(key, e);
    }
    return (haveHistory ? [...seen.values()].filter(e => e.first >= windows.now.start) : [])
      .map(e => ({ ...e, firstLabel: dayName(e.first), ...roll(e.rows) }))
      .sort((x, y) => y.shown - x.shown || x.key.localeCompare(y.key));
  };
  const lean = r => ({ first: r.first, firstLabel: r.firstLabel, shown: r.shown, clicks: r.clicks, position: r.position });
  const freshPages = firstSeen(byPage, r => pageKey(r.page));
  // New searches that belong to a key search come first: they are the
  // ones the work is aimed at. The rest are mostly one-offs.
  const familyOf = query => keySearches.find(k => matchesKeySearch(query, k))?.keyword || null;
  const freshSearches = firstSeen(byQuery, r => r.query).filter(r => !isBrand(r.key)).map(r => ({ ...r, family: familyOf(r.key) }))
    .sort((x, y) => Boolean(y.family) - Boolean(x.family) || y.shown - x.shown || x.key.localeCompare(y.key));

  // The headline numbers, each with the word for how it moved and the
  // number it is set against, so the word can be checked.
  const totals = three(totalOf), nonBrand = three(nonBrandOf);
  const showing = keys.filter(k => k.now.shown > 0).length, showingBefore = keys.filter(k => k.before.shown > 0).length;
  const versus = n => `${n0(n)} in the 7 days before`;
  const cell = (label, cur, prev) => ({ label, value: n0(cur), change: weekChange(cur, prev), sub: versus(prev) });
  const cells = [
    cell('Visitors from Google', totals.now.clicks, totals.before.clicks),
    cell('Times shown in Google', totals.now.shown, totals.before.shown),
    cell('Non-brand visitors', nonBrand.now.clicks, nonBrand.before.clicks),
    cell('Non-brand times shown', nonBrand.now.shown, nonBrand.before.shown),
    {
      label: 'Key searches showing', value: `${n0(showing)} of ${n0(keys.length)}`,
      change: showing === showingBefore ? { kind: 'level', text: 'Level' } : { kind: showing > showingBefore ? 'up' : 'down', text: `${showing > showingBefore ? 'Up' : 'Down'} from ${n0(showingBefore)}` },
      sub: `${n0(keys.filter(k => k.pageOne).length)} on page one`,
    },
  ];

  if (days.firstIncompleteDate && days.firstIncompleteDate <= last) {
    notes.unshift(`Google is still counting ${dayName(days.firstIncompleteDate)}${days.firstIncompleteDate < last ? ' onwards' : ''}, so the last 7 days can still rise a little.`);
  }
  const due = addDays(googleToday, -1);
  if (last < due) {
    notes.unshift(`Google is running behind: it has not finished counting ${dayName(addDays(last, 1))}${addDays(last, 1) < due ? ' onwards' : ''}, so the last 7 days end on ${dayName(last)} for now.`);
  }

  const data = {
    site: { id: site.id, clientName: site.client_name, domain: site.domain },
    fetchedAt: now.toISOString(),
    today, last, lastLabel: dayName(last), googleDay: googleDayStart(now),
    windows: Object.fromEntries(Object.entries(windows).map(([name, w]) => [name, { ...w, text: spanText(w.start, w.end) }])),
    totals, nonBrand, cells,
    days: counted.slice(-28).map(r => ({ date: r.date, label: dayName(r.date), clicks: r.clicks, shown: r.impressions, position: r.position, counting: Boolean(days.firstIncompleteDate && r.date >= days.firstIncompleteDate) })),
    hours: hourly(hours, now, today),
    keys,
    // Whether the daily rank check is switched on, and when it last ran.
    rankCheck: (() => {
      const dates = keys.map(k => k.rank?.date).filter(Boolean).sort();
      // On for this site only if the daily run really looks it up: a
      // key alone is not enough for a site that is not on the weekly
      // rankings report or has no domain.
      return { on: Boolean(dates.length) || Boolean(opts.ranks === undefined && getRankKey() && isRankSite(site)), date: dates.at(-1) || null, label: dates.length ? dayName(dates.at(-1)) : null };
    })(),
    newPages: { known: haveHistory, total: freshPages.length, rows: freshPages.slice(0, 8).map(r => { const address = mostShown(r.rows); return { page: pageLabel(address, site), url: address, ...lean(r) }; }) },
    newSearches: { known: haveHistory, total: freshSearches.length, rows: freshSearches.slice(0, 8).map(r => ({ query: r.key, key: r.family, ...lean(r) })) },
    notes,
  };
  // A rank from an earlier day than the latest check (its own lookup
  // failed since) is marked, so it is never read as today's.
  for (const k of keys) if (k.rank) k.rank.old = k.rank.date !== data.rankCheck.date;
  data.verdict = watchVerdict(data);
  return data;
}

// The owner's morning email, one block per site, as plain text.
export function watchEmailText(w, link) {
  const t = w.totals, v = w.verdict;
  const lines = [`${w.site.clientName.toUpperCase()}: ${v.headline}`, v.detail, v.tally, ...(v.signs || []).map(sign => `Early sign: ${sign.text}`), '', ...v.reasons.map(r => `- ${r}`), ''];
  lines.push(`Last 7 days (${w.windows.now.text}): ${n0(t.now.clicks)} visitors from Google, shown ${n0(t.now.shown)} times. The 7 days before: ${n0(t.before.clicks)} visitors, shown ${n0(t.before.shown)} times.`);
  // Yesterday as a whole day once Google has finished it. If its last
  // hour or two are still being counted when the email goes, yesterday
  // "so far" against the same hours of the earlier days says more than
  // falling back to the day before.
  const hr = w.hours, part = Boolean(hr && hr.latest.tag === 'yesterday' && hr.soFar.length);
  const [d, d1, d7] = (part ? hr.soFar : hr?.wholeDays) || [];
  if (d) {
    const name = d.tag ? d.tag.charAt(0).toUpperCase() + d.tag.slice(1) : d.label;
    lines.push(`${name}${part ? ` to ${hr.latest.to}` : ''}: ${n0(d.clicks)} visitors from Google${d1 ? `. ${part ? 'The same hours the day before' : 'The day before'}: ${n0(d1.clicks)}` : ''}${d7 ? `. A week before: ${n0(d7.clicks)}` : ''}.`);
  }
  for (const note of w.notes) lines.push(note);
  // True ranks, kept to eight lines: first the four that moved most,
  // then the searches Search Console cannot see, then the rest, and all
  // of them printed in the order they are set up. The page has them all.
  const ranked = w.keys.filter(k => k.rank);
  if (ranked.length) {
    const all = ranked.map((k, i) => ({ k, i }));
    const movers = all.filter(x => x.k.rank.change.places > 0).sort((x, y) => y.k.rank.change.places - x.k.rank.change.places || x.i - y.i).slice(0, 4);
    const unseen = all.filter(x => !x.k.now.shown && !movers.includes(x));
    const rest = all.filter(x => !movers.includes(x) && !unseen.includes(x));
    const order = [...movers, ...unseen, ...rest].slice(0, 8).sort((x, y) => x.i - y.i);
    lines.push('', `True ranks on Google UK (checked ${w.rankCheck.label}):`);
    for (const { k } of order) lines.push(`- ${k.keyword}: ${k.rank.text}${k.rank.change.kind === 'up' || k.rank.change.kind === 'down' ? `. ${k.rank.change.text}` : ''}${k.rank.old ? ` (last checked ${k.rank.label})` : ''}`);
    if (ranked.length > order.length) lines.push(`- and ${n0(ranked.length - order.length)} more on the page`);
  }
  lines.push('', `Live page: ${link}`);
  return lines.join('\n');
}

// A weekday on the UK clock, from 08:00 until 18:00: the hours in which
// a restart should still send that day's email if it has not gone. Better
// late in the working day than not at all; never in the evening.
export function isWatchDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(now);
  const part = type => parts.find(p => p.type === type)?.value || '';
  const hour = Number(part('hour')) % 24;
  return !['Sat', 'Sun'].includes(part('weekday')) && hour >= 8 && hour < 18;
}

// One short email to the owner on weekday mornings, covering every site
// on the weekly rankings report. It goes through sendAlert, which only
// ever writes to the owner, and once a day: the log is checked before
// Google is asked, and one send runs at a time, because a restart's
// catch-up and a timed run can land in the same seconds and both would
// pass that check before either had sent.
//
// lastTry: false (the 08:00 run) holds the email back if Google could not
// be read for a site, so the 08:30 run can try the read again. The last
// try sends whatever it has, saying which site could not be read.
let sending = null;
export function sendGoogleWatch(opts = {}) {
  if (!sending) sending = sendOnce(opts).finally(() => { sending = null; });
  return sending;
}
async function sendOnce({ now = new Date(), lastTry = true } = {}) {
  const day = toISODate(now), key = `google-watch:${day}`;
  let log = {};
  try { log = JSON.parse(getSetting('monitor_alert_log') || '{}'); } catch { /* an unreadable log is an empty one */ }
  if (log[key]) return { sent: false, reason: 'already sent' };
  const sites = db.prepare('SELECT * FROM sites WHERE active = 1 ORDER BY client_name COLLATE NOCASE').all().filter(isWeeklyRankings);
  if (!sites.length) return { sent: false, reason: 'no site is on the weekly rankings report' };
  const blocks = [], heads = [];
  let unread = 0;
  for (const site of sites) {
    const link = `${getAppUrl()}/watch/${site.id}`;
    try {
      const w = await gatherGoogleWatch(site, { now });
      blocks.push(watchEmailText(w, link));
      heads.push(`${site.client_name}, ${w.verdict.headline.toLowerCase()}`);
    } catch (err) {
      unread++;
      blocks.push(`${String(site.client_name).toUpperCase()}: could not be read this morning\n\n${short(err, 400)}\n\nLive page: ${link}`);
      heads.push(`${site.client_name}, could not be read`);
    }
  }
  if (unread && !lastTry) return { sent: false, reason: 'Google could not be read for every site; the next run tries again' };
  const { sendAlert } = await import('./monitor.js');
  const subject = `GOOGLE WATCH: ${heads.length === 1 ? heads[0] : `${heads.length} sites, ${formatDate(day, { day: 'numeric', month: 'short' })}`}`;
  const foot = 'Figures are from Google Search Console. Its hourly figures run about six hours behind, and the last day can still rise a little. A position is only recorded when the site was actually shown. This email goes to you only.';
  return sendAlert(key, subject, [...blocks, foot].join('\n\n\n'), { now });
}
