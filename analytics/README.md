# North Bear Pulse 🐻📈

Automated client analytics for North Bear Media. One small app that:

- pulls **Google Analytics 4** (visits, visitors, pages, traffic sources),
  **Google Search Console** (rankings, search clicks) and **Microsoft
  Clarity** (how people actually use the site) for every client website
- gives every client their own **live dashboard** via a private link — no
  logins, no passwords for them to forget
- emails every client a **branded A4 PDF report** on their chosen schedule
  (weekly / monthly / quarterly), and lets them **request a fresh report**
  any time with one click
- sets itself up: a built-in **setup wizard**, **auto-discovery** of your
  Google properties, **auto-detection** of tags already installed on each
  website, and **bulk import** of all your clients in one click

Run `npm run sample-report` to see the PDF with demo data (writes
`data/sample-report.pdf`) — no setup needed.

---

## Getting it running (the short version)

The app configures itself from the browser. The only thing it can't do
alone is type your passwords for you. Total hands-on time: **~20 minutes,
once** — then it runs itself forever.

### 1. Deploy (5 min)

**Railway** (same as the other NBM apps): New service → this repo →
set *Root Directory* to `analytics` → add **one environment variable**:

```
ADMIN_PASSWORD = something-long-and-private
```

Optional: `SESSION_SECRET` (any long random string) pins the key that
signs admin login cookies. Without it Pulse generates one on first boot
and keeps it in the database on the volume. Changing it signs every
browser out.

Recommended: `PULSE_SECRET_KEY` (a random string of 32 or more
characters). With it set, the keys and passwords saved in Settings (the
Google key, the email password, Anthropic, Hostinger, Fathom, PageSpeed
and Bright Data keys, Clarity tokens) are stored encrypted in the
database and in every backup of it. Keep a copy in a password manager:
without the same key those saved values cannot be read and have to be
entered again.

…and **attach a Volume** mounted at `/data` with env `DATA_DIR=/data`
(without it the database and PDFs are wiped on each deploy). Railway
gives you a URL — open it, log in.

Recommended: an off-site backup. Set `BACKUP_S3_ENDPOINT`,
`BACKUP_S3_BUCKET`, `BACKUP_S3_KEY_ID` and `BACKUP_S3_SECRET` (a private
bucket on Backblaze B2 or Cloudflare R2) and Pulse copies its database
there every night at 02:20, keeping about a month. The hourly backups
live on the same volume as the database, so this is the copy that
survives losing the volume. See `lib/offsite.js`.

A Dockerfile is included, so a Hostinger VPS (or anything that runs
Docker or Node 20+) works exactly the same way.

### 2. First run — it's already going

On first boot the app **creates North Bear Media as customer #1**
(norton@northbearmedia.co.uk, monthly reports) and immediately scans
northbearmedia.co.uk for installed GA4/Clarity tags. The admin console
opens with a 3-step wizard:

1. **Email** — type in the mailbox reports are sent from. Live reports go
   out from `norton@northbearmedia.co.uk`. The wizard sends you a real test
   email so you *know* it works.
2. **Google** — four clicks in Google Cloud (the wizard links you to the
   exact pages): create a free project, enable 3 APIs, create a "service
   account" robot, download its key file, paste it into the wizard. Then
   grant the robot's email (shown with a copy button) **Viewer** access in
   GA4 and Search Console. Granting at GA4 *account* level covers every
   client property in that account in one go.
3. **Wire up sites** — hit **⚡ Auto-connect all sites**. The app matches
   every site to its GA4 property and Search Console entry by domain and
   fills in all the IDs itself. **Scan my Google account** also lists any
   client properties not in Pulse yet — tick them and import all 20 in
   one click (each just needs the client's email added before its
   reports start sending).

**Optional:** Microsoft Clarity per site — auto-connect detects the
project ID if Clarity is installed; you only paste the API token
(clarity.microsoft.com → project → Settings → Data Export → Generate
token). Clarity's API only answers "the last 24 hours from now", so Pulse
snapshots just after midnight UK time (00:05, with retries at 00:40 and
01:15) to store real calendar days. The Clarity section fills up from the
day you connect it.

### Your actual to-do list

- [ ] Deploy with `ADMIN_PASSWORD` (+ volume) and open the app
- [ ] Wizard step 1: enter a Hostinger mailbox → test email arrives
- [ ] Wizard step 2: Google Cloud robot (~10 min) + grant it access
- [ ] Wizard step 3: two clicks (auto-connect, import)
- [ ] Per client, when ready: add their email + frequency (and optionally
      a Clarity token)

