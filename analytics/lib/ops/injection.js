// Putting the tracking tag on client sites through Hostinger, and checking it is live.
// Part of the ops sweep (see lib/ops.js for the overview).
import { injectorEnabled, ensureInjectCron, deleteInjectCrons, injectCronOutput, verifyTag, ensureCron, cronOutputMatching, deleteCronsMatching, HOSTINGER_USER, SNIPPET_VERSION, listCrons } from '../inject.js';
import db, { getSetting, setSetting } from '../../database.js';
import { addDays, todayISO } from '../dates.js';
import { getHostingerToken, getEmailBcc, getEmailFrom, getAppUrl } from '../runtime-config.js';
import { mailer } from '../email.js';
import { randomBytes } from 'crypto';
import { readBodyCapped } from '../fetch-body.js';
import { hostingerWebsiteInventory, sleep } from './shared.js';

// Per-install secret guarding the injector-script endpoint. Created once.
function injectToken() {
  let t = getSetting('inject_script_token');
  if (!t) { t = randomBytes(18).toString('hex'); setSetting('inject_script_token', t); }
  return t;
}

export const scriptUrlFor = domain => `${getAppUrl()}/ix/${injectToken()}/${domain}`;

// ── Injector cron guard. Every placement goes through placeInjector().
// The injector crons run every minute on the SHARED Hostinger account that
// serves every client site, and its process limit is 120. On 4 Nov 2026 the
// hourly retrofit kept re-placing the pair for steadplan.co.uk (WordPress:
// its pages are PHP, so editing .html files can never put the tag on the
// live page and the check never passes). They ran all day, the account hit
// its process limit and Hostinger served 403s on a dozen client sites.
// So: only plain file sites get a cron, a pair lives 30 minutes at most
// (one run is enough; if the tag isn't live by then it won't be), a domain
// gets a fresh pair at most every 6 hours, and no more than 2 sites have
// crons at once (a snippet version bump must not fan out to the fleet).
const INJECT_LIFETIME_MS = 30 * 60_000;

const INJECT_COOLDOWN_MS = 6 * 3600_000;

const INJECT_MAX_SITES = 2;

const placedState = () => { try { return JSON.parse(getSetting('inject_placed') || '{}'); } catch { return {}; } };

const savePlaced = s => setSetting('inject_placed', JSON.stringify(s));

// Hostinger's own classification, cached for a day. Only website_type
// 'other' (a plain docroot of files) can take the file injector: WordPress
// serves PHP, builder/Horizons sites have no files, Node apps are built.
async function injectorPlatform(domain) {
  let cache = {};
  try { cache = JSON.parse(getSetting('inject_platforms') || '{}'); } catch { /* fresh */ }
  if (!cache.at || Date.now() - cache.at > 24 * 3600_000) {
    const inv = await hostingerWebsiteInventory();
    cache = { at: Date.now(), types: {} };
    for (const w of inv || []) cache.types[(w.domain || '').toLowerCase().replace(/^www\./, '')] = w.website_type || w.type || 'unknown';
    setSetting('inject_platforms', JSON.stringify(cache));
  }
  return cache.types[domain] || 'not-on-hostinger';
}

async function placeInjector(domain) {
  const platform = await injectorPlatform(domain);
  if (platform !== 'other') throw new Error(`not a plain file site (Hostinger type: ${platform}), add the tag by hand`);
  const placed = placedState();
  const last = placed[domain];
  if (last && Date.now() - last < INJECT_COOLDOWN_MS) throw new Error('injector already ran in the last 6 hours');
  const crons = await listCrons(HOSTINGER_USER).catch(() => []);
  const busy = new Set(crons.map(j => ((j.command || '').match(/nbm-ix-([^ ]+?)\.sh/) || [])[1]).filter(Boolean));
  busy.delete(domain);
  if (busy.size >= INJECT_MAX_SITES) throw new Error(`injector busy on ${[...busy].join(', ')}, will try a later pass`);
  await ensureInjectCron({ username: HOSTINGER_USER, domain, scriptUrl: scriptUrlFor(domain) });
  placed[domain] = Date.now();
  savePlaced(placed);
}

