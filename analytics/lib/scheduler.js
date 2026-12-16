// Background jobs:
//  · hourly  — send any reports whose next_report_at has passed
//  · 00:05   — snapshot yesterday's Microsoft Clarity numbers for every site
//              (again at 00:40 and 01:15 in case the first try failed)
// Times run in the configured timezone (default Europe/London).
import cron from 'node-cron';
import { readdirSync, statSync, unlinkSync } from 'fs';
import { join } from 'path';
import db, { backupDatabase, getSetting, setSetting } from '../database.js';
import { config } from '../config.js';
import { runReport, sendLink } from './reporter.js';
import { syncSite, shareTokens, findProjectsFromTokens, joinSharedIfEmpty } from './clarity.js';
import { nextRunAt, addDays, todayISO } from './dates.js';
import { runRound, runDailyChecks, ensureFeedToken, sendAlert } from './monitor.js';
import { getAppUrl } from './runtime-config.js';

function nowStamp() {
  // "YYYY-MM-DD HH:mm" in the configured timezone — same format as next_report_at
  const d = new Date();
  const date = d.toLocaleDateString('en-CA', { timeZone: config.timezone });
  const time = d.toLocaleTimeString('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit' });
  return `${date} ${time}`;
}

// Give sites a first schedule, and repair any that lost one.
export function initialiseSchedules() {
  const sites = db.prepare(`SELECT * FROM sites WHERE active = 1 AND report_frequency != 'none' AND (next_report_at IS NULL OR next_report_at = '')`).all();
  for (const site of sites) {
    db.prepare('UPDATE sites SET next_report_at = ? WHERE id = ?').run(nextRunAt(site.report_frequency), site.id);
  }
  // One-shot repair: schedules stamped under the old timing (1st/Monday)
  // move to the new lag-aware dates (3rd/Wednesday) — including any date
  // stuck in the past on sites that had no contact email.
  if (getSetting('schedule_repair_v1_done') !== 'true') {
    const all = db.prepare(`SELECT * FROM sites WHERE report_frequency != 'none' AND next_report_at IS NOT NULL`).all();
    for (const site of all) {
      db.prepare('UPDATE sites SET next_report_at = ? WHERE id = ?').run(nextRunAt(site.report_frequency), site.id);
    }
    setSetting('schedule_repair_v1_done', 'true');
  }
}

// ── Telling the owner when a report goes wrong ──────────────────────────
// An alert is written down before it is emailed, so one that cannot be
// sent (the mailbox being down is a common reason a report fails) is not
// lost: every hourly run tries again to send whatever is still waiting.
// Each alert has its own key and goes out once.
function waitingAlerts() {
  try { return JSON.parse(getSetting('report_alerts_pending') || '[]'); } catch { return []; }
}
export async function flushOwnerAlerts() {
  const left = [];
  for (const a of waitingAlerts()) {
    try { await sendAlert(a.key, a.subject, a.text, { once: true }); }
    catch (e) { left.push(a); console.error(`[alerts] could not email "${a.subject}": ${e.message}`); }
  }
  setSetting('report_alerts_pending', JSON.stringify(left.slice(-50)));
  return left.length;
}
export async function tellOwner(key, subject, lines) {
  setSetting('report_alerts_pending', JSON.stringify([...waitingAlerts().filter(a => a.key !== key), { key, subject, text: lines.join('\n') }]));
  return flushOwnerAlerts();
}

