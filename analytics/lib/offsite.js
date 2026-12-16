// A nightly copy of the database kept somewhere that is not this app's
// own volume: a private bucket on any S3-style store (Backblaze B2,
// Cloudflare R2). The hourly backups sit on the same volume as the live
// database, so losing the volume loses them too. This copy survives that.
//
// Switched on by four environment variables; without them nothing runs:
//   BACKUP_S3_ENDPOINT  e.g. https://s3.eu-central-003.backblazeb2.com
//                       or   https://<account id>.r2.cloudflarestorage.com
//   BACKUP_S3_BUCKET    the bucket's name
//   BACKUP_S3_KEY_ID    an access key that can write to that bucket
//   BACKUP_S3_SECRET    its secret
// (BACKUP_S3_REGION only if the store needs one the address does not show.)
//
// One file per day of the month, pulse/pulse-db-day-DD.db.gz, so each
// night's copy replaces the one from a month before. About a month is
// kept with nothing to list or delete, and the key needs write access only.
import aws4 from 'aws4';
import { gzipSync } from 'zlib';
import { readFileSync, unlinkSync, mkdirSync } from 'fs';
import { join } from 'path';
import db, { getSetting, setSetting } from '../database.js';
import { config } from '../config.js';
import { todayISO } from './dates.js';
import { sendAlert } from './monitor.js';

export function offsiteConfig(env = process.env) {
  const endpoint = String(env.BACKUP_S3_ENDPOINT || '').trim().replace(/\/+$/, '');
  const bucket = String(env.BACKUP_S3_BUCKET || '').trim();
  const keyId = String(env.BACKUP_S3_KEY_ID || '').trim();
  const secret = String(env.BACKUP_S3_SECRET || '').trim();
  if (!endpoint || !bucket || !keyId || !secret) return null;
  const url = new URL(/^https?:\/\//.test(endpoint) ? endpoint : `https://${endpoint}`);
  const region = String(env.BACKUP_S3_REGION || '').trim() || url.hostname.match(/^s3[.-]([a-z0-9-]+)\./)?.[1] || 'auto';
  return { url, bucket, keyId, secret, region };
}

export async function putObject(cfg, key, body, contentType = 'application/octet-stream') {
  const path = `${cfg.url.pathname.replace(/\/+$/, '')}/${cfg.bucket}/${key}`;
  const signed = aws4.sign({ host: cfg.url.host, path, method: 'PUT', service: 's3', region: cfg.region, body, headers: { 'Content-Type': contentType } },
    { accessKeyId: cfg.keyId, secretAccessKey: cfg.secret });
  // fetch sets these two itself, to the same values that were signed.
  const { Host, 'Content-Length': _len, ...headers } = signed.headers;
  const res = await fetch(`${cfg.url.protocol}//${cfg.url.host}${path}`, { method: 'PUT', headers, body, signal: AbortSignal.timeout(5 * 60_000) });
  if (!res.ok) throw new Error(`the store answered ${res.status}: ${(await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)}`);
  return true;
}

// Once a day. Called nightly and again shortly after a restart, which is
// a second chance at a night that failed and a quick first copy on the
// day the variables are added. The owner is told the first time it works,
// and (once a day) whenever it does not.
export async function offsiteBackup({ now = new Date() } = {}) {
  const cfg = offsiteConfig();
  if (!cfg) return { skipped: 'not set up' };
  const day = todayISO();
  if (getSetting('offsite_backup_last') === day) return { skipped: 'already done today' };
  const tmpDir = join(config.dataDir, 'backups');
  mkdirSync(tmpDir, { recursive: true });
  const tmp = join(tmpDir, `offsite-${now.getTime()}.tmp`);
  const key = `pulse/pulse-db-day-${day.slice(8, 10)}.db.gz`;
  try {
    await db.backup(tmp);
    const body = gzipSync(readFileSync(tmp));
    await putObject(cfg, key, body, 'application/gzip');
    setSetting('offsite_backup_last', day);
    console.log(`[offsite] database copied to ${cfg.bucket}/${key} (${Math.round(body.length / 1024)} KB)`);
    await sendAlert('offsite-backup-first', 'Pulse: the off-site backup is working',
      [`Tonight's copy of the Pulse database is in the bucket "${cfg.bucket}" as ${key}.`, '',
        'A copy goes there every night and about a month of them is kept. You will only hear about this again if a night fails.'].join('\n'), { once: true }).catch(() => {});
    return { ok: true, key, bytes: body.length };
  } catch (err) {
    console.error(`[offsite] backup failed: ${err.message}`);
    await sendAlert('offsite-backup-failed', 'Pulse: the off-site backup did not work',
      ['The nightly copy of the Pulse database could not be put in the off-site bucket.', '', `Why: ${String(err.message).slice(0, 400)}`, '',
        'The hourly backups on the Pulse volume are not affected. Pulse tries again tomorrow night and after any restart.'].join('\n')).catch(() => {});
    return { ok: false, error: err.message };
  } finally {
    try { unlinkSync(tmp); } catch { /* never written */ }
  }
}