// Runs every 10 minutes: removes any injector pair older than 30 minutes,
// including ones placed before this guard existed (first seen = start of
// their 30 minutes).
export async function expireInjectorCrons() {
  const crons = await listCrons(HOSTINGER_USER);
  const placed = placedState();
  const removed = [];
  for (const domain of new Set(crons.map(j => ((j.command || '').match(/nbm-ix-([^ ]+?)\.sh/) || [])[1]).filter(Boolean))) {
    if (!placed[domain]) { placed[domain] = Date.now(); continue; }
    if (Date.now() - placed[domain] > INJECT_LIFETIME_MS) {
      await deleteInjectCrons(HOSTINGER_USER, domain);
      removed.push(domain);
    }
  }
  savePlaced(placed);
  if (removed.length) console.log('[inject] expired injector crons:', removed.join(', '));
  return { removed };
}

// Owner-triggered: a new injector secret. Crons carrying the old URL are
// removed, and any domain still mid-install is re-placed with the new URL
// (ensureInjectCron swaps stale command text), so nothing is stranded.
export async function rotateInjectToken() {
  setSetting('inject_script_token', randomBytes(18).toString('hex'));
  await deleteInjectCrons(HOSTINGER_USER);
  const s = injectState();
  let replaced = 0;
  for (const [domain, rec] of Object.entries(s)) {
    if (rec.status !== 'pending' || rec.watchOnly) continue;
    try {
      await ensureInjectCron({ username: HOSTINGER_USER, domain, scriptUrl: scriptUrlFor(domain) });
      rec.tries = 0; rec.at = Date.now(); replaced++;
    } catch (e) { console.error('[inject] rotate re-place', domain, e.message); }
  }
  saveInjectState(s);
  return { ok: true, replaced };
}

// Injection progress lives in a settings JSON: { domain: {status, tries} }.
// status: 'pending' (cron placed, awaiting first run) | 'verified' | 'failed'.
export function injectState() { try { return JSON.parse(getSetting('inject_state') || '{}'); } catch { return {}; } }

export function saveInjectState(s) { setSetting('inject_state', JSON.stringify(s)); }

export const MEASUREMENT_FOR_DEMO = { 'nbmdemosite2.co.uk': 'G-MS3V4KS3PB' };

// Place the injector cron for a domain and mark it pending. Doesn't wait —
// verifyPendingInjections confirms later (cron activation can lag minutes).
async function beginInjection(domain, measurementId) {
  await placeInjector(domain);
  const s = injectState();
  // Fresh attempt: tries resets to 0; spread keeps failure history
  // (lastFailSig) so repeat identical failures stay email-suppressed.
  s[domain] = { ...(s[domain] || {}), status: 'pending', tries: 0, measurementId, at: Date.now() };
  saveInjectState(s);
}

// Background pass: for every pending domain, check the live page; when the
// tag appears, delete its cron and mark verified. Gives up after ~2h.
let verifyingInjections = false;

export async function verifyPendingInjections() {
  // One pass at a time: the 10 minute cron must not start a second pass
  // over the same state while a slow site is still being checked.
  if (verifyingInjections) return [];
  verifyingInjections = true;
  try { return await verifyPendingInner(); } finally { verifyingInjections = false; }
}

