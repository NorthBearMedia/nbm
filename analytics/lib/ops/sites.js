// Setting sites up: managed and new sites, client contacts, going live, tracking code emails.
// Part of the ops sweep (see lib/ops.js for the overview).
import { isAutoName } from '../story.js';
import db, { getSetting, setSetting, newDashboardToken } from '../../database.js';
import { nextRunAt } from '../dates.js';
import { getGscReaderEmail, getHostingerToken, getFathomToken } from '../runtime-config.js';
import { buildSnippet } from '../inject.js';
import { hostingerWebsiteInventory, gReq, hostingerAddTxt } from './shared.js';
import { STRATEGIC_KEYWORDS_VERSION, STRATEGIC_KEYWORDS, MANAGED_SITES, NEW_SITES, CLIENT_NAMES, CLIENT_EMAILS, CLARITY_PROJECTS, GA_MEASUREMENT, GA_PROPERTY, BUSINESS_ABOUT, TARGET_KEYWORDS } from './data.js';
import { fetchLivePage, isAutoTaggable } from './injection.js';
import { storeReadableGscProperty } from './heal.js';

export function applyStrategicKeywords() {
  const stamp = String(STRATEGIC_KEYWORDS_VERSION);
  if (getSetting('strategic_keywords_version') === stamp) return [];
  let auto = {};
  try { auto = JSON.parse(getSetting('target_keywords_auto') || '{}'); } catch { /* fresh */ }
  const applied = [];
  const sites = db.prepare('SELECT id, client_name, domain, target_keywords FROM sites').all();
  for (const site of sites) {
    const d = (site.domain || '').toLowerCase().replace(/^www\./, '');
    const kws = STRATEGIC_KEYWORDS[d];
    if (!kws) continue;
    if ((site.target_keywords || '').trim() === kws) { delete auto[d]; continue; }
    db.prepare('UPDATE sites SET target_keywords = ? WHERE id = ?').run(kws, site.id);
    delete auto[d];
    applied.push(site.client_name);
    console.log('[keywords] strategy applied:', site.client_name);
  }
  setSetting('target_keywords_auto', JSON.stringify(auto));
  setSetting('strategic_keywords_version', stamp);
  return applied;
}

export function ensureManagedSites() {
  // Managed sites are held until their GSC verifies (verifyManagedSitesGsc
  // releases); new fleet sites are held until the owner reviews and
  // unticks "Hold back" — either way nothing half-set-up reaches a client.
  const wanted = [
    ...MANAGED_SITES.map(m => ({ ...m, note: 'Managed site (domain not ours) — added by ops' })),
    ...NEW_SITES.map(m => ({ ...m, note: 'New site — auto-onboarding by ops' })),
  ];
  for (const m of wanted) {
    const existing = db.prepare("SELECT id FROM sites WHERE lower(replace(domain,'www.','')) = ?").get(m.domain);
    if (existing) continue;
    db.prepare(`INSERT INTO sites (client_name, domain, report_frequency, notes, dashboard_token, next_report_at, delivery_hold, monitor_paused)
                VALUES (?, ?, 'monthly', ?, ?, ?, 1, ?)`)
      .run(m.name, m.domain, m.about || m.note, newDashboardToken(), nextRunAt('monthly'), m.waitForTag ? 1 : 0);
    if (m.waitForTag) {
      let waiting = [];
      try { waiting = JSON.parse(getSetting('monitor_wait_for_tag') || '[]'); } catch { /* start a fresh list */ }
      if (!waiting.includes(m.domain)) setSetting('monitor_wait_for_tag', JSON.stringify([...waiting, m.domain]));
      let wanted = [];
      try { wanted = JSON.parse(getSetting('tracking_code_wanted') || '[]'); } catch { /* start a fresh list */ }
      if (!wanted.includes(m.domain)) setSetting('tracking_code_wanted', JSON.stringify([...wanted, m.domain]));
    }
    console.log('[ops] site created (delivery held):', m.domain, m.waitForTag ? '(uptime monitor paused until its tracking code is live)' : '');
  }
}

