// Weekly search-rankings report: one A4 page that answers "where do we
// rank on Google for the searches we care about, and did it move?".
// Used instead of the full report when a site's frequency is 'weekly' and
// it has target keywords. A site that also wants the monthly full report
// gets a second Pulse entry (same Google IDs, frequency weekly).
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { previousPeriod, formatDate } from './dates.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOGO = join(__dirname, '..', 'public', 'assets', 'nbm-logo-light-trimmed.png');

// ─── matching ────────────────────────────────────────────────────
// A tracked phrase matches every search containing all its words, in any
// order, ignoring plurals and filler words: "man tge burnley" matches
// "man tge for sale burnley". Brand searches are kept out of non-brand
// phrases so "steadplan man tge" can't flatter "man tge".
const STOP = new Set(['for', 'the', 'a', 'an', 'in', 'near', 'me', 'uk', 'of', 'to']);
const words = s => (String(s).toLowerCase().match(/[a-z0-9]+/g) || []).map(w => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w));
export function phraseMatches(query, phrase) {
  const q = new Set(words(query));
  const need = words(phrase).filter(w => !STOP.has(w));
  return need.length > 0 && need.every(w => q.has(w));
}

function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}
// Brand = the client name or a near-miss of it ("stedplan", "stead plan").
export function brandMatcher(clientName) {
  const brand = String(clientName || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0] || '';
  if (brand.length < 4) return () => false;
  return query => {
    const t = String(query).toLowerCase().match(/[a-z0-9]+/g) || [];
    const joined = [...t, ...t.slice(1).map((w, i) => t[i] + w)];
    return joined.some(w => w.length >= brand.length - 2 && editDistance(w, brand) <= 2);
  };
}

function rollup(rows) {
  const clicks = rows.reduce((a, r) => a + (r.clicks || 0), 0);
  const impressions = rows.reduce((a, r) => a + (r.impressions || 0), 0);
  const weighted = rows.reduce((a, r) => a + (r.position || 0) * (r.impressions || 0), 0);
  return { clicks, impressions, position: impressions ? weighted / impressions : null };
}

// Pure scoring step, shared by the live gatherer and the offline preview.
export function scoreKeywords({ keywords, clientName, cur, prev, curPages }) {
  const isBrand = brandMatcher(clientName);
  const pick = (rows, kw) => rows.filter(r => phraseMatches(r.query, kw) && (isBrand(kw) || !isBrand(r.query)));
  return keywords.map(kw => {
    const a = rollup(pick(cur, kw)), b = rollup(pick(prev, kw));
    const pages = {};
    for (const r of pick(curPages || [], kw)) pages[r.page] = (pages[r.page] || 0) + r.impressions;
    const page = Object.keys(pages).sort((x, y) => pages[y] - pages[x])[0] || null;
    return {
      keyword: kw, position: a.position, prevPosition: b.position,
      movement: a.position != null && b.position != null ? b.position - a.position : null, // + = up
      clicks: a.clicks, impressions: a.impressions, page,
    };
  });
}

export function splitBrand(rows, clientName) {
  const isBrand = brandMatcher(clientName);
  return { brand: rollup(rows.filter(r => isBrand(r.query))), nonBrand: rollup(rows.filter(r => !isBrand(r.query))) };
}