Everything else — fetching data, building PDFs, emailing on schedule,
handling "send me a fresh report" requests — is automatic.

---

## How reports go out

- **Weekly** → Wednesdays 07:00, covering the previous Mon–Sun
- **Monthly** → 3rd of the month 07:00, covering the previous month
- **Quarterly** → 3rd of Jan/Apr/Jul/Oct 07:00, covering the previous quarter
- **Client-requested** → instantly, covering the last 30 days (max 3/day per client)
- **"Send report now"** (admin) → instantly, covering the last 30 days

Scheduled reports wait a couple of days after the period ends because Google
Search Console figures arrive late. They are sent from
`norton@northbearmedia.co.uk` (the mailbox saved in Settings).

A site set to **Weekly** that also has target keywords and a Search Console
property gets the one-page **weekly Google rankings report** in place of the
full report (`lib/weekly-rankings.js`, `lib/weekly-pdf.js`). It shows where
the site ranks for each key search this week against last and the page Google
shows for it, visitors from Google split into brand, non-brand and private
searches, search visits in Analytics, enquiries (Fathom events, with Analytics
key events as the fallback), the other searches that moved most, and "What we
did this week" from the notes box on the site form. It goes out on Wednesdays
at 07:00 for the Monday to Sunday before, through the same live switch, held
flow and Send button as the full report, and is held if the notes are the same
as the week before. "Send report now" on such a site sends the last full
week; a report a client asks for from their dashboard is still the full 30 day
one. `node scripts/weekly-preview.js data.json` draws the page from saved data.

A key search normally stands for a family: every search that contains its
words. Written in `[square brackets]` in the Target keywords box it is that one
search only, so `[man tge]` answers "do we show for the bare search at all?".
The weekly page marks such a row EXACT, and the dashboard and full report
follow the same rule. A site can have up to 15 key searches.

**The Google watch.** A site with key searches and a Search Console property
also has a private page for the owner, `/watch/<site id>` (the **Google watch**
button on its card), that answers "are we moving the right way on Google?" from
Search Console alone (`lib/google-watch.js`, `public/watch.js`). It gives a
verdict worked out by rule with the reasons under it; the last 7 days Google
has counted against the 7 before; today so far, hour by hour, against the same
hours yesterday and a week ago; each key search with its direction, position,
a 14 day strip and the page Google shows for it; and the pages and searches
Google has only just started to show. Google publishes hourly figures about six
hours behind and counts its days on Pacific time, so the page compares only
finished hours, leaves the day still running out of every 7 day total, and
takes in a day that has ended only once Google has counted most of its hours,
so a delay at Google is not read as a fall. A read is kept for ten minutes and
the page asks again every fifteen. At 08:00 on weekdays the owner gets one
short plain email covering the sites on the weekly rankings report, with the
verdict and a link to the page. If Google cannot be read or the email cannot be
sent at 08:00 there is a second try at 08:30, and a restart sends it up to
18:00 if it has not gone. That email goes to the owner only and once a day, and
nothing on the page reaches a client.

**True ranks.** Search Console only records a position when a site was
actually shown, so it cannot tell 45th from nowhere. With a Bright Data API key
saved in Settings (`brightdata_api_key`, or `BRIGHTDATA_API_KEY` in the
environment), Pulse looks up each key search of each site on the weekly
rankings report on Google UK once a day at 06:40, down to 100th, and keeps the
answer in `rank_checks` (`lib/rank-check.js`). The Google watch page then has a
True rank column, a search Search Console never shows says where the site
really is, and the morning email lists the ranks. One search comes back as one
record, which is one Bright Data credit, and the free allowance is 5,000 a
month. But Bright Data does not stop an account that runs past it, so Pulse
keeps its own limits in credits: 60 a day and 1,500 a month, counted before
each search is sent. If an answer ever holds more than one record, whether or
not Pulse can read it, the extra ones are counted too and the run stops and
says so. Saving the key starts the first check and emails the owner the
results; **Remove key** in Settings switches it off, at the next search if a
check is running and even if the key is set in the environment; without a key
nothing is looked up and nothing else changes.
The page also flags an early sign: a key search that has sat 2 places or more
from its usual place on each of the last 2 days.

**A way in for the owner's AI assistant.** The assistant has no console
password. To change a site's weekly notes, report emails or key searches it
asks for a one-time code (`POST /api/assistant/code`), which Pulse emails to
the owner. The code is swapped for one hour of access to those three settings
and nothing else (`POST /api/assistant/session`, then `GET` or `PUT
/api/assistant/site`). It cannot send a report, switch a site to Live or open
the console. The owner is emailed about every change before it is made, and if
that email cannot be sent nothing is changed. Changes are taken one at a time,
twenty an hour at most. Logging out of the console ends the hour and cancels
any code still waiting. Bear in mind what this rests on: whoever can read the
owner's mailbox can use it, and the Send button in a report email sends to a
site's report emails as they stand when it is pressed.

