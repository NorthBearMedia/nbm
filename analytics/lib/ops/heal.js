// Repairs and checks for the Fathom, Google Analytics and Search Console connections.
// Part of the ops sweep (see lib/ops.js for the overview).
import db, { getSetting, setSetting } from '../../database.js';
import { addDays, todayISO } from '../dates.js';
import { googleClient } from '../google.js';
import { getGscReaderEmail, getHostingerToken, getFathomToken, getEmailBcc, getEmailFrom } from '../runtime-config.js';
import { mailer } from '../email.js';
import { ensureCron, cronOutputMatching, deleteCronsMatching, HOSTINGER_USER } from '../inject.js';
import { readBodyCapped } from '../fetch-body.js';
import { gReq, sleep } from './shared.js';
import { MANAGED_SITES } from './data.js';

// Repair Fathom IDs shared by more than one site. A shared ID is not a
// heuristic judgement — it is definitively wrong for at least one of them,
// and means a client sees another client's visitor numbers. The site whose
// Fathom site NAME matches keeps it (else the earliest-created one); the
// others are released so ensureFathomSites gives them their own.
export async function fixDuplicateFathomIds() {
  const dupes = db.prepare(`SELECT fathom_site_id AS id, COUNT(*) AS n FROM sites
    WHERE fathom_site_id != '' AND fathom_site_id IS NOT NULL AND active = 1
    GROUP BY fathom_site_id HAVING n > 1`).all();
  if (!dupes.length) return { duplicates: 0 };
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  let names = [];
  try { const { listSites } = await import('../fathom.js'); names = await listSites(); } catch { /* name hint optional */ }
  let released = 0;
  for (const dupe of dupes) {
    const sites = db.prepare('SELECT * FROM sites WHERE fathom_site_id = ? AND active = 1 ORDER BY id').all(dupe.id);
    const fathomName = names.find(f => String(f.id) === String(dupe.id))?.name;
    const keeper = (fathomName && sites.find(s => norm(s.client_name) === norm(fathomName)
      || norm((s.domain || '').replace(/^www\./, '')) === norm(fathomName)
      || norm((s.domain || '').replace(/^www\./, '').split('.')[0]) === norm(fathomName))) || sites[0];
    for (const s of sites) {
      if (s.id === keeper.id) continue;
      db.prepare("UPDATE sites SET fathom_site_id = '' WHERE id = ?").run(s.id);
      released++;
      console.log('[fathom-dupe]', s.domain, 'released shared Fathom id', dupe.id,
        `(kept by ${keeper.domain}${fathomName ? ` — Fathom site is named "${fathomName}"` : ''}); a fresh site will be created`);
    }
  }
  setSetting('fathom_dupes_fixed', String(released));
  return { duplicates: dupes.length, released };
}

// ── Make the tag on the page match the property reports are READ from.
// The measurement IDs were seeded from a hand-built map; if one is stale
// or belongs to a different property, the site tags itself with an ID
// whose data lands somewhere Pulse never looks — the page looks correctly
// tagged and the property stays empty forever. (Live: northbearmedia.co.uk
// — corrected block confirmed on the page, Fathom in the SAME block
// reporting 26 visits, yet GA property 526994009 reads 0.)
// The property is authoritative because that is what reports query, so
// ask GA for ITS web stream's measurement ID and correct the site.
// Changing the ID also changes the retrofit's want-hash, so the page is
// automatically re-tagged with the right one.
export async function healGa4MeasurementIds() {
  const subject = getGscReaderEmail() || 'norton@northbearmedia.co.uk';
  const auth = { scopes: ['https://www.googleapis.com/auth/analytics.readonly'], subject };
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND ga4_property_id != ''").all()
    .filter(s => (s.domain || '') !== 'nbmdemosite2.co.uk');
  let fixed = 0;
  for (const site of sites) {
    const d = (site.domain || '').toLowerCase().replace(/^www\./, '');
    try {
      const streams = (await gReq({ url: `https://analyticsadmin.googleapis.com/v1beta/properties/${site.ga4_property_id}/dataStreams`, method: 'GET' }, auth)).dataStreams || [];
      const web = streams.filter(s => s.type === 'WEB_DATA_STREAM' && s.webStreamData?.measurementId);
      if (!web.length) { console.log('[ga-mid]', d, 'property', site.ga4_property_id, 'has no web stream'); continue; }
      // Prefer the stream whose configured URL matches this domain.
      const best = web.find(s => (s.webStreamData.defaultUri || '').toLowerCase().includes(d)) || web[0];
      const real = best.webStreamData.measurementId;
      if (real && real !== site.ga4_measurement_id) {
        db.prepare('UPDATE sites SET ga4_measurement_id = ? WHERE id = ?').run(real, site.id);
        fixed++;
        console.log('[ga-mid]', d, `tag was ${site.ga4_measurement_id || '(none)'} but property ${site.ga4_property_id} uses ${real} — corrected; page will be re-tagged`);
      }
    } catch (e) { console.log('[ga-mid]', d, 'lookup failed:', String(e.message || e).slice(0, 80)); }
  }
  return { fixed };
}

