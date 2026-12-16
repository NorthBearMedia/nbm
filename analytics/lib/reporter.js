// Orchestrates one report run: gather data → render PDF → email → record.
import { writeFileSync, readFileSync } from 'fs';
import { join } from 'path';
import { createHmac, timingSafeEqual, randomBytes } from 'crypto';
import db, { getSetting, setSetting } from '../database.js';
import { config } from '../config.js';
import { gatherReportData } from './report-data.js';
import { generateReportPdf } from './pdf.js';
import { sendReportEmail, clientEmail, sendStoredReport, weeklyEmailParts } from './email.js';
import { periodFor, formatDate } from './dates.js';
import { senseCheck, checkSummary } from './sensecheck.js';
import { getAppUrl } from './runtime-config.js';
import { isWeeklyRankings, isWeek, lastFullWeek, spanText, gatherWeeklyRankings, weeklyCheck } from './weekly-rankings.js';
import { buildWeeklyPdf, generateWeeklyPdf } from './weekly-pdf.js';

// The line History shows on a report the owner sent with the Send button.
// It is also how such a row is told from one released in the console.
const SENT_BY_BUTTON = 'Sent to the client with the email button';

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'site';
}

// ── The Send button ─────────────────────────────────────────────────────
// A report that went to the owner only (a preview, or one the sense check
// held) carries a button in his copy: "Send this to <client>". It is a
// signed link, good for 3 days and for one send, so he can release a
// report from his phone. The page it opens needs him to be signed in to
// Pulse (server.js), so the email alone is not enough to send a report. The link names the
// stored PDF, which is fixed before the email is written; the signature
// is made with a secret that never leaves this server.
const SEND_LINK_DAYS = 3;
function sendSecret() {
  let secret = getSetting('release_secret');
  if (!secret) { secret = randomBytes(32).toString('hex'); setSetting('release_secret', secret); }
  return secret;
}
const sendSignature = (name, exp) => createHmac('sha256', sendSecret()).update(`${name}.${exp}`).digest('hex');

export function sendLink(storedName, now = Date.now()) {
  const base = getAppUrl();
  if (!base || !storedName) return '';
  const exp = now + SEND_LINK_DAYS * 86400_000;
  return `${base}/send/${Buffer.from(storedName).toString('base64url')}.${exp}.${sendSignature(storedName, exp)}`;
}

// The report a Send link points at, and where it stands:
//   bad | expired | missing | ready | sent (already released) | client (it went to the client at the time)
export function reportForSendLink(token) {
  const [b64, expText, sig] = String(token || '').split('.');
  let name = '';
  try { name = Buffer.from(b64 || '', 'base64url').toString('utf8'); } catch { /* bad */ }
  const exp = Number(expText);
  if (!name || !Number.isFinite(exp) || !/^[a-f0-9]{64}$/.test(sig || '')) return { state: 'bad' };
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(sendSignature(name, exp)))) return { state: 'bad' };
  if (exp < Date.now()) return { state: 'expired' };
  const report = db.prepare("SELECT * FROM reports WHERE pdf_path = ? AND status = 'sent' ORDER BY id DESC LIMIT 1").get(name);
  const site = report && db.prepare('SELECT * FROM sites WHERE id = ?').get(report.site_id);
  if (!report || !site) return { state: 'missing' };
  const to = String(report.sent_to || '');
  const listed = to.split(',').map(t => t.trim().replace(/^(HELD|TEST|RELEASED)→/, '')).filter(Boolean);
  const state = /^(HELD|TEST)→/.test(to) ? 'ready' : to.startsWith('RELEASED→') ? 'sent' : 'client';
  // A report still waiting goes to the site's report emails as they are
  // now, so an address added or put right after the owner's copy was made
  // is included. The page that asks him to confirm lists exactly these.
  const current = String(site.contact_emails || '').split(',').map(e => e.trim()).filter(Boolean);
  return { state, report, site, recipients: state === 'ready' && current.length ? current : listed };
}