// One email a day listing every held report that is still waiting. A
// report is left off once it is released, or once a later report for the
// same site has gone to the client. A report held today is left for
// tomorrow: its own email has only just arrived. Called on every hourly
// run from 08:00; sendAlert lets it through once a day, so a morning when
// the mailbox is down still gets its reminder later that day.
export function heldReports() {
  return db.prepare(`SELECT r.id, r.pdf_path, r.period_label, r.sent_to, r.error, r.created_at, s.client_name
    FROM reports r JOIN sites s ON s.id = r.site_id
    WHERE r.status = 'sent' AND r.sent_to LIKE 'HELD→%' AND s.active = 1 AND date(r.created_at) < date('now')
      AND NOT EXISTS (SELECT 1 FROM reports n WHERE n.site_id = r.site_id AND n.id > r.id AND n.status = 'sent'
        AND n.sent_to NOT LIKE 'HELD→%' AND n.sent_to NOT LIKE 'TEST→%')
    ORDER BY r.created_at`).all();
}
export async function sendHeldReminder() {
  const held = heldReports();
  if (!held.length) return { sent: false, reason: 'nothing held' };
  const lines = [held.length === 1 ? 'One report is held and has not gone to the client:' : `${held.length} reports are held and have not gone to their clients:`, ''];
  for (const r of held) {
    const days = Math.max(1, Math.floor((Date.now() - Date.parse(`${r.created_at.replace(' ', 'T')}Z`)) / 86400_000));
    const url = r.pdf_path ? sendLink(r.pdf_path) : '';
    lines.push(`${r.client_name} (${r.period_label})`,
      `Held ${days} day${days === 1 ? '' : 's'} ago. Would go to ${r.sent_to.replace(/HELD→/g, '')}.`);
    if (r.error) lines.push(`Why: ${String(r.error).slice(0, 300)}`);
    lines.push(url ? `Send it: ${url}` : 'Send it from Pulse: open the site, then History.', '');
  }
  lines.push('This reminder comes once a day until each report is sent, or a newer report for that site goes to the client.');
  // The alert's name carries today's date, so each day is its own alert:
  // one reminder today (however many hourly runs call this), and another
  // tomorrow, for as long as anything is still held.
  return sendAlert(`held-reminder:${todayISO()}`, held.length === 1 ? `HELD REPORT still waiting: ${held[0].client_name}` : `${held.length} HELD REPORTS still waiting`, lines.join('\n'), { once: true });
}

// The hourly run: reports that are due, then any alert still waiting, then
// the day's reminder of held reports. A fault in the run itself is told to
// the owner too, once a day.
export async function hourlyRun() {
  try {
    await sendDueReports();
  } catch (e) {
    console.error('[scheduler]', e);
    await tellOwner(`scheduler-crash:${todayISO()}`, 'Pulse: the report scheduler hit a fault',
      ['The hourly run that sends scheduled reports stopped with an error, so reports due this hour may not have gone.', '',
        `Error: ${String(e?.message || e).slice(0, 500)}`, '', 'It runs again next hour. If this keeps arriving, it needs looking at.']).catch(() => {});
  }
  await flushOwnerAlerts().catch(e => console.error('[alerts]', e.message));
  if (Number(nowStamp().slice(11, 13)) >= 8) await sendHeldReminder().catch(e => console.error(`[alerts] held reminder not sent: ${e.message}`));
}

export async function sendDueReports() {
  const now = nowStamp();
  // Sites without a contact email can't receive anything — skip rather
  // than logging a failure every cycle (covers bulk-imported sites that
  // haven't been finished off yet).
  const due = db.prepare(`SELECT * FROM sites WHERE active = 1 AND report_frequency != 'none' AND contact_emails != '' AND next_report_at IS NOT NULL AND next_report_at <= ?`).all(now);
  for (const site of due) {
    // Advance the schedule first so a crash mid-send can't cause an email storm.
    db.prepare('UPDATE sites SET next_report_at = ? WHERE id = ?').run(nextRunAt(site.report_frequency), site.id);
    const result = await runReport(site, { trigger: 'scheduled' });
    // Failed (no data yet, SMTP down, bad address…)? Retry tomorrow morning
    // instead of skipping a whole period — but only a few times: after 4
    // failures in a week, park it at the next natural date so a broken site
    // can't fail-and-retry daily forever. Failures stay visible in the
    // admin console (Connections panel + setup status).
    if (!result.ok) {
      const failsThisWeek = db.prepare(`SELECT COUNT(*) AS n FROM reports WHERE site_id = ? AND status = 'failed' AND trigger_type = 'scheduled' AND created_at > datetime('now', '-7 day')`).get(site.id).n;
      if (failsThisWeek < 4) {
        const tomorrow = `${addDays(todayISO(), 1)} 07:00`;
        db.prepare('UPDATE sites SET next_report_at = ? WHERE id = ?').run(tomorrow, site.id);
        console.log(`[scheduler] ${site.client_name}: failed (${failsThisWeek + 1} this week) — will retry ${tomorrow}`);
      } else {
        console.log(`[scheduler] ${site.client_name}: failed ${failsThisWeek} times this week — parked until next scheduled date`);
      }
      // Tell the owner now. Before this, a failed report showed only in
      // the admin console.
      const next = db.prepare('SELECT next_report_at FROM sites WHERE id = ?').get(site.id)?.next_report_at || '';
      const row = db.prepare(`SELECT id FROM reports WHERE site_id = ? AND status = 'failed' ORDER BY id DESC LIMIT 1`).get(site.id);
      const base = getAppUrl();
      await tellOwner(`report-failed:${row?.id || `${site.id}:${now}`}`, `REPORT FAILED: ${site.client_name} (${result.periodText || 'scheduled report'})`, [
        `The scheduled report for ${site.client_name} did not send. Nothing has gone to ${site.contact_emails}.`, '',
        `Why: ${String(result.error || 'no reason was given').slice(0, 600)}`, '',
        failsThisWeek < 4
          ? `Pulse will try again on ${next}. This is failure ${failsThisWeek} of 4 this week.`
          : `It has now failed ${failsThisWeek} times this week, so Pulse has stopped retrying. The next try is the normal date, ${next}. To send it sooner, fix the cause and send it from the site's card in Pulse.`,
        ...(base ? ['', `Pulse: ${base}`] : []),
      ]).catch(e => console.error(`[alerts] ${e.message}`));
    }
  }
  return due.length;
}

