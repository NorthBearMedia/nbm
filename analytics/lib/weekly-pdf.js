// The weekly Google rankings page: one A4 sheet, drawn with the same kit
// as the full report (pdf.js) so the two read as one family. The top of
// the page is ink, with the week's numbers; the rest is paper, with one
// row per key search, the other searches that moved, and what North Bear
// did that week.
//
// It is always one page. The layout is tried at three densities and the
// roomiest one that fits is used; if the owner's notes are still too long
// they are cut with an ellipsis, and the caller is told so it can say so.
import PDFDocument from 'pdfkit';
import { join } from 'path';
import { formatDate } from './dates.js';
import { A4, M, CW, C, DARK, PAPER, FONTS, FONT_DIR, LOGO, CAP_H, MONO_OFF, MONO_H, clean, line, label, display, para, paraH, hRule, vRule, blocks } from './pdf.js';
import { weeklyStory, weeklyCells, moveText, enquiryNote, searchFiguresNote, onPageOne, spanText } from './weekly-rankings.js';

const nf = new Intl.NumberFormat('en-GB');
const n0 = v => nf.format(Math.round(v || 0));
const FOOT_Y = A4.h - 38;
const LIMIT = FOOT_Y - 12;
const kindColor = (th, kind) => (kind === 'up' ? th.up : kind === 'level' ? th.quiet : th.faint);

const DENSITY = [
  { name: 26, value: 36, lead: 11.5, row: 19.5, gap: 20, body: 9, small: 7.4 },
  { name: 25, value: 32, lead: 11, row: 17.5, gap: 15, body: 8.6, small: 7.2 },
  { name: 24, value: 28, lead: 10.5, row: 15.5, gap: 11, body: 8.2, small: 7 },
];

// A small solid arrow head, pointing up or down.
function arrow(doc, x, y, up, color, s = 5) {
  if (up) doc.polygon([x, y + s], [x + s, y + s], [x + s / 2, y]).fill(color);
  else doc.polygon([x, y], [x + s, y], [x + s / 2, y + s]).fill(color);
}

// "Homepage", or the page's own address without the domain.
function pageName(url) {
  if (!url) return '';
  let path = String(url).replace(/^https?:\/\/[^/]+/i, '') || '/';
  try { path = decodeURIComponent(path); } catch { /* keep it as it came */ }
  return path === '/' ? 'Homepage' : path;
}

// The size the row will be drawn at, so the ink behind it can be measured
// before anything is drawn.
function statMetrics(doc, cells, valueSize) {
  const cw = CW / cells.length;
  const inner = i => cw - (i ? 12 : 0) - 10;
  let size = valueSize;
  doc.font('disp');
  while (size > valueSize * 0.6 && cells.some((c, i) => doc.fontSize(size).widthOfString(clean(c.value).toUpperCase()) > inner(i))) size -= 1;
  doc.font('mono').fontSize(6.5);
  const twoLine = cells.some((c, i) => doc.widthOfString(clean(c.label).toUpperCase(), { characterSpacing: 0.9 }) > inner(i));
  const vTop = 9 + (twoLine ? 19 : 9) + 5;
  return { cw, inner, size, twoLine, vTop, H: vTop + size * CAP_H + 7 + 11 + 10 + 8 };
}

function statRow(doc, th, y, cells, valueSize) {
  const { cw, inner, size, twoLine, vTop, H } = statMetrics(doc, cells, valueSize);
  hRule(doc, M, y, CW, th.rule);
  cells.forEach((c, i) => {
    const cx = M + i * cw + (i ? 12 : 0), iw = inner(i);
    if (i) vRule(doc, M + i * cw, y + 8, y + H - 8, th.rule);
    if (twoLine) para(doc, clean(c.label).toUpperCase(), cx, y + 9, { font: 'mono', size: 6.5, spacing: 0.9, width: iw, lineGap: 2, color: th.faint, maxLines: 2 });
    else label(doc, c.label, cx, y + 9, { color: th.faint, width: iw });
    display(doc, c.value, cx, y + vTop, size, th.fg, { width: iw });
    const ny = y + vTop + size * CAP_H + 7;
    if (c.note) line(doc, c.note.text, cx, ny, { font: 'med', size: 8.5, color: kindColor(th, c.note.kind), width: iw });
    if (c.sub) line(doc, c.sub, cx, ny + (c.note ? 11 : 0), { font: 'reg', size: 8, color: th.quiet, width: iw });
  });
  hRule(doc, M, y + H, CW, th.rule);
  return y + H;
}