// Send the report a link points at to its client. The row is claimed
// first, so two taps, or a tap and a click in the console, cannot both
// send. The client gets the stored email and PDF, exactly what the owner
// read. A report from before the button existed has no stored email, so
// that one is made again for the same period, as the console does.
export async function releaseBySendLink(token) {
  const found = reportForSendLink(token);
  if (found.state !== 'ready') return found;
  const { report, site, recipients } = found;
  const claim = db.prepare(`UPDATE reports SET sent_to = REPLACE(REPLACE(sent_to, 'HELD→', 'RELEASED→'), 'TEST→', 'RELEASED→')
    WHERE id = ? AND (sent_to LIKE 'HELD→%' OR sent_to LIKE 'TEST→%')`).run(report.id);
  if (!claim.changes) return { ...found, state: 'sent' };
  try {
    let stored = null;
    try { stored = JSON.parse(report.client_email || 'null'); } catch { /* none kept */ }
    if (stored?.html && stored.to?.length) {
      await sendStoredReport({ ...stored, to: recipients }, readFileSync(join(config.reportsDir, report.pdf_path)));
      // A weekly page that has now gone to the client: its notes count as
      // used for that week. Bookkeeping only, so a fault here must never
      // read as a failed send and hand the button back for a second go.
      try {
        if (typeof stored.notes === 'string') rememberNotes(site, { notes: stored.notes ? stored.notes.split('\n') : [] }, { end: report.period_end });
      } catch (e) { console.error(`[report] could not record the notes sent for ${site.client_name}: ${e.message}`); }
    } else {
      const again = await runReport(site, { trigger: 'manual', toClient: true, period: { start: report.period_start, end: report.period_end, label: report.period_label } });
      if (!again.ok) throw new Error(again.error);
    }
    const note = `${SENT_BY_BUTTON} on ${formatDate(new Date().toISOString().slice(0, 10))}.`;
    db.prepare('UPDATE reports SET sent_to = ?, error = ? WHERE id = ?')
      .run(recipients.map(e => `RELEASED→${e}`).join(', '), [report.error, note].filter(Boolean).join(' || ').slice(0, 1500), report.id);
    console.log(`[report] released by the owner's Send button: ${site.client_name} (${report.period_label})`);
    return { ...found, state: 'done' };
  } catch (err) {
    // Hand it back, so the button can be pressed again once the cause is fixed.
    db.prepare('UPDATE reports SET sent_to = ? WHERE id = ?').run(report.sent_to, report.id);
    console.error(`[report] Send button failed for ${site.client_name}: ${err.message}`);
    return { ...found, state: 'failed', error: err.message };
  }
}

// ── The weekly Google rankings report ───────────────────────────────────
// "What we did this week" is written by hand, so it can be left over from
// the week before. The notes each site's last report carried are kept, and
// a later week that would repeat them word for word is held for the owner.
// A report counts here when it ran on schedule or reached the client. A
// copy the owner sent himself to look at does not: he may be trying next
// week's notes on last week's report, and that must not get the next
// scheduled report held for repeating them.
function notesUsed() {
  try { return JSON.parse(getSetting('weekly_notes_used') || '{}'); } catch { return {}; }
}
function notesAreStale(site, data, week) {
  const last = notesUsed()[site.id];
  return Boolean(data.notes.length && last && last.end < week.end && last.notes === data.notes.join('\n'));
}
function rememberNotes(site, data, week) {
  const used = notesUsed();
  if (used[site.id] && used[site.id].end > week.end) return;
  used[site.id] = { end: week.end, notes: data.notes.join('\n') };
  setSetting('weekly_notes_used', JSON.stringify(used));
}

