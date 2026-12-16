// The ops sweep itself and its schedule: it runs the jobs in the other files in order.
// Part of the ops sweep (see lib/ops.js for the overview).
import cron from 'node-cron';
import db, { getSetting, setSetting } from '../../database.js';
import { config } from '../../config.js';
import { nextRunAt } from '../dates.js';
import { getEmailBcc, getSmtp, getEmailFrom, getAppUrl } from '../runtime-config.js';
import { mailer } from '../email.js';
import { deleteInjectCrons, injectCronOutput, verifyTag, HOSTINGER_USER } from '../inject.js';
import { verifiedDomains, gReq, scAuth, hostingerAddTxt, sleep, hostingerWebsiteInventory } from './shared.js';
import { injectState, saveInjectState, runInjectionTest, MEASUREMENT_FOR_DEMO, scriptUrlFor, runDocrootSurvey, runStagedFilePeek, retrofitTags, verifyPendingInjections, reconcileRolloutCrons, expireInjectorCrons } from './injection.js';
import { loadClientContacts, ensureManagedSites, applyStrategicKeywords, onboardNewSites, startMonitoringWhenLive, sendTrackingCodeWhenReady, sendButtonCatchUp, ensureFathomSites } from './sites.js';
import { weeklyRankingsSetup, deriveTargetKeywords } from './weekly-setup.js';
import { probeHostingerAnalytics, fathomCheck, finalizeSearchConsole, verifyManagedSitesGsc, healGscProperties, verifySourceIntegrity, fixDuplicateFathomIds, healGa4MeasurementIds, healGa4Properties } from './heal.js';

// One-shot after the property-ID fix: generate the owner's own site
// report and email it with a per-source connection summary — the
// requested sense check proving GA + GSC + Clarity + AI all work.
async function sendSenseCheckReport() {
  if (getSetting('sense_check_v1_sent') === 'true') return;
  const site = db.prepare("SELECT * FROM sites WHERE active = 1 AND lower(domain) LIKE '%northbearmedia.co.uk%'").get();
  if (!site) return;
  const { gatherReportData } = await import('../report-data.js');
  const { generateReportPdf } = await import('../pdf.js');
  const { addDays, todayISO } = await import('../dates.js');
  const end = addDays(todayISO(), -1), start = addDays(end, -29);
  const data = await gatherReportData(site, start, end);
  const pdf = await generateReportPdf(data);
  const cl = data.clarity;
  const lines = [
    data.ga4?.overview
      ? `Google Analytics: ✓ connected — ${Math.round(data.ga4.overview.sessions)} visit(s) in the period (your own tag only went live 3 Jul, so numbers build from now)`
      : 'Google Analytics: ✗ NOT returning data',
    data.search?.summary
      ? `Google Search Console: ✓ connected — ${Math.round(data.search.summary.clicks)} Google clicks, avg position ${(data.search.summary.position || 0).toFixed(1)}, ${(data.search.topQueries || []).length} top search terms`
      : 'Google Search Console: ✗ NOT returning data',
    cl
      ? `Microsoft Clarity: ✓ connected — ${cl.daysCovered} day(s) of behaviour data so far`
      : 'Microsoft Clarity: token saved, no data yet — first sync runs tonight at 03:40, behaviour sections fill from tomorrow',
    data.siteHealth && data.siteHealth.performance != null
      ? `Site health (Google PageSpeed): ✓ scored — speed ${data.siteHealth.performance}/100, SEO ${data.siteHealth.seo ?? '—'}/100`
      : 'Site health (Google PageSpeed): pending — scores are fetched and cached on report runs',
    data.insights?.source === 'ai'
      ? 'AI insights (Anthropic): ✓ WORKING — the "What this means" section in the attached report was written by the AI using your key'
      : 'AI insights (Anthropic): ✗ not used — the report fell back to rules-based recommendations (check the key in Settings)',
    (data.warnings || []).length ? `Warnings: ${data.warnings.join(' | ')}` : 'Warnings: none',
  ];
  try {
    await mailer().sendMail({
      from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
      subject: 'Pulse — sense check: North Bear Media report + connection status',
      text: `Full end-to-end sense check for northbearmedia.co.uk (${start} to ${end}). The attached PDF is exactly what a client would receive.

CONNECTIONS
${lines.map(l => '  • ' + l).join('\n')}

— North Bear Pulse`,
      attachments: [{ filename: `sense-check-north-bear-media-${end}.pdf`, content: pdf, contentType: 'application/pdf' }],
    });
    setSetting('sense_check_v1_sent', 'true');
    console.log('[ops] sense-check report sent');
  } catch (e) { console.error('[ops] sense check email failed:', e.message); }
}

