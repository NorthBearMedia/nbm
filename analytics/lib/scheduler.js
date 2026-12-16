// Background jobs:
//  · hourly  — send any reports whose next_report_at has passed
//  · 03:40   — snapshot yesterday's Microsoft Clarity numbers for every site
// Times run in the configured timezone (default Europe/London).
import cron from 'node-cron';
import { readdirSync, statSync, unlinkSync } from 'fs';
import { join } from 'path';
import db, { backupDatabase, getSetting, setSetting } from '../database.js';
import { config } from '../config.js';
import { runReport } from './reporter.js';
import { syncSite, shareTokens, findProjectsFromTokens, joinSharedIfEmpty } from './clarity.js';
import { nextRunAt, addDays, todayISO } from './dates.js';
import { runRound, runDailyChecks, ensureFeedToken } from './monitor.js';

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
    }
  }
  return due.length;
}

export async function syncAllClarity() {
  try { findProjectsFromTokens(); shareTokens(); joinSharedIfEmpty(); } catch (err) { console.error(`[clarity] matching sites to projects failed: ${err.message}`); }
  const sites = db.prepare(`SELECT * FROM sites WHERE active = 1 AND clarity_api_token != ''`).all();
  let synced = 0;
  for (const site of sites) {
    try {
      const r = await syncSite(site);
      if (r.synced) synced += r.sites || 1;
    } catch (err) {
      console.error(`[clarity] sync failed for ${site.client_name}: ${err.message}`);
    }
  }
  if (synced) console.log(`[clarity] snapshotted ${synced} site(s)`);
  return synced;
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
  cron.schedule('5 * * * *', () => sendDueReports().catch(e => console.error('[scheduler]', e)), { timezone: config.timezone, noOverlap: true });
  // Clarity's API only exposes yesterday, so a day the 03:40 run is missed
  // (redeploy, API blip) would be a permanent hole — the 13:40 pass and the
  // boot catch-up are second and third chances at the same snapshot.
  cron.schedule('40 3 * * *', () => syncAllClarity().catch(e => console.error('[clarity]', e)), { timezone: config.timezone, noOverlap: true });
  cron.schedule('40 13 * * *', () => syncAllClarity().catch(e => console.error('[clarity]', e)), { timezone: config.timezone, noOverlap: true });
  setTimeout(() => syncAllClarity().catch(e => console.error('[clarity]', e)), 15_000);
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
  console.log(`[scheduler] running (timezone ${config.timezone}) — reports hourly, Clarity 03:40+13:40, DB backup hourly`);
  console.log('[monitor] site monitoring every 5 minutes, certificate and domain dates daily at 04:10');
  console.log('[google-watch] owner email at 08:00 on weekdays');
}