// ─── live data (runs inside Pulse with its Google robot) ─────────
async function gscRows(siteUrl, start, end, dimensions) {
  // Loaded lazily so the offline preview script can render without Google or the database.
  const { googleRequest } = await import('./google.js');
  const { gscAuth } = await import('./gsc.js');
  const out = [];
  for (let startRow = 0; ; startRow += 5000) {
    const data = await googleRequest({
      url: `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      method: 'POST',
      data: { startDate: start, endDate: end, dimensions, rowLimit: 5000, startRow, dataState: 'all' },
    }, gscAuth());
    const rows = data.rows || [];
    out.push(...rows.map(r => ({ query: r.keys?.[0], page: r.keys?.[1], clicks: r.clicks, impressions: r.impressions, position: r.position })));
    if (rows.length < 5000 || !dimensions.length) return out;
  }
}

async function gaReport(propertyId, body) {
  const { googleRequest } = await import('./google.js');
  return googleRequest({ url: `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, method: 'POST', data: body });
}

export async function gatherWeeklyRankings(site, start, end) {
  const prev = previousPeriod(start, end);
  const keywords = String(site.target_keywords || '').split(',').map(k => k.trim().toLowerCase()).filter(Boolean).slice(0, 15);
  const warnings = [];
  const data = { site: { clientName: site.client_name, domain: site.domain }, period: { start, end }, prev, keywords: [], warnings };

  if (site.gsc_site_url) {
    const [sumCur, sumPrev, cur, prv, curPages] = await Promise.all([
      gscRows(site.gsc_site_url, start, end, []), gscRows(site.gsc_site_url, prev.start, prev.end, []),
      gscRows(site.gsc_site_url, start, end, ['query']), gscRows(site.gsc_site_url, prev.start, prev.end, ['query']),
      gscRows(site.gsc_site_url, start, end, ['query', 'page']),
    ]);
    const s = rollup(sumCur), p = rollup(sumPrev);
    const sc = splitBrand(cur, site.client_name), sp = splitBrand(prv, site.client_name);
    data.search = {
      clicks: s.clicks, prevClicks: p.clicks,
      nonBrandClicks: sc.nonBrand.clicks, prevNonBrandClicks: sp.nonBrand.clicks,
      nonBrandImpressions: sc.nonBrand.impressions, prevNonBrandImpressions: sp.nonBrand.impressions,
      brandClicks: sc.brand.clicks, privateClicks: Math.max(0, s.clicks - sc.brand.clicks - sc.nonBrand.clicks),
    };
    data.keywords = scoreKeywords({ keywords, clientName: site.client_name, cur, prev: prv, curPages });
  } else warnings.push('Search Console is not connected for this site.');

  if (site.ga4_property_id) {
    try {
      const ranges = [{ startDate: start, endDate: end, name: 'cur' }, { startDate: prev.start, endDate: prev.end, name: 'prev' }];
      const [ch, ev] = await Promise.all([
        gaReport(site.ga4_property_id, { dateRanges: ranges, dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }] }),
        gaReport(site.ga4_property_id, { dateRanges: ranges, dimensions: [{ name: 'eventName' }], metrics: [{ name: 'keyEvents' }] }),
      ]);
      const sum = (rep, range, test) => (rep.rows || []).filter(r => r.dimensionValues.some(v => v.value === range) && test(r.dimensionValues[0].value))
        .reduce((a, r) => a + Number(r.metricValues[0].value || 0), 0);
      data.visits = { organic: sum(ch, 'cur', c => c === 'Organic Search'), prevOrganic: sum(ch, 'prev', c => c === 'Organic Search') };
      data.enquiries = { count: sum(ev, 'cur', () => true), prevCount: sum(ev, 'prev', () => true), source: 'Google Analytics key events' };
    } catch (err) { warnings.push(`Analytics: ${err.message}`); }
  }
  return data;
}

// ─── the page ────────────────────────────────────────────────────
const A4 = { w: 595.28, h: 841.89 }, M = 36, CW = A4.w - M * 2;
const C = { charcoal: '#221F20', green: '#2EAA7B', greenDark: '#1E8A61', greenTint: '#EAF7F1', ink: '#23262C', sub: '#5C6470', faint: '#98A0AC', card: '#F5F6F8', border: '#E6E9EE', zebra: '#F8F9FB', red: '#D9534F', white: '#FFFFFF', headerSub: '#B9BFC9' };
const nf = new Intl.NumberFormat('en-GB');
const pos = p => (p == null ? null : p.toFixed(1));
const pageOf = p => (p == null ? '' : `page ${Math.max(1, Math.ceil(p / 10))}`);
const shortPage = (url, domain) => {
  if (!url) return '';
  const path = url.replace(/^https?:\/\/[^/]+/, '') || '/';
  const s = path === '/' ? 'Homepage' : path.replace(/\/$/, '');
  return s.length > 30 ? s.slice(0, 29) + '…' : s;
};

function tri(doc, x, y, up, color) {
  doc.save().fillColor(color);
  if (up) doc.moveTo(x, y + 6).lineTo(x + 6, y + 6).lineTo(x + 3, y + 1).fill();
  else doc.moveTo(x, y + 1).lineTo(x + 6, y + 1).lineTo(x + 3, y + 6).fill();
  doc.restore();
}

function deltaText(cur, prev, unit = '') {
  if (cur == null || prev == null) return { text: 'no comparison', color: C.faint, up: null };
  const diff = cur - prev;
  if (diff === 0) return { text: `same as last week`, color: C.faint, up: null };
  const pct = prev ? ` (${Math.round(Math.abs(diff) / prev * 100)}%)` : '';
  return { text: `${diff > 0 ? 'up' : 'down'} ${nf.format(Math.abs(diff))}${unit}${pct} on last week`, color: diff > 0 ? C.greenDark : C.red, up: diff > 0 };
}