// ─── The sweep ────────────────────────────────────────────────────

export async function runOpsSweep({ force = false } = {}) {
  if (!force && getSetting('ops_v1_done') === 'true') return null;
  const log = [];
  const say = m => { log.push(m); console.log('[ops] ' + m); };
  say('Self-setup sweep starting…');

  const sites = db.prepare("SELECT * FROM sites WHERE active = 1").all();

  // 1 ── Search Console DNS verification for every domain
  let already, state;
  try { already = await verifiedDomains(); } catch (e) { already = new Set(); say('Could not list verified sites: ' + e.message.slice(0, 120)); }
  try { state = JSON.parse(getSetting('ops_v1_state') || '{}'); } catch { state = {}; }

  const pending = [];
  for (const site of sites) {
    const d = (site.domain || '').toLowerCase().replace(/^www\./, '');
    if (!d) continue;
    if (already.has(d)) {
      say(`Search Console: ${d} already verified ✓`);
      if (!site.gsc_site_url) db.prepare('UPDATE sites SET gsc_site_url = ? WHERE id = ?').run(`sc-domain:${d}`, site.id);
      continue;
    }
    pending.push({ site, domain: d });
  }

  // 1a — plant TXT records
  for (const p of pending) {
    const st = state[p.domain] || {};
    if (st.txt === 'done') continue;
    try {
      const tok = await gReq({
        url: 'https://www.googleapis.com/siteVerification/v1/token',
        method: 'POST',
        data: { verificationMethod: 'DNS_TXT', site: { type: 'INET_DOMAIN', identifier: p.domain } },
      }, scAuth());
      await hostingerAddTxt(p.domain, tok.token);
      state[p.domain] = { ...st, txt: 'done' };
      say(`DNS record planted for ${p.domain} ✓`);
    } catch (e) {
      state[p.domain] = { ...st, txt: 'failed: ' + e.message.slice(0, 120) };
      say(`DNS record FAILED for ${p.domain}: ${e.message.slice(0, 120)}`);
    }
    setSetting('ops_v1_state', JSON.stringify(state));
  }

  // 1b — ask Google to verify, in rounds (DNS needs a moment to propagate)
  for (let round = 1; round <= 5; round++) {
    const waiting = pending.filter(p => state[p.domain]?.txt === 'done' && !state[p.domain]?.verified);
    if (!waiting.length) break;
    if (round > 1) await sleep(45_000);
    for (const p of waiting) {
      try {
        await gReq({
          url: 'https://www.googleapis.com/siteVerification/v1/webResource?verificationMethod=DNS_TXT',
          method: 'POST',
          data: { site: { type: 'INET_DOMAIN', identifier: p.domain } },
        }, scAuth());
        state[p.domain].verified = true;
        db.prepare('UPDATE sites SET gsc_site_url = ? WHERE id = ?').run(`sc-domain:${p.domain}`, p.site.id);
        say(`Search Console VERIFIED: ${p.domain} ✓ (historical search data unlocked)`);
        setSetting('ops_v1_state', JSON.stringify(state));
      } catch { /* try next round */ }
    }
  }
  const unverified = pending.filter(p => !state[p.domain]?.verified).map(p => p.domain);
  if (unverified.length) say(`Still unverified (will retry on next restart): ${unverified.join(', ')}`);

  // 2 ── Load any approved client emails into blank contact fields
  loadClientContacts().forEach(l => say('Contact loaded: ' + l));

  // 3 ── Everyone on monthly, scheduled at the next natural send date (the
  //      3rd, lag-aware). A brand-new/managed site must NOT fire the moment
  //      it's given an email — it waits for the next period boundary, giving
  //      time to finish keywords/Clarity and review the data first.
  for (const site of sites) {
    if (site.report_frequency === 'none') {
      db.prepare("UPDATE sites SET report_frequency = 'monthly', next_report_at = COALESCE(NULLIF(next_report_at, ''), ?) WHERE id = ?").run(nextRunAt('monthly'), site.id);
      say(`Schedule set to monthly: ${site.client_name}`);
    }
  }

  // 3b ── Inventory the Hostinger websites (platform type decides how
  //       tracking codes can be auto-installed)
  let inventoryText = '';
  try {
    const inv = await hostingerWebsiteInventory();
    inventoryText = inv.map(w => {
      const fields = Object.entries(w).filter(([k]) => !/password|token|key/i.test(k))
        .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ');
      return '  • ' + fields;
    }).join('\n');
    say(`Website inventory fetched: ${inv.length} website(s) on the Hostinger account.`);
  } catch (e) {
    inventoryText = '  (inventory failed: ' + e.message.slice(0, 160) + ')';
    say('Website inventory failed: ' + e.message.slice(0, 120));
  }

  setSetting('ops_v1_done', unverified.length ? 'partial' : 'true');
  // Only mark the sweep fully done when nothing is left unverified —
  // otherwise leave it re-runnable so a partially-failed sweep retries on
  // the next boot instead of being stranded forever.
  setSetting('ops_v2_done', unverified.length ? 'partial' : 'true');
  say('Sweep complete.');

  // 4 ── Tell Norton exactly what happened
  try {
    const fresh = db.prepare('SELECT client_name, domain, contact_emails, gsc_site_url, ga4_property_id, report_frequency, next_report_at FROM sites WHERE active = 1 ORDER BY client_name').all();
    const rows = fresh.map(s =>
      `${s.client_name} (${s.domain})\n  reports to: ${s.contact_emails || '— NONE, needs an email —'}\n  search data: ${s.gsc_site_url ? 'connected ✓' : 'pending'} · analytics: ${s.ga4_property_id ? 'property ready (tag must be on the site)' : '—'} · ${s.report_frequency}, next: ${s.next_report_at || '—'}`
    ).join('\n\n');
    await mailer().sendMail({
      from: getEmailFrom(),
      to: 'norton@northbearmedia.co.uk',
      bcc: getEmailBcc() || undefined,
      subject: 'Pulse setup sweep v2 — TEST PHASE running, website inventory inside',
      text: `Pulse just completed its automated setup sweep on the live server.\n\nWHAT IT DID\n${log.map(l => '• ' + l).join('\n')}\n\nWHERE EVERY SITE STANDS NOW\n\n${rows}\n\nHOSTINGER WEBSITE INVENTORY (platform type decides how tracking codes can be auto-installed)\n${inventoryText}\n\nTEST PHASE — HOW IT WORKS\n• Delivery mode is TEST: every report is produced on the real schedule but comes ONLY to you, with a subject tag showing which client it would have gone to.\n• Sites whose search data is still provisioning retry daily at 07:00 and appear in your inbox as soon as data exists; empty reports are never produced.\n• When you're happy with what you see: Pulse → Settings → Delivery mode → Live. From that moment the same reports go to the clients (you stay BCC'd).\n\n— North Bear Pulse`,
    });
    say('Summary email sent to norton@.');
  } catch (e) {
    console.error('[ops] summary email failed: ' + e.message);
  }
  return log;
}

