// The weekly rankings report setup, and working out key searches from Search Console.
// Part of the ops sweep (see lib/ops.js for the overview).
import db, { getSetting, setSetting } from '../../database.js';
import { config } from '../../config.js';
import { nextRunAt, addDays, todayISO } from '../dates.js';
import { TARGET_KEYWORDS } from './data.js';
import { defaultGscReader } from './heal.js';

// One-off, December 2026: the first site on the weekly Google rankings
// report. Its settings are written once, so anything the owner changes in
// the console afterwards is kept. Then one report for the week in progress
// goes to the owner only, so he can read it before the first scheduled
// one, and a short note tells him what was set. Nothing here reaches a
// client: the site is put in Preview before anything is sent.
const WEEKLY_FIRST = {
  domain: 'steadplan.co.uk',
  ga4_property_id: '407108146',
  gsc_site_url: 'https://steadplan.co.uk/',
  fathom_site_id: 'ENQREIEU',
  target_keywords: 'man tge for sale, man van for sale, man van dealer, used man tge, man tge north west, man tge leeds, man tge burnley, man tge rochdale, commercial vans for sale, automatic vans for sale, van dealer leeds, steadplan',
  weekly_notes: [
    'New "MAN TGE for sale" page, linked from the top menu.',
    'Every van page now has its own title naming the model, colour and condition.',
    'The body type, fuel and colour pages now list the matching vans as proper landing pages.',
    'The homepage video is now hosted by Steadplan and a quarter of the size.',
    'All site photos have descriptions for Google Images.',
    'Sitemaps resubmitted to Google.',
  ].join('\n'),
  firstRun: '2026-12-16 07:00',
  preview: { start: '2026-12-07', end: '2026-12-13' },
};

