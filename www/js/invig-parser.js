/* Copied from shovon-mandal/invigilation-duty-finder (js/parser.js). Sets window.Parser. */
/* Invigilation Duty Finder — parsers
 * Turns a duty list (Excel / CSV / PDF) and a faculty list (Excel / CSV / PDF)
 * into plain JSON. Works in the browser (window.Parser) and in Node (module.exports).
 */
(function (root) {
  'use strict';

  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const INITIAL_RE = /^[A-Z][A-Za-z]{0,7}$/;
  const TIME_RE = /(\d{1,2})\s*[:.]\s*(\d{2})\s*([ap])\.?\s*m\.?/i;
  const RANGE_RE = /(\d{1,2}\s*[:.]\s*\d{2}\s*[ap]\.?\s*m\.?)\s*(?:-|–|—|to)\s*(\d{1,2}\s*[:.]\s*\d{2}\s*[ap]\.?\s*m\.?)/i;

  const clean = (v) => (v === null || v === undefined ? '' : String(v)).replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  const pad = (n) => String(n).padStart(2, '0');

  /* ---------- dates & times ---------- */
  function parseDate(v) {
    if (v instanceof Date && !isNaN(v)) {
      // SheetJS gives local midnight; add 12h guard against TZ drift
      const d = new Date(v.getTime() + 12 * 3600e3);
      return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
    }
    const s = clean(v);
    let m = s.match(/\b(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})\b/);
    if (m) {
      let y = +m[3]; if (y < 100) y += 2000;
      return { y, m: +m[2], d: +m[1] };            // Bangladesh style: DD.MM.YYYY
    }
    m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
    if (m) return { y: +m[1], m: +m[2], d: +m[3] };
    m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\.?,?\s+(\d{4})\b/);
    if (m && MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) >= 0)
      return { y: +m[3], m: MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, d: +m[1] };
    return null;
  }
  const dateKey = (p) => `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  const dateLabel = (p) => `${pad(p.d)}.${pad(p.m)}.${p.y}`;
  const dayName = (p) => DAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];

  function parseTime(s) {
    const m = String(s).match(TIME_RE);
    if (!m) return null;
    let h = +m[1] % 12; if (m[3].toLowerCase() === 'p') h += 12;
    return h * 60 + +m[2];
  }
  function fmtTime(min) {
    let h = Math.floor(min / 60) % 24, m = min % 60;
    const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    return `${h}:${pad(m)} ${ap}`;
  }
  /** "10.30 am -12.00 pm" -> {start, end, text:"10:30 AM–12:00 PM"} */
  function parseRange(s) {
    const m = String(s).match(RANGE_RE);
    if (!m) return null;
    const start = parseTime(m[1]); let end = parseTime(m[2]);
    if (end < start && end < 12 * 60) end += 12 * 60;         // fixes typos like "02.00 pm - 03.30 am"
    return { start, end, text: `${fmtTime(start)}–${fmtTime(end)}` };
  }

  /* ---------- legend: "R1: 10.30 am -12.00 pm" ---------- */
  function findLegend(texts) {
    const legend = {};
    const re = /\b([A-Z]{1,2}\d{1,2})\s*[:=]\s*(\d{1,2}\s*[:.]\s*\d{2}\s*[ap]\.?\s*m\.?\s*(?:-|–|—|to)\s*\d{1,2}\s*[:.]\s*\d{2}\s*[ap]\.?\s*m\.?)/gi;
    texts.forEach((t) => {
      let m; re.lastIndex = 0;
      while ((m = re.exec(t))) { const r = parseRange(m[2]); if (r) legend[m[1].toUpperCase()] = r; }
    });
    return legend;
  }

  /* ---------- a single cell: "306 + CI", 306, "Lab-2 (CI)" ---------- */
  function parseCell(v) {
    let s = clean(v);
    if (!s || s === '-' || /^(x|n\/?a|off|—)$/i.test(s)) return null;
    if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
    const ci = /\bC\.?\s?I\b|chief/i.test(s);
    const room = clean(s.replace(/\(?\s*\+?\s*\bC\.?\s?I\b\s*\)?/gi, ' ').replace(/chief\s*invigilator/i, '').replace(/[+,;]+\s*$/, ''));
    if (!room) return null;
    return { room, ci };
  }

  /* "MTN(110), AKT(302 + CI)" -> [{fac, room, ci}] */
  function parseOthers(s) {
    const out = []; const re = /([A-Za-z][A-Za-z.]{0,9})\s*\(\s*([^)]+?)\s*\)/g; let m;
    while ((m = re.exec(clean(s)))) {
      const c = parseCell(m[2]);
      if (c) out.push({ fac: m[1].replace(/\./g, '').toUpperCase(), room: c.room, ci: c.ci });
    }
    return out;
  }

  function shiftInfo(label, legend) {
    const code = (clean(label).match(/^([A-Z]{1,2}\d{1,2})\b/i) || [])[1];
    const r = parseRange(label) || (code && legend[code.toUpperCase()]) || null;
    return {
      shift: code ? code.toUpperCase() : '',
      time: r ? r.text : '',
      start: r ? r.start : 9999,
      end: r ? r.end : 9999,
      display: code ? (r ? `${code.toUpperCase()} | ${r.text}` : code.toUpperCase()) : (r ? r.text.replace('–', ' - ') : clean(label)),
    };
  }

  /* ---------- main: a 2-D grid of cells -> duties ---------- */
  function gridToSchedule(grid, extraTexts) {
    const texts = [];
    grid.forEach((row) => row.forEach((c) => { const t = clean(c); if (t) texts.push(t); }));
    (extraTexts || []).forEach((t) => texts.push(t));
    const legend = findLegend(texts);
    const meta = { title: '', dept: '', legend };
    texts.slice(0, 40).forEach((t) => {
      if (!meta.dept && /^(department|dept\.?) of/i.test(t)) meta.dept = t;
      if (!meta.title && /(invigilat|exam|duty)/i.test(t) && t.length < 90 && !/^date/i.test(t)) meta.title = t;
    });

    // header row
    let h = -1, dateCol = -1, shiftCol = -1;
    for (let r = 0; r < Math.min(grid.length, 60) && h < 0; r++) {
      const row = grid[r].map(clean);
      const dc = row.findIndex((c) => /^date/i.test(c) || /^day$/i.test(c));
      const sc = row.findIndex((c) => /^(shift|time|slot|session)/i.test(c));
      if (dc >= 0 && sc >= 0) { h = r; dateCol = dc; shiftCol = sc; }
    }
    if (h < 0) return null;
    const head = grid[h].map(clean);

    // list format? (Date | Shift | Room | Faculty ...)
    const roomCol = head.findIndex((c) => /^room/i.test(c));
    const facCol = head.findIndex((c) => /^(faculty|initial|invigilator|teacher|name|code)/i.test(c));
    const duties = [];
    let cur = null;
    const stopRow = (row) => row.some((c) => /^(shift\s*:|ci\s*=|note\s*:)/i.test(clean(c)));

    if (roomCol >= 0 && facCol >= 0) {
      const ciCol = head.findIndex((c) => /^(ci|chief|duty\s*type|role)/i.test(c));
      for (let r = h + 1; r < grid.length; r++) {
        const row = grid[r]; if (stopRow(row)) break;
        const p = parseDate(row[dateCol]); if (p) cur = p;
        const room = parseCell(row[roomCol]);
        if (!cur || !room) continue;
        const ci = room.ci || (ciCol >= 0 && /chief|^ci$|yes|✓/i.test(clean(row[ciCol])));
        clean(row[facCol]).split(/[,;/&]+|\s+and\s+/).map(clean).filter(Boolean).forEach((f) => {
          duties.push(makeDuty(cur, row[shiftCol], room.room, f.toUpperCase(), ci, legend));
        });
      }
    } else {
      const facCols = [], otherCols = [];
      let othersStart = -1;
      head.forEach((c, i) => {
        if (i <= Math.max(dateCol, shiftCol)) return;
        if (/^other/i.test(c)) { othersStart = i; return; }
        if (othersStart >= 0) { otherCols.push(i); return; }
        if (INITIAL_RE.test(c)) facCols.push([i, c.toUpperCase()]);
      });
      if (othersStart >= 0) otherCols.unshift(othersStart);
      for (let r = h + 1; r < grid.length; r++) {
        const row = grid[r]; if (stopRow(row)) break;
        const p = parseDate(row[dateCol]); if (p) cur = p;
        const label = clean(row[shiftCol]);
        if (!cur || !label) continue;
        facCols.forEach(([i, fac]) => {
          const c = parseCell(row[i]);
          if (c) duties.push(makeDuty(cur, label, c.room, fac, c.ci, legend));
        });
        otherCols.forEach((i) => parseOthers(row[i]).forEach((o) => duties.push(makeDuty(cur, label, o.room, o.fac, o.ci, legend))));
      }
    }
    if (!duties.length) return null;
    return finish(duties, meta);
  }

  function makeDuty(p, label, room, fac, ci, legend) {
    const s = shiftInfo(label, legend);
    return { date: dateKey(p), dateLabel: dateLabel(p), day: dayName(p), slot: clean(label), shift: s.shift, time: s.time, start: s.start, end: s.end, shiftDisplay: s.display, room: String(room), fac, ci: !!ci };
  }

  function finish(duties, meta) {
    duties.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start || a.slot.localeCompare(b.slot) || a.room.localeCompare(b.room, undefined, { numeric: true }) || a.fac.localeCompare(b.fac));
    // de-duplicate
    const seen = new Set();
    duties = duties.filter((d) => { const k = [d.date, d.slot, d.room, d.fac].join('|'); if (seen.has(k)) return false; seen.add(k); return true; });
    return { meta, duties };
  }

  /* ---------- PDF (text items with positions) -> grid ---------- */
  // items: [{str, x, y, w, page}] with y measured from the top of the page (grows downward)
  function pdfItemsToSchedule(items) {
    items = items.filter((it) => clean(it.str));
    const pages = [...new Set(items.map((i) => i.page))].sort((a, b) => a - b);
    let anchors = null; const rows = []; const dateMarks = []; const extra = [];
    let stopped = false; let yOff = 0;

    for (const pg of pages) {
      const its = items.filter((i) => i.page === pg).map((i) => ({ ...i, gy: i.y + yOff }));
      const maxY = Math.max(...its.map((i) => i.y)); yOff += maxY + 50;
      const lines = groupLines(its);
      lines.forEach((ln) => extra.push(ln.map((i) => i.str).join(' ')));
      // header line on this page
      const hl = lines.findIndex((ln) => { const t = ln.map((i) => i.str).join(' '); return /date/i.test(t) && /shift|time/i.test(t); });
      let startLine = 0;
      if (hl >= 0) { anchors = buildAnchors(lines[hl]); startLine = hl + 1; }
      if (!anchors || stopped) continue;
      for (let li = startLine; li < lines.length; li++) {
        const gapW = anchors.gap * 1.6;
        const words = lines[li].flatMap((it) => (it.w > gapW && /\s\S/.test(it.str.trim()) && !RANGE_RE.test(it.str) ? splitWords(it) : [{ str: clean(it.str), x: it.x, w: it.w, gy: it.gy, page: it.page }]));
        const text = words.map((w) => w.str).join(' ');
        if (/^(shift\s*:|ci\s*=|note\s*:)/i.test(text)) { stopped = true; break; }
        const row = { y: avg(words.map((w) => w.gy)), shift: [], cells: {}, others: [] };
        words.forEach((w) => {
          const cx = w.x + w.w / 2;
          if (/^\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}$/.test(w.str) || /^(sat|sun|mon|tue|wed|thu|fri)[a-z]*\.?$/i.test(w.str)) {
            if (cx < anchors.facStart) { dateMarks.push({ y: w.gy, str: w.str }); return; }
          }
          if (cx < anchors.facStart) { if (cx > anchors.dateEnd) row.shift.push(w); else dateMarks.push({ y: w.gy, str: w.str }); return; }
          if (/^[A-Za-z][A-Za-z.]{0,9}\s*\(/.test(w.str) || (anchors.othersX !== null && cx >= anchors.othersX)) { row.others.push(w); return; }
          let best = null, bd = 1e9;
          anchors.cols.forEach((c) => { const d = Math.abs(c.x - cx); if (d < bd) { bd = d; best = c; } });
          if (best) (row.cells[best.name] = row.cells[best.name] || []).push(w);
        });
        if (row.shift.length || Object.keys(row.cells).length || row.others.length) rows.push(row);
      }
    }
    if (!anchors || !rows.length) return null;

    // date blocks: a date "08.12.2026" + optional weekday right under it
    const blocks = [];
    dateMarks.sort((a, b) => a.y - b.y).forEach((m) => {
      if (parseDate(m.str)) blocks.push({ p: parseDate(m.str), ys: [m.y] });
      else if (blocks.length) blocks[blocks.length - 1].ys.push(m.y);
    });
    const dataRows = rows.filter((r) => r.shift.length);
    if (!blocks.length || !dataRows.length) return null;
    const assign = partitionRows(dataRows.map((r) => r.y), blocks.map((b) => avg(b.ys)));

    // emit a grid in the same shape as the Excel sheet
    const facNames = anchors.cols.map((c) => c.name);
    const grid = [['Date & Day', 'Shift', ...facNames, 'Others']];
    let lastBlock = -1;
    dataRows.forEach((r, i) => {
      const b = assign[i];
      const out = [b !== lastBlock ? dateLabel(blocks[b].p) : '', r.shift.sort((a, c) => a.x - c.x).map((w) => w.str).join(' ')];
      lastBlock = b;
      facNames.forEach((n) => out.push((r.cells[n] || []).sort((a, c) => a.x - c.x).map((w) => w.str).join(' ')));
      out.push(r.others.sort((a, c) => a.x - c.x).map((w) => w.str).join(' '));
      grid.push(out);
    });
    const res = gridToSchedule(grid, extra);
    if (res) {
      extra.slice(0, 30).forEach((t) => {
        if (!res.meta.dept && /^(department|dept\.?) of/i.test(t)) res.meta.dept = t;
        if (!res.meta.title && /(invigilat|exam)/i.test(t) && t.length < 90 && !/^date/i.test(t)) res.meta.title = t;
      });
    }
    return res;
  }

  // contiguous partition of rows into K date blocks so that each block's rows are centred on its date label
  function partitionRows(ys, centers) {
    const N = ys.length, K = centers.length;
    if (K === 1) return ys.map(() => 0);
    const pre = [0]; ys.forEach((y) => pre.push(pre[pre.length - 1] + y));
    const cost = (k, i, j) => { const m = (pre[j] - pre[i]) / (j - i); return (m - centers[k]) ** 2; };
    const INF = 1e18;
    const dp = Array.from({ length: K + 1 }, () => new Array(N + 1).fill(INF));
    const bk = Array.from({ length: K + 1 }, () => new Array(N + 1).fill(-1));
    dp[0][0] = 0;
    for (let k = 1; k <= K; k++)
      for (let j = k; j <= N; j++)
        for (let i = k - 1; i < j; i++) {
          const v = dp[k - 1][i] + cost(k - 1, i, j);
          if (v < dp[k][j]) { dp[k][j] = v; bk[k][j] = i; }
        }
    const out = new Array(N); let j = N;
    for (let k = K; k >= 1; k--) { const i = bk[k][j]; for (let t = i; t < j; t++) out[t] = k - 1; j = i; }
    return out;
  }

  function groupLines(its) {
    const sorted = [...its].sort((a, b) => a.gy - b.gy || a.x - b.x);
    const lines = [];
    sorted.forEach((it) => {
      const ln = lines[lines.length - 1];
      if (ln && Math.abs(ln.y - it.gy) <= Math.max(2.5, (it.h || 8) * 0.4)) { ln.items.push(it); }
      else lines.push({ y: it.gy, items: [it] });
    });
    return lines.map((l) => l.items.sort((a, b) => a.x - b.x));
  }
  // split a text item into words with estimated x positions
  function splitWords(it) {
    const s = it.str; const out = []; const re = /\S+/g; let m;
    const cw = s.length ? it.w / s.length : 0;
    while ((m = re.exec(s))) out.push({ str: m[0], x: it.x + m.index * cw, w: m[0].length * cw, gy: it.gy, page: it.page });
    // re-attach "+ CI" / "CI" tokens to the room before them
    const merged = [];
    out.forEach((w) => {
      const prev = merged[merged.length - 1];
      if (prev && (/^\+?\s*C\.?I\.?$/i.test(w.str) || w.str === '+' || /\+\s*$/.test(prev.str))) { prev.str += ' ' + w.str; prev.w = w.x + w.w - prev.x; }
      else merged.push(w);
    });
    return merged;
  }
  function buildAnchors(line) {
    const words = line.flatMap(splitWords);
    const shiftW = words.find((w) => /^(shift|time|slot)/i.test(w.str));
    const dateW = words.find((w) => /^date/i.test(w.str));
    const cols = []; let othersX = null;
    words.forEach((w) => {
      if (w.x <= shiftW.x) return;
      if (/^other/i.test(w.str)) { othersX = w.x - 4; return; }
      if (othersX === null && /^[A-Z][A-Za-z]{0,7}$/.test(w.str)) cols.push({ name: w.str.toUpperCase(), x: w.x + w.w / 2, left: w.x });
    });
    const gap = cols.length > 1 ? (cols[1].x - cols[0].x) : 20;
    const facStart = cols.length ? cols[0].x - gap / 2 : shiftW.x + 60;
    const dateEnd = dateW ? (dateW.x + shiftW.x) / 2 + 6 : shiftW.x - 20;
    if (othersX !== null && cols.length) othersX = Math.max(othersX, cols[cols.length - 1].x + gap / 2);
    return { cols, othersX, facStart, dateEnd, gap };
  }
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;

  /* ---------- Faculty list ---------- */
  const PHONE_RE = /(?:\+?88)?\s?(01\d{3}[-\s]?\d{6})\b/;
  function parseFacultyLines(lines) {
    const map = {};
    lines.forEach((raw) => {
      const t = clean(raw);
      const ph = t.match(PHONE_RE); if (!ph) return;
      const before = t.slice(0, ph.index).trim();
      const after = t.slice(ph.index + ph[0].length).trim();
      const m = before.match(/^(?:\d+\.?\s+)?(.+?)\s+([A-Z]{1,6})\s+(.+)$/);
      if (!m) return;
      const email = (after.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/) || [''])[0];
      add(map, m[2], m[1], m[3], ph[1], email);
    });
    return map;
  }
  function add(map, ini, name, desig, phone, email) {
    ini = clean(ini).toUpperCase(); if (!ini || ini === '-') return;
    phone = clean(phone).replace(/[^\d+]/g, '');
    let subject = '';
    const dm = clean(desig).match(/^(.*?)\s+([A-Z]{2,5})$/);
    if (dm) { desig = dm[1]; subject = dm[2]; }
    const f = map[ini] || (map[ini] = { initial: ini, name: clean(name), designation: clean(desig), subject, phones: [], email: '' });
    if (phone && !f.phones.includes(phone)) f.phones.push(phone);
    if (!f.email && email) f.email = email;
  }
  function parseFacultyGrid(grid) {
    for (let r = 0; r < Math.min(grid.length, 30); r++) {
      const row = grid[r].map(clean);
      const ni = row.findIndex((c) => /^(full\s*)?name/i.test(c));
      const ii = row.findIndex((c) => /(acronym|initial|short|code)/i.test(c));
      const pi = row.findIndex((c) => /(mobile|phone|contact|cell)/i.test(c));
      if (ni >= 0 && ii >= 0 && pi >= 0) {
        const di = row.findIndex((c) => /designation|position|title/i.test(c));
        const si = row.findIndex((c) => /^(subject|dept|department)/i.test(c));
        const ei = row.findIndex((c) => /mail/i.test(c));
        const map = {};
        for (let k = r + 1; k < grid.length; k++) {
          const g = grid[k].map(clean);
          if (!g[ii] || !g[ni] || /acronym|initial/i.test(g[ii])) continue;
          add(map, g[ii], g[ni], (di >= 0 ? g[di] : '') + (si >= 0 && g[si] ? ' ' + g[si] : ''), g[pi], ei >= 0 ? g[ei] : '');
        }
        if (Object.keys(map).length) return map;
      }
    }
    return parseFacultyLines(grid.map((row) => row.map(clean).join(' ')));
  }
  function pdfItemsToFaculty(items) {
    const lines = [];
    [...new Set(items.map((i) => i.page))].forEach((pg) => {
      groupLines(items.filter((i) => i.page === pg).map((i) => ({ ...i, gy: i.y }))).forEach((l) => lines.push(l.map((i) => i.str).join(' ')));
    });
    return parseFacultyLines(lines);
  }

  /* ---------- derived views ---------- */
  function slotKey(d) { return d.date + '|' + d.slot + '|' + d.room; }
  const shiftKey = (d) => d.date + '|' + d.slot;
  // chief invigilators of every shift: { "date|slot": [{fac, room}] }
  function shiftCIs(schedule) {
    const m = {};
    schedule.duties.forEach((d) => { if (d.ci) (m[shiftKey(d)] = m[shiftKey(d)] || []).push({ fac: d.fac, room: d.room }); });
    return m;
  }
  // the CI for a room in a shift: the one sitting in that room, else every CI of the shift
  function ciFor(cis, d) {
    const all = cis[shiftKey(d)] || [];
    const here = all.filter((c) => c.room === d.room);
    return here.length ? here : all;
  }
  function facultyDuties(schedule, ini) {
    ini = ini.toUpperCase();
    const bySlot = {}; const cis = shiftCIs(schedule);
    schedule.duties.forEach((d) => { (bySlot[slotKey(d)] = bySlot[slotKey(d)] || []).push(d); });
    return schedule.duties.filter((d) => d.fac === ini).map((d) => {
      const ci = ciFor(cis, d);
      const clash = schedule.duties.filter((o) => o !== d && o.fac === ini && o.date === d.date && o.start < (d.end || 9999) && d.start < (o.end || 9999) && d.start < 9999);
      return { ...d, clash: clash.map((o) => `${o.shiftDisplay} in Room ${o.room}`), type: d.ci ? 'Chief Invigilator' : 'Invigilator', with: bySlot[slotKey(d)].filter((m) => m.fac !== ini).map((m) => m.fac), ciList: ci.map((c) => c.fac), ciInfo: ci };
    });
  }
  function groupSlots(schedule, filter) {
    const groups = {}; const cis = shiftCIs(schedule);
    schedule.duties.filter(filter).forEach((d) => {
      const k = slotKey(d);
      if (!groups[k]) { const ci = ciFor(cis, d); groups[k] = { ...d, facs: [], ciList: ci.map((c) => c.fac), ciInfo: ci }; }
      groups[k].facs.push(d.fac);
    });
    return Object.values(groups);
  }
  function roomDuties(schedule, room) {
    const want = String(room).toUpperCase().replace(/\s+/g, '');
    return groupSlots(schedule, (d) => d.room.toUpperCase().replace(/\s+/g, '') === want);
  }
  function dateDuties(schedule, date) { return groupSlots(schedule, (d) => d.date === date); }
  // one row per chief invigilator per shift
  function ciRoster(schedule) { return schedule.duties.filter((d) => d.ci).map((d) => ({ ...d })); }
  function allDates(schedule) {
    const m = {}; schedule.duties.forEach((d) => { (m[d.date] = m[d.date] || { date: d.date, dateLabel: d.dateLabel, day: d.day, n: 0, rooms: new Set() }).n++; m[d.date].rooms.add(d.slot + d.room); });
    return Object.values(m).map((x) => ({ date: x.date, dateLabel: x.dateLabel, day: x.day, n: x.n, slots: x.rooms.size }));
  }
  function allFaculty(schedule) { return [...new Set(schedule.duties.map((d) => d.fac))].sort(); }
  function allRooms(schedule) { return [...new Set(schedule.duties.map((d) => d.room))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); }

  const api = { parseDate, parseRange, parseCell, parseOthers, gridToSchedule, pdfItemsToSchedule, parseFacultyGrid, pdfItemsToFaculty, parseFacultyLines, facultyDuties, roomDuties, dateDuties, ciRoster, shiftCIs, allDates, allFaculty, allRooms };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Parser = api;
})(typeof window !== 'undefined' ? window : globalThis);