// Runs on every boot: cheap, offline, idempotent.
export function loadClientContacts() {
  const sites = db.prepare('SELECT id, client_name, domain, contact_emails, clarity_project_id, ga4_measurement_id, ga4_property_id, notes FROM sites WHERE active = 1').all();
  const loaded = [];
  for (const site of sites) {
    const d = (site.domain || '').toLowerCase().replace(/^www\./, '');
    const proper = CLIENT_NAMES[d];
    if (proper && site.client_name !== proper && isAutoName(site.client_name, d)) {
      db.prepare('UPDATE sites SET client_name = ? WHERE id = ?').run(proper, site.id);
      console.log(`[ops] client name tidied: ${site.client_name} is now ${proper}`);
      site.client_name = proper;
    }
    const email = CLIENT_EMAILS[d];
    if (email && !site.contact_emails) {
      db.prepare('UPDATE sites SET contact_emails = ? WHERE id = ?').run(email, site.id);
      loaded.push(`${site.client_name} → ${email}`);
      console.log(`[ops] contact loaded: ${site.client_name} (contact set)`);
    }
    const clarity = CLARITY_PROJECTS[d];
    if (clarity && !site.clarity_project_id) {
      db.prepare('UPDATE sites SET clarity_project_id = ? WHERE id = ?').run(clarity, site.id);
      console.log(`[ops] Clarity project loaded: ${site.client_name} → ${clarity}`);
    }
    const mid = GA_MEASUREMENT[d];
    if (mid && !site.ga4_measurement_id) {
      db.prepare('UPDATE sites SET ga4_measurement_id = ? WHERE id = ?').run(mid, site.id);
      console.log(`[ops] GA measurement ID loaded: ${site.client_name} → ${mid}`);
    }
    const pid = GA_PROPERTY[d];
    if (pid && !site.ga4_property_id) {
      db.prepare('UPDATE sites SET ga4_property_id = ? WHERE id = ?').run(pid, site.id);
      console.log(`[ops] GA property ID loaded: ${site.client_name} → ${pid}`);
    }
    const about = BUSINESS_ABOUT[d];
    if (about && !(site.notes || '').trim()) {
      db.prepare('UPDATE sites SET notes = ? WHERE id = ?').run(about, site.id);
      console.log(`[ops] business description loaded: ${site.client_name}`);
    }
  }
  // Target keywords: seed starter values into BLANK fields, re-running
  // only when the map itself changes (new sites added) — keyed on the
  // map's domains so the owner's edits/clears are never overwritten by
  // a mere reboot.
  const seedKey = Object.keys(TARGET_KEYWORDS).sort().join(',');
  if (getSetting('target_keywords_seed_hash') !== seedKey) {
    for (const site of sites) {
      const d = (site.domain || '').toLowerCase().replace(/^www\./, '');
      const kws = TARGET_KEYWORDS[d];
      if (!kws) continue;
      const cur = db.prepare('SELECT target_keywords FROM sites WHERE id = ?').get(site.id);
      if (cur && !cur.target_keywords) {
        db.prepare('UPDATE sites SET target_keywords = ? WHERE id = ?').run(kws, site.id);
        // Record the seed as OURS, so deriveTargetKeywords may later
        // upgrade it from real Search Console data — while still never
        // overwriting anything the owner types himself.
        try {
          const auto = JSON.parse(getSetting('target_keywords_auto') || '{}');
          auto[d] = kws;
          setSetting('target_keywords_auto', JSON.stringify(auto));
        } catch { /* non-fatal */ }
        console.log(`[ops] target keywords seeded: ${site.client_name}`);
      }
    }
    setSetting('target_keywords_seed_hash', seedKey);
  }
  return loaded;
}