// ── The tag is on the page, but the property reports nothing.
// That combination means the stored ga4_property_id does NOT own the
// measurement ID the site is actually sending to — data is pouring into a
// different property while reports read an empty one. (Live case: North
// Bear Media, tag verified on the page, property returning 0 visits.)
// Asks GA which property owns that measurement ID and repoints the site.
export async function healGa4Properties() {
  const subject = getGscReaderEmail() || 'norton@northbearmedia.co.uk';
  const auth = { scopes: ['https://www.googleapis.com/auth/analytics.readonly'], subject };
  const end = addDays(todayISO(), -1), start = addDays(end, -13);
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND ga4_measurement_id != '' AND ga4_property_id != ''").all()
    .filter(s => (s.domain || '') !== 'nbmdemosite2.co.uk');
  let fixed = 0, streamCache = null;
  for (const site of sites) {
    // Only investigate silent properties — a property with traffic is fine.
    let silent = false;
    try {
      const rep = await gReq({
        url: `https://analyticsdata.googleapis.com/v1beta/properties/${site.ga4_property_id}:runReport`,
        method: 'POST',
        data: { dateRanges: [{ startDate: start, endDate: end }], metrics: [{ name: 'sessions' }] },
      }, auth);
      silent = !Number(rep.rows?.[0]?.metricValues?.[0]?.value || 0);
    } catch { continue; }
    if (!silent) continue;
    // Which property actually owns this measurement ID?
    if (!streamCache) {
      streamCache = new Map();
      try {
        const summaries = (await gReq({ url: 'https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200', method: 'GET' },
          { scopes: ['https://www.googleapis.com/auth/analytics.readonly'], subject })).accountSummaries || [];
        for (const acc of summaries) {
          for (const p of (acc.propertySummaries || [])) {
            const streams = (await gReq({ url: `https://analyticsadmin.googleapis.com/v1beta/${p.property}/dataStreams`, method: 'GET' }, auth).catch(() => ({}))).dataStreams || [];
            for (const st of streams) {
              const mid = st.webStreamData?.measurementId;
              if (mid) streamCache.set(mid, p.property.replace('properties/', ''));
            }
          }
        }
      } catch (e) { console.log('[ga-heal] could not list properties:', String(e.message || e).slice(0, 70)); return { fixed }; }
    }
    const owner = streamCache.get(site.ga4_measurement_id);
    if (owner && owner !== String(site.ga4_property_id)) {
      db.prepare('UPDATE sites SET ga4_property_id = ? WHERE id = ?').run(owner, site.id);
      fixed++;
      console.log('[ga-heal]', site.domain, `property ${site.ga4_property_id} reports nothing but ${site.ga4_measurement_id} belongs to ${owner} — repointed`);
    }
  }
  return { fixed };
}

// ── Source integrity: prove, machine-side, that each connected source is
// really carrying THIS domain's traffic — the question a human would
// otherwise have to answer with view-source or a GA Realtime self-test.
// GA4 and Fathom both record the serving hostname with every hit, so ask
// them. Verdicts land in the Connections panel; a Fathom source feeding a
// DIFFERENT domain's data is disconnected on the spot (wrong numbers in a
// client report is the one unforgivable failure), falling back to GA.
const DEV_HOST = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1\]?)(:\d+)?$|\.(local|localhost|test)(:\d+)?$/;