// `force` (the admin's "Sync Clarity" button) also pulls outside the
// window just after midnight; see syncSite for what that stores.
export async function syncAllClarity({ force = false } = {}) {
  try { findProjectsFromTokens(); shareTokens(); joinSharedIfEmpty(); } catch (err) { console.error(`[clarity] matching sites to projects failed: ${err.message}`); }
  const sites = db.prepare(`SELECT * FROM sites WHERE active = 1 AND clarity_api_token != ''`).all();
  let synced = 0, approximate = false;
  for (const site of sites) {
    try {
      const r = await syncSite(site, new Date(), { force });
      if (r.approximate) approximate = true;
      if (r.synced) synced += r.sites || 1;
    } catch (err) {
      console.error(`[clarity] sync failed for ${site.client_name}: ${err.message}`);
    }
  }
  if (synced) console.log(`[clarity] snapshotted ${synced} site(s)${approximate ? ' (forced outside the midnight window: last 24 hours, marked approximate)' : ''}`);
  return force ? { synced, approximate } : synced;
}

// Delete stored PDFs that no report row refers to (left behind by sends
// that failed part way, before the PDF was written last). Every PDF a
// report row points at is kept. A file written in the last hour is left
// alone in case its row is still being written.
export function pruneOrphanReports() {
  const referenced = new Set(db.prepare("SELECT pdf_path FROM reports WHERE pdf_path != ''").all().map(r => r.pdf_path));
  let removed = 0;
  for (const f of readdirSync(config.reportsDir)) {
    if (!f.endsWith('.pdf') || referenced.has(f)) continue;
    const full = join(config.reportsDir, f);
    if (Date.now() - statSync(full).mtimeMs < 60 * 60_000) continue;
    unlinkSync(full);
    removed++;
  }
  if (removed) console.log(`[reports] removed ${removed} orphaned PDF(s)`);
  return removed;
}