// ── Generic new-site onboarding: any active site missing its GA4 or
// A site added before its website exists starts with the uptime monitor
// paused: a domain that is still being moved or built would be reported
// DOWN within ten minutes, and that false outage would sit in its first
// report. Each hour this looks at the live homepage of every waiting
// site, and the first time it finds OUR tracking code there (the block's
// marker, or this site's own Google or Fathom ID), monitoring starts and
// the owner is told once. Finding the code is the proof that the new site
// is live and wired up; an old site still parked on the domain does not
// count. If the owner switches monitoring on by hand first, that stands.
export async function startMonitoringWhenLive() {
  let waiting = [];
  try { waiting = JSON.parse(getSetting('monitor_wait_for_tag') || '[]'); } catch { return { waiting: 0 }; }
  if (!waiting.length) return { waiting: 0 };
  const still = [];
  const started = [];
  for (const domain of waiting) {
    const site = db.prepare("SELECT * FROM sites WHERE lower(replace(domain,'www.','')) = ?").get(domain);
    if (!site || !site.monitor_paused) continue; // removed, or switched on by hand
    const html = (await fetchLivePage(domain)) || '';
    const ours = html.includes('NBM-GA-TAG')
      || (site.ga4_measurement_id && html.includes(site.ga4_measurement_id))
      || (site.fathom_site_id && html.includes(`data-site="${site.fathom_site_id}"`));
    if (!ours) { still.push(domain); continue; }
    db.prepare('UPDATE sites SET monitor_paused = 0 WHERE id = ?').run(site.id);
    started.push(domain);
    console.log('[ops] tracking code found on', domain, ': uptime monitoring started');
    try {
      const { sendAlert } = await import('../monitor.js');
      await sendAlert(`live:${domain}`, `LIVE: ${domain} is being tracked`,
        [`Pulse found its tracking code on the live homepage of ${domain}.`, '',
          'Uptime monitoring for the site has started, and visits will begin to appear in Pulse over the next day.',
          'Open the Connections panel in Pulse to see each source come through.'].join('\n'), { once: true });
    } catch (e) { console.error('[ops] could not send the live notice:', e.message); }
  }
  setSetting('monitor_wait_for_tag', JSON.stringify(still));
  return { waiting: still.length, started };
}

// A site added before its website is live needs its tracking code handed
// to whoever is building it. As soon as Pulse has made the site's own
// Google tag and Fathom site, it emails the owner the exact block (the
// same one the Tracking code window shows), once. Nobody has to open
// Pulse and copy it out.
export async function sendTrackingCodeWhenReady() {
  let wanted = [];
  try { wanted = JSON.parse(getSetting('tracking_code_wanted') || '[]'); } catch { return { waiting: 0 }; }
  if (!wanted.length) return { waiting: 0 };
  const still = [];
  const sent = [];
  for (const domain of wanted) {
    const site = db.prepare("SELECT * FROM sites WHERE lower(replace(domain,'www.','')) = ?").get(domain);
    if (!site) continue;
    // Wait for both tags, so the block is sent once and complete.
    if (!site.ga4_measurement_id || (getFathomToken() && !site.fathom_site_id)) { still.push(domain); continue; }
    const block = buildSnippet(site.ga4_measurement_id, site.clarity_project_id || '',
      { consentBanner: getSetting('consent_banner') === 'true', fathomId: site.fathom_site_id || '' });
    try {
      const { sendAlert } = await import('../monitor.js');
      await sendAlert(`tracking-code:${domain}`, `TRACKING CODE: ${domain}`,
        [`The tracking code for ${site.client_name} (${domain}) is ready.`, '',
          'Paste this block, whole and unchanged, immediately before </head> on every page:', '',
          block, '',
          `Google tag: ${site.ga4_measurement_id}`,
          `Fathom site: ${site.fathom_site_id || 'not set up'}`,
          `Clarity: ${site.clarity_project_id || 'not set up (add the project ID in Pulse, then copy the block again from the Tracking code window)'}`,
          '', 'Pulse starts monitoring the site by itself the first time it sees this code on the live homepage.'].join('\n'), { once: true });
      sent.push(domain);
      console.log('[ops] tracking code emailed to the owner for', domain);
    } catch (e) {
      still.push(domain); // email not working yet: try again next pass
      console.error('[ops] could not email the tracking code:', e.message);
    }
  }
  setSetting('tracking_code_wanted', JSON.stringify(still));
  return { waiting: still.length, sent };
}

