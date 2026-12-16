import express from 'express';
import cookieParser from 'cookie-parser';
import { createHmac, createHash, timingSafeEqual, randomBytes } from 'crypto';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { existsSync } from 'fs';

import { config } from './config.js';
import db, { newDashboardToken, setSetting, getSetting, freshDatabase, sealSecret, openSecret, secretsState } from './database.js';
import { setupStatus, saveSettings, saveGoogleServiceAccount, getAppUrl, getEmailBcc, getSmtp, getEmailFrom, getOwnerEmail, getRankKey, removeRankKey } from './lib/runtime-config.js';
import { startScheduler, syncAllClarity } from './lib/scheduler.js';
import { runReport, previewReportPdf, reportForSendLink, releaseBySendLink } from './lib/reporter.js';
import { gatherReportData } from './lib/report-data.js';
import { nextRunAt, addDays, todayISO } from './lib/dates.js';
import * as ga4 from './lib/ga4.js';
import * as gsc from './lib/gsc.js';
import * as clarity from './lib/clarity.js';
import { testSmtp, sendTestEmail, mailer } from './lib/email.js';
import { discoverAll, clearDiscoveryCache, normalizeHost } from './lib/discovery.js';
import { autoConnectSite } from './lib/autoconnect.js';
import { seedFirstCustomer } from './lib/seed.js';
import * as hostinger from './lib/hostinger.js';
import * as fathom from './lib/fathom.js';
import { scheduleOpsSweep, runOpsSweep, runInjectionTest, runInjectionRollout, managedGscDiagnosis, rotateInjectToken } from './lib/ops.js';
import { buildInjectorScript, buildSnippet, rootDirFor, ID_RULES, ID_HINTS, injectorEnabled } from './lib/inject.js';
import { uptimeOverview, statusFeed, feedTokenMatches, setMonitorFlags, sendAlert, rotateFeedToken } from './lib/monitor.js';
import { gatherGoogleWatch } from './lib/google-watch.js';
import { runRankChecks, creditsLeft } from './lib/rank-check.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// The production app has been dying minutes after boot with nothing in
// our own telemetry (only 1-2 verifier ticks ever ran per hour). Survive
// fatal errors instead of crash-looping, and stash the stack in settings
// so the next boot status email shows exactly what fired.
for (const kind of ['uncaughtException', 'unhandledRejection']) {
  process.on(kind, err => {
    console.error(`[fatal] ${kind}:`, err);
    try { setSetting('last_crash', `${new Date().toISOString()} ${kind}: ${(err && (err.stack || err.message)) || String(err)}`.slice(0, 1500)); }
    catch { /* db unavailable — nothing more we can do */ }
  });
}

const app = express();
app.set('trust proxy', 1); // Railway terminates TLS in front of us
app.use(express.json());
app.use(cookieParser());

