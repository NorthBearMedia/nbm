// The Google watch page. Everything shown comes from /api/sites/:id/watch.
// Every word that came from Google (searches, page addresses) is put on
// the page as text, never as markup.
(() => {
  const siteId = (location.pathname.match(/^\/watch\/(\d+)/) || [])[1];
  const root = document.getElementById('root');
  const notice = document.getElementById('notice');
  const tip = document.getElementById('tip');
  const refreshBtn = document.getElementById('refreshBtn');
  const SVG = 'http://www.w3.org/2000/svg';
  const REFRESH_MS = 15 * 60_000;
  const nf = new Intl.NumberFormat('en-GB');
  const n0 = v => nf.format(Math.round(v || 0));
  const p1 = v => (v == null ? '' : Number(v).toFixed(1));
  const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n0(n)} times`);
  const visitors = n => `${n0(n)} ${n === 1 ? 'visitor' : 'visitors'} from Google`;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const pageOf = p => (p < 10.05 ? 'page one' : `about page ${Math.max(2, Math.ceil((p - 0.5) / 10))}`);
  let charts = [], lastLoad = 0, shown = null;

  // A small builder: h('td', { class: 'num', text: '12' }, child, child).
  function h(tag, props, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return node;
  }
  function s(tag, attrs, text) {
    const node = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text != null) node.textContent = text;
    return node;
  }

  // ---------- the hover note ----------
  function showTip(evt, strong, lines) {
    tip.replaceChildren(h('strong', { text: strong }), ...lines.filter(Boolean).map(l => h('span', { text: l })));
    tip.classList.add('show');
    const r = tip.getBoundingClientRect(), pad = 14;
    let x = evt.clientX + pad, y = evt.clientY + pad;
    if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - pad;
    if (y + r.height > innerHeight - 8) y = evt.clientY - r.height - pad;
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, y)}px`;
  }
  function hideTip() { tip.classList.remove('show'); }
  function hover(node, strong, lines) {
    const on = e => { node.classList.add('on'); showTip(e, strong, lines); };
    node.addEventListener('pointerenter', on);
    node.addEventListener('pointermove', on);
    node.addEventListener('pointerdown', on);
    node.addEventListener('pointerleave', () => { node.classList.remove('on'); hideTip(); });
  }
  addEventListener('scroll', hideTip, { passive: true });

  // ---------- a column chart ----------
  // One measure, one axis. items: [{ value, tone, strong, lines, tick }].
  // Columns are capped at 24px with a 2px gap, rounded at the data end.
  // The top of the axis: a round number at or above the tallest column,
  // chosen so the line half way up is a whole number too.
  function niceMax(v) {
    const pow = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
    return (pow === 1 ? [2, 4, 6, 8, 10] : [1, 2, 3, 4, 5, 6, 8, 10]).map(m => m * pow).find(m => m >= v) || v;
  }
  const axis = v => (v >= 10000 ? `${+(v / 1000).toFixed(1)}K` : n0(v));
  function columns(items, label, height = 150) {
    const box = h('div', { class: 'chart' });
    charts.push(() => {
      const W = Math.max(260, Math.floor(box.clientWidth)), H = height, L = 34, R = 4, T = 8, B = 20;
      const max = niceMax(Math.max(2, ...items.map(i => i.value)));
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': label });
      const plotH = H - T - B, yOf = v => T + plotH * (1 - v / max);
      for (const v of [max, max / 2]) {
        svg.append(s('line', { class: 'grid', x1: L, x2: W - R, y1: yOf(v), y2: yOf(v) }), s('text', { x: L - 6, y: yOf(v) + 3, 'text-anchor': 'end' }, axis(v)));
      }
      svg.append(s('text', { x: L - 6, y: yOf(0) + 3, 'text-anchor': 'end' }, '0'));
      const band = (W - L - R) / items.length, bw = Math.max(2, Math.min(24, band - 2));
      items.forEach((it, i) => {
        const col = s('g', { class: 'col' });
        const x = L + i * band + (band - bw) / 2, bh = it.value > 0 ? Math.max(1.5, plotH * (it.value / max)) : 0;
        if (bh) {
          // A hollow column (still being counted) is drawn inside its own
          // outline so it takes the same room as a filled one.
          const inset = it.tone === 'pending' ? 0.75 : 0;
          const x0 = x + inset, x1 = x + bw - inset, y0 = yOf(0) - bh + inset, y1 = yOf(0), r = Math.max(0, Math.min(4, (bw - 2 * inset) / 2, bh - inset));
          col.append(s('path', { class: `bar ${it.tone}`, d: `M${x0},${y1} L${x0},${y0 + r} Q${x0},${y0} ${x0 + r},${y0} L${x1 - r},${y0} Q${x1},${y0} ${x1},${y0 + r} L${x1},${y1} Z` }));
        }
        col.append(s('rect', { class: 'hit', x: L + i * band, y: T, width: band, height: plotH }));
        hover(col, it.strong, it.lines);
        svg.append(col);
      });
      // Labels under the columns. The ones that name a day go in first;
      // the rest only where there is room left, so a narrow chart keeps
      // its days and drops the hours in between.
      const placed = [];
      for (const lead of [true, false]) {
        items.forEach((it, i) => {
          if (!it.tick || Boolean(it.lead) !== lead) return;
          const half = it.tick.length * 3.1, cx = Math.min(Math.max(L + i * band + band / 2, L + half), W - half);
          if (placed.some(([a, b]) => cx - half < b + 6 && cx + half > a - 6)) return;
          placed.push([cx - half, cx + half]);
          svg.append(s('text', { x: cx, y: H - 5, 'text-anchor': 'middle' }, it.tick));
        });
      }
      svg.append(s('line', { class: 'base', x1: L, x2: W - R, y1: yOf(0), y2: yOf(0) }));
      box.replaceChildren(svg);
    });
    return box;
  }
  const legend = entries => h('div', { class: 'legend' }, entries.filter(Boolean).map(([tone, text]) => h('span', null, h('i', { class: tone }), text)));
  const figures = (head, rows) => h('details', { class: 'figures' },
    h('summary', { text: 'Show the figures' }),
    h('div', { class: 'scroll' }, h('table', { class: 'data' },
      h('thead', null, h('tr', null, head.map((t, i) => h('th', { class: i ? 'num' : '', text: t })))),
      h('tbody', null, rows.map(r => h('tr', null, r.map((t, i) => h('td', { class: i ? 'num' : '', text: t }))))))));

  // ---------- the parts of the page ----------
  function verdict(w) {
    const v = w.verdict, mark = { up: '▲', down: '▼', mixed: '◆', level: '●' }[v.kind] || '●';
    return h('div', { class: `panel verdict ${v.kind}` },
      h('div', { class: 'head' }, h('span', { class: 'mark', 'aria-hidden': 'true', text: mark }), h('h2', { text: v.headline })),
      h('div', { class: 'detail', text: v.detail }),
      h('div', { class: 'tally', text: v.tally }),
      (v.signs || []).map(sign => h('div', { class: `sign ${sign.kind}` }, h('span', { class: 'tag', text: 'Early sign' }), sign.text)),
      h('ul', null, v.reasons.map(r => h('li', { text: r }))),
      h('div', { class: 'hint' },
        `The last 7 days Google has counted (${w.windows.now.text}) against the 7 days before (${w.windows.before.text}).`,
        w.notes.map(n => [h('br'), n])));
  }

  function tiles(w) {
    return h('div', { class: 'kpi-grid' }, w.cells.map(c => {
      const kind = c.change?.kind === 'up' ? 'up' : c.change?.kind === 'down' ? 'down' : 'flat';
      return h('div', { class: 'kpi' },
        h('div', { class: 'label', text: c.label }),
        h('div', { class: 'value', text: c.value }),
        h('div', { class: `delta ${kind}` }, c.change ? `${kind === 'up' ? '▲ ' : kind === 'down' ? '▼ ' : ''}${c.change.text}` : '', h('span', { class: 'vs', text: c.sub })));
    }));
  }

  function hoursPanel(w) {
    const hr = w.hours;
    const panel = h('div', { class: 'panel' }, h('h2', { text: 'Hour by hour' }));
    if (!hr) {
      panel.append(h('div', { class: 'hint', text: 'Google gave no hour by hour figures this time. The day by day figures beside this are not affected.' }));
      return panel;
    }
    const when = hr.latest.tag === 'today' ? 'today' : hr.latest.tag === 'yesterday' ? 'yesterday' : `on ${hr.latest.label}`;
    panel.append(h('div', { class: 'hint', text: `Google has finished counting up to ${hr.latest.to} ${when}. Its hourly figures run about ${hr.behindHours} hours behind the clock, so the latest hours always come later. Times are UK time.` }));
    const title = (r, first) => (first ? (r.tag ? cap(r.tag) : r.label) : cap(r.note));
    const row = (r, first) => h('tr', null,
      h('td', null, h('span', { class: 'name', text: title(r, first) }), (!first || r.tag) && h('span', { class: 'sub', text: r.label })),
      h('td', { class: 'num', text: n0(r.clicks) }), h('td', { class: 'num', text: n0(r.shown) }));
    const body = h('tbody');
    if (hr.soFar.length) {
      body.append(h('tr', { class: 'group' }, h('td', { colspan: 3, text: `${hr.latest.tag ? cap(hr.latest.tag) : hr.latest.label} so far, midnight to ${hr.latest.to}, against the same hours` })));
      hr.soFar.forEach((r, i) => body.append(row(r, i === 0)));
    }
    if (hr.wholeDays.length) {
      body.append(h('tr', { class: 'group' }, h('td', { colspan: 3, text: 'The last whole day' })));
      hr.wholeDays.forEach((r, i) => body.append(row(r, i === 0)));
    }
    panel.append(h('table', { class: 'data hours' },
      h('thead', null, h('tr', null, h('th', { text: '' }), h('th', { class: 'num', text: 'Visitors from Google' }), h('th', { class: 'num', text: 'Times shown' }))), body));

    const pending = hr.strip.some(r => !r.complete);
    const hh = n => String(n).padStart(2, '0');
    panel.append(h('h3', { text: `Times shown in Google, hour by hour, last ${hr.strip.length} hours` }),
      legend([['accent', 'Counted'], pending && ['pending', 'Still being counted']]),
      columns(hr.strip.map(r => ({
        value: r.shown, tone: r.complete ? 'accent' : 'pending',
        strong: `Shown ${times(r.shown)}`,
        lines: [`${r.label}, ${hh(r.hour)}:00 to ${hh(r.hour)}:59`, visitors(r.clicks), !r.complete && 'Google is still counting this hour'],
        tick: r.hour === 0 ? r.label : r.hour % 6 === 0 ? `${hh(r.hour)}:00` : '', lead: r.hour === 0,
      })), 'Times shown in Google for each of the last hours. The figures are in the table under the chart.'),
      figures(['Hour', 'Visitors', 'Times shown'], hr.strip.slice().reverse().map(r => [`${r.label}, ${hh(r.hour)}:00${r.complete ? '' : ' (still counting)'}`, n0(r.clicks), n0(r.shown)])));
    return panel;
  }

  function daysPanel(w) {
    const inWindow = d => d.date >= w.windows.now.start && d.date <= w.windows.now.end;
    const pending = w.days.some(d => d.counting);
    const chart = (field, label) => columns(w.days.map(d => ({
      value: d[field], tone: d.counting ? 'pending' : inWindow(d) ? 'accent' : 'context',
      strong: field === 'clicks' ? visitors(d.clicks) : `Shown ${times(d.shown)}`,
      lines: [d.label, field === 'clicks' ? `Shown ${times(d.shown)}` : visitors(d.clicks), d.counting && 'Google is still counting this day'],
      tick: d.label.startsWith('Mon') ? d.label.replace(/^\S+\s/, '') : '', lead: true,
    })), label, 200);
    return h('div', { class: 'panel' },
      h('h2', { text: 'Day by day' }),
      h('div', { class: 'hint', text: `The last ${w.days.length} days Google has counted. Each column is one of Google's days, which on the UK clock run from ${w.googleDay}.` }),
      legend([['accent', 'Last 7 days'], ['context', 'Earlier'], pending && ['pending', 'Still being counted']]),
      h('h3', { text: 'Visitors from Google' }),
      chart('clicks', 'Visitors from Google for each day. The figures are in the table under the charts.'),
      h('h3', { text: 'Times shown in Google' }),
      chart('shown', 'Times shown in Google for each day. The figures are in the table under the charts.'),
      figures(['Day', 'Visitors', 'Times shown', 'Average position'], w.days.slice().reverse().map(d => [`${d.label}${d.counting ? ' (still counting)' : ''}`, n0(d.clicks), n0(d.shown), d.shown ? p1(d.position) : ''])));
  }

  function keysPanel(w) {
    const marks = { up: '▲', new: '▲', back: '▲', down: '▼', gone: '▼', level: '●', none: '○' };
    const ranked = Boolean(w.rankCheck && w.rankCheck.on);
    const rows = w.keys.map(k => {
      const d = k.direction, a = k.now, b = k.before, e = k.earlier;
      const strip = h('span', { class: 'strip', role: 'img', 'aria-label': `Shown on ${k.strip.filter(c => c.shown).length} of the last ${k.strip.length} days` }, k.strip.map(c => {
        const cellNode = h('i', { class: c.shown ? (c.position < 10.05 ? 'one' : 'lower') : '' });
        hover(cellNode, c.shown ? `Position ${p1(c.position)}` : 'Not shown', [c.label, c.shown ? `Shown ${times(c.shown)}` : '', c.clicks ? visitors(c.clicks) : '']);
        return cellNode;
      }));
      const lead = h('td', { class: 'lead' }, h('span', { class: 'name', text: k.keyword }), k.exact && [' ', h('span', { class: 'chip', title: 'That one search on its own, not the family of searches around it', text: 'Exact' })], k.page && h('span', { class: 'sub', text: `Page shown most: ${k.page}` }));
      const move = h('td', { 'data-label': 'Direction' }, h('span', { class: `move ${d.state}` }, h('i', { 'aria-hidden': 'true', text: marks[d.state] || '●' }), d.text),
        k.recent && h('span', { class: `sub recent ${k.recent.kind}` }, h('i', { 'aria-hidden': 'true', text: '●' }), k.recent.text));
      // The true rank from the daily check: where the site sits in Google's own list for the search as written.
      const r = k.rank;
      const rankWords = r ? `${cap(r.text)}${r.page ? `, with ${r.page}` : ''}` : '';
      // A search with nothing in either week gets one plain line, not a row of blanks.
      if (d.state === 'none') {
        const quiet = k.lastSeen
          ? `Not shown in the last 14 days. Last shown on ${k.lastSeen.label}, at position ${p1(k.lastSeen.position)}.`
          : 'Google has not shown the site for this search in the last 6 weeks.';
        return h('tr', { class: 'quiet' }, lead, move, h('td', { colspan: 7, class: 'soft wide' }, quiet, r && h('span', { class: 'truth', text: ` True rank on ${r.label}: ${r.text}${r.page ? `, with ${r.page}` : ''}.` })));
      }
      return h('tr', null, lead, move,
        ranked && h('td', { class: 'num', 'data-label': 'True rank' }, r ? [h('span', { class: 'name', title: rankWords, text: cap(r.text) }), h('span', { class: `sub ${r.change.kind}`, text: `${r.change.text}${r.old ? `. Last checked ${r.label}` : ''}${r.failedOn ? `. The check on ${r.failedOn} did not come back` : ''}` })] : h('span', { class: 'soft', text: 'Not checked yet' })),
        h('td', { class: 'num', 'data-label': 'Average when shown' }, a.shown ? [p1(a.position), h('span', { class: 'sub', text: pageOf(a.position) })] : h('span', { class: 'soft', text: 'Not shown' })),
        h('td', { class: 'num soft', 'data-label': '7 days before', text: b.shown ? p1(b.position) : 'Not shown' }),
        !ranked && h('td', { class: 'num soft extra', 'data-label': '7 before that', text: e.shown ? p1(e.position) : 'Not shown' }),
        h('td', { class: 'num', 'data-label': 'Times shown' }, n0(a.shown), h('span', { class: 'sub', text: `${n0(b.shown)} before` })),
        h('td', { class: 'num', 'data-label': 'Visitors', text: n0(a.clicks) }),
        h('td', { class: 'wide last', 'data-label': 'Day by day' }, strip),
        h('td', { class: 'when', 'data-label': 'Last shown' }, k.lastSeen ? [k.lastSeen.label, h('span', { class: 'sub', text: `position ${p1(k.lastSeen.position)}` })] : h('span', { class: 'soft', text: 'Not in the last 6 weeks' })));
    });
    return h('div', { class: 'panel' },
      h('h2', { text: 'Key searches' }),
      h('div', { class: 'hint', text: `Each row is a key search and the family of searches that contain its words, unless it is marked Exact. Average when shown is the average place in Google at the times the site was shown, over the last 7 days Google has counted (${w.windows.now.text}). Lower is better: 1 is the top, and 1 to 10 is page one.${ranked ? ` True rank is where the site sits in Google UK's own results for the search exactly as written, down to 100th, looked up once a day${w.rankCheck.label ? ` (last on ${w.rankCheck.label})` : ''}.` : ''}` }),
      legend([['accent', 'Shown on page one that day'], ['lower', 'Shown lower down'], ['empty', 'Not shown that day']]),
      h('table', { class: 'data cards' },
        h('thead', null, h('tr', null,
          h('th', { text: 'Key search' }), h('th', { text: 'Direction' }), ranked && h('th', { class: 'num', text: 'True rank' }), h('th', { class: 'num', text: 'Average when shown' }), h('th', { class: 'num', text: '7 days before' }), !ranked && h('th', { class: 'num', text: '7 before that' }),
          h('th', { class: 'num', text: 'Times shown' }), h('th', { class: 'num', text: 'Visitors' }), h('th', { text: `Day by day, to ${w.lastLabel}` }), h('th', { text: 'Last shown' }))),
        h('tbody', null, rows)));
  }

  function newPanel(w) {
    // The link is the address Google gave, and only when it is plainly a
    // web address. The reader sees the short form.
    const pageLink = r => (/^https?:\/\//i.test(r.url || '') ? h('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer', text: r.page }) : h('span', { class: 'name', text: r.page }));
    const table = (head, rows) => h('table', { class: 'data cards slim' }, h('thead', null, h('tr', null, head.map((t, i) => h('th', { class: i > 1 ? 'num' : '', text: t })))), h('tbody', null, rows));
    const nums = r => [
      h('td', { class: 'when', 'data-label': 'First shown', text: r.firstLabel }),
      h('td', { class: 'num', 'data-label': 'Shown', text: n0(r.shown) }),
      h('td', { class: 'num', 'data-label': 'Visitors', text: n0(r.clicks) }),
      h('td', { class: 'num', 'data-label': 'Position', text: p1(r.position) })];
    const more = (total, listed, how) => (total > listed ? ` ${n0(total)} in all; ${how}.` : '');
    const tooNew = 'There are not yet four weeks of earlier Google figures for this site, so Pulse cannot tell what is new.';
    const pages = h('div', { class: 'panel' },
      h('h2', { text: 'Pages Google has started to show' }),
      h('div', { class: 'hint', text: `Pages shown in a search in the last 7 days that were not shown at all in the month before.${more(w.newPages.total, w.newPages.rows.length, `the ${n0(w.newPages.rows.length)} shown most are listed`)}` }),
      w.newPages.rows.length
        ? table(['Page', 'First shown', 'Times shown', 'Visitors', 'Position'], w.newPages.rows.map(r => h('tr', null, h('td', { class: 'lead' }, pageLink(r)), nums(r))))
        : h('div', { class: 'soft', text: w.newPages.known ? 'No new pages in the last 7 days.' : tooNew }));
    const searches = h('div', { class: 'panel' },
      h('h2', { text: 'Searches Google has started to show you for' }),
      h('div', { class: 'hint', text: `Searches the site was shown for in the last 7 days and not in the month before, leaving out ones that name the business. Ones that belong to a key search come first; most of the rest are one-offs.${more(w.newSearches.total, w.newSearches.rows.length, `${n0(w.newSearches.rows.length)} are listed`)}` }),
      w.newSearches.rows.length
        ? table(['Search', 'First shown', 'Times shown', 'Visitors', 'Position'], w.newSearches.rows.map(r => h('tr', null, h('td', { class: 'lead' }, h('span', { class: 'name', text: r.query }), r.key && h('span', { class: 'sub', text: `Part of the key search "${r.key}"` })), nums(r))))
        : h('div', { class: 'soft', text: w.newSearches.known ? 'No new searches in the last 7 days.' : tooNew }));
    return h('div', { class: 'watch-cols' }, pages, searches);
  }

  function smallPrint(w) {
    const lines = [
      'Everything here comes from Google Search Console and nowhere else. Google goes on counting a day for some hours after it ends, so the newest figures can still rise a little.',
      'Position is the average place in Google\'s results at the times the site was shown. Google only records a position when the site was actually shown, so a search marked Not shown has no position: the site may sit too far down to be seen, or not be there at all.',
      'A key search stands for the whole family of searches that contain its words. One marked Exact is that one search on its own.',
      `Non-brand means searches that do not include the name ${w.site.clientName}. Google keeps some searches private and never lists them: they are in the totals, but they cannot be counted as non-brand or put against a key search.`,
      'The verdict is worked out by rule, not by eye. A key search counts one for when it is up, or when it has started to show or come back on at least 3 showings. It counts one against when it is down, or when it has stopped showing after at least 3 showings in the 7 days before. Two or more either way decides whether the key searches are gaining or losing ground. Visitors from Google are judged on their own.',
      'A count is only called up or down when it has moved by at least 8 and at least 12 percent. A position is only called up or down when it has moved a full place on at least 10 showings in each of the two weeks. A search shown more often but lower down, or higher up but less often, is called neither.',
      'Newly showing means the site was not shown for that search at all in the month before. Showing again means it was, but not in the 7 days before.',
      'An early sign is a key search that has sat at least 2 places away from its usual place on each of the last 2 days Google has counted. Its usual place is the middle one of the 5 days before, so one odd day cannot set it off. It is looked for on the search exactly as written where that has the showings. It is a prompt to look, and is not part of the verdict.',
      w.rankCheck && w.rankCheck.on && 'True rank is looked up once a day through Bright Data: Google UK, in English, as a desktop sees it with no town set, the first 100 results. It is the place of the first page of the site in the ordinary results, leaving out adverts, maps and pictures. Your own searches can differ, because Google also goes by where you are and what you have searched before.',
      `The 7 day figures use Google's days, which on the UK clock run from ${w.googleDay}, and leave out the day still running. The hour by hour figures are on the UK clock.`,
      'This page is private to you. Nothing on it is sent to a client.',
    ];
    return h('div', { class: 'panel' }, h('h2', { text: 'How to read this page' }), h('ul', { class: 'smallprint' }, lines.filter(Boolean).map(l => h('li', { text: l }))));
  }

  function siteLine(w) {
    const at = new Date(w.fetchedAt).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
    return h('div', { class: 'watch-site' },
      h('h1', { text: w.site.clientName }),
      w.site.domain && h('a', { href: `https://${w.site.domain}`, target: '_blank', rel: 'noopener noreferrer', text: w.site.domain }),
      h('span', { class: 'hint', text: `Read from Google at ${at}. This page checks again every 15 minutes while it is open.` }));
  }

  // A line above the figures when a later check did not work, so the
  // reader knows the figures under it are the earlier ones.
  function note(text) {
    notice.textContent = text || '';
    notice.hidden = !text;
  }
  const checkedAt = w => new Date(w.fetchedAt).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });

  function render(w) {
    // Built in full before anything on the page is replaced, so figures
    // this page cannot draw leave the last good page standing.
    const open = [...root.querySelectorAll('details.figures')].map(d => d.open);
    const before = charts;
    charts = [];
    let parts;
    try {
      parts = [siteLine(w), verdict(w), tiles(w), h('div', { class: 'watch-cols' }, hoursPanel(w), daysPanel(w)), keysPanel(w), newPanel(w), smallPrint(w)];
    } catch (err) {
      charts = before;
      throw err;
    }
    shown = w;
    document.title = `${w.site.clientName}: ${w.verdict.headline}. Google watch`;
    root.replaceChildren(...parts);
    // A table of figures the reader had open stays open.
    root.querySelectorAll('details.figures').forEach((d, i) => { d.open = Boolean(open[i]); });
    for (const draw of charts) draw();
  }
  function problem(title, text) {
    shown = null;
    charts = [];
    note('');
    root.replaceChildren(h('div', { class: 'panel watch-error' }, h('h2', { text: title }), h('p', { text }), h('p', null, h('a', { class: 'btn', href: '/', text: 'Back to all sites' }))));
  }
  // A check that did not work. With figures already on the page they
  // stay, under a line saying so; with none, the page says what happened.
  function failed(title, text) {
    if (shown) note(`${title}: ${text} The figures below are from ${checkedAt(shown)}.`);
    else problem(title, text);
  }

  // ---------- loading ----------
  async function load(fresh) {
    if (!siteId) return problem('No site chosen', 'Open the Google watch from a site card in Pulse.');
    refreshBtn.disabled = true;
    root.classList.add('stale');
    try {
      let res, data;
      try {
        res = await fetch(`/api/sites/${siteId}/watch${fresh ? '?fresh=1' : ''}`, { headers: { Accept: 'application/json' } });
        if (res.status === 401) { location.href = `/login?next=/watch/${siteId}`; return; }
        data = await res.json().catch(() => null);
      } catch {
        return failed('Pulse could not be reached', 'Check the connection and try again.');
      }
      lastLoad = Date.now();
      // The site has gone, or has nothing to watch any more: the old
      // figures no longer stand.
      if (res.status === 404) return problem('That site is not in Pulse', 'It may have been removed. Go back to all sites and open the Google watch from a site card.');
      if (res.status === 409) return problem('Nothing to watch yet', data?.error || 'This site is missing its key searches or its Search Console property.');
      if (!res.ok) return failed('The Google watch could not be read', data?.error || 'Something went wrong. Try again in a minute.');
      try {
        if (!data || !data.verdict || !Array.isArray(data.keys)) throw new Error('not the watch figures');
        render(data);
        note('');
      } catch (err) {
        console.error('[watch] the page could not be drawn', err);
        failed('This page could not be drawn', 'The figures came back in a form the page does not know. Reload the page, and if it stays, tell whoever looks after Pulse.');
      }
    } finally {
      refreshBtn.disabled = false;
      root.classList.remove('stale');
    }
  }
  refreshBtn.addEventListener('click', () => load(true));
  setInterval(() => { if (!document.hidden) load(false); }, REFRESH_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastLoad > REFRESH_MS) load(false); });
  let resizing;
  addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { for (const draw of charts) draw(); }, 150); });
  load(false);
})();
