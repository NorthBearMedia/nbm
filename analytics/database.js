import Database from 'better-sqlite3';
import { randomBytes, createHmac, createCipheriv, createDecipheriv } from 'crypto';
import { existsSync, mkdirSync, readdirSync, unlinkSync } from 'fs';
import { join } from 'path';
import { config } from './config.js';

// A brand-new database file is normal on first install but alarming any
// time after — a detached Railway volume silently presents as a fresh
// install. Surfaced in the admin console via setup-status.
export const freshDatabase = !existsSync(config.dbPath);

const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS sites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_name TEXT NOT NULL,
    contact_name TEXT DEFAULT '',
    contact_emails TEXT NOT NULL DEFAULT '',
    domain TEXT NOT NULL DEFAULT '',
    ga4_property_id TEXT DEFAULT '',
    ga4_measurement_id TEXT DEFAULT '',
    gsc_site_url TEXT DEFAULT '',
    clarity_project_id TEXT DEFAULT '',
    clarity_api_token TEXT DEFAULT '',
    report_frequency TEXT NOT NULL DEFAULT 'monthly'
      CHECK(report_frequency IN ('weekly', 'monthly', 'quarterly', 'none')),
    next_report_at TEXT,
    dashboard_token TEXT NOT NULL UNIQUE,
    active INTEGER NOT NULL DEFAULT 1,
    notes TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS clarity_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER NOT NULL,
    snapshot_date TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(site_id, snapshot_date),
    FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER NOT NULL,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    period_label TEXT NOT NULL DEFAULT '',
    pdf_path TEXT NOT NULL DEFAULT '',
    sent_to TEXT NOT NULL DEFAULT '',
    trigger_type TEXT NOT NULL DEFAULT 'scheduled'
      CHECK(trigger_type IN ('scheduled', 'requested', 'manual')),
    status TEXT NOT NULL DEFAULT 'sent'
      CHECK(status IN ('sent', 'failed')),
    error TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_snapshots_site_date ON clarity_snapshots(site_id, snapshot_date);
  CREATE INDEX IF NOT EXISTS idx_reports_site ON reports(site_id, created_at);

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now'))
  );
`);

// Website monitoring (lib/monitor.js). Kept small on purpose: one summary
// row per site per day and one row per incident. Never a row per check.
db.exec(`
  CREATE TABLE IF NOT EXISTS monitor_daily (
    site_id INTEGER NOT NULL,
    day TEXT NOT NULL,
    checks INTEGER NOT NULL DEFAULT 0,
    failures INTEGER NOT NULL DEFAULT 0,
    ms_total INTEGER NOT NULL DEFAULT 0,
    ms_count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (site_id, day),
    FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS monitor_incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    reason TEXT NOT NULL DEFAULT '',
    status_code INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_monitor_incidents_site ON monitor_incidents(site_id, id);

  -- "What we did this month": work North Bear did for a client, logged by
  -- the owner and shown in that client's report beside the results.
  CREATE TABLE IF NOT EXISTS work_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER NOT NULL,
    done_on TEXT NOT NULL,
    title TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_work_log_site ON work_log(site_id, done_on);
`);

// True ranks (lib/rank-check.js): where a site sits in Google's results
// for a key search on a given day, looked up once a day. position is
// empty when the site was not in the results read; depth is how many
// results were read. ticket is Bright Data's reference for a search that
// was still running when a try gave up, so the next try can collect it
// and not pay for it twice. One row per site, search and day.
db.exec(`
  CREATE TABLE IF NOT EXISTS rank_checks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER NOT NULL,
    keyword TEXT NOT NULL,
    checked_on TEXT NOT NULL,
    position INTEGER,
    depth INTEGER NOT NULL DEFAULT 0,
    url TEXT,
    status TEXT NOT NULL DEFAULT 'ok',
    error TEXT,
    ticket TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE (site_id, keyword, checked_on),
    FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
  );