// Security headers on every response. Clickjacking (dashboards must not be
// framed by third parties), MIME sniffing, HSTS on HTTPS, tight referrer.
app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Scripts only from this origin (no inline handlers anywhere in the
  // pages), so a missed escape in a template can never run code.
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Nothing under /api, /r or /u may be cached: admin JSON carries dashboard
// tokens and contact emails, /u is a secret feed, /api/client is client
// data. no-store keeps it out of the browser's disk cache after logout.
app.use(['/api', '/r', '/u'], (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// ─── Admin auth (single password, stateless HMAC-signed cookie) ──
// The signing key mixes a random per-install seed (kept in settings on the
// volume, or SESSION_SECRET in the environment) with the admin password.
// The seed never leaves the server, so a captured cookie cannot be used to
// brute-force the password offline (the old fixed salt was public in this
// repo); the password is still mixed in so changing it logs everyone out.
let sessionSeed = process.env.SESSION_SECRET || getSetting('session_secret');
if (!sessionSeed) {
  sessionSeed = randomBytes(32).toString('hex');
  setSetting('session_secret', sessionSeed);
}
const SECRET = createHmac('sha256', sessionSeed).update(config.adminPassword || 'unset').digest();
if (config.adminPassword && config.adminPassword.length < 12) {
  console.error('[auth] ADMIN_PASSWORD is shorter than 12 characters. Set a long random value in the Railway variables.');
}

// Small per-key counters for the public routes, same shape as loginFails:
// true when `key` has gone over `limit` hits inside the rolling window.
function overLimit(map, key, limit, windowMs) {
  const now = Date.now();
  if (map.size > 2000) for (const [k, r] of map) if (now - r.first > windowMs) map.delete(k);
  const rec = map.get(key);
  if (!rec || now - rec.first > windowMs) { map.set(key, { count: 1, first: now }); return false; }
  rec.count++;
  return rec.count > limit;
}

// Brute-force guard for the single admin password: an address is locked
// for 15 minutes after 8 wrong guesses. Wrong guesses cost 750 ms each,
// and once 60 arrive from anywhere inside 15 minutes they slow to 3 s and
// the owner is emailed once. The global count never blocks anyone: a
// flood from many addresses must not be able to lock the owner out.
const LOGIN_WINDOW_MS = 15 * 60_000;
const loginFails = new Map();
let globalFails = { count: 0, first: 0 };
function loginBlocked(ip) {
  const now = Date.now();
  const rec = loginFails.get(ip);
  if (!rec) return false;
  if (now - rec.first > LOGIN_WINDOW_MS) { loginFails.delete(ip); return false; }
  return rec.count >= 8;
}
// Returns true while the fleet-wide flood level is reached.
function noteLoginFail(ip) {
  const now = Date.now();
  // Bound the table under a flood from many addresses.
  if (loginFails.size > 5000) for (const [k, r] of loginFails) if (now - r.first > LOGIN_WINDOW_MS) loginFails.delete(k);
  const rec = loginFails.get(ip) || { count: 0, first: now };
  rec.count++; loginFails.set(ip, rec);
  if (now - globalFails.first > LOGIN_WINDOW_MS) globalFails = { count: 0, first: now };
  globalFails.count++;
  if (globalFails.count === 60) {
    sendAlert('login-bruteforce', 'PULSE: 60 wrong admin passwords in 15 minutes',
      `60 wrong admin passwords in 15 minutes from ${loginFails.size} address(es). Each address is locked after 8 guesses and wrong guesses now answer slowly. If this was not you, change ADMIN_PASSWORD in the Railway variables.`)
      .catch(e => console.error('[auth] alert failed:', e.message));
  }
  return globalFails.count >= 60;
}

// Sessions are signed over their expiry and a per-install epoch kept in
// settings. Logging out rotates the epoch, which is the only way a
// stateless cookie can be revoked before it expires.
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
function sessionEpoch() {
  let e = getSetting('session_epoch');
  if (!e) { e = randomBytes(16).toString('hex'); setSetting('session_epoch', e); }
  return e;
}

function signSession(expiresMs) {
  const sig = createHmac('sha256', SECRET).update(`${expiresMs}.${sessionEpoch()}`).digest('hex');
  return `${expiresMs}.${sig}`;
}

function isValidSession(token) {
  if (!token || !config.adminPassword) return false;
  const [expires, sig] = String(token).split('.');
  if (!expires || !sig) return false;
  const exp = Number(expires);
  if (!Number.isFinite(exp) || exp < Date.now() || exp > Date.now() + SESSION_TTL_MS) return false;
  const expected = createHmac('sha256', SECRET).update(`${expires}.${sessionEpoch()}`).digest('hex');
  try { return timingSafeEqual(Buffer.from(sig), Buffer.from(expected)); } catch { return false; }
}

function requireAdmin(req, res, next) {
  // Refuse requests a browser marks as coming from another site: typed
  // URLs and bookmarks arrive as 'none', our own pages as 'same-origin'.
  // Old browsers and curl send nothing and fall through to the cookie.
  // A plain GET navigation is allowed through (a PDF link the owner
  // pasted into web mail or chat): admin GETs are read-only, and the Lax
  // cookie, CORS and frame-ancestors already stop cross-site reads.
  const fetchSite = req.get('sec-fetch-site');
  const readNav = (req.method === 'GET' || req.method === 'HEAD') && req.get('sec-fetch-mode') === 'navigate';
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none' && !readNav) {
    return res.status(403).json({ error: 'Cross-site request refused' });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.get('origin');
    if (origin) {
      let originHost = null;
      try { originHost = new URL(origin).host; } catch { originHost = null; }
      if (originHost !== req.get('host')) return res.status(403).json({ error: 'Cross-site request refused' });
    }
  }
  if (!isValidSession(req.cookies?.pulse_session)) return res.status(401).json({ error: 'Not authenticated' });
  // Admin responses carry client tokens and report PDFs: never leave them
  // in a browser cache after logout.
  res.setHeader('Cache-Control', 'no-store');
  next();
}

app.post('/api/login', async (req, res) => {
  if (!config.adminPassword) return res.status(500).json({ error: 'ADMIN_PASSWORD is not set on the server' });
  const ip = req.ip || 'unknown';
  if (loginBlocked(ip)) return res.status(429).json({ error: 'Too many attempts — try again in 15 minutes.' });
  // Timing-safe comparison so response time can't reveal the password.
  const given = Buffer.from(String(req.body?.password || ''));
  const real = Buffer.from(String(config.adminPassword));
  const okPw = given.length === real.length && timingSafeEqual(given, real);
  if (!okPw) {
    const flood = noteLoginFail(ip);
    await new Promise(r => setTimeout(r, flood ? 3000 : 750));
    return res.status(401).json({ error: 'Wrong password' });
  }
  loginFails.delete(ip);
  const expires = Date.now() + SESSION_TTL_MS;
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie('pulse_session', signSession(expires), { httpOnly: true, maxAge: expires - Date.now(), sameSite: 'lax', secure });
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  // Only a valid session may rotate the epoch, so a stranger cannot log
  // the owner out; the rotation signs out every browser at once.
  // The same rotation ends an assistant's hour, and any one-time code
  // still waiting to be used is cancelled with it.
  if (isValidSession(req.cookies?.pulse_session)) { setSetting('session_epoch', randomBytes(16).toString('hex')); assistantCodes.clear(); }
  res.clearCookie('pulse_session');
  res.json({ ok: true });
});

// ─── Admin: setup wizard + settings ───────────────────────────────
app.get('/api/setup-status', requireAdmin, (req, res) => {
  const sites = db.prepare('SELECT id, client_name, domain, ga4_property_id, gsc_site_url, clarity_api_token, contact_emails FROM sites WHERE active = 1').all();
  const failed = db.prepare(`SELECT s.client_name, r.error, r.created_at FROM reports r JOIN sites s ON s.id = r.site_id
    WHERE r.status = 'failed' AND r.created_at > datetime('now', '-7 day') ORDER BY r.id DESC LIMIT 20`).all();
  res.json({
    ...setupStatus(),
    sitesTotal: sites.length,
    sitesGoogleConnected: sites.filter(s => s.ga4_property_id && s.gsc_site_url).length,
    sitesFullyConnected: sites.filter(s => s.ga4_property_id && s.gsc_site_url && s.clarity_api_token).length,
    sitesMissingEmail: sites.filter(s => !s.contact_emails).length,
    // Silent failure is the enemy: recent report failures + a fresh-database
    // warning (a detached Railway volume looks exactly like a new install).
    failedReports7d: failed,
    freshDatabase,
    // 'off' | 'on' | 'locked': whether saved keys and passwords are
    // stored encrypted (database.js).
    secrets: secretsState(),
  });
});

app.put('/api/settings', requireAdmin, (req, res) => {
  try {
    const body = req.body || {};
    saveSettings(body);
    // Changed mail details need re-verifying.
    if (Object.keys(body).some(k => k.startsWith('smtp_') || k === 'email_from')) {
      setSetting('smtp_verified', 'false');
    }
    // A Bright Data key just saved: look up today's ranks now, not
    // tomorrow morning. The first results are emailed to the owner.
    if (String(body.brightdata_api_key || '').trim()) startRankChecks();
    res.json({ ok: true, ...setupStatus() });
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// The daily rank check, started by hand. It runs in the background (a
// lookup can take minutes) and its results appear on each site's Google
// watch page as they land.
function startRankChecks() {
  runRankChecks().catch(err => console.error('[rank-check]', String(err?.message || err).slice(0, 200)));
}
app.post('/api/rank-check/run', requireAdmin, (req, res) => {
  if (!setupStatus().settings.rank_key_set) return res.status(409).json({ error: 'Save a Bright Data API key in Settings first.' });
  if (creditsLeft() <= 0) return res.status(429).json({ error: 'Pulse\'s own limit on lookups has been reached. It checks again tomorrow morning.' });
  startRankChecks();
  res.json({ ok: true, started: true });
});
// The one way to switch the rank check off from inside Pulse: forget the
// key. A blank box in Settings means "keep the saved key", as it does for
// every other key, so this has its own button.
app.delete('/api/rank-check/key', requireAdmin, (req, res) => {
  removeRankKey();
  res.json({ ok: true, ...setupStatus() });
});

app.post('/api/test-smtp', requireAdmin, async (req, res) => {
  try {
    const to = String(req.body?.to || '').trim() || getEmailBcc() || getSmtp().user;
    if (to) await sendTestEmail(to);
    else await testSmtp();
    setSetting('smtp_verified', 'true');
    res.json({ ok: true, sentTo: to || null });
  } catch (err) {
    setSetting('smtp_verified', 'false');
    res.json({ ok: false, error: err.message });
  }
});

// Paste-the-key-file step: saves the service account and immediately tries
// a real scan so the wizard can show green ticks (or the exact problem).
app.post('/api/google/credentials', requireAdmin, async (req, res) => {
  let sa;
  try { sa = saveGoogleServiceAccount(req.body?.json ?? req.body); }
  catch (err) { return res.status(400).json({ error: err.message }); }
  clearDiscoveryCache();
  let apiOk = false, scan = null, apiError = null;
  try {
    scan = await discoverAll({ refresh: true });
    apiOk = !scan.errors.ga4 || !scan.errors.gsc;
    apiError = scan.errors.ga4 || scan.errors.gsc || null;
  } catch (err) { apiError = err.message; }
  setSetting('google_api_ok', String(apiOk));
  res.json({
    ok: true,
    clientEmail: sa.client_email,
    apiOk,
    apiError,
    propertiesFound: scan?.properties.length ?? 0,
    gscSitesFound: scan?.gscSites.length ?? 0,
  });
});

app.get('/api/google/discover', requireAdmin, async (req, res) => {
  try {
    const scan = await discoverAll({ refresh: req.query.refresh === '1' });
    setSetting('google_api_ok', String(!scan.errors.ga4 || !scan.errors.gsc));
    const sites = db.prepare('SELECT id, client_name, domain, ga4_property_id, gsc_site_url FROM sites').all();
    const linkedProps = new Set(sites.map(s => s.ga4_property_id).filter(Boolean));
    const linkedHosts = new Set(sites.map(s => normalizeHost(s.domain)).filter(Boolean));
    res.json({
      ...scan,
      properties: scan.properties.map(p => ({
        ...p,
        linked: linkedProps.has(p.propertyId) ||
          p.streams.some(s => linkedHosts.has(normalizeHost(s.defaultUri))),
      })),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Bulk import: turn discovered GA4 properties into ready-made site records
// (no email/schedule yet — those get added per client when ready).
app.post('/api/google/import-sites', requireAdmin, async (req, res) => {
  const wanted = new Set((req.body?.propertyIds || []).map(String));
  if (!wanted.size) return res.status(400).json({ error: 'No properties selected' });
  let scan;
  try { scan = await discoverAll(); }
  catch (err) { return res.status(500).json({ error: err.message }); }
  const existingProps = new Set(db.prepare('SELECT ga4_property_id FROM sites').all().map(r => r.ga4_property_id).filter(Boolean));
  const created = [];
  for (const p of scan.properties) {
    if (!wanted.has(p.propertyId) || existingProps.has(p.propertyId)) continue;
    const stream = p.streams.find(s => s.defaultUri) || p.streams[0] || {};
    const domain = normalizeHost(stream.defaultUri || '');
    const gscMatch = domain
      ? (scan.gscSites.find(s => s.siteUrl === `sc-domain:${domain}`)?.siteUrl ||
         scan.gscSites.find(s => !s.siteUrl.startsWith('sc-domain:') && normalizeHost(s.siteUrl) === domain)?.siteUrl || '')
      : '';
    db.prepare(`INSERT INTO sites (client_name, domain, ga4_property_id, ga4_measurement_id, gsc_site_url, report_frequency, notes, dashboard_token, next_report_at)
                VALUES (?, ?, ?, ?, ?, 'none', ?, ?, NULL)`)
      .run(p.displayName, domain, p.propertyId, stream.measurementId || '', gscMatch,
        'Imported from Google Analytics — add the client\'s email and pick a report frequency to go live.',
        newDashboardToken());
    created.push(p.displayName);
  }
  res.json({ ok: true, created });
});

function siteSummary(site) {
  const lastReport = db.prepare('SELECT created_at, status, period_label, trigger_type, sent_to FROM reports WHERE site_id = ? ORDER BY id DESC LIMIT 1').get(site.id);
  if (lastReport) { lastReport.held = String(lastReport.sent_to || '').startsWith('HELD→'); delete lastReport.sent_to; }
  const claritySnapshots = db.prepare('SELECT COUNT(*) AS n FROM clarity_snapshots WHERE site_id = ?').get(site.id).n;
  const { clarity_api_token, ...safe } = site;
  return {
    ...safe,
    has_clarity_token: Boolean(clarity_api_token),
    lastReport: lastReport || null,
    claritySnapshots,
    dashboardUrl: `${getAppUrl()}/r/${site.dashboard_token}`,
  };
}

app.get('/api/sites', requireAdmin, (req, res) => {
  const sites = db.prepare('SELECT * FROM sites ORDER BY client_name COLLATE NOCASE').all();
  res.json(sites.map(siteSummary));
});

const SITE_FIELDS = ['client_name', 'contact_name', 'contact_emails', 'domain', 'ga4_property_id', 'ga4_measurement_id', 'gsc_site_url', 'clarity_project_id', 'clarity_api_token', 'fathom_site_id', 'report_frequency', 'notes', 'target_keywords', 'weekly_notes', 'enquiry_since'];

function cleanSiteBody(body) {
  const out = {};
  for (const f of SITE_FIELDS) {
    if (body[f] !== undefined) out[f] = String(body[f] ?? '').trim();
  }
  // Stored encrypted, like the keys in Settings (database.js).
  // With the secret key missing or wrong a new token could only be stored
  // as plain text, so it is refused until the key is put right. The rest
  // of the form is not saved either: the owner is told and tries again.
  if (out.clarity_api_token && secretsState() === 'locked') {
    throw Object.assign(new Error('The Clarity token was not saved, and nor was anything else on this form: PULSE_SECRET_KEY in Railway is missing or is not the key this database was encrypted with. Put the right key back and redeploy, or clear the token box to save the rest.'), { status: 400 });
  }
  if (out.clarity_api_token) out.clarity_api_token = sealSecret(out.clarity_api_token);
  if (out.report_frequency && !['weekly', 'monthly', 'quarterly', 'none'].includes(out.report_frequency)) {
    out.report_frequency = 'monthly';
  }
  if (out.enquiry_since && !(/^\d{4}-\d{2}-\d{2}$/.test(out.enquiry_since) && !isNaN(Date.parse(out.enquiry_since)))) {
    throw Object.assign(new Error('"Enquiry counting began" needs a date, for example 2026-12-01, or leave it blank.'), { status: 400 });
  }
  // Validate contact emails at save time — a typo'd address otherwise only
  // surfaces months later as a silently failing scheduled report. Accepts
  // comma/semicolon separators and pasted "Name <a@b.com>" formats.
  if (out.contact_emails) {
    const emails = out.contact_emails.split(/[,;]/).map(e => {
      const m = e.match(/<([^>]+)>/);
      return (m ? m[1] : e).trim();
    }).filter(Boolean);
    const bad = emails.filter(e => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (bad.length) throw Object.assign(new Error(`These don't look like valid email addresses: ${bad.join(', ')}`), { status: 400 });
    out.contact_emails = emails.join(', ');
  }
  // Tracking IDs end up inside the tag block written into client pages,
  // so only well-formed ones may be saved (a pasted script tag or a stray
  // quote would otherwise break every page the injector touches).
  if (out.ga4_measurement_id) out.ga4_measurement_id = out.ga4_measurement_id.toUpperCase();
  for (const [field, rule] of Object.entries(ID_RULES)) {
    if (out[field] && !rule.test(out[field])) throw Object.assign(new Error(ID_HINTS[field]), { status: 400 });
  }
  return out;
}

app.post('/api/sites', requireAdmin, (req, res) => {
  let data;
  try { data = cleanSiteBody(req.body || {}); }
  catch (err) { return res.status(err.status || 400).json({ error: err.message }); }
  if (!data.client_name) return res.status(400).json({ error: 'Client name is required' });
  const freq = data.report_frequency || 'monthly';
  // Key searches and the weekly notes are saved with a new site too: the
  // form offers both, and a weekly site depends on them from its first run.
  const info = db.prepare(`INSERT INTO sites (client_name, contact_name, contact_emails, domain, ga4_property_id, ga4_measurement_id, gsc_site_url, clarity_project_id, clarity_api_token, fathom_site_id, report_frequency, notes, target_keywords, weekly_notes, enquiry_since, dashboard_token, next_report_at)
    VALUES (@client_name, @contact_name, @contact_emails, @domain, @ga4_property_id, @ga4_measurement_id, @gsc_site_url, @clarity_project_id, @clarity_api_token, @fathom_site_id, @report_frequency, @notes, @target_keywords, @weekly_notes, @enquiry_since, @token, @next)`)
    .run({
      client_name: '', contact_name: '', contact_emails: '', domain: '', ga4_property_id: '', ga4_measurement_id: '',
      gsc_site_url: '', clarity_project_id: '', clarity_api_token: '', fathom_site_id: '', notes: '', target_keywords: '', weekly_notes: '', enquiry_since: '',
      ...data, report_frequency: freq,
      token: newDashboardToken(), next: nextRunAt(freq),
    });
  res.json(siteSummary(db.prepare('SELECT * FROM sites WHERE id = ?').get(info.lastInsertRowid)));
});

app.put('/api/sites/:id', requireAdmin, (req, res) => {
  const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  let data;
  try { data = cleanSiteBody(req.body || {}); }
  catch (err) { return res.status(err.status || 400).json({ error: err.message }); }
  // Blank clarity token in the form means "keep the existing one".
  if (data.clarity_api_token === '') delete data.clarity_api_token;
  if (req.body?.clear_clarity_token) data.clarity_api_token = '';
  if (req.body?.active !== undefined) data.active = req.body.active ? 1 : 0;
  if (req.body?.delivery_hold !== undefined) data.delivery_hold = req.body.delivery_hold ? 1 : 0;
  if (req.body?.delivery_live !== undefined) {
    if (req.body.delivery_live && !(data.contact_emails ?? site.contact_emails)) {
      return res.status(400).json({ error: 'Add a client report email before setting this site Live — otherwise there is nowhere to send.' });
    }
    data.delivery_live = req.body.delivery_live ? 1 : 0;
  }
  if (data.report_frequency && data.report_frequency !== site.report_frequency) {
    data.next_report_at = nextRunAt(data.report_frequency);
  }
  const keys = Object.keys(data);
  if (keys.length) {
    db.prepare(`UPDATE sites SET ${keys.map(k => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...data, id: site.id });
  }
  res.json(siteSummary(db.prepare('SELECT * FROM sites WHERE id = ?').get(site.id)));
});

app.delete('/api/sites/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM sites WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ─── A narrow way in for the owner's AI assistant ─────────────────
// The assistant has no console password and should not have one. When it
// has a change to make on the owner's instruction (who gets a site's
// report, its key searches, this week's notes) it asks Pulse for a
// one-time code. The code is emailed to the owner, so holding the owner's
// mailbox is the authority, exactly as it is for the Send button in a
// report email. A code buys one hour in which those three settings of a
// site can be read and changed and nothing else can: no report can be
// sent through it, no site switched to Live, and no console page, key or
// dashboard link read.
//
// The owner is told of every change BEFORE it is made. The email goes
// first, and the setting is written only once that email has been
// accepted, so a change can never sit in place unannounced. Changes are
// taken one at a time for the same reason.
const ASSISTANT_FIELDS = ['contact_emails', 'target_keywords', 'weekly_notes'];
const ASSISTANT_LABEL = { contact_emails: 'Report emails', target_keywords: 'Key searches', weekly_notes: '"What we did this week" notes' };
const ASSISTANT_CODE_MS = 15 * 60_000, ASSISTANT_HOUR_MS = 60 * 60_000;
const assistantCodes = new Map();     // sha256 of a code that is waiting, and when it runs out
const assistantAsks = new Map();      // how often a code has been asked for
const assistantTries = new Map();     // how often an address has offered a code
const assistantChanges = new Map();   // how many changes have been made
const sha256 = v => createHash('sha256').update(v).digest('hex');
// Anything that is not plain text counts as nothing. A request body can
// carry objects built to break String().
const plain = v => (typeof v === 'string' ? v : '');
// These go to the owner only, like an alert, but each one must arrive, so
// they do not pass through the once-a-day alert log.
const tellOwner = (subject, text) => mailer().sendMail({ from: getEmailFrom(), to: getOwnerEmail(), subject, text });

// Signed like the console session, but over a different text, so neither
// can stand in for the other. Logging out of the console rotates the
// epoch, which ends an assistant's hour as well.
function assistantSignature(expiresMs) {
  return createHmac('sha256', SECRET).update(`assistant.${expiresMs}.${sessionEpoch()}`).digest('hex');
}
function requireAssistant(req, res, next) {
  const [kind, expires, sig] = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '').split('.');
  const exp = Number(expires);
  let good = Boolean(config.adminPassword) && kind === 'a' && Boolean(sig) && Number.isFinite(exp) && exp > Date.now() && exp <= Date.now() + ASSISTANT_HOUR_MS;
  if (good) {
    try { good = timingSafeEqual(Buffer.from(sig), Buffer.from(assistantSignature(expires))); } catch { good = false; }
  }
  if (!good) return res.status(401).json({ error: 'A one-time code is needed first. Ask for one with POST /api/assistant/code.' });
  next();
}

// Ask for a code. Anyone can reach this, so it is slow to abuse: four an
// hour and ten a day at most, whoever asks, and each one is only an email
// to the owner that says what it is and that it can be ignored. Room is
// kept for more waiting codes than an hour can ask for, so a stranger's
// asks cannot push the assistant's own code out before it is used.
app.post('/api/assistant/code', async (req, res) => {
  if (!config.adminPassword) return res.status(500).json({ error: 'ADMIN_PASSWORD is not set on the server' });
  if (overLimit(assistantAsks, 'hour', 4, 3600_000) || overLimit(assistantAsks, 'day', 10, 24 * 3600_000)) {
    return res.status(429).json({ error: 'Too many codes have been asked for. Try again later.' });
  }
  const now = Date.now();
  for (const [hash, until] of assistantCodes) if (until < now) assistantCodes.delete(hash);
  while (assistantCodes.size >= 8) assistantCodes.delete(assistantCodes.keys().next().value);
  const code = randomBytes(24).toString('base64url');
  try {
    await tellOwner('PULSE: a one-time code for your assistant', [
      'Something asked Pulse for a one-time code. If that was your AI assistant, working on something you asked for, it picks this up from your inbox by itself. There is nothing for you to do.', '',
      `Code: ${code}`, '',
      'What the code allows, for one hour: reading and changing a site\'s report emails, its key searches and its weekly notes. Nothing else. It cannot send a report, switch a site to Live or open the console. You are emailed about every change before it is made.', '',
      'The code works once and runs out in 15 minutes. If you were not expecting this, ignore it: nothing has changed. Logging out of the Pulse console cancels any code that is waiting and ends any hour already bought.',
    ].join('\n'));
  } catch (err) {
    console.error('[assistant] could not email a code:', err.message);
    return res.status(503).json({ error: 'Pulse could not email the code, so none was made.' });
  }
  assistantCodes.set(sha256(code), now + ASSISTANT_CODE_MS);
  res.json({ ok: true, sent: 'to the owner by email', minutes: ASSISTANT_CODE_MS / 60_000 });
});

// Swap a code for an hour. A code works once, right or wrong after that.
app.post('/api/assistant/session', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (overLimit(assistantTries, ip, 10, LOGIN_WINDOW_MS)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const hash = sha256(plain(req.body?.code));
  const until = assistantCodes.get(hash);
  assistantCodes.delete(hash);
  if (!config.adminPassword || !until || until < Date.now()) {
    await new Promise(r => setTimeout(r, 750));
    return res.status(401).json({ error: 'That code is not valid, or it has run out or been used.' });
  }
  const expires = Date.now() + ASSISTANT_HOUR_MS;
  res.json({ token: `a.${expires}.${assistantSignature(expires)}`, expires: new Date(expires).toISOString(), may_change: ASSISTANT_FIELDS });
});

function assistantSite(domain) {
  const d = plain(domain).toLowerCase().trim().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  return d ? db.prepare("SELECT * FROM sites WHERE lower(replace(domain,'www.','')) = ? ORDER BY active DESC, id LIMIT 1").get(d) : null;
}
// What the assistant is shown of a site: the three settings it may change
// and enough beside them to see where the site stands. No tokens, no ids.
const assistantView = s => ({
  client_name: s.client_name, domain: s.domain, report_frequency: s.report_frequency, next_report_at: s.next_report_at,
  delivery: s.delivery_live === 1 ? 'live' : 'preview',
  contact_emails: s.contact_emails || '', target_keywords: s.target_keywords || '', weekly_notes: s.weekly_notes || '',
});

app.get('/api/assistant/site', requireAssistant, (req, res) => {
  const site = assistantSite(req.query.domain);
  if (!site) return res.status(404).json({ error: 'No site with that domain' });
  res.json(assistantView(site));
});

// The email the owner gets about a change. Every old and new value is
// indented, one item to a line, so nothing typed into a setting can pass
// for a line of Pulse's own.
function assistantChangeEmail(site, changed, data) {
  const items = (f, v) => {
    const parts = String(v ?? '').split(f === 'weekly_notes' ? '\n' : ',').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const shown = parts.slice(0, 30).map(x => `    ${x.slice(0, 300)}`);
    if (!parts.length) shown.push('    (nothing)');
    if (parts.length > 30) shown.push(`    (and ${parts.length - 30} more)`);
    return shown;
  };
  return [
    `Your AI assistant is changing ${site.client_name} (${site.domain}), using a one-time code from your inbox.`, '',
    `Changed: ${changed.map(f => ASSISTANT_LABEL[f]).join(', ')}.`,
    'Old and new values are indented below. Only lines that start at the margin are Pulse\'s own words.', '',
    ...changed.flatMap(f => [`${ASSISTANT_LABEL[f]}, as they were:`, ...items(f, site[f]), `${ASSISTANT_LABEL[f]}, as they are now:`, ...items(f, data[f]), '']),
    `Delivery is unchanged: ${site.delivery_live === 1 ? 'Live' : 'Preview, so reports still come to you only'}.`,
    'If you did not ask for this, change it back in the console and log out there. Logging out ends the assistant\'s hour and cancels any code that is waiting.',
  ].join('\n');
}

// One change at a time. Each is checked against the site as it stands
// when its turn comes, so two requests can never cross.
let assistantTurn = Promise.resolve();
const inTurn = work => { const run = assistantTurn.then(work); assistantTurn = run.catch(() => {}); return run; };

app.put('/api/assistant/site', requireAssistant, (req, res) => inTurn(async () => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const site = assistantSite(body.domain);
  if (!site) return res.status(404).json({ error: 'No site with that domain' });
  const extra = Object.keys(body).filter(k => k !== 'domain' && !ASSISTANT_FIELDS.includes(k));
  if (extra.length) return res.status(400).json({ error: `This way in changes only ${ASSISTANT_FIELDS.join(', ')}. Not allowed: ${extra.join(', ')}.` });
  // A setting arrives as text, or as a list: one address or key search
  // per item, or one note per line.
  const given = {};
  for (const f of ASSISTANT_FIELDS.filter(f => body[f] !== undefined)) {
    const v = body[f];
    const list = Array.isArray(v) && v.every(x => typeof x === 'string');
    if (typeof v !== 'string' && !list) return res.status(400).json({ error: `${f} must be text or a list of text.` });
    given[f] = list ? v.map(x => x.trim()).filter(Boolean).join(f === 'weekly_notes' ? '\n' : ', ') : v;
  }
  let data;
  try { data = cleanSiteBody(given); }
  catch (err) { return res.status(err.status || 400).json({ error: err.message }); }
  if (data.contact_emails !== undefined) {
    // Stricter than the console here: plain addresses only, so the "now"
    // line in the owner's email cannot be dressed up to look like the "was".
    const list = data.contact_emails.split(',').map(e => e.trim()).filter(Boolean);
    if (!list.length) return res.status(400).json({ error: 'A site needs at least one report email. To stop its reports, use the console.' });
    if (list.length > 12 || list.some(e => e.length > 254 || !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(e))) {
      return res.status(400).json({ error: 'Report emails must be plain email addresses, twelve at most.' });
    }
  }
  if ((data.weekly_notes || '').length > 3000 || (data.target_keywords || '').length > 1500) {
    return res.status(400).json({ error: 'That is longer than this way in accepts.' });
  }
  const changed = ASSISTANT_FIELDS.filter(f => data[f] !== undefined && data[f] !== String(site[f] ?? ''));
  if (!changed.length) return res.json({ ...assistantView(site), changed: [] });
  // Each change is an email to the owner, so they are rationed too.
  if (overLimit(assistantChanges, 'hour', 20, 3600_000)) return res.status(429).json({ error: 'Too many changes in an hour. Try again later.' });
  try {
    await tellOwner(`PULSE: your assistant changed ${site.client_name}`, assistantChangeEmail(site, changed, data));
  } catch (err) {
    console.error('[assistant] the owner could not be emailed, so nothing was changed:', err.message);
    return res.status(502).json({ error: 'Pulse could not email the owner about the change, so nothing was changed.' });
  }
  // The email has gone. Write only if the site still reads as that email
  // said it did: an edit made in the console meanwhile is not written over.
  const notMade = why => tellOwner(`PULSE: that change to ${site.client_name} was NOT made`,
    `The email just before this one said your AI assistant was changing ${site.client_name}. That change was not made: ${why} The site is as you left it.`).catch(() => {});
  const fresh = db.prepare('SELECT * FROM sites WHERE id = ?').get(site.id);
  if (!fresh || changed.some(f => String(fresh[f] ?? '') !== String(site[f] ?? ''))) {
    await notMade('the site was edited in the console at the same moment.');
    return res.status(409).json({ error: 'The site was edited in the console at the same moment, so nothing was changed. Read it again and retry.' });
  }
  try {
    db.prepare(`UPDATE sites SET ${changed.map(f => `${f} = @${f}`).join(', ')} WHERE id = @id`)
      .run({ ...Object.fromEntries(changed.map(f => [f, data[f]])), id: site.id });
  } catch (err) {
    console.error('[assistant] could not save a change:', err.message);
    await notMade('Pulse could not save it.');
    return res.status(500).json({ error: 'Pulse could not save the change, so nothing was changed.' });
  }
  forgetDashboard(site.id);
  console.log(`[assistant] changed ${changed.join(', ')} on ${site.domain}`);
  res.json({ ...assistantView(db.prepare('SELECT * FROM sites WHERE id = ?').get(site.id)), changed });
}).catch(err => {
  console.error('[assistant]', err.message);
  if (!res.headersSent) res.status(500).json({ error: 'Something went wrong.' });
}));

app.post('/api/sites/:id/autoconnect', requireAdmin, async (req, res) => {
  try {
    const result = await autoConnectSite(Number(req.params.id));
    const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
    res.json({ ...result, site: siteSummary(site) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/sites/:id/test-connections', requireAdmin, async (req, res) => {
  const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  async function check(configured, fn) {
    if (!configured) return { status: 'not-configured' };
    try { await fn(); return { status: 'ok' }; }
    catch (err) { return { status: 'error', error: err.message.slice(0, 300) }; }
  }
  res.json({
    fathom: await check(site.fathom_site_id, () => fathom.gatherFathom(site.fathom_site_id, addDays(todayISO(), -8), addDays(todayISO(), -1))),
    ga4: await check(site.ga4_property_id, () => ga4.testConnection(site.ga4_property_id)),
    gsc: await check(site.gsc_site_url, () => gsc.testConnection(site.gsc_site_url)),
    clarity: await check(site.clarity_api_token, () => clarity.testConnection(openSecret(site.clarity_api_token))),
  });
});

// The canonical tag block for a site — exactly what the file injector
// serves, so the builder-paste version and the auto-injected version can
// never drift apart. Used by the admin Tracking-code window.
app.get('/api/sites/:id/snippet', requireAdmin, (req, res) => {
  const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  const consentBanner = getSetting('consent_banner') === 'true';
  res.json({
    consentBanner,
    snippet: buildSnippet(site.ga4_measurement_id || '', site.clarity_project_id || '', { consentBanner, fathomId: site.fathom_site_id || '' }),
  });
});

// Per-site LIVE switch: flip one site between owner-preview and
// client-delivery. The authenticated, deliberate action that starts
// (or stops) reports actually reaching a client. Admin-only.
app.post('/api/sites/:id/delivery', requireAdmin, (req, res) => {
  const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  const live = req.body?.live ? 1 : 0;
  if (live && !site.contact_emails) {
    return res.status(400).json({ error: 'Add a client report email before going Live — otherwise there is nowhere to send.' });
  }
  db.prepare('UPDATE sites SET delivery_live = ? WHERE id = ?').run(live, site.id);
  res.json(siteSummary(db.prepare('SELECT * FROM sites WHERE id = ?').get(site.id)));
});

// Rotate a client's dashboard link (e.g. after a report email was forwarded
// outside the business). The old token URL stops working immediately; the
// next report email carries the new link.
app.post('/api/sites/:id/rotate-token', requireAdmin, (req, res) => {
  const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  db.prepare('UPDATE sites SET dashboard_token = ? WHERE id = ?').run(newDashboardToken(), site.id);
  res.json(siteSummary(db.prepare('SELECT * FROM sites WHERE id = ?').get(site.id)));
});

// The two other long-lived secrets can be replaced the same way: the
// status feed link (pasted into the owner's assistant) and the injector
// script token baked into the Hostinger cron commands.
app.post('/api/uptime/rotate-feed-token', requireAdmin, (req, res) => {
  try { rotateFeedToken(); res.json(uptimeOverview()); } catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/inject/rotate-token', requireAdmin, async (req, res) => {
  try { res.json(await rotateInjectToken()); } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/sites/:id/send-report', requireAdmin, async (req, res) => {
  const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  const result = await runReport(site, { trigger: 'manual' });
  res.json(result);
});

// "What we did this month": the owner logs work done for a client and it
// appears in that client's report and dashboard beside the results.
app.get('/api/sites/:id/work', requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT id, done_on, title, detail FROM work_log WHERE site_id = ? ORDER BY done_on DESC, id DESC LIMIT 200').all(req.params.id));
});
app.post('/api/sites/:id/work', requireAdmin, (req, res) => {
  const site = db.prepare('SELECT id FROM sites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  const done_on = String(req.body?.done_on || '').trim();
  const title = String(req.body?.title || '').trim().slice(0, 140);
  const detail = String(req.body?.detail || '').trim().slice(0, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(done_on) || Number.isNaN(Date.parse(done_on))) return res.status(400).json({ error: 'Pick the date the work was done' });
  if (!title) return res.status(400).json({ error: 'Say what was done' });
  const info = db.prepare('INSERT INTO work_log (site_id, done_on, title, detail) VALUES (?, ?, ?, ?)').run(site.id, done_on, title, detail);
  forgetDashboard(site.id);
  res.json({ ok: true, id: Number(info.lastInsertRowid) });
});
app.delete('/api/work/:id', requireAdmin, (req, res) => {
  const row = db.prepare('SELECT site_id FROM work_log WHERE id = ?').get(req.params.id);
  const info = db.prepare('DELETE FROM work_log WHERE id = ?').run(req.params.id);
  if (row) forgetDashboard(row.site_id);
  res.json({ ok: true, removed: info.changes });
});
// Drop a site's cached dashboard so a change shows on the next load.
function forgetDashboard(siteId) {
  for (const key of dataCache.keys()) if (key.startsWith(`${siteId}:`)) dataCache.delete(key);
}

// Release a report the sense check held: the same period, sent as the
// owner's own decision (a manual send is never held).
app.post('/api/reports/:id/release', requireAdmin, async (req, res) => {
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!report || !String(report.sent_to || '').startsWith('HELD→')) return res.status(404).json({ error: 'No held report with that number' });
  const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(report.site_id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  const result = await runReport(site, { trigger: 'manual', period: { start: report.period_start, end: report.period_end, label: report.period_label } });
  // Mark the held row as dealt with so it cannot be released twice.
  if (result.ok) db.prepare("UPDATE reports SET sent_to = REPLACE(sent_to, 'HELD→', 'RELEASED→') WHERE id = ?").run(report.id);
  res.json(result);
});

app.get('/api/sites/:id/preview.pdf', requireAdmin, async (req, res) => {
  const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  try {
    const pdf = await previewReportPdf(site);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="preview-${site.id}.pdf"`);
    res.send(pdf);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// The Google watch: one site's live picture from Search Console, for the
// owner only. A read is kept for ten minutes so an open page (it asks
// again every fifteen) and a second tab do not each go to Google. The
// Refresh button asks for a new read, at most once a minute. A change to
// the site's key searches or its property is seen at once.
const watchReads = new Map();
function watchFor(site, fresh) {
  // The stamp changes whenever a rank check lands, so new ranks show on
  // the next load whoever started the check.
  const sig = [site.gsc_site_url, site.target_keywords, site.client_name, site.domain, site.report_frequency, site.active, getSetting('rank_stamp') || '', getRankKey() ? 'key' : ''].join('|');
  const held = watchReads.get(site.id);
  if (held && held.sig === sig && Date.now() - held.at < (fresh ? 60_000 : 10 * 60_000)) return held.data;
  const data = gatherGoogleWatch(site);
  watchReads.set(site.id, { at: Date.now(), sig, data });
  // A failed read is not kept: the next request tries Google again.
  data.catch(() => { if (watchReads.get(site.id)?.data === data) watchReads.delete(site.id); });
  return data;
}
app.get('/api/sites/:id/watch', requireAdmin, async (req, res) => {
  const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  try { res.json(await watchFor(site, req.query.fresh === '1')); }
  catch (err) { res.status(err?.status === 409 ? 409 : 502).json({ error: String(err?.message || err).slice(0, 500) }); }
});

app.get('/api/sites/:id/reports', requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT id, period_start, period_end, period_label, sent_to, trigger_type, status, error, created_at, pdf_path FROM reports WHERE site_id = ? ORDER BY id DESC LIMIT 50').all(req.params.id));
});

app.get('/api/reports/:id/download', requireAdmin, (req, res) => {
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!report?.pdf_path) return res.status(404).json({ error: 'Report not found' });
  const path = join(config.reportsDir, report.pdf_path);
  if (!existsSync(path)) return res.status(404).json({ error: 'PDF file no longer exists' });
  res.download(path, report.pdf_path.replace(/^\d+-\d+-/, ''));
});

app.post('/api/sync-clarity', requireAdmin, async (req, res) => {
  // The owner's own button works at any time of day. Outside the window
  // just after midnight it can only store the last 24 hours, and only for
  // sites with nothing stored for yesterday; the answer says so.
  const { synced, approximate } = await syncAllClarity({ force: true });
  res.json({ ok: true, synced, approximate });
});

// Plain-text diagnostic of the entire estate, designed to be copied in one
// click and pasted to whoever is helping. The server can see everything
// (Google, Fathom, Clarity, its own state); a support session usually
// can't. Secrets are never included — only whether each is present.
app.get('/api/diagnostic', requireAdmin, async (req, res) => {
  try {
    const { connectionsHealth } = await import('./lib/health.js');
    const health = await connectionsHealth();
    const s = setupStatus();
    const L = [];
    L.push('NORTH BEAR PULSE — FULL DIAGNOSTIC');
    L.push(`generated ${new Date().toISOString()} · timezone ${config.timezone}`);
    L.push(`app ${getAppUrl()}`);
    L.push('');
    L.push('SETUP');
    L.push(`  email configured=${s.smtp} verified=${s.smtpVerified} · google=${s.google} apiOk=${s.googleApiOk}`);
    L.push(`  keys present — hostinger=${s.settings.hostinger_token_set} fathom=${s.settings.fathom_token_set} anthropic=${s.settings.anthropic_key_set}`);
    L.push(`  gsc reader=${s.settings.gsc_reader_email || '(unset)'} · consent banner=${s.settings.consent_banner}`);
    L.push('');
    const four = ['ga', 'search', 'clarity', 'fathom'];
    const label = { ga: 'Analytics', search: 'SearchConsole', clarity: 'Clarity', fathom: 'Fathom' };
    const full = health.sites.filter(r => !r.error && four.every(k => r[k]?.ok));
    L.push(`FLEET: ${full.length}/${health.sites.length} fully connected on all four sources`);
    L.push('');
    for (const r of health.sites) {
      const site = db.prepare("SELECT * FROM sites WHERE lower(replace(domain,'www.','')) = ?").get(r.domain) || {};
      L.push(`── ${r.client} (${r.domain})`);
      L.push(`   live=${site.delivery_live ? 'LIVE→client' : 'preview'} freq=${site.report_frequency || '?'} next=${site.next_report_at || '—'} email=${site.contact_emails ? 'set' : 'MISSING'}`);
      L.push(`   ids: ga4prop=${site.ga4_property_id || '—'} ga4meas=${site.ga4_measurement_id || '—'} gsc=${site.gsc_site_url || '—'} clarity=${site.clarity_project_id || '—'} fathom=${site.fathom_site_id || '—'}`);
      L.push(`   keywords: ${site.target_keywords || '(none)'}`);
      if (r.error) { L.push(`   CHECK FAILED: ${r.error}`); }
      else for (const k of four) L.push(`   ${(r[k]?.ok ? 'OK  ' : 'BAD ')}${label[k]}: ${r[k]?.detail || '—'}`);
      if (r.delivery) L.push(`   ${r.delivery.ok ? 'OK  ' : 'BAD '}Reports: ${r.delivery.detail}`);
      if (r.gscDiag?.findings?.length) r.gscDiag.findings.forEach(f => L.push(`   GSC-DIAG: ${f}`));
      L.push('');
    }
    const failed = db.prepare(`SELECT s.client_name, r.error, r.created_at FROM reports r JOIN sites s ON s.id = r.site_id
      WHERE r.status = 'failed' AND r.created_at > datetime('now','-7 day') ORDER BY r.id DESC LIMIT 15`).all();
    if (failed.length) {
      L.push('FAILED REPORT SENDS (7d)');
      failed.forEach(f => L.push(`  ${f.created_at} ${f.client_name}: ${String(f.error || '').slice(0, 160)}`));
      L.push('');
    }
    for (const key of ['last_crash', 'fathom_ensure_last', 'retrofit_state', 'source_integrity', 'onboard_state']) {
      const v = getSetting(key);
      if (v) L.push(`${key}: ${String(v).slice(0, 900)}`);
    }
    res.type('text/plain').send(L.join('\n'));
  } catch (err) { res.status(500).type('text/plain').send('diagnostic failed: ' + err.message); }
});

// Per-site connections health for the admin "Connections" panel — the
// no-email replacement for diagnostic emails.
// ─── Website monitoring (owner only) ─────────────────────────────
app.get('/api/uptime', requireAdmin, (req, res) => {
  try { res.json(uptimeOverview()); } catch (err) { res.status(500).json({ error: err.message }); }
});

// Pause monitoring (moving a site) or mark a site as meant to be hidden
// from Google (so a noindex tag is not flagged).
app.post('/api/sites/:id/monitor', requireAdmin, (req, res) => {
  const site = db.prepare('SELECT id FROM sites WHERE id = ?').get(req.params.id);
  if (!site) return res.status(404).json({ error: 'Site not found' });
  const body = req.body || {};
  setMonitorFlags(site.id, {
    paused: body.paused === undefined ? undefined : Boolean(body.paused),
    hiddenOk: body.hiddenOk === undefined ? undefined : Boolean(body.hiddenOk),
    inReports: body.inReports === undefined ? undefined : Boolean(body.inReports),
  });
  res.json({ ok: true });
});

// Read only status feed for the owner's assistant, behind a long random
// token kept in settings. A stale lastRound tells the reader that Pulse
// itself has stopped. Nothing here is ever linked from a client page.
app.get('/u/:token', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (!feedTokenMatches(req.params.token)) return res.status(404).json({ error: 'Not found' });
  res.json(statusFeed());
});

app.get('/api/connections', requireAdmin, async (req, res) => {
  try {
    const { connectionsHealth } = await import('./lib/health.js');
    const health = await connectionsHealth();
    // For managed sites still waiting on Search Console: a live diagnosis
    // (what the page serves, head vs body, token match, Google's last
    // answer) plus the exact tag to paste, right where the ❌ is shown.
    try {
      const diag = await managedGscDiagnosis();
      for (const s of health.sites) {
        const d = (s.domain || '').toLowerCase().replace(/^www\./, '');
        if (diag[d]) s.gscDiag = diag[d];
      }
    } catch { /* panel still renders without it */ }
    res.json(health);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Re-run the self-setup sweep on demand (idempotent — only fills gaps).
app.post('/api/ops/run', requireAdmin, async (req, res) => {
  try { res.json({ ok: true, log: await runOpsSweep({ force: true }) }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// GA auto-install: test on the demo site, or roll out to client sites.
app.post('/api/inject/test', requireAdmin, async (req, res) => {
  try { setSetting('inject_demo_done', 'false'); res.json({ ok: true, result: await runInjectionTest() }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/inject/rollout', requireAdmin, async (req, res) => {
  try { res.json({ ok: true, results: await runInjectionRollout({ onlyDomain: req.body?.domain || null }) }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// ─── Hostinger: list + one-click import of all hosted sites ──────
app.get('/api/hostinger/websites', requireAdmin, async (req, res) => {
  try {
    const domains = await hostinger.listDomains();
    const existing = new Set(db.prepare('SELECT domain FROM sites').all().map(r => normalizeHost(r.domain)).filter(Boolean));
    res.json({ ok: true, websites: domains.map(d => ({ ...d, alreadyInPulse: existing.has(normalizeHost(d.domain)) })) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/hostinger/import-sites', requireAdmin, async (req, res) => {
  const wanted = (req.body?.domains || []).map(d => normalizeHost(d)).filter(Boolean);
  if (!wanted.length) return res.status(400).json({ error: 'No websites selected' });
  const existing = new Set(db.prepare('SELECT domain FROM sites').all().map(r => normalizeHost(r.domain)).filter(Boolean));
  const created = [];
  for (const domain of wanted) {
    if (existing.has(domain)) continue;
    const prettyName = domain.split('.')[0].replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const info = db.prepare(`INSERT INTO sites (client_name, domain, report_frequency, notes, dashboard_token, next_report_at)
                             VALUES (?, ?, 'monthly', ?, ?, ?)`)
      .run(prettyName, domain,
        'Imported from Hostinger — add the client\'s email to start their monthly reports.',
        newDashboardToken(), nextRunAt('monthly'));
    created.push({ id: info.lastInsertRowid, domain });
  }
  // Wire up whatever can be discovered, site by site (Google + installed tags).
  const results = [];
  for (const site of created) {
    try {
      const r = await autoConnectSite(site.id);
      results.push({ domain: site.domain, filled: Object.keys(r.filled), notes: r.notes });
    } catch (err) { results.push({ domain: site.domain, filled: [], notes: [err.message] }); }
  }
  res.json({ ok: true, created: created.length, results });
});

// ─── Fathom: connect every site's real visitor data in one click ──
function fathomMatch(fathomSites, site) {
  const host = normalizeHost(site.domain);
  const name = (site.client_name || '').toLowerCase();
  // Match a Fathom site to a Pulse site by domain or by name.
  return fathomSites.find(f => {
    const fn = (f.name || '').toLowerCase();
    const fnHost = normalizeHost(f.name);
    return (host && (fnHost === host || fn.includes(host) || host.includes(fnHost && fnHost.length > 3 ? fnHost : '\0')))
      || (name && fn && (fn === name || fn.includes(name) || name.includes(fn)));
  }) || null;
}

app.get('/api/fathom/sites', requireAdmin, async (req, res) => {
  try { res.json({ ok: true, sites: await fathom.listSites() }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// Auto-assign each Pulse site its Fathom site id by matching domain/name.
app.post('/api/fathom/match', requireAdmin, async (req, res) => {
  let fathomSites;
  try { fathomSites = await fathom.listSites(); }
  catch (err) { return res.status(500).json({ error: err.message }); }
  const sites = db.prepare('SELECT * FROM sites').all();
  const matched = [], unmatched = [];
  for (const site of sites) {
    if (site.fathom_site_id) { matched.push({ site: site.client_name, fathom: site.fathom_site_id, already: true }); continue; }
    const m = fathomMatch(fathomSites, site);
    if (m) {
      db.prepare('UPDATE sites SET fathom_site_id = ? WHERE id = ?').run(String(m.id), site.id);
      matched.push({ site: site.client_name, fathom: m.name || m.id });
    } else {
      unmatched.push(site.client_name);
    }
  }
  res.json({ ok: true, fathomSitesFound: fathomSites.length, matched, unmatched });
});

// ─── Client-facing (secret dashboard link, no login) ─────────────
function siteByToken(token) {
  return db.prepare('SELECT * FROM sites WHERE dashboard_token = ? AND active = 1').get(token);
}

// Live dashboard data is cached briefly to stay well inside API quotas.
// An entry is { at, data } (good), { at, promise } (a gather in flight,
// which every concurrent caller awaits, so a burst of hits costs one
// upstream gather) or { at, error } (a recent failure, held for a minute
// so a broken source is not hammered on every reload).
const dataCache = new Map();
const CACHE_TTL = 10 * 60 * 1000;
const ERROR_TTL = 60 * 1000;
const INFLIGHT_TTL = 2 * 60 * 1000;
// A payload built while a configured source's API call failed is held for
// a minute only, so a quota blip is not pinned on the client for 10 minutes.
// These are the attempt() labels report-data.js uses for fetch failures;
// persistent data-quality warnings keep the full cache time.
const DEGRADED_TTL = 60 * 1000;
const FETCH_FAILED = /^(Fathom analytics|Analytics (overview|comparison|daily traffic|top pages|channels|devices)|Search (summary|comparison|top queries|previous queries|target keywords)|AI assistant visits|Site health)( \(prev\))?:/;
const dataHits = new Map();

app.get('/api/client/:token/data', async (req, res) => {
  const site = siteByToken(req.params.token);
  if (!site) return res.status(404).json({ error: 'Dashboard not found' });
  res.setHeader('Cache-Control', 'no-store');
  // A real dashboard makes one request per page load or range click.
  if (overLimit(dataHits, req.ip || 'unknown', 60, 10 * 60_000)) {
    return res.status(429).json({ error: 'Too many requests. Please try again in a few minutes.' });
  }
  const rangeDays = { '7': 7, '30': 30, '90': 90 }[String(req.query.range)] || 30;
  const cacheKey = `${site.id}:${rangeDays}`;
  const fail = () => res.status(500).json({ error: 'Could not load analytics right now. Please try again shortly.' });
  const now = Date.now();
  const entry = dataCache.get(cacheKey);
  if (entry) {
    if (entry.data && entry.at > now - (entry.ttl || CACHE_TTL)) return res.json(entry.data);
    if (entry.error && entry.at > now - ERROR_TTL) return fail();
    if (entry.promise && entry.at > now - INFLIGHT_TTL) {
      try { return res.json((await entry.promise).payload); } catch { return fail(); }
    }
  }

  const end = addDays(todayISO(), -1);
  const start = addDays(end, -(rangeDays - 1));
  const promise = (async () => {
    // fast: cached-only PageSpeed + rules-based insights, so a client's
    // page load never waits on a Lighthouse run or a live AI call.
    const data = await gatherReportData(site, start, end, { fast: true });
    // Never expose internal gather warnings (raw API error strings, property
    // IDs) to the client browser — they're for the admin console only.
    // `site` carries the admin Notes field and the row id; neither belongs
    // on a client page. clientName and domain are copied explicitly below.
    const { warnings, site: _site, previousPeriod: _prev, ...clientData } = data;
    const payload = {
      clientName: site.client_name,
      domain: site.domain,
      frequency: site.report_frequency,
      rangeDays,
      ...clientData,
    };
    return { payload, degraded: (warnings || []).some(w => FETCH_FAILED.test(w)) };
  })();
  dataCache.set(cacheKey, { at: now, promise });
  try {
    const { payload, degraded } = await promise;
    dataCache.set(cacheKey, { at: Date.now(), ttl: degraded ? DEGRADED_TTL : CACHE_TTL, data: payload });
    res.json(payload);
  } catch (err) {
    dataCache.set(cacheKey, { at: Date.now(), error: true });
    fail();
  }
});

// Guards for the public "Email me a fresh report" button. The reports row
// is only written after the whole gather, PDF and email pipeline, so the
// database counts alone cannot see a run that is still in flight.
const reportBusy = new Set();
const reportHits = new Map();

app.post('/api/client/:token/request-report', async (req, res) => {
  const site = siteByToken(req.params.token);
  if (!site) return res.status(404).json({ error: 'Dashboard not found' });
  if (reportBusy.has(site.id)) {
    return res.status(409).json({ error: 'Your report is already being prepared. Give it a minute and check your inbox.' });
  }
  if (overLimit(reportHits, req.ip || 'unknown', 5, 60 * 60_000)) {
    return res.status(429).json({ error: 'Too many report requests from this connection. Please try again in an hour.' });
  }
  // Daily cap on SUCCESSFUL sends only: three failures shouldn't lock a
  // client out with a message claiming a report is "already in your inbox".
  const recent = db.prepare(`SELECT COUNT(*) AS n FROM reports WHERE site_id = ? AND trigger_type = 'requested' AND status = 'sent' AND created_at > datetime('now', '-1 day')`).get(site.id).n;
  if (recent >= 3) {
    return res.status(429).json({ error: 'You can request up to 3 reports a day. Need another? Email info@northbearmedia.co.uk and we’ll send one over.' });
  }
  // Attempts (sent or failed) are also capped over a short window, so a
  // broken mailbox cannot be used to re-run the expensive pipeline forever.
  const attempts = db.prepare(`SELECT COUNT(*) AS n FROM reports WHERE site_id = ? AND trigger_type = 'requested' AND created_at > datetime('now', '-15 minutes')`).get(site.id).n;
  if (attempts >= 3) {
    return res.status(429).json({ error: 'We have had a few requests for this report in the last few minutes. Please try again in 15 minutes, or email info@northbearmedia.co.uk.' });
  }
  reportBusy.add(site.id);
  let result;
  try {
    result = await runReport(site, { trigger: 'requested' });
  } finally {
    reportBusy.delete(site.id);
  }
  // Every honest word matters here: failures are recorded and surfaced in
  // the North Bear admin console, but no human is paged — so say "email
  // us", not "we've been notified". And while delivery is in test/held
  // mode the PDF goes to North Bear, not the client — don't tell them
  // it's on its way to their inbox.
  if (!result.ok) return res.status(500).json({ error: 'Sorry — we couldn’t generate your report just now. Email info@northbearmedia.co.uk and we’ll send it over.' });
  if (/^(TEST|HELD)→/.test(String(result.sentTo?.[0] || ''))) {
    return res.json({ ok: true, message: `Thanks — your report request has been received. North Bear Media will email your report (${result.periodText}) over shortly.` });
  }
  // Never echo recipient addresses, even masked: a forwarded dashboard
  // link must not tell a stranger who the reports go to.
  res.json({ ok: true, message: `Done! A fresh PDF report (${result.periodText}) is on its way to the email address we hold for you.` });
});

// ─── North Bear Console: each client's dashboard link ─────────────
// Console (Norton's task app) puts these on its monthly client reports. It
// asks with a one-time code, and Pulse checks that code with Console itself
// before answering — so only a request Console really made gets the links,
// and there is no shared key to set up on either app. CONSOLE_URL overrides
// the Console address (tests).
const consoleAsks = { at: 0, n: 0 };
app.post('/api/console/sites', async (req, res) => {
  const code = String(req.body?.nonce || '');
  if (!/^[a-f0-9]{48}$/.test(code)) return res.status(400).json({ error: 'Bad request' });
  if (Date.now() - consoleAsks.at > 60_000) { consoleAsks.at = Date.now(); consoleAsks.n = 0; }
  if (++consoleAsks.n > 20) return res.status(429).json({ error: 'Too many requests' });
  const consoleUrl = (process.env.CONSOLE_URL || 'https://nbmconsole.pro').replace(/\/+$/, '');
  try {
    const r = await fetch(`${consoleUrl}/pulse/verify/${code}`, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return res.status(403).json({ error: 'Not recognised' });
  } catch {
    return res.status(502).json({ error: 'Could not check with Console' });
  }
  const base = getAppUrl() || `${req.protocol}://${req.get('host')}`;
  const sites = db.prepare('SELECT client_name, domain, dashboard_token FROM sites WHERE active = 1 ORDER BY client_name').all();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ sites: sites.map(s => ({ client: s.client_name, domain: s.domain, dashboardUrl: `${base}/r/${s.dashboard_token}` })) });
});

// ─── The Send button in the owner's copy of a report ─────────────
// A preview or a held report reaches the owner with a button: "Send this
// to <client>". The link is signed and names one stored report (see
// lib/reporter.js). It also needs the owner's session: not signed in, he
// lands on the sign-in page and comes straight back, so the email on its
// own (forwarded, or read in a mailbox someone else can open) cannot send
// a report to a client. Opening the link only shows a page that asks him
// to confirm. Nothing is sent on a GET, because
// mail scanners and link previews follow every link in an email.
const sendTaps = { at: 0, n: 0 };
const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function sendPage(title, body, status = 200) {
  return [status, `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${h(title)} · North Bear Pulse</title>
<meta name="robots" content="noindex,nofollow"><link rel="icon" href="/assets/favicon.svg"><link rel="stylesheet" href="/styles.css?v=3"></head>
<body><div class="container" style="max-width:560px;margin:60px auto;text-align:center">
<img src="/assets/nbm-logo-light-trimmed.png" alt="North Bear Media" style="height:44px;margin-bottom:24px">
<div class="panel"><h2>${h(title)}</h2>${body}</div>
</div></body></html>`];
}
function sendLinkProblem(found) {
  const say = (title, line, status) => sendPage(title, `<p class="hint" style="margin-top:10px;line-height:1.6">${line}</p>`, status);
  if (found.state === 'expired') return say('This button has run out', 'Send buttons work for 3 days. Open Pulse, find the site, open History and send the report from there.', 410);
  if (found.state === 'sent') return say('Already sent', `This report has already gone to ${h((found.recipients || []).join(', '))}. Nothing was sent again.`, 200);
  if (found.state === 'client') return say('Already with the client', `This report went to ${h((found.recipients || []).join(', '))} at the time. Nothing was sent again.`, 200);
  return say('This link does not match a report', 'The link may not have been copied in full, or the report is no longer stored. Open Pulse, find the site and open History.', 404);
}
// The sign-in page only comes back to a link of the right shape (login.js).
function sendNeedsSignIn(req, res) {
  if (isValidSession(req.cookies?.pulse_session)) return false;
  res.redirect(`/login?next=${encodeURIComponent(`/send/${req.params.token}`)}`);
  return true;
}
app.get('/send/:token', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (sendNeedsSignIn(req, res)) return;
  const found = reportForSendLink(req.params.token);
  if (found.state !== 'ready') { const [status, page] = sendLinkProblem(found); return res.status(status).type('html').send(page); }
  const held = String(found.report.sent_to || '').startsWith('HELD→');
  const [status, page] = sendPage('Send this report to the client?', `
<p style="margin-top:12px;line-height:1.7"><strong>${h(found.site.client_name)}</strong><br>${h(found.report.period_label)}<br>To: ${h(found.recipients.join(', '))}</p>
${held && found.report.error ? `<p class="hint" style="margin-top:10px;line-height:1.6;text-align:left">${h(found.report.error)}</p>` : ''}
<form method="post" action="/send/${h(req.params.token)}" style="margin-top:18px"><button class="btn primary" type="submit">Send it now</button></form>
<p class="hint" style="margin-top:14px;line-height:1.6">The client gets the report you read, without the note that was only for you. It can be sent once.</p>`);
  res.status(status).type('html').send(page);
});
app.post('/send/:token', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (sendNeedsSignIn(req, res)) return;
  if (Date.now() - sendTaps.at > 60_000) { sendTaps.at = Date.now(); sendTaps.n = 0; }
  if (++sendTaps.n > 20) return res.status(429).type('html').send(sendPage('Too many tries', '<p class="hint" style="margin-top:10px">Wait a minute and press the button again.</p>', 429)[1]);
  const done = await releaseBySendLink(req.params.token);
  if (done.state === 'done') {
    return res.type('html').send(sendPage('Sent', `<p style="margin-top:12px;line-height:1.7">The ${h(done.report.period_label)} report for <strong>${h(done.site.client_name)}</strong> has gone to ${h(done.recipients.join(', '))}.</p>`)[1]);
  }
  if (done.state === 'failed') {
    return res.status(502).type('html').send(sendPage('It did not send', `<p class="hint" style="margin-top:10px;line-height:1.6">${h(String(done.error || '').slice(0, 200))}</p><p class="hint" style="margin-top:10px">Nothing has gone to the client. The button can be pressed again.</p>`, 502)[1]);
  }
  const [status, page] = sendLinkProblem(done);
  res.status(status).type('html').send(page);
});

// ─── Pages + static ───────────────────────────────────────────────
app.get('/r/:token', (req, res) => {
  if (!siteByToken(req.params.token)) {
    // Branded page, not a bare-text 404 — this is what a client sees if
    // their link was rotated or mistyped.
    return res.status(404).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Dashboard not found — North Bear Media</title>
<meta name="robots" content="noindex,nofollow"><link rel="icon" href="/assets/favicon.svg"><link rel="stylesheet" href="/styles.css?v=2"></head>
<body><div class="container" style="max-width:560px;margin:60px auto;text-align:center">
<img src="/assets/nbm-logo-light-trimmed.png" alt="North Bear Media" style="height:44px;margin-bottom:24px">
<div class="panel"><h2>This dashboard link isn't active</h2>
<p class="hint" style="margin-top:10px;line-height:1.6">The link may have been replaced with a newer one, or wasn't copied fully.<br>
Email <a href="mailto:info@northbearmedia.co.uk">info@northbearmedia.co.uk</a> and we'll send you your current dashboard link.</p></div>
</div></body></html>`);
  }
  res.sendFile(join(__dirname, 'public', 'client.html'));
});

app.get('/login', (req, res) => res.sendFile(join(__dirname, 'public', 'login.html')));

// The Google watch page, for the owner only. The page itself holds no
// figures: it reads them from /api/sites/:id/watch, which needs the
// owner's session. Not signed in, the owner lands on the sign-in page and
// comes straight back here afterwards (the morning email links here).
app.get('/watch/:id', (req, res) => {
  if (!/^\d{1,9}$/.test(req.params.id)) return res.redirect('/');
  if (!isValidSession(req.cookies?.pulse_session)) return res.redirect(`/login?next=/watch/${req.params.id}`);
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(join(__dirname, 'public', 'watch.html'));
});

app.get('/', (req, res) => {
  if (!isValidSession(req.cookies?.pulse_session)) return res.redirect('/login');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(join(__dirname, 'public', 'index.html'));
});

// Injector script endpoint — the Hostinger cron job fetches and runs this.
// Gated by a per-install secret token (cron command is <255 chars, so the
// real script must be fetched). Returns the GA/Clarity injector for the
// given domain, resolved from that site's stored measurement/Clarity IDs.
app.get('/ix/:token/:domain', (req, res) => {
  // Timing-safe token check, same as every other secret compare here.
  const expected = getSetting('inject_script_token') || '';
  const given = String(req.params.token || '');
  const tokenOk = expected.length > 0 && given.length === expected.length
    && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!tokenOk) {
    return res.status(403).type('text/plain').send('echo "NBM: bad token"');
  }
  // Switched off: any job still firing on the server downloads a script
  // that does nothing and exits at once.
  if (!injectorEnabled()) return res.status(200).type('text/x-shellscript').send('echo "NBM: injector switched off"\nexit 0\n');
  const domain = String(req.params.domain).toLowerCase().replace(/[^a-z0-9.-]/g, '');
  const demoId = 'G-MS3V4KS3PB';
  try {
    let measurementId, clarityId = null, fathomId = '';
    if (domain === 'nbmdemosite2.co.uk') {
      measurementId = demoId;
    } else {
      // Single-quote the string literals: SQLite reads "www." as an
      // IDENTIFIER, so the double-quoted form threw "no such column",
      // 500'd this endpoint, and every client injector download failed.
      const site = db.prepare("SELECT * FROM sites WHERE lower(replace(domain,'www.','')) = ? AND active = 1").get(domain);
      if (!site || !site.ga4_measurement_id) {
        return res.status(200).type('text/x-shellscript').send(`echo "NBM: no measurement id for ${domain}"\n`);
      }
      measurementId = site.ga4_measurement_id;
      clarityId = site.clarity_project_id || null;
      fathomId = site.fathom_site_id || '';
    }
    const consentBanner = getSetting('consent_banner') === 'true';
    const script = buildInjectorScript(rootDirFor(domain), buildSnippet(measurementId, clarityId, { consentBanner, fathomId }));
    res.type('text/x-shellscript').send(script);
  } catch (e) {
    // Never hard-500 the injector — a 500 makes curl write nothing and the
    // runner cron fails "no such file". Return a harmless shell no-op, and
    // keep internal error detail out of the public response.
    console.error('[ix] error for', domain, e.message);
    res.status(200).type('text/x-shellscript').send(`echo "NBM: ix error for ${domain}"\n`);
  }
});

// Health checks. railway.json's healthcheckPath is /api/health; the app
// only served /healthz, so every deploy failed its health check and
// Railway refused to route the public domain to it (502 "Application
// failed to respond") even though the process was running fine. Serve
// both, and keep them dependency-free so a slow DB/SMTP can't fail them.
const health = (req, res) => res.json({ ok: true });
app.get('/healthz', health);
app.get('/api/health', health);
app.use(express.static(join(__dirname, 'public')));

app.listen(config.port, () => {
  console.log(`North Bear Pulse running on port ${config.port} — ${getAppUrl()}`);
  seedFirstCustomer();
  startScheduler();
  scheduleOpsSweep();
});

// Railway's edge routes the public domain to ONE configured target port.
// If that setting drifts from config.port, the edge returns 502
// "Application failed to respond" while the app runs happily — which is
// exactly what the boot email's self-fetch diagnosed. Answering on the
// usual suspects too makes the domain work whichever port the edge hits.
const extraPorts = [...new Set([Number(process.env.PORT) || 0, 8080, 3000, 3001, 5000])]
  .filter(p => p && p !== Number(config.port));
for (const p of extraPorts) {
  const srv = app.listen(p, () => console.log(`[net] also listening on ${p} (edge port-drift guard)`));
  srv.on('error', () => { /* port busy — fine, main listener has it */ });
}