// Bumped whenever the cron/injection mechanism changes. A mismatch on boot
// wipes non-verified injection state, removes stale crons built with the
// old mechanism, and re-runs the demo proof — no human involvement.
// v2: shell-free cron pair (Hostinger execs cron commands without a shell,
// so the v1 curl|sh pipeline reached curl as literal arguments and failed).
// v3: script URL self-healed from RAILWAY_PUBLIC_DOMAIN — the download
// cron was fetching app_url/ix/…, and a wrong app_url serves an HTML page
// (the staged "script" began with <!DOCTYPE html>, which sh can't run).
// Old crons embed the bad URL, so they must be recreated.
const INJECT_MECH_VERSION = '3';

export function scheduleOpsSweep() {
  const smtp = getSmtp();
  // Self-heal app_url: Railway tells this container its real public
  // domain. If the stored app_url points anywhere else (and isn't a
  // railway.app URL someone set deliberately), correct it — this is what
  // the injector script URL and every email's dashboard link build on.
  const rwDomain = process.env.RAILWAY_PUBLIC_DOMAIN || process.env.RAILWAY_STATIC_URL || '';
  if (rwDomain) {
    const want = 'https://' + rwDomain.replace(/^https?:\/\//, '');
    const cur = getAppUrl();
    if (cur !== want && !cur.includes('railway.app')) {
      setSetting('app_url', want);
      console.log('[ops] app_url self-healed:', cur || '(blank)', '→', want);
    }
  }
  // Contacts load on every boot (cheap, offline, idempotent).
  try { ensureManagedSites(); } catch (e) { console.error('[ops] managed sites:', e.message); }
  try { loadClientContacts(); } catch (e) { console.error('[ops]', e.message); }
  try { applyStrategicKeywords(); } catch (e) { console.error('[ops] strategic keywords:', e.message); }
  // GA auto-install proof on the demo site (never a client site), then a
  // recurring background pass that confirms pending injections + cleans up.
  if (getSetting('inject_mech_version') !== INJECT_MECH_VERSION) {
    setSetting('inject_mech_version', INJECT_MECH_VERSION);
    setSetting('inject_demo_done', 'false');
    setSetting('auto_rollout_done', 'false');
    const s = injectState();
    for (const [d, rec] of Object.entries(s)) if (rec.status !== 'verified') delete s[d];
    saveInjectState(s);
    deleteInjectCrons(HOSTINGER_USER).catch(() => {});
    console.log('[inject] mechanism v' + INJECT_MECH_VERSION + ' — state reset, demo proof will re-run');
  }
  // Retry the demo proof until it actually VERIFIES (the done-flag only
  // means "attempted") — but never restart a LIVE attempt: frequent
  // deploys were resetting the try counter every boot, so the verifier
  // could neither finish nor report. Only begin fresh when there's no
  // attempt, the last one failed, or a pending one has gone stale.
  const demoRec = injectState()['nbmdemosite2.co.uk'];
  const demoStale = !demoRec || demoRec.status === 'failed'
    || (demoRec.status === 'pending' && Date.now() - (demoRec.at || 0) > 3 * 3600_000);
  if (demoRec?.status !== 'verified' && getSetting('auto_rollout_done') !== 'true' && demoStale) {
    const retry = getSetting('inject_demo_done') === 'true'; // not first attempt
    if (retry) setSetting('inject_demo_done', 'false');
    setTimeout(() => runInjectionTest({ quiet: retry }).catch(e => console.error('[inject]', e.message)), 120_000);
  }
  // Boot status email: proof the deploy is alive + where the install
  // pipeline stands, including the demo crons' captured output so a
  // failing install is diagnosable without waiting for the ❌ email.
  // Rate-limited so a crash-looping container can't flood the inbox.
  setTimeout(async () => {
    // QUIET MODE (owner's ask — too many emails): the boot status email
    // only goes out when there's a real signal — a newly recorded crash.
    // Routine deploys boot silently; the Connections panel in the admin
    // console replaces diagnostics-by-email.
    const crash = getSetting('last_crash') || '';
    if (!crash || crash === (getSetting('boot_email_crash_seen') || '')) return;
    setSetting('boot_email_crash_seen', crash);
    const last = Number(getSetting('boot_email_at') || 0);
    if (Date.now() - last < 10 * 60_000) return;
    setSetting('boot_email_at', String(Date.now()));
    const state = injectState();
    const lines = Object.entries(state).map(([d, r]) => `  ${d}: ${r.status}${r.tries ? ` (${r.tries} checks)` : ''}`);
    // Per-pending-site diagnostics (non-demo): why hasn't each verified?
    // Shows the injector cron's captured output + a live-tag check.
    const pendingDiag = [];
    for (const [d, r] of Object.entries(state)) {
      if (r.status !== 'pending' || d === 'nbmdemosite2.co.uk') continue;
      const out = await injectCronOutput(HOSTINGER_USER, d).catch(e => '(err ' + e.message.slice(0, 40) + ')');
      const lv = await verifyTag(d, r.measurementId).catch(() => ({ verified: false }));
      pendingDiag.push(`  ${d}: live=${lv.verified ? 'TAG ✅' : 'no tag'} | cron: ${String(out).replace(/\n/g, ' ').slice(0, 160)}`);
    }
    const cronOut = await injectCronOutput(HOSTINGER_USER, 'nbmdemosite2.co.uk').catch(e => '(unavailable: ' + e.message.slice(0, 80) + ')');
    const live = await verifyTag('nbmdemosite2.co.uk', MEASUREMENT_FOR_DEMO['nbmdemosite2.co.uk']).catch(() => ({ verified: false }));
    // Fetch our own /ix URL through the public edge — the exact path the
    // Hostinger cron takes. Distinguishes "edge/app broken" (self-fetch
    // fails too) from "Hostinger-side network or cron cadence".
    const selfCheck = await fetch(scriptUrlFor('nbmdemosite2.co.uk'), { redirect: 'follow' })
      .then(async r => `HTTP ${r.status}; body starts: ${JSON.stringify((await r.text()).slice(0, 60))}`)
      .catch(e => 'FAILED: ' + e.message.slice(0, 120));
    mailer().sendMail({
      from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
      subject: 'Pulse status — deploy is live',
      text: `Pulse booted OK on the live server (mechanism v${INJECT_MECH_VERSION}, delivery mode: ${getSetting('delivery_mode') || 'test'}).\n\n`
        + `Tag-install pipeline:\n${lines.length ? lines.join('\n') : '  (demo proof starting — placement email follows if it is the first attempt)'}\n\n`
        + (pendingDiag.length ? `Pending client sites — why not verified yet:\n${pendingDiag.join('\n')}\n\n` : '')
        + `Demo install cron output (diagnostics):\n  ${String(cronOut).slice(0, 800)}\n\n`
        + `Demo live-page check right now: ${live.verified ? 'TAG VISIBLE ✅ (' + live.url + ')' : 'tag not visible yet'}\n`
        + `Self-fetch of the injector URL via public edge: ${selfCheck}\n`
        + `Last recorded crash: ${getSetting('last_crash') || '(none recorded)'}\n`
        + `Injector script URL in use: ${getAppUrl()}/ix/<token>/nbmdemosite2.co.uk\n`
        + `Railway domain for this container: ${process.env.RAILWAY_PUBLIC_DOMAIN || process.env.RAILWAY_STATIC_URL || '(not set)'}\n\n`
        + `Pulse re-checks pending installs every 10 minutes and emails on every change. If you ever stop hearing from Pulse entirely, the app or its email is down — check Railway.\n\n— North Bear Pulse`,
    }).catch(e => console.error('[ops] boot status email failed:', e.message));
  }, 240_000);
  // One-shot docroot survey: which domains actually have editable HTML
  // files on the hosting (injectable) vs builder-hosted sites (Horizons
  // etc.) that need the tag added in their builder settings. Places a
  // single metacharacter-free find cron, reads its captured output a few
  // minutes later, emails the inventory and cleans up. Retries on later
  // boots until output is captured.
  setTimeout(() => sendSenseCheckReport().catch(e => console.error('[ops] sense check:', e.message)), 210_000);
  setTimeout(() => probeHostingerAnalytics().catch(e => console.error('[probe]', e.message)), 240_000);
  setTimeout(() => fathomCheck().catch(e => console.error('[fathom-check]', e.message)), 180_000);
  try {
    cron.schedule('11 * * * *', () => fathomCheck().catch(e => console.error('[fathom-check]', e.message)), { timezone: config.timezone, noOverlap: true });
  } catch (e) { console.error('[fathom-check] schedule failed:', e.message); }
  setTimeout(() => runDocrootSurvey().catch(e => console.error('[ops] docroot survey:', e.message)), 300_000);
  setTimeout(() => runStagedFilePeek().catch(e => console.error('[ops] staged peek:', e.message)), 330_000);
  // Search Console finalizer: cheap no-op until the webmasters scope is
  // granted, then completes GSC for every site in one pass.
  setTimeout(() => finalizeSearchConsole().catch(e => console.error('[gsc]', e.message)), 150_000);
  setTimeout(() => verifyManagedSitesGsc().catch(e => console.error('[gsc-managed]', e.message)), 165_000);
  try {
    // Return the combined promise so noOverlap knows how long the pass runs.
    cron.schedule('7 * * * *', () => Promise.allSettled([
      finalizeSearchConsole().catch(e => console.error('[gsc]', e.message)),
      verifyManagedSitesGsc().catch(e => console.error('[gsc-managed]', e.message)),
      healGscProperties().catch(e => console.error('[gsc-heal]', e.message)),
    ]), { timezone: config.timezone, noOverlap: true });
  } catch (e) { console.error('[gsc] schedule failed:', e.message); }
  setTimeout(() => healGscProperties().catch(e => console.error('[gsc-heal]', e.message)), 120_000);
  // Keep live pages matching their intended tag set (Clarity added later,
  // consent banner toggled) — hourly, offset from the GSC pass.
  try {
    cron.schedule('23 * * * *', () => retrofitTags().catch(e => console.error('[retrofit]', e.message)), { timezone: config.timezone, noOverlap: true });
  } catch (e) { console.error('[retrofit] schedule failed:', e.message); }
  setTimeout(() => retrofitTags().catch(e => console.error('[retrofit]', e.message)), 480_000);
  // Complete the wiring for any site added to the fleet (GA4 adopt/create,
  // Search Console DNS-or-tag, platform classification) — hourly.
  try {
    cron.schedule('37 * * * *', () => onboardNewSites().catch(e => console.error('[onboard]', e.message)), { timezone: config.timezone, noOverlap: true });
    cron.schedule('47 * * * *', () => startMonitoringWhenLive().catch(e => console.error('[ops] wait for tag:', e.message)), { timezone: config.timezone, noOverlap: true });
    // The Google tag and Fathom site are made about four and a half
    // minutes after boot, so look soon after that, then again, then hourly.
    for (const ms of [330_000, 480_000, 780_000]) setTimeout(() => sendTrackingCodeWhenReady().catch(e => console.error('[ops] tracking code:', e.message)), ms);
    setTimeout(() => sendButtonCatchUp().catch(e => console.error('[ops] send button catch-up:', e.message)), 100_000);
    setTimeout(() => weeklyRankingsSetup().catch(e => console.error('[ops] weekly rankings setup:', e.message)), 130_000);
    cron.schedule('57 * * * *', () => sendTrackingCodeWhenReady().catch(e => console.error('[ops] tracking code:', e.message)), { timezone: config.timezone, noOverlap: true });
  } catch (e) { console.error('[onboard] schedule failed:', e.message); }
  setTimeout(() => onboardNewSites().catch(e => console.error('[onboard]', e.message)), 240_000);
  // Prove each source carries the right domain's traffic — hourly.
  try {
    cron.schedule('43 * * * *', () => verifySourceIntegrity().catch(e => console.error('[integrity]', e.message)), { timezone: config.timezone, noOverlap: true });
  } catch (e) { console.error('[integrity] schedule failed:', e.message); }
  setTimeout(() => verifySourceIntegrity().catch(e => console.error('[integrity]', e.message)), 300_000);
  // Fathom on every site: create/match Fathom sites and store IDs — the
  // retrofit then serves the script on file-hosted sites automatically.
  try {
    cron.schedule('53 * * * *', () => ensureFathomSites().catch(e => console.error('[fathom-ensure]', e.message)), { timezone: config.timezone, noOverlap: true });
  } catch (e) { console.error('[fathom-ensure] schedule failed:', e.message); }
  setTimeout(() => ensureFathomSites().catch(e => console.error('[fathom-ensure]', e.message)), 270_000);
  // Repair shared Fathom IDs (one client seeing another's numbers) and GA
  // properties that report nothing because the tag feeds a different one.
  try {
    cron.schedule('47 * * * *', () => Promise.allSettled([
      fixDuplicateFathomIds().catch(e => console.error('[fathom-dupe]', e.message)),
      healGa4MeasurementIds().catch(e => console.error('[ga-mid]', e.message)).then(() => healGa4Properties().catch(e => console.error('[ga-heal]', e.message))),
    ]), { timezone: config.timezone, noOverlap: true });
  } catch (e) { console.error('[heal] schedule failed:', e.message); }
  setTimeout(() => fixDuplicateFathomIds().catch(e => console.error('[fathom-dupe]', e.message)), 90_000);
  setTimeout(() => healGa4MeasurementIds().catch(e => console.error('[ga-mid]', e.message))
    .then(() => healGa4Properties().catch(e => console.error('[ga-heal]', e.message))), 200_000);
  // Learn each site's real target keywords from its own Search Console
  // queries — daily (the data moves slowly) plus once after boot.
  try {
    cron.schedule('20 6 * * *', () => deriveTargetKeywords().catch(e => console.error('[keywords]', e.message)), { timezone: config.timezone, noOverlap: true });
  } catch (e) { console.error('[keywords] schedule failed:', e.message); }
  setTimeout(() => deriveTargetKeywords().catch(e => console.error('[keywords]', e.message)), 420_000);
  try {
    cron.schedule('*/10 * * * *', () => verifyPendingInjections().catch(e => console.error('[inject]', e.message)), { timezone: config.timezone, noOverlap: true });
    // Self-heal a stalled rollout: place crons for any unverified client
    // site. Runs shortly after boot and every 10 min thereafter.
    cron.schedule('*/10 * * * *', () => reconcileRolloutCrons().catch(e => console.error('[reconcile]', e.message)), { timezone: config.timezone, noOverlap: true });
    // Injector crons never outlive 30 minutes (see placeInjector).
    cron.schedule('*/10 * * * *', () => expireInjectorCrons().catch(e => console.error('[inject-expire]', e.message)), { timezone: config.timezone, noOverlap: true });
  } catch (e) { console.error('[inject] schedule failed:', e.message); }
  setTimeout(() => reconcileRolloutCrons().catch(e => console.error('[reconcile]', e.message)), 360_000);
  // The network sweep retries on boots until fully done (v2 adds the
  // website inventory + armed contacts; the sweep itself is idempotent).
  if (getSetting('ops_v2_done') === 'true') return;
  setTimeout(() => runOpsSweep({ force: true }).catch(e => console.error('[ops]', e.message)), 60_000);
  console.log('[ops] self-setup sweep scheduled (60s after boot)' + (smtp.host ? '' : ' — note: SMTP unset'));
}