// Plain-English "what moved" lines, written from the numbers.
export function movedLines(data) {
  const out = [];
  const s = data.search;
  if (s) {
    const d = s.clicks - s.prevClicks;
    out.push(`Google sent ${nf.format(s.clicks)} visitors, ${d >= 0 ? 'up' : 'down'} ${nf.format(Math.abs(d))} on last week. ${nf.format(s.brandClicks)} of them searched for ${data.site.clientName} by name and ${nf.format(s.nonBrandClicks)} found you through other searches.`);
  }
  const kws = data.keywords || [];
  const showing = kws.filter(k => k.position != null);
  const page1 = showing.filter(k => k.position <= 10.5);
  const missing = kws.filter(k => k.position == null);
  const best = showing.filter(k => k.movement != null).sort((a, b) => b.movement - a.movement)[0];
  const worst = showing.filter(k => k.movement != null).sort((a, b) => a.movement - b.movement)[0];
  if (kws.length) out.push(`${showing.length} of ${kws.length} tracked searches show you on Google; ${page1.length} ${page1.length === 1 ? 'is' : 'are'} on page one.`);
  if (best && best.movement >= 0.5) out.push(`Biggest climb: "${best.keyword}", up ${best.movement.toFixed(1)} places to ${pos(best.position)}.`);
  if (worst && worst.movement <= -0.5) out.push(`Biggest slip: "${worst.keyword}", down ${Math.abs(worst.movement).toFixed(1)} places to ${pos(worst.position)}.`);
  if (missing.length) out.push(`Not showing yet: ${missing.slice(0, 5).map(k => `"${k.keyword}"`).join(', ')}${missing.length > 5 ? ` and ${missing.length - 5} more` : ''}.`);
  return out;
}