// One row per key search. Number columns keep a little air on the right
// so neighbouring headings do not run together.
function rankTable(doc, y, data, d) {
  const th = PAPER, CHIP = 26, AIR = 10;
  const cols = [{ label: 'Search', w: 126 }, { label: 'Position', w: 90 }, { label: 'Change', w: 72 }, { label: 'Times shown', w: 74 }, { label: 'Clicks', w: 48 }, { label: 'Page Google shows', w: CW - 410 }];
  let x = M;
  for (const c of cols) { c.x = x; x += c.w; }
  const [cSearch, cPos, cChange, cShown, cClicks, cPage] = cols;
  const numRight = c => c.w - AIR;                      // right edge of a number column's text
  const posRight = cPos.w - AIR - CHIP - 5;             // the position number sits left of its page-one chip
  label(doc, cSearch.label, cSearch.x, y, { color: th.sub, width: cSearch.w - 8 });
  label(doc, cPos.label, cPos.x, y, { color: th.sub, width: posRight, align: 'right' });
  for (const c of [cChange, cShown, cClicks]) label(doc, c.label, c.x, y, { color: th.sub, width: numRight(c), align: 'right' });
  label(doc, cPage.label, cPage.x + 6, y, { color: th.sub, width: cPage.w - 6 });
  y += 12;
  hRule(doc, M, y, CW, C.ink, 1.1);
  const ty = (d.row - 9) / 2 - 1.2;
  for (const k of data.keywords) {
    if (k.exact) {
      // An exact search carries a small mark after its name, so it is not
      // read as a family like the rows around it.
      const EXW = 30, room = cSearch.w - 8 - EXW - 5;
      doc.font('semi').fontSize(9);
      const tw = Math.min(doc.widthOfString(clean(k.keyword)), room);
      line(doc, k.keyword, cSearch.x, y + ty, { font: 'semi', size: 9, color: th.fg, width: room });
      const bx = cSearch.x + tw + 5, by = y + (d.row - 10.5) / 2;
      doc.rect(bx + 0.4, by + 0.4, EXW - 0.8, 9.7).lineWidth(0.8).stroke(C.ink);
      label(doc, 'Exact', bx, by + (10.5 - 5.5 * MONO_H) / 2 - 5.5 * MONO_OFF, { font: 'monoM', size: 5.5, color: C.ink, width: EXW, align: 'center', spacing: 0.3 });
    } else line(doc, k.keyword, cSearch.x, y + ty, { font: 'semi', size: 9, color: th.fg, width: cSearch.w - 8 });
    if (k.position == null) {
      // Both wordings are measured to fit the two columns they span.
      const text = k.prevPosition == null ? "Not in Google's results yet" : `Not showing this week (was ${k.prevPosition.toFixed(1)})`;
      line(doc, text, cPos.x + 4, y + ty + 0.4, { font: 'reg', size: 8.5, color: th.quiet, width: cPos.w + numRight(cChange) - 4, align: 'right' });
    } else {
      line(doc, k.position.toFixed(1), cPos.x, y + ty, { font: 'semi', size: 9, color: th.fg, width: posRight, align: 'right' });
      if (onPageOne(k)) {
        const bx = cPos.x + posRight + 5, by = y + (d.row - 10.5) / 2;
        doc.rect(bx, by, CHIP, 10.5).fill(C.green);
        label(doc, 'PG 1', bx, by + (10.5 - 5.5 * MONO_H) / 2 - 5.5 * MONO_OFF, { font: 'monoM', size: 5.5, color: C.ink, width: CHIP, align: 'center', spacing: 0.3 });
      }
      const m = k.prevPosition == null ? { kind: 'up', text: 'New this week' } : moveText(k.movement);
      doc.font('med').fontSize(8.5);
      const tw = doc.widthOfString(m.text);
      line(doc, m.text, cChange.x, y + ty + 0.4, { font: 'med', size: 8.5, color: kindColor(th, m.kind), width: numRight(cChange), align: 'right' });
      if (k.prevPosition != null && m.kind !== 'level') arrow(doc, cChange.x + numRight(cChange) - tw - 9, y + d.row / 2 - 2.6, m.kind === 'up', kindColor(th, m.kind));
    }
    line(doc, n0(k.impressions), cShown.x, y + ty + 0.4, { font: 'reg', size: 8.5, color: th.sub, width: numRight(cShown), align: 'right' });
    line(doc, n0(k.clicks), cClicks.x, y + ty + 0.4, { font: 'reg', size: 8.5, color: th.sub, width: numRight(cClicks), align: 'right' });
    line(doc, pageName(k.page), cPage.x + 6, y + ty + 0.4, { font: 'reg', size: 8.5, color: th.sub, width: cPage.w - 6 });
    y += d.row;
    hRule(doc, M, y, CW, th.rule, 0.5);
  }
  return y;
}