export async function verifySourceIntegrity() {
  const subject = getGscReaderEmail() || 'norton@northbearmedia.co.uk';
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND domain != ''").all();
  let verdicts = {};
  try { verdicts = JSON.parse(getSetting('source_integrity') || '{}'); } catch { /* fresh */ }
  const end = addDays(todayISO(), -1), start = addDays(end, -13);
  for (const site of sites) {
    const d = (site.domain || '').toLowerCase().replace(/^www\./, '');
    if (!d || d === 'nbmdemosite2.co.uk') continue;
    const v = verdicts[d] = verdicts[d] || {};
    const own = rows => rows.filter(r => r.host === d || r.host.endsWith('.' + d)).reduce((a, r) => a + r.n, 0);
    if (site.ga4_property_id) {
      try {
        const rep = await gReq({
          url: `https://analyticsdata.googleapis.com/v1beta/properties/${site.ga4_property_id}:runReport`,
          method: 'POST',
          data: { dateRanges: [{ startDate: start, endDate: end }], dimensions: [{ name: 'hostName' }], metrics: [{ name: 'sessions' }], limit: 10 },
        }, { scopes: ['https://www.googleapis.com/auth/analytics.readonly'], subject });
        const all = (rep.rows || [])
          .map(r => ({ host: String(r.dimensionValues?.[0]?.value || '').toLowerCase().replace(/^www\./, ''), n: Number(r.metricValues?.[0]?.value || 0) }))
          .filter(r => r.host);
        // A developer previewing a copy of the site on their own machine
        // sends hits as "localhost". That is not another domain's traffic,
        // so it must neither count as the site nor read as a wrong property.
        const dev = all.filter(r => DEV_HOST.test(r.host));
        const rows = all.filter(r => !DEV_HOST.test(r.host));
        const total = rows.reduce((a, r) => a + r.n, 0);
        v.ga = !total ? (dev.length ? { status: 'dev-only', hosts: dev.slice(0, 3).map(r => r.host) } : { status: 'no-data' })
          : own(rows) / total >= 0.5 ? { status: 'verified' }
          : { status: 'mismatch', hosts: rows.slice(0, 3).map(r => r.host) };
        if (v.ga.status === 'mismatch') console.log('[integrity]', d, 'GA property carries traffic for', v.ga.hosts.join(','));
      } catch (e) { v.ga = { status: 'error', err: String(e.message || e).slice(0, 60) }; }
    } else v.ga = undefined;
    if (site.fathom_site_id && getFathomToken()) {
      try {
        const { fathomHostnames } = await import('../fathom.js');
        const rows = await fathomHostnames(site.fathom_site_id, start, end);
        const total = rows.reduce((a, r) => a + r.n, 0);
        const share = total ? own(rows) / total : 0;
        // NEVER delete the connection. An earlier version wiped
        // fathom_site_id on a single failed check — one unexpected API
        // response shape (or a site legitimately serving several
        // hostnames) would silently tear Fathom off a client, which is
        // both destructive and the opposite of "every site has Fathom".
        // Flag instead; report-data refuses to USE a mismatched source,
        // so wrong numbers still never reach a report, and the connection
        // repairs itself the moment the data looks right again.
        if (!total) v.fathom = { status: 'no-data' };
        else if (share >= 0.5) v.fathom = { status: 'verified' };
        else if (share > 0.02) v.fathom = { status: 'shared', hosts: rows.slice(0, 3).map(r => r.host) };
        else {
          // Essentially NONE of this Fathom site's traffic is this domain,
          // on meaningful volume — the ID really is pointing elsewhere.
          v.fathom = total >= 20
            ? { status: 'mismatch', hosts: rows.slice(0, 3).map(r => r.host) }
            : { status: 'unclear', hosts: rows.slice(0, 3).map(r => r.host) };
          if (v.fathom.status === 'mismatch') console.log('[integrity]', d, 'Fathom site carries', v.fathom.hosts.join(','), '— flagged; reports will use GA until corrected (connection kept)');
        }
      } catch (e) { v.fathom = { status: 'error', err: String(e.message || e).slice(0, 60) }; }
    } else if (!site.fathom_site_id) v.fathom = undefined;
  }
  setSetting('source_integrity', JSON.stringify(verdicts));
  return verdicts;
}