export async function generateWeeklyRankingsPdf(data) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `${data.site.clientName} weekly search rankings`, Author: 'North Bear Media' } });
  const chunks = [];
  doc.on('data', c => chunks.push(c));
  const done = new Promise(r => doc.on('end', () => r(Buffer.concat(chunks))));

  // header
  doc.rect(0, 0, A4.w, 104).fill(C.charcoal);
  doc.rect(0, 104, A4.w, 3).fill(C.green);
  doc.image(LOGO, M, 28, { height: 48 });
  const rx = 230, rw = A4.w - rx - M;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(C.green).text('WEEKLY SEARCH RANKINGS', rx, 24, { width: rw, align: 'right', characterSpacing: 1.5 });
  doc.font('Helvetica-Bold').fontSize(19).fillColor(C.white).text(data.site.clientName, rx, 37, { width: rw, align: 'right', lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(10).fillColor(C.white)
    .text(`${formatDate(data.period.start, { day: 'numeric', month: 'short' })} – ${formatDate(data.period.end)}`, rx, 63, { width: rw, align: 'right' });
  doc.font('Helvetica').fontSize(8).fillColor(C.headerSub)
    .text(`compared with ${formatDate(data.prev.start, { day: 'numeric', month: 'short' })} – ${formatDate(data.prev.end, { day: 'numeric', month: 'short' })} · ${data.site.domain || ''}`, rx, 79, { width: rw, align: 'right' });

  // headline numbers
  let y = 124;
  const s = data.search || {}, v = data.visits || {}, e = data.enquiries || {};
  const cards = [
    { label: 'Visitors from Google', value: s.clicks, prev: s.prevClicks },
    { label: 'Non-brand Google visitors', value: s.nonBrandClicks, prev: s.prevNonBrandClicks },
    { label: 'Search visits in Analytics', value: v.organic, prev: v.prevOrganic },
    { label: 'Website enquiries tracked', value: e.count, prev: e.prevCount, note: '*' },
  ];
  const gap = 8, cw = (CW - gap * 3) / 4, ch = 62;
  cards.forEach((c, i) => {
    const x = M + i * (cw + gap);
    doc.roundedRect(x, y, cw, ch, 4).fill(C.card);
    doc.rect(x, y, 3, ch).fill(C.green);
    doc.font('Helvetica-Bold').fontSize(20).fillColor(C.ink).text(c.value == null ? '–' : nf.format(c.value) + (c.note || ''), x + 10, y + 8, { width: cw - 16, lineBreak: false });
    doc.font('Helvetica').fontSize(7.5).fillColor(C.sub).text(c.label, x + 10, y + 32, { width: cw - 16, height: 10, lineBreak: false, ellipsis: true });
    const d = deltaText(c.value, c.prev);
    if (d.up != null) tri(doc, x + 10, y + 46, d.up, d.color);
    doc.font('Helvetica-Bold').fontSize(7).fillColor(d.color).text(d.text, x + (d.up != null ? 19 : 10), y + 46, { width: cw - 24, lineBreak: false, ellipsis: true });
  });
  y += ch + 18;

  // rankings table
  doc.font('Helvetica-Bold').fontSize(13).fillColor(C.ink).text('Where you rank on Google', M, y);
  doc.rect(M, y + 18, 26, 2.5).fill(C.green);
  doc.font('Helvetica').fontSize(8).fillColor(C.sub)
    .text('Average position across every search containing those words. Positions 1 to 10 are page one.', M, y + 25, { width: CW });
  y += 42;
  const cols = [
    { h: 'Search', w: 150, a: 'left' }, { h: 'This week', w: 62, a: 'right' }, { h: 'Last week', w: 52, a: 'right' },
    { h: 'Change', w: 70, a: 'right' }, { h: 'Shown', w: 44, a: 'right' }, { h: 'Clicks', w: 38, a: 'right' }, { h: 'Page Google shows', w: CW - 416, a: 'left' },
  ];
  const rowH = 20;
  doc.rect(M, y, CW, 18).fill(C.charcoal);
  let x = M;
  cols.forEach(c => { doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.white).text(c.h, x + 6, y + 6, { width: c.w - 12, align: c.a, lineBreak: false }); x += c.w; });
  y += 18;
  (data.keywords || []).forEach((k, i) => {
    if (i % 2 === 0) doc.rect(M, y, CW, rowH).fill(C.zebra);
    let cx = M;
    const cell = (text, c, opts = {}) => {
      doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size || 8.5).fillColor(opts.color || C.ink)
        .text(text, cx + 6, y + (opts.dy ?? 6), { width: c.w - 12, align: c.a, lineBreak: false, ellipsis: true });
    };
    cell(k.keyword, cols[0], { bold: true }); cx += cols[0].w;
    if (k.position == null) {
      doc.font('Helvetica-Oblique').fontSize(8).fillColor(C.red)
        .text(k.prevPosition == null ? 'Not showing on Google yet' : `Dropped out (was ${pos(k.prevPosition)})`, cx + 6, y + 6, { width: cols[1].w + cols[2].w + cols[3].w - 12, lineBreak: false });
      cx += cols[1].w + cols[2].w + cols[3].w;
    } else {
      cell(pos(k.position), cols[1], { bold: true, dy: 3.5 });
      doc.font('Helvetica').fontSize(6.5).fillColor(k.position <= 10.5 ? C.greenDark : C.faint).text(pageOf(k.position), cx + 6, y + 13, { width: cols[1].w - 12, align: 'right', lineBreak: false });
      cx += cols[1].w;
      cell(k.prevPosition == null ? 'new' : pos(k.prevPosition), cols[2], { color: C.sub }); cx += cols[2].w;
      if (k.movement == null || Math.abs(k.movement) < 0.05) cell(k.movement == null ? '' : 'no change', cols[3], { color: C.faint, size: 7.5 });
      else {
        const up = k.movement > 0, color = up ? C.greenDark : C.red, t = `${up ? 'up' : 'down'} ${Math.abs(k.movement).toFixed(1)}`;
        const tw = doc.font('Helvetica-Bold').fontSize(7.5).widthOfString(t);
        tri(doc, cx + cols[3].w - 6 - tw - 9, y + 7, up, color);
        doc.fillColor(color).text(t, cx + 6, y + 6.5, { width: cols[3].w - 12, align: 'right', lineBreak: false });
      }
      cx += cols[3].w;
    }
    cell(nf.format(k.impressions || 0), cols[4], { color: C.sub }); cx += cols[4].w;
    cell(nf.format(k.clicks || 0), cols[5], { color: C.sub }); cx += cols[5].w;
    cell(shortPage(k.page, data.site.domain), cols[6], { color: C.sub, size: 7.5 });
    y += rowH;
  });
  doc.moveTo(M, y).lineTo(M + CW, y).lineWidth(0.5).strokeColor(C.border).stroke();
  y += 16;

  // what moved + what we're doing
  const colW = (CW - 14) / 2;
  const boxTop = y;
  const box = (bx, title, lines) => {
    let by = boxTop + 12;
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(C.ink).text(title, bx + 12, by, { width: colW - 24 });
    by += 18;
    lines.forEach(l => {
      doc.circle(bx + 15, by + 4, 1.6).fill(C.green);
      doc.font('Helvetica').fontSize(8.3).fillColor(C.ink).text(l, bx + 22, by, { width: colW - 36 });
      by += doc.heightOfString(l, { width: colW - 36 }) + 5;
    });
    return by;
  };
  const moved = movedLines(data), next = data.notes?.next || [];
  // measure, then draw backgrounds behind both boxes at the taller height
  const measure = lines => 30 + lines.reduce((a, l) => a + doc.font('Helvetica').fontSize(8.3).heightOfString(l, { width: colW - 36 }) + 5, 0) + 8;
  const bh = Math.max(measure(moved), measure(next));
  doc.roundedRect(M, boxTop, colW, bh, 4).fill(C.card);
  doc.roundedRect(M + colW + 14, boxTop, colW, bh, 4).fill(C.greenTint);
  box(M, 'What moved this week', moved);
  box(M + colW + 14, next.length ? (data.notes?.nextTitle || 'What we are doing next') : 'What we are doing next', next.length ? next : ['Work notes for the week appear here.']);
  y = boxTop + bh + 14;

  // notes
  const notes = [
    `* ${e.source || 'Analytics'} only see visitors who accept cookies, so the real number of enquiries is higher.${data.notes?.enquiryNote ? ' ' + data.notes.enquiryNote : ''}`,
    'Positions come from Google Search Console and are averaged across every search containing the words shown. "Not showing on Google yet" means you did not appear in any Google result for that search this week.',
    s.privateClicks ? `Google keeps some searches private: ${nf.format(s.privateClicks)} of this week's visitors came from searches it does not name, so the two click figures above add up to less than the total.` : null,
  ].filter(Boolean);
  doc.font('Helvetica').fontSize(7).fillColor(C.sub);
  notes.forEach(n => { doc.text(n, M, y, { width: CW }); y += doc.heightOfString(n, { width: CW }) + 3; });

  doc.font('Helvetica').fontSize(7).fillColor(C.faint)
    .text(`North Bear Pulse · weekly search rankings · prepared ${formatDate(new Date().toISOString().slice(0, 10))}`, M, A4.h - 26, { width: CW, align: 'center', lineBreak: false });
  doc.end();
  return done;
}