export async function weeklyRankingsSetup() {
  const w = WEEKLY_FIRST;
  let state = {};
  try { state = JSON.parse(getSetting('weekly_rankings_setup') || '{}'); } catch { /* start fresh */ }
  const save = () => setSetting('weekly_rankings_setup', JSON.stringify(state));
  const find = () => db.prepare("SELECT * FROM sites WHERE active = 1 AND lower(replace(domain,'www.','')) = ?").get(w.domain);
  if (state.told) return;
  let site = find();
  if (!site) {
    // Say so once and stop. Left waiting, the set-up would fire on some
    // later restart, over whatever had been set by hand in between.
    const { sendAlert } = await import('../monitor.js');
    await sendAlert(`weekly-setup-missing:${w.domain}`, `WEEKLY RANKINGS: ${w.domain} was not set up`, [
      `Pulse has no active site for ${w.domain}, so the weekly Google rankings report was not set up for it and nothing was changed.`, '',
      'Once the site is in Pulse and active, set it to Weekly, with its key searches and notes, in the site form.',
    ].join('\n'), { once: true });
    state.told = true;
    save();
    return;
  }

  if (!state.lines) {
    const now = `${todayISO()} ${new Date().toLocaleTimeString('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit' })}`;
    const next = now < w.firstRun ? w.firstRun : nextRunAt('weekly');
    // The Search Console property. A domain property already on the site
    // is kept: it covers the same site and more. Any other is swapped for
    // the agreed one only once Pulse has read that one, so a property the
    // dashboard relies on is never traded for one that cannot be read.
    let gscUrl = w.gsc_site_url, gscKept = '';
    if (site.gsc_site_url === `sc-domain:${w.domain}`) gscUrl = site.gsc_site_url;
    else if (site.gsc_site_url && site.gsc_site_url !== w.gsc_site_url) {
      const reads = await defaultGscReader();
      let can = await reads(w.gsc_site_url);
      // No answer (a busy or dropped line) says nothing about the
      // property, so it is asked twice more before giving up.
      for (let i = 0; can === null && i < 2; i++) {
        await new Promise(r => setTimeout(r, 4000));
        can = await reads(w.gsc_site_url);
      }
      if (!can) { gscUrl = site.gsc_site_url; gscKept = can === false ? 'refused' : 'no answer'; }
    }
    const { gscAuth } = await import('../gsc.js');
    const was = (old, value) => (old && old !== value ? ` (it was ${old})` : '');
    const lines = [
      `Report frequency: weekly${was(site.report_frequency, 'weekly')}. The weekly report takes the place of the monthly one for this site.`,
      `Next report: ${next}.`,
      `Delivery: Preview, so reports come to you only${site.delivery_live ? ' (it was Live)' : ''}.`,
      `Key searches: ${w.target_keywords.split(',').length} set.`,
      site.weekly_notes ? '"What we did this week": left as you had it.' : '"What we did this week": set for the first week.',
      `Google Analytics property: ${w.ga4_property_id}${was(site.ga4_property_id, w.ga4_property_id)}.`,
      gscKept === 'refused'
        ? `Search Console property: left as ${gscUrl}, because Google does not let Pulse read ${w.gsc_site_url}. Pulse reads Search Console as ${gscAuth().subject}: add that address as a user on ${w.gsc_site_url} if the report should be built from it.`
        : gscKept
          ? `Search Console property: left as ${gscUrl}. Google did not answer when Pulse tried ${w.gsc_site_url}, so it was not swapped in. To use it, put it in the Search Console box on the site form.`
          : `Search Console property: ${gscUrl}${was(site.gsc_site_url, gscUrl)}.`,
      `Fathom site: ${w.fathom_site_id}${was(site.fathom_site_id, w.fathom_site_id)}.`,
    ];
    db.prepare(`UPDATE sites SET report_frequency = 'weekly', next_report_at = ?, delivery_live = 0, target_keywords = ?, weekly_notes = ?,
      ga4_property_id = ?, gsc_site_url = ?, fathom_site_id = ? WHERE id = ?`)
      .run(next, w.target_keywords, site.weekly_notes || w.weekly_notes, w.ga4_property_id, gscUrl, w.fathom_site_id, site.id);
    // A list that is absent from the auto register reads as the owner's
    // own, so deriveTargetKeywords() never rewrites it.
    try {
      const auto = JSON.parse(getSetting('target_keywords_auto') || '{}');
      if (auto[w.domain] !== undefined) { delete auto[w.domain]; setSetting('target_keywords_auto', JSON.stringify(auto)); }
    } catch { /* no register yet */ }
    // A verdict on which website a source is recording belongs to the id
    // it was worked out for. Where the id has changed, the old verdict is
    // dropped and the hourly check writes a fresh one.
    try {
      const verdicts = JSON.parse(getSetting('source_integrity') || '{}');
      const v = verdicts[w.domain];
      if (v) {
        if (String(site.ga4_property_id || '') !== w.ga4_property_id) delete v.ga;
        if (String(site.fathom_site_id || '') !== w.fathom_site_id) delete v.fathom;
        setSetting('source_integrity', JSON.stringify(verdicts));
      }
    } catch { /* no verdicts yet */ }
    state.lines = lines;
    save();
    site = find();
    console.log('[ops] weekly rankings: settings written for', w.domain);
  }

  // The preview: tried on three boots at most.
  if (!state.preview && (state.tries || 0) < 3) {
    state.tries = (state.tries || 0) + 1;
    save();
    const { runReport } = await import('../reporter.js');
    const result = await runReport(site, { trigger: 'manual', ownerOnly: true, period: w.preview });
    if (result.ok) state.preview = { period: result.periodText, notes: [...(result.check?.holds || []), ...(result.check?.notes || [])] };
    else state.error = String(result.error || 'unknown').slice(0, 600);
    save();
  }

  const { sendAlert } = await import('../monitor.js');
  const settings = ['What was set:', ...state.lines.map(l => `- ${l}`)];
  if (state.preview) {
    await sendAlert(`weekly-setup:${w.domain}`, `WEEKLY RANKINGS: ${site.client_name} is set up`, [
      `${site.client_name} is now on the weekly Google rankings report.`, '',
      ...settings, '',
      `Preview: the report (${state.preview.period}) has been sent to you only, with the PDF. It is also in the console under ${site.client_name}, History.`,
      ...(state.preview.notes.length ? ['', 'From its sense check:', ...state.preview.notes.map(n => `- ${n}`)] : []),
    ].join('\n'), { once: true });
    state.told = true;
    save();
  } else {
    await sendAlert(`weekly-setup-failed:${w.domain}:${state.tries}`, `REPORT NOT MADE: ${site.client_name} weekly rankings preview`, [
      `${site.client_name} is set to the weekly Google rankings report, but its preview could not be made.`, '',
      `Reason: ${state.error || 'unknown'}`, '',
      ...settings, '',
      (state.tries || 0) < 3 ? 'Pulse will try again the next time it restarts.' : 'Pulse has tried three times and will not try again by itself. Use "Send report now" on the site once the cause is fixed.',
    ].join('\n'), { once: true }).catch(() => {});
  }
}