// Same steps as the full report below: gather, check, draw, email, record.
// It goes through the same live switch, held flow and Send button.
async function runWeeklyReport(site, { trigger, period, ownerOnly, toClient }) {
  const week = period ? { start: period.start, end: period.end } : lastFullWeek();
  let periodText = spanText(week.start, week.end);
  try {
    const data = await gatherWeeklyRankings(site, week.start, week.end, { remember: true });
    periodText = data.period.text;
    if (data.search.empty) throw new Error('Google showed this site in no searches in the week, so there is nothing to report.');
    // The first weekly report a client receives says what it is.
    // A row marked RELEASED only reached the client if the Send button
    // sent it: a held report let go from the console on a Preview site
    // makes another owner copy and is marked the same way.
    data.first = !db.prepare(`SELECT 1 FROM reports WHERE site_id = ? AND status = 'sent' AND pdf_path LIKE '%-google-rankings-%'
      AND period_end < ? AND sent_to NOT LIKE 'TEST→%' AND sent_to NOT LIKE 'HELD→%'
      AND (sent_to NOT LIKE 'RELEASED→%' OR error LIKE '%${SENT_BY_BUTTON}%') LIMIT 1`).get(site.id, week.end);
    const check = weeklyCheck(data, { staleNotes: notesAreStale(site, data, week) });
    const { buffer: pdf, notesCut } = await buildWeeklyPdf(data);
    if (notesCut) check.notes.push('The "What we did this week" notes are too long to fit on the page, so the end of them is cut off. Shorten them in the site settings.');
    // The owner's own send is the release, exactly as for the full report.
    const held = check.outcome === 'hold' && trigger !== 'manual';
    const filename = `${slug(site.client_name)}-google-rankings-${week.start}-to-${week.end}.pdf`;
    let storedName = `${site.id}-${Date.now()}-${filename}`;
    const parts = weeklyEmailParts(site, data);
    const sentTo = await sendReportEmail(site, data, pdf, periodText, filename, { check, held, ownerOnly, toClient, sendUrl: sendLink(storedName), parts });
    try {
      writeFileSync(join(config.reportsDir, storedName), pdf);
    } catch (e) {
      console.error(`[report] sent but could not store the PDF: ${e.message}`);
      storedName = '';
    }
    const ownerCopy = sentTo.some(t => /^(HELD|TEST)→/.test(t));
    const kept = ownerCopy && storedName
      ? JSON.stringify({ subject: parts.subject, html: parts.html(''), text: parts.text, to: site.contact_emails.split(',').map(e => e.trim()).filter(Boolean), filename, notes: data.notes.join('\n') })
      : '';
    db.prepare(`INSERT INTO reports (site_id, period_start, period_end, period_label, pdf_path, sent_to, trigger_type, status, error, client_email)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?)`)
      .run(site.id, week.start, week.end, periodText, storedName, sentTo.join(', '), trigger, checkSummary(check, held), kept);
    if (trigger === 'scheduled' || !ownerCopy) rememberNotes(site, data, week);
    console.log(`[report] ${held ? 'HELD' : 'sent'} weekly rankings ${site.client_name} (${periodText}) → ${sentTo.length} recipient(s)${ownerCopy && !held ? ' [preview to owner]' : ''}`);
    return { ok: true, sentTo, periodText, warnings: data.warnings, held, check };
  } catch (err) {
    db.prepare(`INSERT INTO reports (site_id, period_start, period_end, period_label, sent_to, trigger_type, status, error)
                VALUES (?, ?, ?, ?, ?, ?, 'failed', ?)`)
      .run(site.id, week.start, week.end, periodText, site.contact_emails, trigger, err.message);
    console.error(`[report] FAILED weekly rankings ${site.client_name}: ${err.message}`);
    return { ok: false, error: err.message, periodText };
  }
}