// ── Self-heal a wrong Search Console property. Google exposes a site as
// up to four separate "properties" — https / http × bare / www — plus a
// domain property (sc-domain:) that needs DNS verification. Only some are
// actually verified for us. finalizeSearchConsole could store the
// sc-domain form because Google's "add site" call SUCCEEDS even while the
// property stays unverified — so every read then fails "insufficient
// permission" (hit live on evccitysprint: its sc-domain never verified,
// but its https URL-prefix property is owned). This probes the stored
// property and, if reads are denied, switches gsc_site_url to whichever
// form actually reads. Generic, so it fixes any such mismatch, forever.
// "Can this Search Console property actually be READ?" — the only proof
// that matters. Injectable so the selection logic is directly testable
// (it has caused three separate live incidents, so it earns real tests).
// Three answers: true (reads), false (Google definitely denies this
// property: 400, 403, 404 or the "insufficient permission" text) and null
// (a passing failure such as a quota 429, a 5xx or a dropped socket, which
// says nothing about the property and must never be acted on).
export async function defaultGscReader() {
  const { fetchSummary } = await import('../gsc.js');
  const end = addDays(todayISO(), -3), start = addDays(end, -6);
  return async url => {
    try { await fetchSummary(url, start, end); return true; }
    catch (e) {
      const status = Number(e?.response?.status ?? e?.status ?? e?.code ?? 0);
      if (status === 400 || status === 403 || status === 404) return false;
      if (/sufficient permission|forbidden|not found/i.test(String(e?.message || ''))) return false;
      console.log('[gsc] read failed for a passing reason:', url, String(e?.message || e).slice(0, 80));
      return null;
    }
  };
}

// Store a Search Console property ONLY if it can actually be read.
// Google's "add site" PUT succeeds even when the property is UNVERIFIED,
// so trusting it wrote an unreadable sc-domain: value over a perfectly
// good URL-prefix one — every hour, undoing healGscProperties and leaving
// "User does not have sufficient permission" on the panel forever.
// Returns the stored value, or null when nothing readable exists yet
// (leaving the field empty so the verification path keeps trying).
export async function storeReadableGscProperty(siteId, domain, preferred, readsFn = null) {
  const reads = readsFn || await defaultGscReader();
  const candidates = [preferred, `https://${domain}/`, `https://www.${domain}/`, `sc-domain:${domain}`, `http://${domain}/`, `http://www.${domain}/`]
    .filter((c, i, a) => c && a.indexOf(c) === i);
  for (const c of candidates) {
    if (await reads(c)) {
      db.prepare('UPDATE sites SET gsc_site_url = ? WHERE id = ?').run(c, siteId);
      if (c !== preferred) console.log('[gsc]', domain, 'stored readable property', c, '(preferred', preferred, 'was not readable)');
      return c;
    }
  }
  console.log('[gsc]', domain, 'no readable property yet — leaving unset so verification keeps trying');
  return null;
}

export async function healGscProperties({ reads: readsFn = null } = {}) {
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND gsc_site_url != '' AND gsc_site_url IS NOT NULL").all();
  if (!sites.length) return { checked: 0 };
  const reads = readsFn || await defaultGscReader();
  // SAFETY: clearing a property is only valid when Google is definitely
  // reachable and our credentials work. Without this, one transient outage,
  // quota block or auth hiccup makes every read fail and the deadlock
  // breaker below wipes the Search Console link off the ENTIRE fleet.
  // A single successful read anywhere proves the pipe is healthy.
  let googleHealthy = false;
  for (const site of sites) {
    if (await reads(site.gsc_site_url)) { googleHealthy = true; break; }
  }
  if (!googleHealthy) {
    console.log('[gsc-heal] no property read successfully — treating as a Google/auth problem, changing nothing');
    return { checked: sites.length, fixed: 0, skipped: 'google unreachable' };
  }
  let fixed = 0;
  for (const site of sites) {
    const current = await reads(site.gsc_site_url);
    if (current) continue; // current property is fine
    const d = (site.domain || '').toLowerCase().replace(/^www\./, '');
    if (!d) continue;
    if (current === null) { console.log('[gsc-heal]', d, 'read failed for a passing reason, leaving the property alone this pass'); continue; }
    const candidates = [`https://${d}/`, `https://www.${d}/`, `sc-domain:${d}`, `http://${d}/`, `http://www.${d}/`]
      .filter(c => c !== site.gsc_site_url);
    let switched = false, unknown = false;
    for (const c of candidates) {
      const readable = await reads(c);
      if (readable === null) { unknown = true; continue; }
      if (readable) {
        db.prepare('UPDATE sites SET gsc_site_url = ? WHERE id = ?').run(c, site.id);
        setSetting('managed_gsc_last_' + d, '');
        console.log('[gsc-heal]', d, 'unreadable property', site.gsc_site_url, '→ switched to working', c);
        fixed++; switched = true;
        break;
      }
    }
    // DEADLOCK BREAKER: nothing readable. Leaving the dead value looks
    // harmless but strands the site forever — onboardNewSites only tries
    // to VERIFY sites whose property is empty, so a site holding a broken
    // property is skipped by the very job that could fix it (live: CN
    // Maintenance and Enso HR sat unreadable for a day). Clear it so the
    // verification path picks the site up on its next pass.
    if (!switched && unknown) {
      console.log('[gsc-heal]', d, 'some probes failed for a passing reason, not clearing this pass');
    } else if (!switched) {
      db.prepare("UPDATE sites SET gsc_site_url = '' WHERE id = ?").run(site.id);
      console.log('[gsc-heal]', d, 'no readable property — cleared', site.gsc_site_url, 'so verification retries');
    }
  }
  return { checked: sites.length, fixed };
}