async function verifyPendingInner() {
  const s = injectState();
  const transitions = [];
  for (const [domain, rec] of Object.entries(s)) {
    if (rec.status !== 'pending') continue;
    rec.tries = (rec.tries || 0) + 1;
    const v = await verifyTag(domain, rec.measurementId).catch(() => ({ verified: false }));
    if (v.verified) {
      rec.status = 'verified';
      await deleteInjectCrons(HOSTINGER_USER, domain);
      transitions.push(`✅ ${domain} — tag confirmed live, cron cleaned up`);
      // The demo site proving the mechanism triggers the full client
      // rollout automatically (once). No manual "roll it out" needed.
      if (domain === 'nbmdemosite2.co.uk' && getSetting('auto_rollout_done') !== 'true') {
        setSetting('auto_rollout_done', 'true');
        transitions.push('▶ Demo verified — rolling out GA to every client site now.');
        saveInjectState(s);
        runInjectionRollout().catch(e => console.error('[inject] auto-rollout:', e.message));
      }
    } else if (rec.tries >= 36) { // ~6h — Hostinger runs custom crons far less often than every minute
      rec.status = 'failed';
      const out = await injectCronOutput(HOSTINGER_USER, domain);
      await deleteInjectCrons(HOSTINGER_USER, domain);
      // A site stuck for a known reason (e.g. builder-served page while
      // the owner's paste is pending) retries every ~6h — announce each
      // DISTINCT failure once, not the same one four times a day.
      const sig = String(out).slice(0, 120);
      if (rec.lastFailSig !== sig) {
        rec.lastFailSig = sig;
        transitions.push(`❌ ${domain} — not confirmed after ${rec.tries} checks; cron output: ${out.slice(0, 200)}`);
      } else {
        console.log('[inject] repeat failure, email suppressed:', domain);
      }
    }
  }
  saveInjectState(s);
  if (transitions.length) {
    // These emails are the only visibility into the install pipeline —
    // don't swallow a send failure, retry once then log loudly.
    const msg = {
      from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
      subject: 'Pulse — GA install progress', text: `Tracking-tag installation update:\n\n${transitions.join('\n')}\n\n— North Bear Pulse`,
    };
    try { await mailer().sendMail(msg); }
    catch (e1) {
      console.error('[inject] progress email failed, retrying in 30s:', e1.message);
      await sleep(30_000);
      try { await mailer().sendMail(msg); }
      catch (e2) { console.error('[inject] progress email failed twice — transitions were:', transitions.join(' | '), '—', e2.message); }
    }
  }
  return transitions;
}

// Kick off the GA-install proof on a demo site (never a client site) and
// place the cron. Confirmation arrives later from verifyPendingInjections.
// quiet: boot-time retries skip the "started" email (the boot status email
// carries the same info) — errors always email.
export async function runInjectionTest({ quiet = false } = {}) {
  if (getSetting('inject_demo_done') === 'true') return null;
  const domain = 'nbmdemosite2.co.uk';
  let err = null;
  try { await beginInjection(domain, MEASUREMENT_FOR_DEMO[domain]); }
  catch (e) { err = e.message; }
  setSetting('inject_demo_done', err ? 'error' : 'true');
  if (err || !quiet) {
    try {
      await mailer().sendMail({
        from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
        subject: 'Pulse — GA auto-install started on demo site',
        text: `${err ? 'ERROR placing injector: ' + err : 'Injector cron placed on the demo site ' + domain + '.'}\n\n`
          + `Hostinger takes a few minutes to activate a new cron job, so Pulse now checks the live page in the background every 10 minutes and will email you the moment the tag is confirmed (then clean up the cron automatically).\n\n`
          + `This proves the mechanism end-to-end. The moment the demo tag is confirmed live, Pulse rolls GA + Clarity out to every client site automatically — each file backed up first, fully idempotent.\n\n— North Bear Pulse`,
      });
    } catch (e) { console.error('[inject] test email failed:', e.message); }
  }
  return { started: true, err };
}