// One-off, December 2026. Two reports were waiting when the Send button
// arrived: one the sense check had held, whose email went out before it
// could carry a button, and the first report for a new site, kept back
// until a new site's first report had been put right. Each goes to the
// owner, once, with its button. Nothing here reaches a client.
const FIRST_PREVIEWS = [
  { domain: 'reynoldslogisticservices.com', start: '2026-11-01', end: '2026-11-30', label: 'November 2026' },
];

export async function sendButtonCatchUp() {
  let done = [];
  try { done = JSON.parse(getSetting('send_button_catchup') || '[]'); } catch { /* start fresh */ }
  const mark = key => { done.push(key); setSetting('send_button_catchup', JSON.stringify(done)); };
  const { runReport, sendLink } = await import('../reporter.js');
  const { sendAlert } = await import('../monitor.js');

  // Held in the last ten days, still waiting, and sent before the button.
  const waiting = db.prepare(`SELECT r.id, r.pdf_path, r.period_label, r.sent_to, s.client_name FROM reports r JOIN sites s ON s.id = r.site_id
    WHERE r.status = 'sent' AND r.sent_to LIKE 'HELD→%' AND r.pdf_path != '' AND (r.client_email IS NULL OR r.client_email = '')
      AND r.created_at > datetime('now', '-10 day')`).all();
  for (const r of waiting) {
    const key = `held:${r.id}`;
    const url = sendLink(r.pdf_path);
    if (done.includes(key) || !url) continue;
    await sendAlert(`send-button:${r.id}`, `HELD REPORT: ${r.client_name} (${r.period_label}) is still waiting`, [
      `The ${r.period_label} report for ${r.client_name} was held by the sense check and has not gone to the client.`, '',
      `To send it to ${r.sent_to.replace(/HELD→/g, '')}, open this link and confirm:`, url, '',
      'The link works for 3 days and only once, and asks you to sign in to Pulse. The report is made again for the same period when you send it.'].join('\n'), { once: true });
    mark(key);
  }

  // A first preview for a new site. Tried on three boots at most, and the
  // owner is told why if it cannot be made.
  for (const want of FIRST_PREVIEWS) {
    const key = `preview:${want.domain}:${want.start}`;
    if (done.includes(key) || done.filter(k => k === `tried:${key}`).length >= 3) continue;
    const site = db.prepare("SELECT * FROM sites WHERE active = 1 AND lower(replace(domain,'www.','')) = ?").get(want.domain);
    if (!site || !site.contact_emails) continue;
    const result = await runReport(site, { trigger: 'manual', ownerOnly: true, period: { start: want.start, end: want.end, label: want.label } });
    if (result.ok) { mark(key); continue; }
    mark(`tried:${key}`);
    console.error('[ops] first preview not made for', want.domain, ':', result.error);
    await sendAlert(`first-preview:${key}`, `REPORT NOT MADE: ${site.client_name} (${want.label})`,
      [`Pulse could not make the ${want.label} report for ${site.client_name}.`, '', `Reason: ${String(result.error || 'unknown').slice(0, 400)}`].join('\n'), { once: true }).catch(() => {});
  }
}