export function startScheduler() {
  initialiseSchedules();
  cron.schedule('5 * * * *', () => hourlyRun().catch(e => console.error('[scheduler]', e)), { timezone: config.timezone, noOverlap: true });
  // Clarity only answers "the last 24 hours from now", so the pull is made
  // just after midnight, when that IS yesterday (see nearMidnight in
  // clarity.js). 00:40 and 01:15 are second and third chances at the same
  // snapshot; a pull at any other time of day is not stored, and a night
  // missed altogether is recovered the next night from the 48-hour export.
  for (const at of ['5 0', '40 0', '15 1']) {
    cron.schedule(`${at} * * *`, () => syncAllClarity().catch(e => console.error('[clarity]', e)), { timezone: config.timezone, noOverlap: true });
  }
  // Hourly rolling database backups (kept: last 48) + one shortly after boot.
  cron.schedule('50 * * * *', () => backupDatabase().catch(e => console.error('[backup]', e))
    .then(() => { try { pruneOrphanReports(); } catch (e) { console.error('[reports]', e.message); } }), { timezone: config.timezone, noOverlap: true });
  setTimeout(() => backupDatabase('boot').catch(e => console.error('[backup]', e)), 30_000);
  // A nightly copy to a bucket outside this volume (lib/offsite.js). Does
  // nothing until the BACKUP_S3_* variables are set.
  const offsite = async () => { const { offsiteBackup } = await import('./offsite.js'); return offsiteBackup(); };
  cron.schedule('20 2 * * *', () => offsite().catch(e => console.error('[offsite]', e.message)), { timezone: config.timezone, noOverlap: true });
  setTimeout(() => offsite().catch(e => console.error('[offsite]', e.message)), 5 * 60_000);
  // Website monitoring: every site's homepage every five minutes, and the
  // certificate and domain dates once a day. The first round waits for
  // the app to settle after boot; the daily pass runs once per calendar
  // day however many times Pulse restarts.
  ensureFeedToken();
  cron.schedule('*/5 * * * *', () => runRound().catch(e => console.error('[monitor]', e.message)), { timezone: config.timezone, noOverlap: true });
  cron.schedule('10 4 * * *', () => runDailyChecks().catch(e => console.error('[monitor-daily]', e.message)), { timezone: config.timezone, noOverlap: true });
  // Site health scores: top up any older than six days, once a day, so
  // dashboards always have one (they only ever read the cache).
  const psi = async () => {
    const { refreshStaleScores } = await import('./pagespeed.js');
    const domains = db.prepare("SELECT domain FROM sites WHERE active = 1 AND domain != ''").all()
      .map(r => r.domain.toLowerCase().replace(/^www\./, ''));
    return refreshStaleScores(domains);
  };
  cron.schedule('25 5 * * *', () => psi().catch(e => console.error('[psi]', e.message)), { timezone: config.timezone, noOverlap: true });
  setTimeout(() => psi().catch(e => console.error('[psi]', e.message)), 180_000);
  // Pulse's own health check of every live site, once a day and shortly
  // after boot, so reports and dashboards always have one to show.
  const siteChecks = async () => { const { runAllSiteChecks } = await import('./sitecheck.js'); return runAllSiteChecks(); };
  cron.schedule('35 4 * * *', () => siteChecks().catch(e => console.error('[sitecheck]', e.message)), { timezone: config.timezone, noOverlap: true });
  setTimeout(() => siteChecks().catch(e => console.error('[sitecheck]', e.message)), 150_000);
  // True ranks: each key search of each site on the weekly rankings
  // report is looked up on Google once a day, early, so the 08:00 email
  // has them. The 07:25 run picks up any that failed (if the first run is
  // still going it waits for it, then runs). Nothing runs without a
  // Bright Data key in Settings, and a search already checked today is
  // skipped.
  const rankChecks = async () => { const { runRankChecks } = await import('./rank-check.js'); return runRankChecks(); };
  cron.schedule('40 6 * * *', () => rankChecks().catch(e => console.error('[rank-check]', e.message)), { timezone: config.timezone, noOverlap: true });
  cron.schedule('25 7 * * *', () => rankChecks().catch(e => console.error('[rank-check]', e.message)), { timezone: config.timezone, noOverlap: true });
  // The Google watch: one short email to the owner at 08:00 on weekdays,
  // for the sites on the weekly rankings report. If Google cannot be read
  // or the email cannot be sent at 08:00, the 08:30 run tries again and
  // sends whatever it then has. A restart later in the working day sends
  // it if it has not gone yet. Once it has gone, nothing sends it again
  // that day.
  const googleWatch = async ({ lastTry = true } = {}) => {
    const { sendGoogleWatch } = await import('./google-watch.js');
    return sendGoogleWatch({ lastTry });
  };
  cron.schedule('0 8 * * 1-5', () => googleWatch({ lastTry: false }).catch(e => console.error('[google-watch]', e.message)), { timezone: config.timezone, noOverlap: true });
  cron.schedule('30 8 * * 1-5', () => googleWatch().catch(e => console.error('[google-watch]', e.message)), { timezone: config.timezone, noOverlap: true });
  // After a restart: whatever ranks today is still missing are looked up
  // first, so that if the email is still to go it carries them. The email
  // does not wait more than twenty minutes for them, and whether it is
  // due is settled before the wait, so a restart at ten to six still
  // sends it.
  setTimeout(async () => {
    const { isWatchDay } = await import('./google-watch.js');
    const due = isWatchDay();
    const ranks = rankChecks().catch(e => console.error('[rank-check]', e.message));
    await Promise.race([ranks, new Promise(r => setTimeout(r, 20 * 60_000))]);
    if (due) googleWatch().catch(e => console.error('[google-watch]', e.message));
  }, 120_000);
  setTimeout(() => runRound().catch(e => console.error('[monitor]', e.message)), 20_000);
  setTimeout(() => runDailyChecks().catch(e => console.error('[monitor-daily]', e.message)), 90_000);
  console.log(`[scheduler] running (timezone ${config.timezone}) — reports hourly, Clarity 00:05 (retries 00:40, 01:15), DB backup hourly`);
  console.log('[monitor] site monitoring every 5 minutes, certificate and domain dates daily at 04:10');
  console.log('[google-watch] owner email at 08:00 on weekdays');
}