Every report leads with a verdict for the period ("A strong month",
"A quieter month"), what went well, and where to go from here, before any
table of numbers. A change is only called up or down when it is big enough
to mean something (`lib/story.js`); small wobbles read as "level", and red
is kept for real faults such as downtime. The PDF, the email and the client
dashboard share one look (Archivo and Martian Mono, in `assets/fonts` and
`public/fonts`).

**What we did for you.** Each site card has a **Work log**. Log a piece of
work with its date and it appears in that client's report, email and
dashboard for the period the date falls in. The report writer is told
about it and may say a result came after the work, never because of it.

**Google detail.** Reports also list the searches a site started
appearing for (only when both periods' lists came back whole), the pages
Google sent people to with the change in clicks, and, on calendar-month
reports, a comparison with the same month a year ago once that month has
data.

**Sense check.** Every report is read before it can reach a client
(`lib/sensecheck.js`), so nobody has to approve each one. Rules catch what
code can be sure of (a visit count that has collapsed the way a broken tag
does, a counter known to be under-counting, placeholder text). A second AI
reader then checks the written analysis against the numbers. Bad writing is
swapped for the standard rules-based analysis and the report still goes.
Data that looks broken HOLDS the report: it goes to the owner only, with
the reason at the top, and **Send to client** in the site's History
releases it. A report sent by hand from the admin console is never held.

Every email has the PDF attached, headline numbers, and a button to the
client's live dashboard (their private `/r/<secret>` link — the **Copy
dashboard link** button gives you the exact URL to send them). Sites
with no contact email or frequency "No schedule yet" never send anything.
Failures show in the site's **History**; with a BCC set you get a copy of
every report. Times use `TIMEZONE` (default `Europe/London`).

## Site health scores

The speed, SEO and best-practice scores come from Google's PageSpeed test.
Google refuses the test without credentials, so add a free API key in
Settings ("Site health: Google PageSpeed API key"): in the Google Cloud
console enable the "PageSpeed Insights API", then APIs and services,
Credentials, Create credentials, API key. Scores refresh daily for any
site whose score is more than six days old. The Connections panel says
when Google is refusing the test.

## Website monitoring

Pulse checks every active client site's homepage every 5 minutes (a plain
GET with an "NBM Pulse" user agent, 15 second timeout, one retry). A site is
called down only after two failed checks in a row. A site that answers
with an error page always counts as down. If most sites give no answer at
all AND two unrelated outside pages cannot be reached either, that is
treated as Pulse's own connection and nothing is marked down.
Once a day at 04:10 it reads each site's certificate date (warning at 14 and
3 days) and domain expiry date from Hostinger or RDAP (warning at 30 and 7
days; "not known" where neither says). It also flags a homepage that tells
Google not to list it (noindex), unless the site is marked as meant to be
hidden.

- **Alerts** go to the owner address in Settings only: DOWN, BACK UP (with
  how long), and each warning. The same problem is emailed at most once a day.
- **Uptime** (top bar) shows every site now, uptime for 24 hours, 7 and 30
  days, response time, certificate and domain days left, the last incident,
  and switches to pause a site, mark it hidden from Google, or hide its
  uptime from client reports.
- **Client reports and dashboards** show a "Website availability" score
  (uptime, time offline, outages) built from confirmed outages only, and only
  once the period has 14 well measured days.
- **Status feed**: a read only JSON link behind a long random token, shown at
  the bottom of the Uptime view. A stale "lastRound" means Pulse has stopped.

Storage stays small: one summary row per site per day and one row per
incident.

## Useful commands

```bash
npm start              # run the app (scheduler + wizard included)
npm run sample-report  # demo PDF with fake data → data/sample-report.pdf
npm run sync-clarity   # snapshot Clarity for all sites right now
npm run send-due       # process any overdue scheduled reports right now
```

## Notes for future-you

- All wizard settings live in the `settings` table in SQLite and override
  `.env` — `.env` works too if you prefer files (see `.env.example`).
- The SQLite file and generated PDFs live in `DATA_DIR` (default
  `./data`). Back that folder up and you've backed up everything.
- The Google service account key and SMTP password are stored in that
  database — treat the data directory (and access to the box) as secret.
- Disable the first-run seed with `SEED_FIRST_SITE=false`.