// "Other searches on the move": up to three that climbed and three that
// slipped. With `draw` false it only measures. Returns the y below it.
function moversBlock(doc, x, y, w, data, d, draw) {
  const th = PAPER, { up, down } = data.movers;
  const items = [...up.map(m => ({ ...m, rose: true })), ...down.map(m => ({ ...m, rose: false }))];
  if (draw) label(doc, 'Other searches on the move', x, y, { color: th.fg, font: 'monoM', width: w });
  y += 14;
  if (!items.length) {
    const none = 'No other search moved by a full place or more this week.';
    return y + (draw ? para(doc, none, x, y, { size: d.body, width: w, lineGap: 2, color: th.sub }) : paraH(doc, none, { size: d.body, width: w, lineGap: 2 }));
  }
  const rowH = d.body + 7.5;
  for (const m of items) {
    if (draw) {
      const color = m.rose ? th.up : th.faint;
      arrow(doc, x, y + (rowH - 5) / 2 - 1.5, m.rose, color);
      const move = `${m.rose ? 'Up' : 'Down'} ${Math.abs(m.movement).toFixed(1)} to position ${m.position.toFixed(1)}`;
      doc.font('med').fontSize(d.body - 0.5);
      const mw = doc.widthOfString(move);
      line(doc, m.query, x + 11, y + 1.5, { font: 'semi', size: d.body, color: th.fg, width: w - 11 - mw - 10 });
      line(doc, move, x, y + 2, { font: 'med', size: d.body - 0.5, color, width: w, align: 'right' });
      hRule(doc, x, y + rowH, w, th.rule, 0.5);
    }
    y += rowH;
  }
  const foot = 'Searches for what you offer, outside the list above and without your name, shown at least 10 times in both weeks.';
  y += 5;
  return y + (draw ? para(doc, foot, x, y, { size: d.small, width: w, lineGap: 1.5, color: th.quiet }) : paraH(doc, foot, { size: d.small, width: w, lineGap: 1.5 }));
}