// Search Console wiring gets completed hands-off, hourly, idempotently.
// GA4: adopt an existing property whose web stream matches the domain, or
// CREATE property + web stream in the agency's GA account (delegated).
// GSC: register sc-domain if already verified; else plant a DNS TXT via
// Hostinger and verify (domains on our DNS); else fall back to the tag
// route (META/ANALYTICS, both hosts) like the managed sites. Platform is
// classified from the Hostinger website inventory so file-hosted sites
// flow into the tag injector automatically.
export async function onboardNewSites() {
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND domain != ''").all()
    .map(s => ({ ...s, d: (s.domain || '').toLowerCase().replace(/^www\./, '') }))
    .filter(s => s.d !== 'nbmdemosite2.co.uk')
    .filter(s => !MANAGED_SITES.some(m => m.domain === s.d) || s.ga4_property_id === '');
  const needy = sites.filter(s => !s.ga4_property_id || !s.ga4_measurement_id || !s.gsc_site_url);
  if (!needy.length) return { done: true };
  const subject = getGscReaderEmail() || 'norton@northbearmedia.co.uk';
  let state = {};
  try { state = JSON.parse(getSetting('onboard_state') || '{}'); } catch { /* fresh */ }
  const save = () => setSetting('onboard_state', JSON.stringify(state));

  // Platform classification (once per unknown domain): builder sites can't
  // take the file injector; everything else can try (harmless if wrong).
  const unknown = needy.filter(s => !isAutoTaggable(s.d) && !(state[s.d] || {}).classified);
  if (unknown.length && getHostingerToken()) {
    try {
      const inv = await hostingerWebsiteInventory();
      const extra = new Set(JSON.parse(getSetting('file_hosted_extra') || '[]'));
      for (const s of unknown) {
        const row = (inv || []).find(w => (w.domain || '').toLowerCase().replace(/^www\./, '') === s.d);
        // Hostinger calls the field website_type (wordpress, builder, horizons,
        // nodejs, other); reading .type made every site look file-hosted.
        const platform = row ? String(row.website_type || row.type || row.platform || 'unknown') : 'not-on-hostinger';
        const builder = platform !== 'other';
        if (row && !builder) extra.add(s.d);
        state[s.d] = { ...(state[s.d] || {}), classified: true, platform };
        console.log('[onboard]', s.d, 'platform:', state[s.d].platform, builder ? '(builder — tag via paste)' : '(file injector eligible)');
      }
      setSetting('file_hosted_extra', JSON.stringify([...extra]));
      save();
    } catch (e) { console.log('[onboard] inventory failed:', e.message.slice(0, 80)); }
  }

  // GA4, adopt or create. The agency's properties and their web streams
  // are listed ONCE per pass (five stream lookups in flight at a time) and
  // every needy site is matched against that list, instead of re-listing
  // every property for every site each hour.
  const ga4Needy = needy.filter(x => !x.ga4_property_id || !x.ga4_measurement_id);
  const editAuth = { scopes: ['https://www.googleapis.com/auth/analytics.edit'], subject };
  let summaries = [];
  const index = []; // [{ property, webStreams }]
  if (ga4Needy.length) {
    try {
      summaries = (await gReq({ url: 'https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200', method: 'GET' }, editAuth)).accountSummaries || [];
      const props = summaries.flatMap(acc => acc.propertySummaries || []);
      for (let i = 0; i < props.length; i += 5) {
        await Promise.all(props.slice(i, i + 5).map(async p => {
          const streams = (await gReq({ url: `https://analyticsadmin.googleapis.com/v1beta/${p.property}/dataStreams`, method: 'GET' }, editAuth).catch(() => ({}))).dataStreams || [];
          index.push({ property: p.property, webStreams: streams.filter(st => st.type === 'WEB_DATA_STREAM') });
        }));
      }
    } catch (e) { console.log('[onboard] GA4 listing failed:', String(e.message || e).slice(0, 100)); }
  }
  for (const s of ga4Needy) {
    try {
      // Adopt: an existing property whose web stream URI matches the domain.
      let adopted = false;
      for (const { property, webStreams } of index) {
        const web = webStreams.find(st => (st.webStreamData?.defaultUri || '').toLowerCase().includes(s.d));
        if (web) {
          db.prepare('UPDATE sites SET ga4_property_id = ?, ga4_measurement_id = ? WHERE id = ?')
            .run(property.replace('properties/', ''), web.webStreamData.measurementId || '', s.id);
          console.log('[onboard]', s.d, 'adopted existing GA4 property', property);
          adopted = true; break;
        }
      }
      if (adopted) continue;
      if (!summaries.length) { console.log('[onboard]', s.d, 'GA4 listing unavailable, skipping create this pass'); continue; }
      // Create: in the account that owns the agency's own property.
      const home = summaries.find(a => (a.propertySummaries || []).some(p => p.property === 'properties/526994009')) || summaries[0];
      if (!home) { console.log('[onboard]', s.d, 'no GA account visible — cannot create property'); continue; }
      // Creates are not idempotent: never let the shared retry policy
      // re-send one after a timeout or 5xx (that made duplicate properties).
      const prop = await gReq({
        url: 'https://analyticsadmin.googleapis.com/v1beta/properties', method: 'POST',
        data: { parent: home.account, displayName: s.client_name || s.d, timeZone: 'Europe/London', currencyCode: 'GBP' },
        retryConfig: { retry: 0 },
      }, editAuth);
      const stream = await gReq({
        url: `https://analyticsadmin.googleapis.com/v1beta/${prop.name}/dataStreams`, method: 'POST',
        data: { type: 'WEB_DATA_STREAM', displayName: s.client_name || s.d, webStreamData: { defaultUri: 'https://' + s.d } },
        retryConfig: { retry: 0 },
      }, editAuth);
      index.push({ property: prop.name, webStreams: [stream] });
      db.prepare('UPDATE sites SET ga4_property_id = ?, ga4_measurement_id = ? WHERE id = ?')
        .run(prop.name.replace('properties/', ''), stream.webStreamData?.measurementId || '', s.id);
      console.log('[onboard]', s.d, 'created GA4 property', prop.name, 'stream', stream.webStreamData?.measurementId);
    } catch (e) { console.log('[onboard] GA4 failed for', s.d, ':', String(e.message || e).slice(0, 100)); }
  }

  // Search Console — sc-domain register → DNS TXT → tag-route fallback.
  for (const s of needy.filter(x => !x.gsc_site_url && !MANAGED_SITES.some(m => m.domain === x.d))) {
    const st = state[s.d] = state[s.d] || {};
    try {
      const auth = { scopes: ['https://www.googleapis.com/auth/siteverification', 'https://www.googleapis.com/auth/webmasters'], subject };
      try {
        await gReq({ url: 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent('sc-domain:' + s.d), method: 'PUT' }, auth);
        // Only keep it if it genuinely reads — an unverified property
        // "adds" successfully and then denies every query.
        const stored = await storeReadableGscProperty(s.id, s.d, 'sc-domain:' + s.d);
        if (stored) { console.log('[onboard]', s.d, 'Search Console linked:', stored); continue; }
      } catch { /* not verified yet — earn it below */ }
      if (!st.txtPlanted && !st.noDns) {
        try {
          const tok = await gReq({ url: 'https://www.googleapis.com/siteVerification/v1/token', method: 'POST',
            data: { verificationMethod: 'DNS_TXT', site: { type: 'INET_DOMAIN', identifier: s.d } } }, auth);
          await hostingerAddTxt(s.d, tok.token);
          st.txtPlanted = true; save();
          console.log('[onboard]', s.d, 'DNS TXT planted — verification on next pass');
        } catch (e) {
          st.noDns = true; save(); // domain not on our Hostinger DNS — tag route below
          console.log('[onboard]', s.d, 'DNS route unavailable (' + String(e.message || e).slice(0, 60) + ') — using tag route');
        }
      }
      if (st.txtPlanted) {
        await gReq({ url: 'https://www.googleapis.com/siteVerification/v1/webResource?verificationMethod=DNS_TXT', method: 'POST',
          data: { site: { type: 'INET_DOMAIN', identifier: s.d } } }, auth);
        await gReq({ url: 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent('sc-domain:' + s.d), method: 'PUT' }, auth);
        await storeReadableGscProperty(s.id, s.d, 'sc-domain:' + s.d);
        setSetting('managed_gsc_last_' + s.d, '');
        console.log('[onboard]', s.d, 'Search Console VERIFIED via DNS + linked');
      } else if (st.noDns) {
        // Tag route (same as managed sites): both hosts × META/ANALYTICS.
        let verifiedUrl = null, lastErr = '';
        for (const host of [s.d, 'www.' + s.d]) {
          for (const method of ['META', 'ANALYTICS']) {
            try {
              await gReq({ url: 'https://www.googleapis.com/siteVerification/v1/webResource?verificationMethod=' + method,
                method: 'POST', data: { site: { type: 'SITE', identifier: `https://${host}/` } } }, auth);
              verifiedUrl = `https://${host}/`; break;
            } catch (e) { lastErr = `${host}/${method}: ${String(e.message || e).slice(0, 60)}`; }
          }
          if (verifiedUrl) break;
        }
        if (verifiedUrl) {
          await gReq({ url: 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(verifiedUrl), method: 'PUT' }, auth);
          db.prepare('UPDATE sites SET gsc_site_url = ? WHERE id = ?').run(verifiedUrl, s.id);
          setSetting('managed_gsc_last_' + s.d, '');
          console.log('[onboard]', s.d, 'Search Console verified via tag + linked:', verifiedUrl);
        } else {
          setSetting('managed_gsc_last_' + s.d, lastErr);
          st.metaFallback = true; save(); // surfaces in the Connections diagnosis
        }
      }
    } catch (e) { setSetting('managed_gsc_last_' + s.d, String(e.message || e).slice(0, 80)); console.log('[onboard] GSC pending for', s.d, ':', String(e.message || e).slice(0, 80)); }
  }
  return { pending: needy.length };
}

