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
//     8am). The day still running is left out of every comparison; the
//     day that has just ended is used, and flagged while it fills in.
//   - A position is only recorded when the site was actually shown. A
//     search the site is never shown for has no position here at all,
//     and the page says so rather than guess.
import db, { getSetting } from '../database.js';
import { config } from '../config.js';
import { addDays, toISODate, formatDate } from './dates.js';
import * as gscApi from './gsc.js';
import { getAppUrl } from './runtime-config.js';
import { keySearchesOf, matchesKeySearch, brandMatcher, weekChange, spanText, isWeeklyRankings } from './weekly-rankings.js';

const HOUR = 3_600_000;
const GOOGLE_ZONE = 'America/Los_Angeles';
const nf = new Intl.NumberFormat('en-GB');
const n0 = v => nf.format(Math.round(v || 0));
const p1 = v => (v == null ? '' : v.toFixed(1));
const short = (err, len = 160) => String(err?.message || err || '').replace(/\s+/g, ' ').slice(0, len);
const within = (date, w) => date >= w.start && date <= w.end;
const dayName = iso => formatDate(iso, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n0(n)} times`);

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

// A page address without the site in front of it.
function pathOf(url) {
  let path = String(url || '').replace(/^https?:\/\/[^/]+/i, '') || '/';
  try { path = decodeURIComponent(path); } catch { /* keep it as it came */ }
  return path === '/' ? 'Homepage' : path;
}

// A site can be watched once it has a Search Console property and key searches.
export function canWatch(site) {
  return Boolean(String(site?.gsc_site_url || '').trim()) && keySearchesOf(site).length > 0;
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
export function directionOf(a, b) {
  if (!a.shown && !b.shown) return { state: 'none', text: 'Not shown' };
  if (!b.shown) return { state: 'new', text: 'Newly showing' };
  if (!a.shown) return { state: 'gone', text: 'Not shown this week' };
  const places = b.position - a.position;   // positive: it moved up the page
  const moved = a.shown >= 10 && b.shown >= 10 && Math.abs(places) >= 1 ? (places > 0 ? 'up' : 'down') : null;
  const reach = weekChange(a.shown, b.shown)?.kind;
  const size = Math.abs(places).toFixed(1).replace(/\.0$/, '');
  if (moved && reach && reach !== 'level' && reach !== moved) {
    return { state: 'level', by: 'mixed', places, text: moved === 'down' ? 'Shown more, lower down' : 'Higher up, shown less' };
  }
  if (moved) return { state: moved, by: 'position', places, text: `${moved === 'up' ? 'Up' : 'Down'} ${size} ${size === '1' ? 'place' : 'places'}` };
  if (reach === 'up' || reach === 'down') return { state: reach, by: 'reach', places, text: reach === 'up' ? 'Shown more' : 'Shown less' };
  return { state: 'level', places, text: 'Level' };
}

// Hour by hour, on the UK clock. Only hours Google has finished counting
// go into "so far", and each earlier day is cut at the same hour.
function hourly(hours, now, today) {
  if (!hours?.rows?.length) return null;
  const cut = hours.firstIncompleteHour ? Date.parse(hours.firstIncompleteHour) : NaN;
  const rows = hours.rows.map(r => {
    const t = Date.parse(r.at);
    return { ...localHour(t), t, clicks: r.clicks, shown: r.impressions, complete: Number.isNaN(cut) || t < cut };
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
  return {
    latest: { date: latest.date, label: dayName(latest.date), tag: tag(latest.date), hour: latest.hour, to: `${String(latest.hour).padStart(2, '0')}:59` },
    behindHours: Math.max(0, Math.round((now.getTime() - (edge + HOUR)) / HOUR)),
    soFar: latest.hour === 23 ? [] : keep([upTo(latest.date, ''), upTo(addDays(latest.date, -1), 'the day before'), upTo(addDays(latest.date, -7), 'a week before')]),
    wholeDays: keep([whole(lastWhole, ''), whole(addDays(lastWhole, -1), 'the day before'), whole(addDays(lastWhole, -7), 'a week before')]),
    strip: rows.slice(-48).map(r => ({ date: r.date, label: dayName(r.date), hour: r.hour, clicks: r.clicks, shown: r.shown, complete: r.complete })),
  };
}

// The verdict, by rule, with reasons a reader can check against the
// table under it. Two things are weighed. Visibility: each key search
// that is up or newly showing counts one for, each one down or gone
// counts one against, and so do showings for searches that do not name
// the business; two or more either way decides it. Visitors: clicks from
// Google, up or down by the reports' usual rule. A single showing is
// never counted as a ranking, and a search that vanished only counts if
// it was shown at least three times before.
export function watchVerdict(w) {
  const ups = [], downs = [], asides = [];
  const tally = { up: 0, new: 0, level: 0, down: 0, gone: 0, none: 0 };
  let visibility = 0;
  for (const k of w.keys) {
    const d = k.direction, a = k.now, b = k.before;
    const name = `"${k.keyword}"${k.exact ? ' (that exact search)' : ''}`;
    tally[d.state]++;
    if (d.state === 'up' && d.by === 'position') { visibility++; ups.push(`${name} is up ${p1(Math.abs(d.places))} places, to position ${p1(a.position)}.`); }
    else if (d.state === 'up') { visibility++; ups.push(`${name} was shown ${times(a.shown)}, up from ${n0(b.shown)}, at about position ${n0(a.position)}.`); }
    else if (d.state === 'down' && d.by === 'position') { visibility--; downs.push(`${name} is down ${p1(Math.abs(d.places))} places, to position ${p1(a.position)}.`); }
    else if (d.state === 'down') { visibility--; downs.push(`${name} was shown ${times(a.shown)}, down from ${n0(b.shown)}.`); }
    else if (d.state === 'new' && a.shown >= 2) { visibility++; ups.push(`${name} has started to show: shown ${times(a.shown)}, most recently at position ${n0(k.lastSeen?.position ?? a.position)}.`); }
    else if (d.state === 'new') asides.push(`${name} was shown once, at position ${n0(a.position)}. One showing is not a ranking yet.`);
    else if (d.state === 'gone' && b.shown >= 3) { visibility--; downs.push(`${name} was not shown at all. It was shown ${times(b.shown)} in the 7 days before, at position ${p1(b.position)}.`); }
  }
  const others = `Searches that do not name ${w.site.clientName}: shown ${n0(w.nonBrand.now.shown)} times`;
  const reach = weekChange(w.nonBrand.now.shown, w.nonBrand.before.shown)?.kind;
  if (reach === 'up') { visibility++; ups.push(`${others}, up from ${n0(w.nonBrand.before.shown)}.`); }
  else if (reach === 'down') { visibility--; downs.push(`${others}, down from ${n0(w.nonBrand.before.shown)}.`); }

  const t = w.totals, visitors = weekChange(t.now.clicks, t.before.clicks)?.kind || 'level';
  const clicks = `Visitors from Google: ${n0(t.now.clicks)} in the last 7 days`;
  const clickLine = visitors === 'up' ? `${clicks}, up from ${n0(t.before.clicks)}.` : visitors === 'down' ? `${clicks}, down from ${n0(t.before.clicks)}.` : `${clicks}, much the same as the ${n0(t.before.clicks)} before.`;

  const seen = visibility >= 2 ? 'up' : visibility <= -2 ? 'down' : 'level';
  const kind = seen === 'level' ? visitors : visitors === 'level' || visitors === seen ? seen : 'mixed';
  const headline = { up: 'Moving the right way', down: 'Slipping back', mixed: 'Mixed picture', level: 'Holding steady' }[kind];
  const detail = [
    seen === 'up' ? 'The key searches are gaining ground.' : seen === 'down' ? 'The key searches are losing ground.' : 'The key searches are much where they were.',
    visitors === 'up' ? 'Visitors from Google are up.' : visitors === 'down' ? 'Visitors from Google are down.' : 'Visitors from Google are level.',
  ].join(' ');
  const parts = [[tally.up, 'up'], [tally.new, 'newly showing'], [tally.level, 'level'], [tally.down, 'down'], [tally.gone, 'no longer showing'], [tally.none, 'not shown yet']]
    .filter(([n]) => n > 0).map(([n, word]) => `${n0(n)} ${word}`);
  const moved = kind === 'down' ? [...downs, ...ups] : [...ups, ...downs];
  return {
    kind, headline, detail, visibility, visitors,
    tally: `Key searches: ${parts.join(', ')}.`,
    reasons: [...moved.slice(0, 6), clickLine, ...asides].slice(0, 8),
  };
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
  const cannotRead = err => new Error(`Pulse could not read Search Console for ${url} (${short(err, 120)}). Pulse reads it as ${gscApi.gscAuth().subject}: add that address as a user on the property in Search Console.`);
  const from = addDays(googleToday, -38);
  const notes = [];

  let days;
  try { days = await gsc.fetchDays(url, from, googleToday); } catch (err) { throw cannotRead(err); }
  // Google's day still running is left out: it would sit in a seven day
  // total as a nearly empty day and drag the comparison down.
  const counted = days.rows.filter(r => r.date < googleToday);
  if (!counted.some(r => r.impressions > 0)) throw notReady('Google has not shown this site in any search in the last five weeks, so there is nothing to watch yet.');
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
  let hours = null;
  try { hours = await gsc.fetchHours(url, addDays(googleToday, -9), googleToday); }
  catch (err) { notes.push(`Google did not give hour by hour figures this time (${short(err, 80)}), so today so far is left out.`); }

  const stripDays = Array.from({ length: 14 }, (_, i) => addDays(last, i - 13));
  const totalOf = w => roll(counted.filter(r => within(r.date, w)));
  const nonBrandOf = w => roll(byQuery.filter(r => within(r.date, w) && !isBrand(r.query)));
  const three = name => ({ now: name(windows.now), before: name(windows.before), earlier: name(windows.earlier) });

  const keys = keySearches.map(k => {
    // A search that names the business is kept out of the other key
    // searches, as in the weekly report.
    const mine = r => matchesKeySearch(r.query, k) && (k.exact || isBrand(k.keyword) || !isBrand(r.query));
    const rows = byQuery.filter(mine);
    const of = w => roll(rows.filter(r => within(r.date, w)));
    const a = of(windows.now), b = of(windows.before);
    const lastDate = rows.reduce((d, r) => (r.impressions > 0 && r.date > d ? r.date : d), '');
    const shownBy = new Map();
    for (const r of queryPages) if (mine(r)) shownBy.set(r.page, (shownBy.get(r.page) || 0) + (r.impressions || 0));
    const page = [...shownBy].sort((x, y) => y[1] - x[1])[0]?.[0] || null;
    return {
      keyword: k.keyword, exact: k.exact,
      now: a, before: b, earlier: of(windows.earlier),
      direction: directionOf(a, b),
      pageOne: a.position != null && a.position <= 10.5,
      strip: stripDays.map(d => { const x = roll(rows.filter(r => r.date === d)); return { date: d, label: dayName(d), shown: x.shown, clicks: x.clicks, position: x.position }; }),
      lastSeen: lastDate ? { date: lastDate, label: dayName(lastDate), position: roll(rows.filter(r => r.date === lastDate)).position } : null,
      page: page ? pathOf(page) : null,
    };
  });

  // Pages and searches Google has only just started to show: first seen
  // in the last seven days, with nothing in the month before. That needs
  // earlier figures to be there (three weeks of them at the least), or a
  // property Google has only just begun counting would have everything
  // called new. Without them the page says it cannot tell yet.
  const haveHistory = counted[0].date <= addDays(windows.now.start, -21);
  const firstSeen = (rows, field) => {
    const first = new Map();
    for (const r of rows) if (r.impressions > 0 && (!first.has(r[field]) || r.date < first.get(r[field]))) first.set(r[field], r.date);
    return (haveHistory ? [...first].filter(([, d]) => d >= windows.now.start) : [])
      .map(([name, d]) => ({ name, first: d, firstLabel: dayName(d), ...roll(rows.filter(r => r[field] === name)) }))
      .sort((x, y) => y.shown - x.shown || x.name.localeCompare(y.name));
  };
  const freshPages = firstSeen(byPage, 'page');
  // New searches that belong to a key search come first: they are the
  // ones the work is aimed at. The rest are mostly one-offs.
  const familyOf = query => keySearches.find(k => matchesKeySearch(query, k))?.keyword || null;
  const freshSearches = firstSeen(byQuery, 'query').filter(r => !isBrand(r.name)).map(r => ({ ...r, key: familyOf(r.name) }))
    .sort((x, y) => Boolean(y.key) - Boolean(x.key) || y.shown - x.shown || x.name.localeCompare(y.name));
  const lean = r => ({ first: r.first, firstLabel: r.firstLabel, shown: r.shown, clicks: r.clicks, position: r.position });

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
  if (last < addDays(googleToday, -2)) notes.unshift(`Google has no figures for this site after ${dayName(last)} yet.`);

  const data = {
    site: { id: site.id, clientName: site.client_name, domain: site.domain },
    fetchedAt: now.toISOString(),
    today, last, lastLabel: dayName(last), googleDay: googleDayStart(now),
    windows: Object.fromEntries(Object.entries(windows).map(([name, w]) => [name, { ...w, text: spanText(w.start, w.end) }])),
    totals, nonBrand, cells,
    days: counted.slice(-28).map(r => ({ date: r.date, label: dayName(r.date), clicks: r.clicks, shown: r.impressions, position: r.position, counting: Boolean(days.firstIncompleteDate && r.date >= days.firstIncompleteDate) })),
    hours: hourly(hours, now, today),
    keys,
    newPages: { known: haveHistory, total: freshPages.length, rows: freshPages.slice(0, 8).map(r => ({ page: pathOf(r.name), ...lean(r) })) },
    newSearches: { known: haveHistory, total: freshSearches.length, inKeys: freshSearches.filter(r => r.key).length, rows: freshSearches.slice(0, 8).map(r => ({ query: r.name, key: r.key, ...lean(r) })) },
    notes,
  };
  data.verdict = watchVerdict(data);
  return data;
}

// The owner's morning email, one block per site, as plain text.
export function watchEmailText(w, link) {
  const t = w.totals, v = w.verdict;
  const lines = [`${w.site.clientName.toUpperCase()}: ${v.headline}`, v.detail, v.tally, '', ...v.reasons.map(r => `- ${r}`), ''];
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
// on the weekly rankings report. Sent once a day at most, whatever calls
// it, and never to a client: sendAlert only ever writes to the owner.
export async function sendGoogleWatch({ now = new Date() } = {}) {
  const day = toISODate(now), key = `google-watch:${day}`;
  let log = {};
  try { log = JSON.parse(getSetting('monitor_alert_log') || '{}'); } catch { /* an unreadable log is an empty one */ }
  if (log[key]) return { sent: false, reason: 'already sent' };
  const sites = db.prepare('SELECT * FROM sites WHERE active = 1 ORDER BY client_name COLLATE NOCASE').all().filter(isWeeklyRankings);
  if (!sites.length) return { sent: false, reason: 'no site is on the weekly rankings report' };
  const blocks = [], heads = [];
  for (const site of sites) {
    const link = `${getAppUrl()}/watch/${site.id}`;
    try {
      const w = await gatherGoogleWatch(site, { now });
      blocks.push(watchEmailText(w, link));
      heads.push(`${site.client_name}, ${w.verdict.headline.toLowerCase()}`);
    } catch (err) {
      blocks.push(`${String(site.client_name).toUpperCase()}: could not be read this morning\n\n${short(err, 400)}\n\nLive page: ${link}`);
      heads.push(`${site.client_name}, could not be read`);
    }
  }
  const { sendAlert } = await import('./monitor.js');
  const subject = `GOOGLE WATCH: ${heads.length === 1 ? heads[0] : `${heads.length} sites, ${formatDate(day, { day: 'numeric', month: 'short' })}`}`;
  const foot = 'Figures are from Google Search Console. Its hourly figures run about six hours behind, and the last day can still rise a little. A position is only recorded when the site was actually shown. This email goes to you only.';
  return sendAlert(key, subject, [...blocks, foot].join('\n\n\n'), { now });
}