// Search Console diagnosis for managed (no-DNS) sites, shown in the
// Connections panel while unlinked. Goes far beyond "here's the tag":
// fetches the LIVE page, reports which verification tag is actually being
// served and whether it's in <head> (Google requires that), spots
// bare-domain → www serving mismatches, compares served vs expected token,
// and includes the last verification error. Turns "still connecting?!"
// into a specific, one-line instruction.
async function metaTokenFor(client, identifier) {
  const cacheKey = `managed_meta_${identifier}`;
  let tag = getSetting(cacheKey);
  if (tag) return tag;
  try {
    const res = await client.request({
      url: 'https://www.googleapis.com/siteVerification/v1/token',
      method: 'POST',
      data: { verificationMethod: 'META', site: { type: 'SITE', identifier } },
    });
    tag = res?.data?.token || '';
    if (tag) setSetting(cacheKey, tag);
  } catch (e) { console.log('[gsc-managed] meta token fetch failed:', identifier, String(e.message || e).slice(0, 80)); }
  return tag;
}

export async function managedGscDiagnosis() {
  const out = {};
  let client = null;
  // Managed sites, plus any onboarded site that fell back to the tag route
  // (domain not on our DNS) — both verify through the served page.
  let onboardState = {};
  try { onboardState = JSON.parse(getSetting('onboard_state') || '{}'); } catch { /* none */ }
  const targets = [
    ...MANAGED_SITES,
    ...Object.entries(onboardState).filter(([, v]) => v.metaFallback).map(([domain]) => ({ domain })),
  ];
  for (const m of targets) {
    const row = db.prepare("SELECT gsc_site_url FROM sites WHERE lower(replace(domain,'www.','')) = ?").get(m.domain);
    if (!row || row.gsc_site_url) continue; // linked (or absent) — nothing to diagnose
    if (!client) {
      try {
        client = googleClient({ scopes: ['https://www.googleapis.com/auth/siteverification'], subject: getGscReaderEmail() || 'norton@northbearmedia.co.uk' });
      } catch { client = null; }
    }
    const d = { domain: m.domain, findings: [] };
    // 1 — what is the live page actually serving, and from which host?
    let html = null, finalHost = '';
    for (const url of [`https://${m.domain}/?nbmv=${Date.now()}`, `https://www.${m.domain}/?nbmv=${Date.now()}`]) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'NorthBearPulse/1.0', 'Cache-Control': 'no-cache' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
        if (res.ok) { html = await readBodyCapped(res, 2_000_000); finalHost = new URL(res.url).host; break; }
      } catch { /* try next */ }
    }
    const apexToken = client ? await metaTokenFor(client, `https://${m.domain}/`) : '';
    const wwwToken = client ? await metaTokenFor(client, `https://www.${m.domain}/`) : '';
    if (html == null) {
      d.findings.push('Could not fetch the live page just now — will keep retrying hourly.');
    } else {
      if (finalHost.replace(/^www\./, '') === m.domain && finalHost !== m.domain) {
        d.findings.push(`Site serves at ${finalHost} (redirect) — verification now tries both hosts automatically.`);
      }
      const metas = [...html.matchAll(/<meta[^>]*google-site-verification[^>]*content=["']([^"']+)["']/gi)].map(x => x[1]);
      const headEnd = html.indexOf('</head>');
      const firstIdx = html.search(/google-site-verification/i);
      if (!metas.length) {
        d.findings.push('NO verification tag found on the served page — the paste may not have published, or the builder stripped it. Re-paste the tag below into the builder’s HEAD custom-code section and publish.');
      } else {
        const inHead = firstIdx !== -1 && headEnd !== -1 && firstIdx < headEnd;
        if (!inHead) d.findings.push('A verification tag IS on the page but sits in the BODY, and Google only accepts it inside <head>. In the builder, move the custom code to the Head section and publish.');
        const expected = [apexToken, wwwToken].map(t => (t.match(/content=["']([^"']+)["']/) || [])[1]).filter(Boolean);
        const match = metas.some(mv => expected.includes(mv));
        if (inHead && !match && expected.length) {
          d.findings.push(`A tag is in <head> but its value doesn’t match what Google expects from your account (found "${metas[0].slice(0, 12)}…"). Replace it with the tag below and publish.`);
        }
        if (inHead && match) d.findings.push('Tag looks correct and in <head> — Google should verify on the next hourly pass. If this persists a day, tell North Bear.');
      }
    }
    const lastErr = getSetting('managed_gsc_last_' + m.domain) || '';
    if (lastErr) d.findings.push(`Last Google response: ${lastErr}`);
    // Offer the token for the host the site actually serves from — Google's
    // tokens are per-URL, so the www site needs the www token.
    d.tag = (finalHost.startsWith('www.') ? (wwwToken || apexToken) : (apexToken || wwwToken)) || '';
    out[m.domain] = d;
  }
  return out;
}

