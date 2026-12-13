// Routine PDF parser — works with pdf.js (browser or Node).
// Extracts: all classes (every teacher), faculty list, CR/ACR list, semester, effective date.

const DAY_MAP = { sat: 6, sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5 };
const TIME_RE = /(\d{1,2})[:.](\d{2})\s*(AM|PM)\s*[–-]\s*(\d{1,2})[:.](\d{2})\s*(AM|PM)/i;
const PHONE_RE = /^(?:\+?88)?01\d{3}-?\d{6}$/;
const EMAIL_RE = /^\S+@\S+\.\S+$/;

function to24(h, m, ap) {
  h = +h; m = +m; ap = ap.toUpperCase();
  if (ap === 'PM' && h !== 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return h * 60 + m;
}

function parseRange(s) {
  const m = s.match(TIME_RE);
  if (!m) return null;
  let a = to24(m[1], m[2], m[3]);
  let b = to24(m[4], m[5], m[6]);
  if (b <= a) b += 12 * 60; // fixes typos like "03:30 PM – 04:30 AM"
  if (b - a > 4 * 60) b -= 12 * 60;
  return { start: a, end: b };
}

async function pageItems(page) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items = [];
  for (const it of tc.items) {
    const str = (it.str || '').replace(/\s+/g, ' ');
    if (!str.trim()) continue;
    const x = it.transform[4], y = vp.height - it.transform[5];
    items.push({ str: str.trim(), x, y, w: it.width, raw: str });
  }
  return { items, width: vp.width, height: vp.height };
}

// split items into words with estimated x positions
function toWords(items) {
  const out = [];
  for (const it of items) {
    const s = it.raw;
    const len = s.length || 1;
    const re = /\S+/g; let m;
    while ((m = re.exec(s))) {
      out.push({ str: m[0], x: it.x + it.w * (m.index / len), y: it.y, x2: it.x + it.w * ((m.index + m[0].length) / len) });
    }
  }
  return out;
}

function groupRows(items, tol = 3) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const it of sorted) {
    const r = rows.find(r => Math.abs(r.y - it.y) <= tol);
    if (r) { r.items.push(it); } else rows.push({ y: it.y, items: [it] });
  }
  rows.forEach(r => r.items.sort((a, b) => a.x - b.x));
  return rows.sort((a, b) => a.y - b.y);
}