// "What we did this week": the owner's notes, as written, down to
// `bottom`. A note that will not fit whole is cut with an ellipsis and
// the ones after it are left off. Returns { y, cut }.
const noteH = (doc, note, w, d) => paraH(doc, note, { size: d.body, width: w - 11, lineGap: 2 });
const notesHeight = (doc, w, data, d) => 14 + data.notes.reduce((a, n) => a + noteH(doc, n, w, d) + 5, 0) - 5;
function notesBlock(doc, x, y, w, data, d, bottom) {
  const th = PAPER;
  label(doc, 'What we did this week', x, y, { color: th.fg, font: 'monoM', width: w });
  y += 14;
  doc.font('reg').fontSize(d.body);
  const lineH = doc.currentLineHeight(true) + 2;
  for (const note of data.notes) {
    const fits = Math.floor((bottom - y + 2) / lineH);
    if (fits < 1) return { y, cut: true };
    const full = noteH(doc, note, w, d);
    const h = para(doc, note, x + 11, y, { size: d.body, width: w - 11, lineGap: 2, color: th.fg, maxLines: fits });
    doc.rect(x, y + d.body * 0.36, 4.5, 4.5).fill(C.greenInk);
    y += h + 5;
    if (h < full - 0.5) return { y, cut: true };
  }
  return { y: y - 5, cut: false };
}

function smallPrint(data) {
  const exact = data.keywords.some(k => k.exact) ? ' A row marked EXACT is that one search on its own.' : '';
  const own = data.keywords.some(k => k.brand) ? ' The page one count leaves out searches for your own name.' : '';
  return [`Position is where you rank on Google: 1 is the top, and 1 to 10 is page one. Each figure is the average across every search containing those words, weighted by how often each was shown.${exact}${own}`, searchFiguresNote(data), enquiryNote(data)].filter(Boolean).join(' ');
}