// Roll the GA (+ Clarity) tag out to real client sites. Explicit trigger
// only. Resolves+persists each site's measurement ID, places the injector
// cron, and marks it pending; verifyPendingInjections confirms + cleans up.
export async function runInjectionRollout({ onlyDomain = null } = {}) {
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND domain != ''").all()
    .filter(s => !onlyDomain || (s.domain || '').toLowerCase() === onlyDomain.toLowerCase());

  // Fill any missing measurement IDs from GA4 discovery so both this loop
  // and the /ix script endpoint have them. Time-boxed: discovery hanging
  // must never stall the whole rollout (it did — the "rollout started"
  // email and every cron placement sat behind an un-timed-out await).
  let scan = null;
  try {
    const { discoverAll } = await import('../discovery.js');
    scan = await Promise.race([
      discoverAll(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('discovery timed out')), 25_000)),
    ]);
  } catch (e) { console.error('[inject] discovery skipped:', e.message); }
  if (scan) {
    const { matchForDomain } = await import('../discovery.js');
    for (const site of sites) {
      if (site.ga4_measurement_id) continue;
      const m = matchForDomain(site.domain, scan);
      if (m.ga4?.measurementId) {
        // Single-quoted SQL literal: a double-quoted "" is read as a column
        // name by SQLite and threw, which aborted the whole rollout.
        try {
          db.prepare("UPDATE sites SET ga4_measurement_id = ?, ga4_property_id = COALESCE(NULLIF(ga4_property_id, ''), ?) WHERE id = ?")
            .run(m.ga4.measurementId, m.ga4.propertyId || '', site.id);
          site.ga4_measurement_id = m.ga4.measurementId;
        } catch (e) { console.error('[inject] id fill failed for', site.domain, e.message); }
      }
    }
  }

  const results = [];
  for (const site of sites) {
    const domain = (site.domain || '').toLowerCase().replace(/^www\./, '');
    if (!site.ga4_measurement_id) { results.push({ domain, skipped: 'no GA measurement ID on file' }); continue; }
    try {
      await beginInjection(domain, site.ga4_measurement_id);
      results.push({ domain, queued: true });
    } catch (e) { results.push({ domain, error: e.message.slice(0, 160) }); }
  }
  // Confirmation for each site arrives from verifyPendingInjections (runs
  // every 10 min) as the crons activate. Kick one pass now for the eager ones.
  setTimeout(() => verifyPendingInjections().catch(() => {}), 90_000);
  try {
    await mailer().sendMail({
      from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
      subject: 'Pulse — GA rollout started across all client sites',
      text: `Injector cron placed on ${results.filter(r => r.queued).length} site(s). `
        + `${results.filter(r => r.skipped).length} skipped (no measurement ID). ${results.filter(r => r.error).length} errored.\n\n`
        + `Each site is confirmed on its live page in the background every 10 minutes; you'll get a note as each tag goes live, then the cron self-cleans. Traffic data starts flowing from the moment each tag is confirmed.\n\n`
        + results.map(r => `  ${r.domain}: ${r.queued ? 'queued' : r.skipped || r.error}`).join('\n')
        + `\n\n— North Bear Pulse`,
    });
  } catch { /* ignore */ }
  return results;
}

// File-hosted domains (from the server docroot survey, 3 Jul): the only
// sites the file injector can tag. Builder-hosted (Horizons) sites have
// no editable files — their tag goes in via the site builder, so placing
// injector crons for them is pointless churn that can only end in a
// failure email.
const AUTO_TAGGABLE = new Set([
  'northbearmedia.co.uk', 'richfordvehiclesales.co.uk', 'wowstays.co.uk',
  'ivyhouseresidentialhome.co.uk', 'primeprandmarketing.co.uk',
  'rcmhomeimprovements.co.uk', 'rmbgarage.co.uk', 'evccitysprint.co.uk',
  'melanieparker.co.uk',
]);

// New sites aren't in the July survey above — onboardNewSites() classifies
// them from the Hostinger website inventory (builder = no files to edit)
// and records file-hosted ones here. The injector is harmless on a false
// positive (NBM-NO-DOCROOT diagnostic, exit 0), so this errs inclusive.
export function isAutoTaggable(domain) {
  if (AUTO_TAGGABLE.has(domain)) return true;
  try { return JSON.parse(getSetting('file_hosted_extra') || '[]').includes(domain); }
  catch { return false; }
}