export async function runReport(site, { trigger = 'scheduled', period, ownerOnly = false, toClient = false } = {}) {
  // A site on Weekly with key searches gets the one-page rankings report.
  // Two runs stay the full report: a fresh one a client asks for from
  // their dashboard, which is what that button promises, and any run for
  // a period that is not a Monday to Sunday week.
  if (isWeeklyRankings(site) && trigger !== 'requested' && (!period || isWeek(period))) {
    return runWeeklyReport(site, { trigger, period, ownerOnly, toClient });
  }
  const p = period || periodFor(site.report_frequency, trigger === 'scheduled' ? 'scheduled' : 'requested');
  const periodText = p.label || `${formatDate(p.start)} – ${formatDate(p.end)}`;
  try {
    const data = await gatherReportData(site, p.start, p.end);
    // Never send a client an empty report: search-only reports must have
    // at least some search presence to be worth anyone's inbox.
    const searchMeaningless = !data.search ||
      (!(data.search.summary?.impressions > 0) && !(data.search.summary?.clicks > 0));
    if (!data.ga4 && !data.clarity && searchMeaningless) {
      throw new Error(`No meaningful data for this period. ${data.warnings.join(' | ') || 'No sources configured or nothing recorded yet.'}`);
    }
    // Read the report before anyone else does (sensecheck.js). A report
    // that does not make sense is held: it goes to the owner only, with
    // the reason, until he releases it. His own "send" from the admin
    // console is that release, so a manual send is never held.
    const check = await senseCheck(data);
    const held = check.outcome === 'hold' && trigger !== 'manual';
    const pdf = await generateReportPdf(data);
    const filename = `${slug(site.client_name)}-report-${p.start}-to-${p.end}.pdf`;
    // Named before the email is written: the owner's copy carries a Send
    // button that points at this file.
    let storedName = `${site.id}-${Date.now()}-${filename}`;
    const sentTo = await sendReportEmail(site, data, pdf, periodText, filename, { check, held, ownerOnly, toClient, sendUrl: sendLink(storedName) });
    // Store the PDF for the admin download button only once the email has
    // gone: a failed send used to leave an orphaned file on the volume, and
    // a full disk must never turn a sent email into a 'failed' row (which
    // would make the scheduler send it again tomorrow).
    try {
      writeFileSync(join(config.reportsDir, storedName), pdf);
    } catch (e) {
      console.error(`[report] sent but could not store the PDF: ${e.message}`);
      storedName = '';
    }
    // The status column only allows 'sent' or 'failed' (and the table
    // must never be rebuilt), so a held report is a 'sent' row whose
    // recipients start with HELD and whose reason sits in the error text.
    // An owner-only copy keeps the client's version of the email beside
    // it, for the Send button to send later, word for word.
    const ownerCopy = sentTo.some(t => /^(HELD|TEST)→/.test(t));
    const kept = ownerCopy && storedName
      ? JSON.stringify({ ...clientEmail(site, data, periodText), to: site.contact_emails.split(',').map(e => e.trim()).filter(Boolean), filename })
      : '';
    db.prepare(`INSERT INTO reports (site_id, period_start, period_end, period_label, pdf_path, sent_to, trigger_type, status, error, client_email)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?)`)
      .run(site.id, p.start, p.end, periodText, storedName, sentTo.join(', '), trigger, checkSummary(check, held), kept);
    const previewed = sentTo.some(t => t.startsWith('TEST→'));
    console.log(`[report] ${held ? 'HELD' : 'sent'} ${site.client_name} (${periodText}) → ${sentTo.length} recipient(s)${previewed ? ' [preview to owner, site not live]' : ''}${held ? ` [${check.holds.length} reason(s)]` : ''}${check.swapped ? ' [analysis swapped to standard]' : ''}`);
    return { ok: true, sentTo, periodText, warnings: data.warnings, held, check };
  } catch (err) {
    db.prepare(`INSERT INTO reports (site_id, period_start, period_end, period_label, sent_to, trigger_type, status, error)
                VALUES (?, ?, ?, ?, ?, ?, 'failed', ?)`)
      .run(site.id, p.start, p.end, periodText, site.contact_emails, trigger, err.message);
    console.error(`[report] FAILED ${site.client_name}: ${err.message}`);
    return { ok: false, error: err.message, periodText };
  }
}

// PDF only — used by the admin "preview" button (no email, no record).
export async function previewReportPdf(site, period) {
  if (isWeeklyRankings(site) && (!period || isWeek(period))) {
    const week = period || lastFullWeek();
    return generateWeeklyPdf(await gatherWeeklyRankings(site, week.start, week.end));
  }
  const p = period || periodFor(site.report_frequency, 'requested');
  const data = await gatherReportData(site, p.start, p.end);
  return generateReportPdf(data);
}