// One-shot probe: does Hostinger expose website traffic/visitor stats
// anywhere our API token can reach, and do raw access logs exist on the
// server? The hPanel Analytics data would give visitor HISTORY that
// pre-dates our GA tags. Emails whatever it finds.
export async function probeHostingerAnalytics() {
  if (getSetting('hostinger_analytics_probe_done') === 'true') return;
  const token = getHostingerToken();
  if (!token) return;
  const lines = [];
  const tryGet = async (label, path) => {
    try {
      const r = await fetch('https://developers.hostinger.com' + path, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
      const body = (await r.text()).slice(0, 300).replace(/\s+/g, ' ');
      lines.push(`${r.status}  ${label}  ${path}\n      ${body}`);
    } catch (e) { lines.push(`ERR  ${label}  ${path} — ${e.message.slice(0, 80)}`); }
  };
  const d = 'northbearmedia.co.uk';
  await tryGet('website detail (full fields)', `/api/hosting/v1/websites/${d}`);
  await tryGet('website analytics', `/api/hosting/v1/websites/${d}/analytics`);
  await tryGet('website statistics', `/api/hosting/v1/websites/${d}/statistics`);
  await tryGet('website traffic', `/api/hosting/v1/websites/${d}/traffic`);
  await tryGet('website visitors', `/api/hosting/v1/websites/${d}/visitors`);
  await tryGet('account statistics', `/api/hosting/v1/accounts/${HOSTINGER_USER}/statistics`);
  await tryGet('account analytics', `/api/hosting/v1/accounts/${HOSTINGER_USER}/analytics`);
  // Server-side: do access logs exist on the hosting account?
  try {
    await ensureCron(HOSTINGER_USER, `find /home/${HOSTINGER_USER} -maxdepth 4 -iname *access*log* -o -maxdepth 4 -iname *.log`);
    await sleep(8 * 60_000);
    const out = await cronOutputMatching(HOSTINGER_USER, '-iname');
    await deleteCronsMatching(HOSTINGER_USER, '-iname');
    lines.push('SERVER LOG FILES FOUND:\n' + (out ? out.slice(0, 1200) : '(none captured — cron may not have run yet; will not retry)'));
  } catch (e) { lines.push('log survey failed: ' + e.message.slice(0, 80)); }
  setSetting('hostinger_analytics_probe_done', 'true');
  try {
    await mailer().sendMail({
      from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
      subject: 'Pulse — Hostinger analytics probe results',
      text: `Probing whether Hostinger exposes historical visitor data to the API (and whether raw access logs exist on the server):\n\n${lines.join('\n\n')}\n\n— North Bear Pulse`,
    });
  } catch (e) { console.error('[probe] email failed:', e.message); }
}

// One-shot: verify Fathom is pulling for every site the owner has
// wired a fathom_site_id into — 30-day traffic + how far back the data
// reaches, straight from the Fathom API with the stored key.
export async function fathomCheck() {
  if (getSetting('fathom_check_v2_done') === 'true') return;
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND fathom_site_id != '' AND fathom_site_id IS NOT NULL").all();
  if (!sites.length) return;
  // No account API key yet? Stay quiet and retry next boot + hourly —
  // the check completes itself the moment the owner saves the key.
  const { getFathomToken } = await import('../runtime-config.js');
  if (!getFathomToken()) { console.log('[fathom-check] waiting for API key in Settings'); return; }
  setSetting('fathom_check_v2_done', 'true');
  const { gatherFathom } = await import('../fathom.js');
  const { addDays, todayISO } = await import('../dates.js');
  const end = addDays(todayISO(), -1);
  const lines = [];
  for (const site of sites) {
    try {
      const m = await gatherFathom(site.fathom_site_id, addDays(end, -29), end);
      const o = m?.overview;
      if (!o) { lines.push(`✗ ${site.domain} (${site.fathom_site_id}): connected but returned no data`); continue; }
      // how far back does history reach? probe a full year
      let since = '(unknown)';
      try {
        const y = await gatherFathom(site.fathom_site_id, addDays(end, -364), end);
        const first = y?.timeseries?.find(t => t.sessions > 0);
        if (first) since = first.date;
      } catch { /* year probe optional */ }
      lines.push(`✓ ${site.domain} (${site.fathom_site_id}): ${Math.round(o.sessions)} visits / ${Math.round(o.totalUsers)} visitors in the last 30 days · history reaches back to ${since}`);
    } catch (e) { lines.push(`✗ ${site.domain} (${site.fathom_site_id}): ${e.message.slice(0, 120)}`); }
  }
  try {
    await mailer().sendMail({
      from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
      subject: 'Pulse — Fathom connection check',
      text: `Sites with a Fathom site ID, checked live against the Fathom API:\n\n${lines.map(l => '  ' + l).join('\n')}\n\nWhere Fathom is connected it becomes the site's traffic source (bot-filtered, with history) and the dashboard/report will say "Source: Fathom Analytics".\n\n— North Bear Pulse`,
    });
  } catch (e) { console.error('[fathom-check] email failed:', e.message); }
}

// Search Console finalizer. Ownership of every client domain was DNS-
// verified on 3 Jul, but registering the sc-domain PROPERTY (what the
// report queries) needs the webmasters WRITE scope, which the Workspace
// delegation may not include yet. Retry on a timer: the moment the scope
// is granted in admin.google.com, every property registers itself, each
// site's gsc_site_url is pointed at it, and months of Google rankings
// data flow into the reports — with no further human step. Idempotent.
export async function finalizeSearchConsole() {
  if (getSetting('gsc_finalized') === 'true') return;
  const subject = getGscReaderEmail() || 'norton@northbearmedia.co.uk';
  let client;
  try {
    client = googleClient({ scopes: ['https://www.googleapis.com/auth/webmasters'], subject });
    await client.getAccessToken(); // throws unauthorized_client until the scope is granted
  } catch (e) { console.log('[gsc] webmasters scope not granted yet (' + e.message.slice(0, 60) + ')'); return; }
  const sites = db.prepare("SELECT * FROM sites WHERE active = 1 AND domain != ''").all();
  const added = [], failed = [];
  for (const site of sites) {
    const d = (site.domain || '').toLowerCase().replace(/^www\./, '');
    if (!d || d === 'nbmdemosite2.co.uk') continue;
    try {
      await client.request({ url: 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent('sc-domain:' + d), method: 'PUT' });
      // The PUT succeeding proves nothing — only a successful READ does.
      // Whichever property form actually reads is the one worth storing.
      const stored = await storeReadableGscProperty(site.id, d, 'sc-domain:' + d);
      if (stored) added.push(stored === 'sc-domain:' + d ? d : `${d} (${stored})`);
      else failed.push(`${d} (added but not verified yet)`);
    } catch (e) {
      const stored = await storeReadableGscProperty(site.id, d, null);
      if (stored) added.push(`${d} (${stored})`);
      else failed.push(`${d} (${e.message.slice(0, 50)})`);
    }
  }
  if (added.length) {
    setSetting('gsc_finalized', 'true');
    try {
      await mailer().sendMail({
        from: getEmailFrom(), to: 'norton@northbearmedia.co.uk', bcc: getEmailBcc() || undefined,
        subject: 'Pulse — Google Search Console connected for all sites',
        text: `The webmasters scope is live, so Pulse just registered Search Console for your sites — Google rankings data (including months of history) now flows into every report and dashboard.\n\n`
          + `Connected (${added.length}):\n${added.map(x => '  ✅ ' + x).join('\n')}\n`
          + (failed.length ? `\nNot connected (${failed.length}):\n${failed.map(x => '  ⚠️ ' + x).join('\n')}\n` : '')
          + `\n— North Bear Pulse`,
      });
    } catch (e) { console.error('[gsc] finalize email failed:', e.message); }
  }
}

// Search Console for managed sites without DNS control: once their GA
// tag is live, Google can verify ownership THROUGH the tag (ANALYTICS
// method) for a URL-prefix property — no DNS records needed. Retries
// hourly until each verifies, then registers the property and points
// gsc_site_url at it. Silent; state visible in the Connections panel.
export async function verifyManagedSitesGsc() {
  const pending = MANAGED_SITES.filter(m => {
    const row = db.prepare("SELECT gsc_site_url FROM sites WHERE lower(replace(domain,'www.','')) = ?").get(m.domain);
    return row && !row.gsc_site_url;
  });
  if (!pending.length) return;
  let client;
  try {
    client = googleClient({ scopes: ['https://www.googleapis.com/auth/siteverification', 'https://www.googleapis.com/auth/webmasters'], subject: getGscReaderEmail() || 'norton@northbearmedia.co.uk' });
    await client.getAccessToken();
  } catch (e) { console.log('[gsc-managed] scopes unavailable:', e.message.slice(0, 60)); return; }
  for (const m of pending) {
    // Google's checks are exact-URL: a site that SERVES at www while we
    // verify the bare domain (or vice versa) fails forever even with a
    // perfect tag. Try both hosts × both methods (META first — the
    // ANALYTICS method doesn't work with Hostinger-builder GA4 tags).
    let verifiedUrl = null, lastErr = '';
    for (const host of [m.domain, 'www.' + m.domain]) {
      const siteUrl = 'https://' + host + '/';
      for (const method of ['META', 'ANALYTICS']) {
        try {
          await client.request({
            url: 'https://www.googleapis.com/siteVerification/v1/webResource?verificationMethod=' + method,
            method: 'POST',
            data: { site: { type: 'SITE', identifier: siteUrl } },
          });
          verifiedUrl = siteUrl; break;
        } catch (e) { lastErr = `${host}/${method}: ${String(e.message || e).slice(0, 70)}`; }
      }
      if (verifiedUrl) break;
    }
    if (!verifiedUrl) {
      setSetting('managed_gsc_last_' + m.domain, lastErr);
      console.log('[gsc-managed]', m.domain, 'not verifiable yet —', lastErr);
      continue;
    }
    try {
      await client.request({ url: 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(verifiedUrl), method: 'PUT' });
      // Verified at last: link the property AND release the delivery hold so
      // this site now behaves exactly like the rest of the fleet.
      db.prepare("UPDATE sites SET gsc_site_url = ?, delivery_hold = 0 WHERE lower(replace(domain,'www.','')) = ?").run(verifiedUrl, m.domain);
      setSetting('managed_gsc_last_' + m.domain, '');
      console.log('[gsc-managed] verified + registered + delivery released:', verifiedUrl);
    } catch (e) {
      setSetting('managed_gsc_last_' + m.domain, 'verified but register failed: ' + String(e.message || e).slice(0, 70));
      console.log('[gsc-managed]', m.domain, 'register failed:', String(e.message || e).slice(0, 90));
    }
  }
}