function detectSemester(text) {
  const m = text.match(/\b(Spring|Summer|Fall|Autumn|Winter)\s+(20\d{2})\b/i);
  return m ? m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + ' ' + m[2] : '';
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function parseEffDate(text) {
  const m = text.match(/(\d{1,2})-([A-Za-z]{3})-(20\d{2})/);
  if (!m) return null;
  const mo = MONTHS[m[2].toLowerCase()];
  if (mo === undefined) return null;
  return `${m[3]}-${String(mo + 1).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
}

// ---------- Routine grid ----------
function parseRoutinePage(pg) {
  const { items } = pg;
  const allText = items.map(i => i.str).join(' ');
  if (!/Class Routine/i.test(allText)) return null;
  const program = /\bECSE\s*-\s*Class Routine/i.test(allText) ? 'ECSE' : 'CSE';
  const effective = parseEffDate(allText);
  const words = toWords(items);

  // header rows: rows containing shift labels
  const shiftLabels = items.filter(i => /^(1st|2nd)\s*Shift$/i.test(i.str));
  const headerYs = [...new Set(shiftLabels.map(s => Math.round(s.y)))].sort((a, b) => a - b);
  // time labels
  const timeItems = items.filter(i => TIME_RE.test(i.str));
  const headers = headerYs.map(hy => {
    const shifts = shiftLabels.filter(s => Math.abs(s.y - hy) <= 2).map(s => ({ cx: s.x + s.w / 2, name: s.str }));
    shifts.sort((a, b) => a.cx - b.cx);
    const slots = timeItems.filter(t => Math.abs(t.y - hy) <= 2).map(t => ({ cx: t.x + t.w / 2, ...parseRange(t.str) }))
      .sort((a, b) => a.cx - b.cx);
    // assign slots to shift groups (slot belongs to the nearest shift label on its left)
    slots.forEach(s => {
      let g = 0; shifts.forEach((sh, i) => { if (sh.cx < s.cx) g = i; });
      s.group = g;
    });
    // compute boundaries
    for (let g = 0; g < shifts.length; g++) {
      const gs = slots.filter(s => s.group === g);
      gs.forEach((s, i) => {
        const nb = gs[i + 1] || gs[i - 1];
        const w = nb ? Math.abs(nb.cx - s.cx) : 60;
        s.left = s.cx - w / 2; s.right = s.cx + w / 2;
      });
    }
    return { y: hy, shifts, slots };
  });
  if (!headers.length) return null;

  // shift label columns (room column centers) — reuse the layout of the first header for blocks without labels
  const dayLabels = items.filter(i => /^(Sat|Sun|Mon|Tue|Wed|Thu|Fri)$/i.test(i.str));

  // fill headers with missing slot info (e.g. ECSE Sat 1st shift empty) — fine, nothing to assign
  const blocks = headers.map((h, i) => {
    const yEnd = i + 1 < headers.length ? headers[i + 1].y : Infinity;
    // day label inside block (centered vertically)
    const d = dayLabels.find(dl => dl.y > h.y && dl.y < yEnd);
    return { ...h, yEnd, day: d ? DAY_MAP[d.str.toLowerCase()] : null };
  });

  const results = [];
  const isSec = s => /^\d{1,2}[A-Z]\/?$/.test(s);
  const isPrefix = s => /^[A-Z]{2,4}$/.test(s);
  const isNum = s => /^\d{4}\/?$/.test(s);
  const isCombined = s => /^[A-Z]{2,4}\d{4}\/?$/.test(s);

  for (const b of blocks) {
    if (b.day == null || !b.slots.length) continue;
    const bw = words.filter(w => w.y > b.y + 1 && w.y < b.yEnd - 1);
    // room column items (whole items, not words)
    const roomItems = items.filter(it => it.y > b.y + 1 && it.y < b.yEnd - 1 &&
      b.shifts.some(sh => Math.abs(it.x + it.w / 2 - sh.cx) < 22) &&
      !b.slots.some(s => it.x + 1 >= s.left && it.x + 1 < s.right));
    const roomFor = (y, group) => {
      const sh = b.shifts[group]; if (!sh) return '';
      const cands = roomItems.filter(r => Math.abs(r.x + r.w / 2 - sh.cx) < 22 && !/^(Sat|Sun|Mon|Tue|Wed|Thu|Fri|Weekend)$/i.test(r.str));
      if (!cands.length) return '';
      cands.sort((a, c) => Math.abs(a.y - y) - Math.abs(c.y - y));
      const n = cands[0];
      if (Math.abs(n.y - y) > 10) return '';
      let t = n.str;
      if (/LAB$/i.test(t)) { const below = cands.find(c => c.y > n.y && c.y - n.y < 10 && /^\(/.test(c.str)); if (below) t += ' ' + below.str; }
      if (/^\(\d+\)$/.test(t)) { const above = cands.find(c => c.y < n.y && n.y - c.y < 10 && /LAB$/i.test(c.str)); if (above) t = above.str + ' ' + t; }
      return t.replace(/\s+/g, ' ').trim();
    };

    for (const slot of b.slots) {
      const sw = bw.filter(w => w.x + 1 >= slot.left && w.x + 1 < slot.right);
      // teachers: the last word(s) in the T column; find sec words as anchors
      const secs = sw.filter(w => isSec(w.str));
      for (const sec of secs) {
        // same line words to the right of sec within slot
        const line = sw.filter(w => Math.abs(w.y - sec.y) <= 2.5 && w.x > sec.x).sort((a, c) => a.x - c.x);
        let course = '', teacher = '', i = 0;
        if (line[i] && isCombined(line[i].str)) { course = line[i].str.replace(/\/$/, '').replace(/^([A-Z]+)(\d+)/, '$1 $2'); i++; }
        else if (line[i] && isPrefix(line[i].str) && line[i + 1] && isNum(line[i + 1].str)) { course = line[i].str + ' ' + line[i + 1].str.replace(/\/$/, ''); i += 2; }
        if (line[i]) teacher = line[i].str.replace(/\/$/, '').replace(/^\//, '');
        if (!course) continue;
        if (!/^[A-Z]{1,5}$/.test(teacher)) teacher = teacher.replace(/[^A-Z]/g, '');
        results.push({
          program, day: b.day, start: slot.start, end: slot.end, room: roomFor(sec.y, slot.group),
          section: sec.str.replace(/\/$/, ''), course, teacher, effective,
        });
      }
    }
  }
  return { program, effective, classes: results };
}

// merge consecutive slots of the same class (labs)
function mergeClasses(list) {
  const key = c => [c.program, c.day, c.room, c.section, c.course, c.teacher].join('|');
  const sorted = [...list].sort((a, b) => key(a).localeCompare(key(b)) || a.start - b.start);
  const out = [];
  for (const c of sorted) {
    const last = out[out.length - 1];
    if (last && key(last) === key(c) && c.start - last.end <= 5) { last.end = Math.max(last.end, c.end); continue; }
    if (last && key(last) === key(c) && c.start === last.start) continue; // duplicate page
    out.push({ ...c });
  }
  return out.sort((a, b) => a.day - b.day || a.start - b.start);
}

// ---------- Faculty list ----------
function parseFacultyPage(pg) {
  const text = pg.items.map(i => i.str).join(' ');
  if (!/List of Faculty/i.test(text)) return null;
  const rows = groupRows(pg.items, 2.5);
  const out = [];
  for (const r of rows) {
    const toks = r.items.map(i => i.str).join(' ').split(/\s+/);
    const pi = toks.findIndex(t => PHONE_RE.test(t));
    if (pi < 2 || !/^\d{1,3}$/.test(toks[0])) continue;
    const email = toks.slice(pi + 1).find(t => EMAIL_RE.test(t)) || '';
    const body = toks.slice(1, pi);
    let ai = body.findIndex((t, i) => i > 0 && (/^[A-Z]{2,5}$/.test(t) || t === '-'));
    if (ai < 0) ai = body.findIndex(t => /^[A-Z]{2,5}$/.test(t));
    if (ai < 0) continue;
    const name = body.slice(0, ai).join(' ');
    const initial = body[ai] === '-' ? '' : body[ai];
    const rest = body.slice(ai + 1);
    const subject = rest.length > 1 && /^[A-Z]{2,5}$|^-$/.test(rest[rest.length - 1]) ? rest[rest.length - 1] : '';
    const designation = (subject ? rest.slice(0, -1) : rest).join(' ');
    out.push({ name, initial, designation, subject: subject === '-' ? '' : subject, phone: toks[pi].replace(/-/g, ''), email });
  }
  return out;
}

// ---------- CR / ACR list ----------
function parseCRPage(pg) {
  const text = pg.items.map(i => i.str).join(' ');
  if (!/CR\s*&\s*ACR/i.test(text)) return null;
  const rows = groupRows(pg.items, 2.5);
  const out = [];
  for (const r of rows) {
    const toks = r.items.map(i => i.str).join(' ').split(/\s+/);
    if (!/^(CSE|ECSE|EEE|BBA)$/.test(toks[0]) || !/^(CR|ACR)$/.test(toks[2] || '')) continue;
    const pi = toks.findIndex(t => PHONE_RE.test(t));
    const sid = /^\d{8,}$/.test(toks[3]) ? toks[3] : '';
    const nameToks = toks.slice(sid ? 4 : 3, pi > 0 ? pi : undefined);
    out.push({
      program: toks[0], section: toks[1], role: toks[2], studentId: sid,
      name: nameToks.join(' ').trim(), phone: pi > 0 ? toks[pi].replace(/-/g, '') : '',
      email: (pi > 0 ? toks.slice(pi + 1) : []).find(t => EMAIL_RE.test(t)) || '',
    });
  }
  return out;
}

async function parseRoutinePdf(pdfDoc) {
  const pages = [];
  for (let i = 1; i <= pdfDoc.numPages; i++) pages.push(await pageItems(await pdfDoc.getPage(i)));
  let semester = '';
  const routinePages = [], faculty = [], crs = [];
  for (const pg of pages) {
    const t = pg.items.map(i => i.str).join(' ');
    if (!semester) semester = detectSemester(t);
    const rp = parseRoutinePage(pg); if (rp) routinePages.push(rp);
    const fp = parseFacultyPage(pg); if (fp) faculty.push(...fp);
    const cp = parseCRPage(pg); if (cp) crs.push(...cp);
  }
  // keep only newest effective date per program
  const latest = {};
  routinePages.forEach(p => { if (!latest[p.program] || (p.effective || '') > latest[p.program]) latest[p.program] = p.effective || ''; });
  const classes = mergeClasses(routinePages.filter(p => (p.effective || '') === latest[p.program]).flatMap(p => p.classes));
  // dedupe faculty by initial (prefer entries with name and with designation)
  const fac = {};
  for (const f of faculty) {
    const k = f.initial || f.name; if (!k) continue;
    const old = fac[k];
    if (!old || (!old.name && f.name) || (!old.designation && f.designation)) fac[k] = { ...old, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) };
  }
  const crMap = {};
  crs.forEach(c => { const k = `${c.program}|${c.section}|${c.role}`; if (!crMap[k] || (!crMap[k].name && c.name)) crMap[k] = c; });
  const effective = Object.values(latest).sort().pop() || '';
  return { semester, effective, classes, faculty: Object.values(fac), crs: Object.values(crMap) };
}

const RoutineParser = { parseRoutinePdf, mergeClasses, parseRange };
if (typeof window !== 'undefined') window.RoutineParser = RoutineParser;
export default RoutineParser;