// Self-healing rollout reconciler. Runs every 10 min once the demo has
// proven the mechanism. For every file-hosted client site that has a GA
// measurement ID and isn't already verified or mid-attempt, make sure an
// injector cron is placed and the site is marked pending. Idempotent
// (ensureInjectCron dedupes) — this recovers a rollout that hung or
// errored (e.g. GA4 discovery stalled) WITHOUT depending on the one-shot
// auto_rollout_done flag. A FAILED attempt is retried with a fresh
// window (whatever failed it may since be fixed — it was), so no site is
// ever permanently stranded. Emits one summary the first time it places.
export async function reconcileRolloutCrons() {
  if (!injectorEnabled()) return { skipped: 'injector switched off' };
  if (injectState()['nbmdemosite2.co.uk']?.status !== 'verified') return { skipped: 'demo not verified' };
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND domain != ''").all();
  const state = injectState();
  const placed = [], noId = [];
  for (const site of sites) {
    const domain = (site.domain || '').toLowerCase().replace(/^www\./, '');
    if (domain === 'nbmdemosite2.co.uk') continue;
    const rec = state[domain];
    if (rec && (rec.status === 'verified' || rec.status === 'pending')) continue;
    if (!site.ga4_measurement_id) { noId.push(domain); continue; }
    if (isAutoTaggable(domain)) {
      try {
        await placeInjector(domain);
        state[domain] = { ...(state[domain] || {}), status: 'pending', tries: 0, measurementId: site.ga4_measurement_id, at: Date.now() };
        placed.push(domain);
      } catch (e) { console.error('[reconcile]', domain, e.message); }
    } else {
      // Builder-hosted (Horizons etc.): nothing to inject, but the owner
      // pastes the tag in the site builder — WATCH the live page so that
      // paste still earns its ✅ confirmation email. No crons placed.
      state[domain] = { ...(state[domain] || {}), status: 'pending', tries: 0, measurementId: site.ga4_measurement_id, at: Date.now(), watchOnly: true };
    }
  }
  saveInjectState(state);
  if (placed.length && getSetting('reconcile_announced') !== 'true') {
    setSetting('reconcile_announced', 'true');
    try {
      await mailer().sendMail({
        from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
        subject: 'Pulse — GA rollout resumed across client sites',
        text: `The demo is verified, so Pulse is installing GA + Clarity on your client sites.\n\n`
          + `Injector cron placed on ${placed.length} site(s):\n${placed.map(d => '  • ' + d).join('\n')}\n\n`
          + (noId.length ? `Waiting on a GA measurement ID (skipped for now): ${noId.join(', ')}\n\n` : '')
          + `Each is confirmed on its live page every 10 minutes; you'll get a ✅ as each goes live. Builder-hosted (Horizons) sites won't have editable files and will need the tag added in their builder — separate note to follow.\n\n— North Bear Pulse`,
      });
    } catch (e) { console.error('[reconcile] email failed:', e.message); }
  }
  return { placed: placed.length, noId: noId.length };
}

// ── Tag retrofit: keep every file-hosted site's live page matching the
// snippet it SHOULD have — GA present, Clarity present when the site has a
// project ID, consent banner present exactly when the owner's toggle is on.
// The original rollout was one-shot per site, so a Clarity ID added later
// (or the banner toggle) would otherwise never reach the page. Uses the
// same cron+injector machinery (which now replaces existing blocks), runs
// hourly, retries capped, all state in settings. Console-only: results
// show in the Connections panel, not the inbox.
export async function fetchLivePage(domain) {
  for (const url of [`https://${domain}/?nbmv=${Date.now()}`, `https://www.${domain}/?nbmv=${Date.now()}`]) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'NorthBearPulse/1.0', 'Cache-Control': 'no-cache' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
      if (res.ok) return await readBodyCapped(res, 2_000_000);
    } catch { /* try next */ }
  }
  return null;
}