function build(data, d) {
  const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 0, info: {
    Title: `Weekly Google rankings: ${clean(data.site.clientName)}`,
    Author: 'North Bear Media',
  } });
  for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, join(FONT_DIR, file));
  const chunks = [];
  doc.on('data', c => chunks.push(c));
  const done = new Promise(resolve => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const story = weeklyStory(data), p = data.period, th = DARK;

  // ---- the ink head: measured first, so the ink stops where it should
  const cells = weeklyCells(data);
  const partNote = p.partial
    ? `Part week: this covers ${spanText(p.start, p.dataEnd)}, set against the same ${p.days === 1 ? 'day' : `${p.days} days`} of the week before. The full week follows once it has ended.`
    : data.search.firstWeek ? 'This is the first week Google has figures for, so there is nothing to compare it with yet.' : '';
  const leadOpts = { size: d.lead, width: CW - 30, lineGap: 3, maxLines: 3 };
  const splitOpts = { size: 8.6, width: CW - 12, lineGap: 2.5 };
  const leadTop = 114;
  const partH = partNote ? paraH(doc, partNote, { size: 8.5, width: CW - 12, lineGap: 2 }) + 7 : 0;
  const splitH = story.splitLine ? paraH(doc, story.splitLine, splitOpts) + 11 : 0;
  const headH = leadTop + paraH(doc, story.standfirst, leadOpts) + partH + 13 + 14 + statMetrics(doc, cells, d.value).H + splitH + 12;

  doc.rect(0, 0, A4.w, A4.h).fill(C.paper);
  doc.rect(0, 0, A4.w, headH).fill(C.ink);
  label(doc, 'P100', M, 24, { color: C.green, font: 'monoM' });
  label(doc, 'North Bear Pulse // Weekly Google rankings', M + 34, 24, { color: th.faint });
  label(doc, `Prepared ${formatDate(new Date().toISOString().slice(0, 10))}`, M + CW / 2, 24, { color: th.faint, width: CW / 2, align: 'right' });
  hRule(doc, M, 38, CW, th.rule);
  // The logo on the left; on the right, whose page this is and which week.
  doc.image(LOGO, M, 51, { height: 38 });
  const rx = M + 130, rw = CW - 130;
  blocks(doc, A4.w - M, 49, 7);
  label(doc, p.partial ? `${spanText(p.start, p.dataEnd)} // week so far` : `Week of ${p.label}`, rx, 49.5, { color: th.fg, font: 'monoM', size: 7.5, width: rw - 50, align: 'right', spacing: 1 });
  display(doc, data.site.clientName, rx, 64, d.name, th.fg, { width: rw, align: 'right' });
  label(doc, data.site.domain || '', rx, 64 + d.name * CAP_H + 7, { color: th.faint, width: rw, align: 'right' });
  hRule(doc, M, 102, CW, th.rule);

  let y = leadTop;
  y += para(doc, story.standfirst, M, y, { ...leadOpts, color: th.sub });
  if (partNote) {
    doc.rect(M, y + 10, 5, 5).fill(C.yellow);
    y += para(doc, partNote, M + 12, y + 7, { size: 8.5, width: CW - 12, lineGap: 2, color: th.faint }) + 7;
  }
  y += 13;
  label(doc, p.partial ? 'The week so far' : "This week's numbers", M, y, { color: th.fg, font: 'monoM' });
  label(doc, p.partial ? 'Against the same days last week' : 'Against last week', M + CW / 2, y, { color: th.faint, width: CW / 2, align: 'right' });
  y += 14;
  y = statRow(doc, th, y, cells, d.value);
  if (story.splitLine) {
    doc.rect(M, y + 14.2, 5, 5).fill(C.cyan);
    para(doc, story.splitLine, M + 12, y + 11, { ...splitOpts, color: th.sub });
  }

  // ---- paper: the key searches
  y = headH + d.gap;
  hRule(doc, M, y, CW, C.ink, 2);
  y += 9;
  label(doc, 'Where you rank on Google', M, y, { color: C.text, font: 'monoM', size: 7.5 });
  label(doc, p.partial ? 'Change is against the same days last week' : 'Change is against last week', M + CW / 2, y, { color: PAPER.quiet, width: CW / 2, align: 'right' });
  y += 18;
  y = rankTable(doc, y, data, d);

  // ---- the movers beside the notes, with the small print at the foot
  const small = smallPrint(data);
  const footTop = LIMIT - paraH(doc, small, { size: d.small, width: CW, lineGap: 1.5 });
  const bottom = footTop - 12;
  y += d.gap;
  const hasNotes = data.notes.length > 0;
  const half = (CW - 22) / 2, mw = hasNotes ? half : CW;
  const wanted = Math.max(moversBlock(doc, M, y, mw, data, d, false), hasNotes ? y + notesHeight(doc, half, data, d) : 0);
  let notesCut = false;
  if (bottom - y >= 14 + d.body + 9) {
    moversBlock(doc, M, y, mw, data, d, true);
    if (hasNotes) {
      const r = notesBlock(doc, M + half + 22, y, half, data, d, bottom);
      notesCut = r.cut;
      vRule(doc, M + half + 11, y, Math.min(Math.max(wanted, r.y), bottom), PAPER.rule);
    }
  } else notesCut = hasNotes;

  para(doc, small, M, footTop, { size: d.small, width: CW, lineGap: 1.5, color: PAPER.quiet });
  hRule(doc, M, FOOT_Y, CW, C.ruleP);
  label(doc, 'North Bear Media // northbearmedia.co.uk // info@northbearmedia.co.uk', M, FOOT_Y + 10, { color: C.muted, size: 6, width: CW * 0.7 });
  label(doc, 'P100 // Page 1 of 1', M + CW * 0.6, FOOT_Y + 10, { color: C.muted, size: 6, width: CW * 0.4, align: 'right' });
  doc.end();
  return { done, fits: wanted <= bottom + 0.5, notesCut };
}

// Returns { buffer, notesCut }. notesCut says the owner's notes did not
// all fit on the page even at the tightest setting.
export async function buildWeeklyPdf(data) {
  let last = null;
  for (const d of DENSITY) {
    const pass = build(data, d);
    last = { buffer: await pass.done, notesCut: pass.notesCut };
    if (pass.fits) break;
  }
  return last;
}

export async function generateWeeklyPdf(data) {
  return (await buildWeeklyPdf(data)).buffer;
}