// ─── wiring helpers used by reporter.js ──────────────────────────
export function isWeeklyRankings(site) {
  return site.report_frequency === 'weekly' && String(site.target_keywords || '').trim() !== '';
}

export function notesFromSite(site) {
  const next = String(site.weekly_notes || '').split('\n').map(l => l.replace(/^[\s\-*•]+/, '').trim()).filter(Boolean).slice(0, 6);
  return { next, nextTitle: 'What we are doing this week' };
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function weeklyEmail(site, data, periodText) {
  const first = site.contact_name ? ' ' + site.contact_name.split(' ')[0] : '';
  const lines = movedLines(data);
  const subject = `Weekly Google rankings — ${site.client_name} (${periodText})`;
  const text = [`Hi${first},`, '', `Here's where ${site.domain || site.client_name} ranked on Google for ${periodText}. The one-page report is attached.`, '',
    ...lines.map(l => `- ${l}`), '', 'North Bear Media · northbearmedia.co.uk · info@northbearmedia.co.uk',
    'To change how often you get reports, or to stop them, just reply to this email.'].join('\n');
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#eef0f3;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f3;padding:24px 0;"><tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr><td style="background:#221f20;padding:24px 32px;border-bottom:3px solid #2eaa7b;"><img src="cid:nbmlogo" alt="North Bear Media" height="40" style="display:block;"></td></tr>
      <tr><td style="padding:28px 32px;font-family:Arial,sans-serif;">
        <h1 style="font-size:19px;color:#23262c;margin:0 0 8px;">Your weekly Google rankings</h1>
        <p style="font-size:14px;color:#5c6470;margin:0 0 16px;line-height:1.6;">Hi${esc(first)}, here's where <strong>${esc(site.domain || site.client_name)}</strong> ranked on Google for <strong>${esc(periodText)}</strong>. The one-page report is attached.</p>
        <ul style="font-size:14px;color:#23262c;line-height:1.6;padding-left:18px;margin:0;">${lines.map(l => `<li style="margin-bottom:6px;">${esc(l)}</li>`).join('')}</ul>
      </td></tr>
      <tr><td style="background:#f5f6f8;padding:18px 32px;"><p style="font-family:Arial,sans-serif;font-size:11px;color:#98a0ac;margin:0;text-align:center;">North Bear Media · northbearmedia.co.uk · info@northbearmedia.co.uk<br>To change how often you get reports, or to stop them, just reply to this email.</p></td></tr>
    </table></td></tr></table></body></html>`;
  return { subject, html, text };
}