export async function retrofitTags() {
  if (!injectorEnabled()) return { skipped: 'injector switched off' };
  if (!getHostingerToken()) return { skipped: 'no Hostinger token' };
  if (injectState()['nbmdemosite2.co.uk']?.status !== 'verified') return { skipped: 'demo not verified' };
  const banner = getSetting('consent_banner') === 'true';
  let state = {};
  try { state = JSON.parse(getSetting('retrofit_state') || '{}'); } catch { /* fresh */ }
  // The success criteria changed (a tool that is demonstrably delivering
  // data now counts as installed), so sites that exhausted their retries
  // under the old, unsatisfiable rule deserve a fresh assessment.
  if (getSetting('retrofit_criteria_v2') !== 'true') {
    for (const rec of Object.values(state)) if (rec && rec.tries >= 4) { rec.tries = 0; rec.done = false; }
    setSetting('retrofit_criteria_v2', 'true');
    console.log('[retrofit] criteria updated — stuck sites reset for reassessment');
  }
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND domain != '' AND ga4_measurement_id != ''").all();
  let checked = 0, placed = 0;
  for (const site of sites) {
    const domain = (site.domain || '').toLowerCase().replace(/^www\./, '');
    if (!isAutoTaggable(domain)) continue;
    // Includes SNIPPET_VERSION so a change to the tag CODE (not just the
    // IDs) re-deploys to sites already marked done.
    const want = `v${SNIPPET_VERSION}|${site.ga4_measurement_id}|${site.clarity_project_id || ''}|${banner ? 1 : 0}|${site.fathom_site_id || ''}`;
    const rec = state[domain] || {};
    if (rec.want !== want) { state[domain] = { want, tries: 0, done: false }; }
    const cur = state[domain];
    if (cur.done) continue;
    // Exhausted sites get a fresh look once a day rather than being written
    // off forever: the owner may have pasted the code by hand since (live:
    // richfordvehiclesales was pasted manually but stayed flagged "missing
    // Fathom" because the counter had already hit its limit).
    if (cur.tries >= 15) {
      if (Date.now() - (cur.at || 0) < 24 * 3600_000) continue;
      cur.tries = 0;
      console.log('[retrofit]', domain, 'daily re-check after previous attempts were exhausted');
    }
    cur.at = Date.now();
    checked++;
    const html = await fetchLivePage(domain);
    if (html == null) { continue; } // unreachable right now — try next pass, doesn't burn a retry
    // A tool is SATISFIED if its ID is in the page HTML *or* it is
    // demonstrably delivering data — a tag loaded via Tag Manager, a
    // plugin or the site builder never appears as a literal string, so
    // demanding it made the check unsatisfiable and the installer spent
    // all its retries chasing a tool that was already working (live:
    // richfordvehiclesales, 15 wasted tries over a Clarity tag that was
    // feeding 22 days of data). Only genuinely absent tools are chased.
    const clarityWorking = site.clarity_project_id
      ? db.prepare("SELECT COUNT(*) AS n FROM clarity_snapshots WHERE site_id = ? AND snapshot_date >= ?").get(site.id, addDays(todayISO(), -10)).n > 0
      : true;
    const gaOk = html.includes(site.ga4_measurement_id);
    const clarityOk = !site.clarity_project_id || html.includes(site.clarity_project_id) || clarityWorking;
    const fathomOk = !site.fathom_site_id || html.includes(site.fathom_site_id);
    const ok = gaOk && clarityOk && fathomOk && (banner === html.includes('nbmConsent'));
    if (ok) {
      cur.done = true;
      cur.tries = 0;
      cur.missing = undefined;
      await deleteInjectCrons(HOSTINGER_USER, domain).catch(() => {});
      console.log('[retrofit]', domain, 'live page matches desired tags ✓');
    } else {
      // Record WHICH tags are missing from the live page — the difference
      // between "not installed yet" and "we keep installing but visitors
      // never see it" (docroot the injector edits isn't what's served,
      // e.g. the site moved to the builder). Surfaced in Connections.
      cur.missing = [
        !gaOk ? 'Google Analytics' : null,
        !clarityOk ? 'Clarity' : null,
        !fathomOk ? 'Fathom' : null,
      ].filter(Boolean);
      try {
        await placeInjector(domain);
        cur.tries++;
        placed++;
        console.log('[retrofit]', domain, `mismatch — injector placed (try ${cur.tries})`, cur.missing.join('+'));
      } catch (e) { console.error('[retrofit]', domain, e.message.slice(0, 90)); }
    }
  }
  setSetting('retrofit_state', JSON.stringify(state));
  return { checked, placed };
}