// ── Fathom everywhere: every active site gets a Fathom site created in
// the agency account (match an existing one by name first, else create
// via the API) and its ID stored. The retrofit loop then serves the
// Fathom script on file-hosted sites automatically; builder sites get it
// in their Tracking-code block. Hourly, idempotent, quiet. A read-only
// API key can't create — the error is stored and shown in Connections.
export async function ensureFathomSites() {
  const { getFathomToken: tok } = await import('../runtime-config.js');
  if (!tok()) return { skipped: 'no API key' };
  const missing = db.prepare("SELECT * FROM sites WHERE active = 1 AND domain != '' AND (fathom_site_id = '' OR fathom_site_id IS NULL)").all()
    .filter(s => (s.domain || '') !== 'nbmdemosite2.co.uk');
  if (!missing.length) { setSetting('fathom_ensure_last', ''); return { done: true }; }
  const { listSites, createSite } = await import('../fathom.js');
  let existing = [];
  try { existing = await listSites(); } catch (e) { setSetting('fathom_ensure_last', 'list failed: ' + e.message.slice(0, 80)); return { error: true }; }
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  // A Fathom site ID belongs to exactly ONE client. Two sites sharing one
  // means a client's report shows another client's traffic — found live
  // (CN Maintenance was carrying Melanie Parker's numbers). Never hand out
  // an ID another site already holds.
  const taken = new Set(db.prepare("SELECT fathom_site_id FROM sites WHERE fathom_site_id != '' AND fathom_site_id IS NOT NULL").all().map(r => String(r.fathom_site_id)));
  for (const site of missing) {
    const d = (site.domain || '').toLowerCase().replace(/^www\./, '');
    try {
      const match = existing.find(f => !taken.has(String(f.id)) && (norm(f.name) === norm(site.client_name) || norm(f.name) === norm(d) || norm(f.name) === norm(d.split('.')[0])));
      const id = String(match ? match.id : await createSite(site.client_name || d));
      if (taken.has(id)) { console.log('[fathom-ensure]', d, 'skipped — id', id, 'already belongs to another site'); continue; }
      db.prepare('UPDATE sites SET fathom_site_id = ? WHERE id = ?').run(id, site.id);
      taken.add(id);
      setSetting('fathom_ensure_last', '');
      console.log('[fathom-ensure]', d, match ? 'matched existing Fathom site' : 'created Fathom site', id);
    } catch (e) {
      setSetting('fathom_ensure_last', String(e.message || e).slice(0, 120));
      console.log('[fathom-ensure]', d, 'failed:', String(e.message || e).slice(0, 100));
      break; // a key-permission problem will fail for every site — stop, retry next hour
    }
  }
  return { done: true };
}