// ── Target keywords, learned from the site's OWN Google data.
//
// Hand-written keyword guesses are worthless to a client paying for SEO:
// only Google knows what a business is actually being searched for. This
// reads 90 days of real Search Console queries per site and picks the
// terms worth reporting on and chasing:
//   · "striking distance" (position ~4-40): real commercial opportunity —
//     already visible, one push from page one. These are the money terms.
//   · a couple of established winners (top 3) so progress is visible.
//   · multi-word/local phrases preferred over vague one-word heads.
// Junk is stripped (search operators, URLs, gibberish, single characters).
//
// PROVENANCE-SAFE: a value is only ever replaced when the current field is
// blank or is exactly what we last wrote ourselves. The moment the owner
// edits a site's keywords by hand, this stops touching that site forever.
const KW_JUNK = /(^|\s)(-site|site:|https?:|www\.|\.com|\.co\.uk)|[<>{}[\]|\\^~`]/i;

// Significant words of a search: punctuation stripped, plurals folded,
// filler dropped — the basis for both the relevance gate and duplicate
// detection, so the two always agree on what a query is "about".
const KW_STOP = new Set(['the', 'and', 'for', 'near', 'best', 'top', 'in', 'me', 'my', 'uk', 'a', 'of', 'to', 'what', 'do', 'is', 'are', 'you', 'your']);

function sigWords(q) {
  return new Set(String(q).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .map(w => w.replace(/s$/, '')).filter(w => w.length > 2 && !KW_STOP.has(w)));
}

function pickKeywords(rows, domain, clientName) {
  const brandWords = new Set(String(clientName || '').toLowerCase().split(/\s+/).filter(w => w.length > 2)
    .concat(domain.replace(/\.(co\.uk|com|uk|net|org)$/,'').split(/[-.]/).filter(w => w.length > 2)));
  const clean = (rows || [])
    .map(r => ({ ...r, q: String(r.query || '').trim().toLowerCase() }))
    .filter(r => r.q.length >= 6 && r.q.length <= 60 && !KW_JUNK.test(r.q) && /[a-z]/.test(r.q))
    .filter(r => r.impressions >= 3);
  const words = q => q.split(/\s+/).length;
  const isBrand = q => [...brandWords].some(b => q.includes(b));

  // RELEVANCE GATE. Impressions alone are not evidence a search matters to
  // the business: a site picks up accidental rankings for anything nearby.
  // Alphashunt (shunter vehicle hire) was targeting "what to do in belper"
  // and "belper river gardens play area"; Ivy House (a care home) was
  // targeting "ivy grove nursing home" and "ivy meadow childcare" — a
  // rival's name, in a report headed "your target searches".
  //
  // What the business is actually about is revealed by the searches that
  // EARNED CLICKS, plus its own name. A candidate must share a meaningful
  // word with that vocabulary to qualify.
  const vocab = new Set(brandWords);
  for (const r of clean) {
    if (r.clicks > 0) for (const w of sigWords(r.q)) vocab.add(w);
  }
  const relevant = q => [...sigWords(q)].some(w => vocab.has(w));

  // Opportunity: visible, plausibly reachable, and genuinely about this
  // business. Position capped at 25 — beyond that it is an accident, not a
  // target worth putting in front of a client.
  const striking = clean.filter(r => r.position > 3.5 && r.position <= 25 && !isBrand(r.q) && relevant(r.q))
    .sort((a, b) => (b.impressions * (words(b.q) > 1 ? 1.6 : 1)) - (a.impressions * (words(a.q) > 1 ? 1.6 : 1)));
  // Established: already strong, worth showing as retained ground.
  const winning = clean.filter(r => r.position <= 3.5)
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
  // Near-duplicate collapse. Substring matching alone let "web design
  // derby", "website design derby", "derby web design", "web designer
  // derby" and "web designers derby" all through — eight rows of one
  // keyword, useless in a client report. Compare the significant words
  // instead: heavy overlap means the same search intent, so keep only the
  // strongest and spend the remaining slots on the client's other
  // services. (Validated against North Bear Media's own 705-query export.)
  const sameIntent = (a, b) => {
    // "kids club" / "kid's club" / "kidsclub" are one search intent; the
    // apostrophe and the missing space were letting all three through.
    if (a.replace(/[^a-z0-9]/g, '') === b.replace(/[^a-z0-9]/g, '')) return true;
    const A = sigWords(a), B = sigWords(b);
    if (!A.size || !B.size) return false;
    let shared = 0;
    for (const w of A) if (B.has(w)) shared++;
    return shared / Math.min(A.size, B.size) >= 0.6;
  };
  const out = [];
  const push = q => { if (out.length < 8 && !out.some(x => sameIntent(x, q))) out.push(q); };
  striking.slice(0, 40).forEach(r => push(r.q));
  winning.slice(0, 4).forEach(r => push(r.q));
  return out;
}

export async function deriveTargetKeywords() {
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND gsc_site_url != '' AND gsc_site_url IS NOT NULL").all()
    .filter(s => (s.domain || '') !== 'nbmdemosite2.co.uk');
  if (!sites.length) return { checked: 0 };
  const { fetchTopQueries } = await import('../gsc.js');
  const end = addDays(todayISO(), -3); // Search Console lags ~2-3 days
  const start = addDays(end, -89);
  let auto = {};
  try { auto = JSON.parse(getSetting('target_keywords_auto') || '{}'); } catch { /* fresh */ }
  let updated = 0;
  for (const site of sites) {
    const d = (site.domain || '').toLowerCase().replace(/^www\./, '');
    const current = (site.target_keywords || '').trim();
    // Owner-edited? Never touch it again. But a value identical to the
    // hardcoded starter list IS ours, even when it predates the auto
    // register — otherwise every originally-seeded site was treated as
    // hand-written and skipped forever. That is why northbearmedia.co.uk
    // still carried guesses of mine that its Search Console data shows it
    // has never once been searched for.
    const isOurSeed = current && current === (TARGET_KEYWORDS[d] || '').trim();
    if (current && !isOurSeed && auto[d] !== undefined && current !== auto[d]) continue;
    if (current && !isOurSeed && auto[d] === undefined) continue; // genuinely hand-written
    let rows = [];
    try { rows = await fetchTopQueries(site.gsc_site_url, start, end, 500); }
    catch (e) { console.log('[keywords]', d, 'query fetch failed:', String(e.message || e).slice(0, 70)); continue; }
    const picked = pickKeywords(rows, d, site.client_name);
    // Any genuinely relevant keyword beats a longer list of irrelevant
    // ones. Requiring three would have left Alphashunt advertising
    // "what to do in belper" to a shunter-hire client simply because the
    // honest replacement was shorter.
    if (!picked.length) continue;
    const value = picked.join(', ');
    if (value === current) continue;
    db.prepare('UPDATE sites SET target_keywords = ? WHERE id = ?').run(value, site.id);
    auto[d] = value;
    updated++;
    console.log('[keywords]', d, '→', value);
  }
  setSetting('target_keywords_auto', JSON.stringify(auto));
  return { checked: sites.length, updated };
}