// Survey command: lists every index.html under the domains tree (depth:
// domains/<domain>/public_html/index.html). Single program invocation,
// no shell metacharacters (Hostinger execs cron commands without a shell)
// and no wildcards.
const SURVEY_CMD = `find /home/${HOSTINGER_USER}/domains -maxdepth 3 -name index.html`;

export async function runDocrootSurvey() {
  if (getSetting('docroot_survey_done') === 'true') return;
  await ensureCron(HOSTINGER_USER, SURVEY_CMD);
  await sleep(8 * 60_000); // give Hostinger time to activate + run it
  const out = await cronOutputMatching(HOSTINGER_USER, '-name index.html');
  if (!out) return; // not captured yet — leave the cron, retry next boot
  setSetting('docroot_survey_done', 'true');
  await deleteCronsMatching(HOSTINGER_USER, '-name index.html');
  const found = out.split('\n').map(l => l.trim()).filter(l => l.includes('/domains/'));
  const domainsWithFiles = [...new Set(found.map(l => (l.match(/\/domains\/([^/]+)\//) || [])[1]).filter(Boolean))];
  const sites = db.prepare("SELECT domain FROM sites WHERE active = 1 AND domain != ''").all()
    .map(s => s.domain.toLowerCase().replace(/^www\./, ''));
  const injectable = sites.filter(d => domainsWithFiles.includes(d));
  const builderHosted = sites.filter(d => !domainsWithFiles.includes(d));
  try {
    await mailer().sendMail({
      from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
      subject: 'Pulse — website file survey (which sites can be auto-tagged)',
      text: `Pulse surveyed the hosting server for editable website files.\n\n`
        + `AUTO-TAGGABLE (HTML files on the server — Pulse installs GA + Clarity itself):\n`
        + (injectable.length ? injectable.map(d => `  ✅ ${d}`).join('\n') : '  (none)') + '\n\n'
        + `BUILDER-HOSTED (no editable files — e.g. Hostinger Horizons; the tag must be added in the site's builder settings):\n`
        + (builderHosted.length ? builderHosted.map(d => `  🔧 ${d}`).join('\n') : '  (none)') + '\n\n'
        + `Raw survey output:\n${out.slice(0, 1500)}\n\n— North Bear Pulse`,
    });
  } catch (e) { console.error('[ops] survey email failed:', e.message); }
}

// One-shot: read back the staged file the download cron wrote. Its
// contents identify WHICH server answered the /ix fetch (the file has
// been an HTML page — whose page it is tells us where the public domain
// actually routes).
const PEEK_CMD = `head -30 /home/${HOSTINGER_USER}/nbm-ix-nbmdemosite2.co.uk.sh`;

export async function runStagedFilePeek() {
  if (getSetting('staged_peek_done') === 'true') return;
  await ensureCron(HOSTINGER_USER, PEEK_CMD);
  await sleep(8 * 60_000);
  const out = await cronOutputMatching(HOSTINGER_USER, 'head -30');
  if (!out) return; // not captured yet — retry next boot
  setSetting('staged_peek_done', 'true');
  await deleteCronsMatching(HOSTINGER_USER, 'head -30');
  try {
    await mailer().sendMail({
      from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
      subject: 'Pulse — staged installer file contents (diagnostic)',
      text: `First 30 lines of the file the install cron downloaded (identifies which server the public domain routes to):\n\n${out.slice(0, 2500)}\n\n— North Bear Pulse`,
    });
  } catch (e) { console.error('[ops] peek email failed:', e.message); }
}