`);

// ─── Lightweight idempotent migrations ───────────────────────────
function addColumnIfMissing(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
addColumnIfMissing('sites', 'fathom_site_id', "TEXT DEFAULT ''");
addColumnIfMissing('sites', 'target_keywords', "TEXT DEFAULT ''");
// Per-site Live holdback: 1 = reports for this site go only to the owner
// even when the global delivery mode is Live. (Legacy — superseded by
// delivery_live below; kept so no migration is destructive.)
addColumnIfMissing('sites', 'delivery_hold', 'INTEGER NOT NULL DEFAULT 0');
// Per-site LIVE switch — the authoritative delivery control. 0 (default) =
// reports are produced but delivered to the OWNER only, as a preview.
// 1 = this one site sends to its actual client. The owner flips each site
// Live himself, from its card, when he's happy — nothing reaches a client
// without a deliberate per-site click.
addColumnIfMissing('sites', 'delivery_live', 'INTEGER NOT NULL DEFAULT 0');
// Monitoring flags. paused = skip every check while the owner moves the
// site. hidden_ok = this site is meant to be hidden from Google, so a
// noindex tag is not a problem.
addColumnIfMissing('sites', 'monitor_paused', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfMissing('sites', 'monitor_hidden_ok', 'INTEGER NOT NULL DEFAULT 0');
// Show the uptime score on this site's client dashboard and PDF. On by
// default; the owner can switch it off per site in the Uptime view. It is
// still never shown until there are 14 well measured days in the period.
addColumnIfMissing('sites', 'uptime_in_reports', 'INTEGER NOT NULL DEFAULT 1');
// The email a client would have received, kept beside a report that went
// to the owner only (a preview or a held report). The Send button in the
// owner's copy sends exactly this, so the client gets what the owner read
// and not a fresh rewrite of it.
addColumnIfMissing('reports', 'client_email', "TEXT DEFAULT ''");
// "What we did this week", written by the owner for a site on the weekly
// rankings report: one item per line, printed as written.
addColumnIfMissing('sites', 'weekly_notes', "TEXT DEFAULT ''");
// The day enquiry counting (the Fathom events) was switched on for a
// site, as YYYY-MM-DD. Blank means not written down: the weekly report
// then goes by the first enquiry Fathom recorded, as it always has.
addColumnIfMissing('sites', 'enquiry_since', "TEXT DEFAULT ''");
// The ticket column is in the table's definition above; this adds it to a
// rank_checks table made before the column existed.
addColumnIfMissing('rank_checks', 'ticket', 'TEXT');

export function newDashboardToken() {
  return randomBytes(24).toString('hex');
}

// Rolling online backups (safe under WAL via better-sqlite3's backup API):
// hourly copies into <dataDir>/backups, keeping the most recent 48. The
// single SQLite file holds every token, keyword and report record — this
// is the difference between a bad hour and a bad month.
const backupsDir = join(config.dataDir, 'backups');
export async function backupDatabase(prefix = 'hourly') {
  mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  await db.backup(join(backupsDir, `${prefix}-${stamp}.db`));
  const old = readdirSync(backupsDir).filter(f => f.startsWith(prefix + '-') && f.endsWith('.db')).sort();
  while (old.length > 48) unlinkSync(join(backupsDir, old.shift()));
  return true;
}

// ─── Secrets at rest ─────────────────────────────────────────────
// Keys and passwords saved through Settings used to sit in this database
// as plain text, and so in every backup of it. With PULSE_SECRET_KEY set
// in the environment (never on the volume) they are stored encrypted, and
// only getSetting / openSecret turn them back. Without it Pulse runs as
// before and Settings says so.
//
// A stored secret reads "enc:v1:" + base64(iv, tag, ciphertext), AES-256
// in GCM mode. The iv is made from the secret itself, so the same secret
// always stores as the same text: clarity.js compares and groups Clarity
// tokens inside SQL and that keeps working on the stored form.
const SECRET_SETTINGS = new Set(['google_service_account_json', 'smtp_pass', 'anthropic_api_key', 'hostinger_api_token',
  'fathom_api_token', 'pagespeed_api_key', 'brightdata_api_key', 'session_secret', 'release_secret', 'inject_script_token', 'monitor_feed_token']);
const isSecretSetting = key => SECRET_SETTINGS.has(key) || key.startsWith('clarity_token_before_sharing_');
const SEALED = 'enc:v1:';
const CHECK_TEXT = 'north bear pulse';
const masterKey = String(process.env.PULSE_SECRET_KEY || '').trim();
if (masterKey && masterKey.length < 32) console.error('[secrets] PULSE_SECRET_KEY is shorter than 32 characters, so it is not being used. Stored secrets are NOT encrypted.');
const encKey = masterKey.length >= 32 ? createHmac('sha256', masterKey).update('pulse-secrets-enc').digest() : null;
const ivKey = encKey && createHmac('sha256', masterKey).update('pulse-secrets-iv').digest();

export function openSecret(stored) {
  const text = String(stored ?? '');
  if (!text.startsWith(SEALED)) return text;
  if (!encKey) return '';
  try {
    const raw = Buffer.from(text.slice(SEALED.length), 'base64url');
    const d = createDecipheriv('aes-256-gcm', encKey, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch { return ''; }
}

// 'off'    no key set, nothing encrypted.
// 'on'     secrets are stored encrypted.
// 'locked' this database holds encrypted secrets and the key is missing
//          or is not the one they were stored with. They read as blank,
//          and no secret is written until the right key is back, so a
//          wrong key can never overwrite what the right one could open.
const checkRow = db.prepare("SELECT value FROM settings WHERE key = 'secrets_check'").get()?.value || '';
const secrets = checkRow ? (openSecret(checkRow) === CHECK_TEXT ? 'on' : 'locked') : (encKey ? 'on' : 'off');
export const secretsState = () => secrets;
if (secrets === 'locked') console.error('[secrets] PULSE_SECRET_KEY is missing or is not the key this database was encrypted with. Saved keys and passwords cannot be read until it is put right.');

export function sealSecret(plain) {
  const text = String(plain ?? '');
  if (secrets !== 'on' || !text || text.startsWith(SEALED)) return text;
  const iv = createHmac('sha256', ivKey).update(text).digest().subarray(0, 12);
  const c = createCipheriv('aes-256-gcm', encKey, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return SEALED + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

export function getSetting(key) {
  const value = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
  return value !== null && isSecretSetting(key) ? openSecret(value) : value;
}

export function setSetting(key, value) {
  if (isSecretSetting(key)) {
    if (secrets === 'locked') { console.error(`[secrets] ${key} was not saved: the secret key is missing or wrong`); return; }
    value = sealSecret(value);
  }
  db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .run(key, String(value ?? ''));
}

// First boot with the key: encrypt what is already stored. A backup is
// taken first (it rolls off with the hourly ones, so no plain copy is
// kept for good). Values change form only; no row or column is removed.
if (secrets === 'on') {
  const settings = db.prepare("SELECT key, value FROM settings WHERE value != '' AND value NOT LIKE 'enc:v1:%'").all().filter(r => isSecretSetting(r.key));
  const tokens = db.prepare("SELECT id, clarity_api_token AS token FROM sites WHERE clarity_api_token != '' AND clarity_api_token NOT LIKE 'enc:v1:%'").all();
  if (settings.length || tokens.length) {
    await backupDatabase();
    db.pragma('secure_delete = ON');
    db.transaction(() => {
      for (const r of settings) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(sealSecret(r.value), r.key);
      for (const t of tokens) db.prepare('UPDATE sites SET clarity_api_token = ? WHERE id = ?').run(sealSecret(t.token), t.id);
    })();
    console.log(`[secrets] encrypted ${settings.length} saved setting(s) and ${tokens.length} Clarity token(s)`);
  }
  if (!checkRow) db.prepare("INSERT INTO settings (key, value) VALUES ('secrets_check', ?)").run(sealSecret(CHECK_TEXT));
}

export default db;
