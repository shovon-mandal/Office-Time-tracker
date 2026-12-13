// Office Time Tracker — offline, no login. Data lives on the phone.
import RoutineParser from './parser.js';

const REPO = 'shovon-mandal/Office-Time-tracker';
const KEY = 'ott_data_v1';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---------------- Capacitor plugins (graceful on web) ----------------
const capx = window.capacitorExports;
const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const plugin = n => { try { return capx && capx.registerPlugin ? capx.registerPlugin(n) : null; } catch { return null; } };
const LN = plugin('LocalNotifications'), FS = plugin('Filesystem'), ShareP = plugin('Share'), AppP = plugin('App'), NT = plugin('NativeTools');
async function safe(fn, fallback = null) { try { return await fn(); } catch (e) { console.warn(e); return fallback; } }

// ---------------- Date helpers ----------------
const pad = n => String(n).padStart(2, '0');
const dkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pkey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const dim = (y, m) => new Date(y, m + 1, 0).getDate();
const mkDate = (y, m, d) => { const base = new Date(y, m, 1); return new Date(base.getFullYear(), base.getMonth(), Math.min(d, dim(base.getFullYear(), base.getMonth()))); };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOWL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtD = d => `${pad(d.getDate())} ${MON[d.getMonth()]}`;
const fmtDL = d => `${DOW[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`;
const t2m = t => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const m2t = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const m12 = m => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${(h % 12) || 12}:${pad(mm)} ${h < 12 ? 'AM' : 'PM'}`; };
const ts12 = ts => { const d = new Date(ts); return m12(d.getHours() * 60 + d.getMinutes()); };
const hm = min => { const s = min < 0 ? '-' : ''; min = Math.abs(Math.round(min)); return `${s}${Math.floor(min / 60)}h ${pad(min % 60)}m`; };
const hms = ms => { ms = Math.max(0, ms); const s = Math.floor(ms / 1000); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);

// ---------------- State ----------------
const DEFAULT_SCHEDULE = { 0: ['08:30', '14:30'], 1: ['08:30', '14:30'], 2: ['08:30', '14:30'], 3: ['08:30', '14:30'], 4: ['08:30', '14:30'], 5: ['08:30', '14:30'], 6: ['08:30', '14:30'] };
const DEFAULTS = {
  settings: {
    name: '', initial: '', weekend: [1], weeklyHours: 36, cycleStart: 26, cycleEnd: 25,
    weekStartMode: 'auto', weekStart: 2, schedule: DEFAULT_SCHEDULE, theme: 'auto', countAll: false,
    notifyClass: true, notifyMins: [5, 2], notifyPunch: true, remMins: 5, dayTargets: {}, progressShow: { today: true, week: true, seg: true, month: true }, contactGroup: 'NUBTK', semester: '', semesterEnd: '',
    autoBackup: true,
  },
  days: {},          // 'YYYY-MM-DD' -> { status, reason, note, in, out, outs:[{at,type,when}], ins:[...] }
  reminders: [],     // { id, title, note, date, time, done }
  active: null,      // { in: ms }  (persisted, so killing the app never stops the timer)
  classes: [],       // { id, day, start, end, room, section, course, program, source }
  routine: null,     // { semester, effective, faculty, crs, classes, importedAt }
  calendarIds: [],
  meta: { created: Date.now(), lastAutoBackup: '', lastUpdateCheck: 0, notifiedVersion: 0, update: null },
};
let S = load();

function load() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { }
  return normalize(d);
}
function normalize(d) {
  d = d || {};
  const out = JSON.parse(JSON.stringify(DEFAULTS));
  Object.assign(out, d);
  out.settings = { ...DEFAULTS.settings, ...(d.settings || {}) };
  out.settings.schedule = { ...DEFAULT_SCHEDULE, ...(out.settings.schedule || {}) };
  out.settings.progressShow = { ...DEFAULTS.settings.progressShow, ...(out.settings.progressShow || {}) };
  out.settings.dayTargets = out.settings.dayTargets || {};
  out.meta = { ...DEFAULTS.meta, ...(d.meta || {}) };
  out.days = out.days || {}; out.classes = out.classes || []; out.reminders = out.reminders || [];
  // migrate old multi-session format -> first in / last out
  for (const k of Object.keys(out.days)) {
    const r = out.days[k];
    if (r.sessions) {
      const ss = r.sessions.filter(x => x.in).sort((a, b) => a.in - b.in);
      if (ss.length && !r.in) { r.in = ss[0].in; const o = Math.max(...ss.map(x => x.out || 0)); if (o) { r.out = o; r.outs = r.outs || [{ at: o, type: 'punch' }]; } }
      delete r.sessions;
    }
  }
  return out;
}
let saveTimer = null;
function save() {
  localStorage.setItem(KEY, JSON.stringify(S));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(mirrorToFile, 1500);
}
// second copy inside the app's private storage (survives WebView cache clears)
async function mirrorToFile() {
  if (!isNative || !FS) return;
  await safe(() => FS.writeFile({ path: 'ott-data.json', data: JSON.stringify(S), directory: 'DATA', encoding: 'utf8' }));
}
async function restoreFromMirror() {
  if (!isNative || !FS || localStorage.getItem(KEY)) return false;
  const r = await safe(() => FS.readFile({ path: 'ott-data.json', directory: 'DATA', encoding: 'utf8' }));
  if (r && r.data) { try { S = normalize(JSON.parse(r.data)); save(); return true; } catch { } }
  return false;
}

// ---------------- Work-hour logic ----------------
const st = () => S.settings;
const dailyMin = () => Math.round((st().weeklyHours * 60) / Math.max(1, 7 - st().weekend.length));
const todayKey = () => dkey(new Date());

function dayType(key) {
  const d = S.days[key];
  if (d && d.status && d.status !== 'auto') return d.status;
  return st().weekend.includes(pkey(key).getDay()) ? 'weekend' : 'work';
}
const TYPE_LABEL = { work: 'Working day', weekend: 'Weekend', cl: 'Casual Leave', ml: 'Medical Leave', holiday: 'Holiday' };
const TYPE_SHORT = { work: 'Work', weekend: 'Off', cl: 'CL', ml: 'ML', holiday: 'Hol' };

function recOf(key) { return S.days[key] || {}; }
function workedMin(key, now = Date.now()) {
  if (S.active && dkey(new Date(S.active.in)) === key) return Math.max(0, now - S.active.in) / 60000;
  const r = recOf(key);
  return r.in && r.out ? Math.max(0, r.out - r.in) / 60000 : 0;
}
const ORD = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
function outHistoryHTML(r) {
  const o = r.outs || []; if (o.length < 2) return '';
  return `<div class="muted small" style="margin-top:6px">${o.map((x, i) => `${i === o.length - 1 ? '<b>Last</b>' : ORD(i + 1)} punch out: ${ts12(x.at)}${x.type === 'edit' ? ' (edited)' : ''}${i === o.length - 1 ? ' ✓ counted' : ''}`).join('<br>')}</div>`;
}
function weekdayTarget(dow) { const h = st().dayTargets[dow]; return h !== undefined && h !== null && h !== '' ? Math.round(h * 60) : dailyMin(); }
function targetMin(key) {
  const t = dayType(key), r = S.days[key];
  if (r && r.target != null && r.target !== '') return t === 'work' || st().countAll ? Math.round(r.target) : 0;
  if (t === 'work') return weekdayTarget(pkey(key).getDay());
  return st().countAll ? dailyMin() : 0;
}
function creditMin(key, now) {
  const w = workedMin(key, now);
  const t = dayType(key);
  if (t !== 'work' && st().countAll) return w + dailyMin();
  return w;
}
function summarize(start, end, now = Date.now()) {
  const res = { worked: 0, credit: 0, target: 0, targetToDate: 0, creditToDate: 0, days: [], counts: { work: 0, weekend: 0, cl: 0, ml: 0, holiday: 0 } };
  const tk = todayKey();
  for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
    const k = dkey(d), type = dayType(k), w = workedMin(k, now), c = creditMin(k, now), t = targetMin(k);
    res.worked += w; res.credit += c; res.target += t; res.counts[type]++;
    if (k <= tk) { res.targetToDate += t; res.creditToDate += c; }
    res.days.push({ key: k, date: new Date(d), type, worked: w, credit: c, target: t, rec: S.days[k] });
  }
  return res;
}

// periods
function cycleOf(date) {
  const s = st().cycleStart, e = st().cycleEnd;
  let y = date.getFullYear(), m = date.getMonth();
  if (date.getDate() < s) m -= 1;
  const start = mkDate(y, m, s);
  const end = e >= s ? mkDate(start.getFullYear(), start.getMonth(), e) : mkDate(start.getFullYear(), start.getMonth() + 1, e);
  return { start, end };
}
function weekStartDay() {
  if (st().weekStartMode === 'manual') return +st().weekStart;
  const w = st().weekend;
  if (!w.length) return 6;
  for (const d of w) if (!w.includes((d + 1) % 7)) return (d + 1) % 7;
  return (w[0] + 1) % 7;
}
function weekOf(date) {
  const ws = weekStartDay(); const diff = (date.getDay() - ws + 7) % 7;
  const start = addDays(new Date(date.getFullYear(), date.getMonth(), date.getDate()), -diff);
  return { start, end: addDays(start, 6) };
}
function segOf(date, idx) { // idx 0,1,2 within cycle; null => containing segment
  // fixed calendar dates: with month start 26 -> 26–05, 06–15, 16–25 (no matter 28/30/31-day months)
  const c = cycleOf(date), s0 = st().cycleStart;
  const nextWithDay = (from, day) => { let d = addDays(from, 1); for (let i = 0; i < 40; i++, d = addDays(d, 1)) if (d.getDate() === day) return d; return addDays(from, 10); };
  const b1 = nextWithDay(c.start, ((s0 - 1 + 10) % 30) + 1);
  const b2 = nextWithDay(b1, ((s0 - 1 + 20) % 30) + 1);
  const segs = [{ start: c.start, end: addDays(b1, -1) }, { start: b1, end: addDays(b2, -1) }, { start: b2, end: c.end }];
  if (idx != null) return { ...segs[idx], idx };
  const k = dkey(date);
  const i = segs.findIndex(s => k >= dkey(s.start) && k <= dkey(s.end));
  return { ...segs[Math.max(0, i)], idx: Math.max(0, i) };
}
const rangeLabel = r => `${fmtD(r.start)} – ${fmtD(r.end)}`;

// ---------------- UI helpers ----------------
function toast(msg, ms = 2400) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
let modalOnClose = null;
function openModal(html, onClose) {
  $('#sheet').innerHTML = html; $('#modal').classList.remove('hidden'); modalOnClose = onClose || null;
}
function closeModal() { $('#modal').classList.add('hidden'); $('#sheet').innerHTML = ''; const f = modalOnClose; modalOnClose = null; if (f) f(); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
function confirmBox(title, text, okLabel = 'OK', danger = false) {
  return new Promise(res => {
    openModal(`<h2>${esc(title)}</h2><p class="muted">${text}</p>
      <div class="grid2" style="margin-top:14px"><button class="btn" id="cbNo">Cancel</button><button class="btn ${danger ? 'bad' : 'primary'}" id="cbYes">${esc(okLabel)}</button></div>`, () => res(false));
    $('#cbNo').onclick = () => closeModal();
    $('#cbYes').onclick = () => { modalOnClose = null; closeModal(); res(true); };
  });
}
function pickFile(accept) {
  return new Promise(res => {
    const fp = $('#filePicker'); fp.value = ''; fp.accept = accept;
    fp.onchange = () => res(fp.files[0] || null); fp.click();
  });
}
function applyTheme() {
  const t = st().theme;
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#themeBtn').textContent = t === 'auto' ? '🌗' : dark ? '🌙' : '☀️';
}
window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
$('#themeBtn').onclick = () => {
  const order = ['auto', 'light', 'dark']; st().theme = order[(order.indexOf(st().theme) + 1) % 3]; save(); applyTheme();
  toast(`Theme: ${st().theme}`);
};

function progressHTML(label, sub, done, need, opts = {}) {
  const pct = need > 0 ? Math.min(100, (done / need) * 100) : (done > 0 ? 100 : 0);
  const left = need - done;
  return `<div class="prog"><div class="prog-top"><span><b>${esc(label)}</b> <span class="muted small">${esc(sub || '')}</span></span><span><b>${hm(done)}</b> <span class="muted">/ ${hm(need)}</span></span></div>
    <div class="bar"><i class="${left <= 0 && need > 0 ? 'over' : ''}" style="width:${pct.toFixed(1)}%"></i></div>
    <div class="prog-bot"><span>${pct.toFixed(0)}% done${opts.extra ? ' · ' + opts.extra : ''}</span>${left > 0 ? `<span class="minus">${hm(left)} left</span>` : `<span class="plus">+${hm(-left)} extra</span>`}</div></div>`;
}

// ---------------- Classes helpers ----------------
function classesOn(date) {
  return S.classes.filter(c => +c.day === date.getDay()).sort((a, b) => a.start - b.start);
}
function crFor(c) {
  const list = (S.routine && S.routine.crs) || [];
  const prog = c.program || (/[P-Z]$/.test(c.section) ? 'ECSE' : 'CSE');
  return list.filter(x => x.section === c.section && x.program === prog).sort((a, b) => a.role.length - b.role.length);
}
function callBtns(c) {
  return crFor(c).map(p => `<button class="call cr" data-act="dial" data-num="${esc(p.phone)}">📞 ${esc(p.role)} ${esc((p.name || '').split(' ')[0])}</button>`).join('');
}
function classCard(c, opts = {}) {
  const now = new Date(), nm = now.getHours() * 60 + now.getMinutes();
  let cls = '', extra = '';
  if (opts.today) {
    if (nm >= c.end) cls = 'done';
    else if (nm >= c.start) { cls = 'now'; extra = `<span class="countdown">● Running · ends in ${c.end - nm} min</span>`; }
    else if (opts.next) extra = `<span class="countdown">Starts in ${hm(c.start - nm)}</span>`;
  }
  return `<div class="cls ${cls}">
    <div class="room"><b>${esc(c.room || '—')}</b><span>Room</span></div>
    <div class="info"><div class="l1">Sec ${esc(c.section)} · ${m12(c.start)}</div>
      <div class="l2">${esc(c.course)} · ${m12(c.start)}–${m12(c.end)}${c.program === 'ECSE' ? ' · ECSE' : ''}</div>
      ${extra}
      <div class="acts">${callBtns(c)}${opts.edit ? `<button class="call" data-act="editClass" data-id="${c.id}">✎ Edit</button>` : ''}</div>
    </div></div>`;
}
function nextClass(from = new Date()) {
  for (let i = 0; i < 8; i++) {
    const d = addDays(from, i), k = dkey(d);
    if (dayType(k) !== 'work' && !(S.days[k] && S.days[k].status === 'work')) continue;
    const nm = i === 0 ? from.getHours() * 60 + from.getMinutes() : -1;
    const c = classesOn(d).find(c => c.start > nm);
    if (c) return { c, date: d };
  }
  return null;
}

// ---------------- Rendering ----------------
let tab = 'home';
const view = $('#view');
$$('#tabs button').forEach(b => b.onclick = () => go(b.dataset.tab));
function go(t) {
  tab = t; $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  render(); window.scrollTo(0, 0);
}
function render() {
  applyTheme();
  ({ home: renderHome, history: renderHistory, report: renderReport, classes: renderClasses, reminders: renderReminders, settings: renderSettings })[tab]();
}
function header(title, sub) { $('#hdrTitle').textContent = title; $('#hdrSub').textContent = sub || ''; }

// ---- HOME ----
function renderHome() {
  const now = new Date(), k = dkey(now), type = dayType(k), rec = S.days[k] || {};
  header('Today', fmtDL(now));
  const sch = st().schedule[now.getDay()] || [];
  const tgt = weekdayTarget(now.getDay());
  const status = rec.status && rec.status !== 'auto' ? rec.status : type;
  const todays = type === 'work' || rec.status === 'work' ? classesOn(now) : [];
  const nm = now.getHours() * 60 + now.getMinutes();
  const nextIdx = todays.findIndex(c => c.start > nm);
  const nx = nextClass(now);
  const banner = !st().name ? `<div class="banner">👋 Settings এ আপনার নাম/initial দিন — তাহলে routine থেকে আপনার class auto আসবে।</div>` : '';
  const upd = S.meta.update;
  const updBanner = upd ? `<div class="banner" style="background:var(--primary-soft);color:var(--primary);display:flex;align-items:center;gap:8px"><span class="grow">🆕 New version <b>${esc(upd.tag)}</b> available</span><button class="btn sm primary" data-act="doUpdate">Update</button></div>` : '';
  view.innerHTML = `${updBanner}${banner}
  <div class="card punch">
    <div class="preset">
      <span class="pill ${status}">${TYPE_LABEL[status]}${rec.reason ? ' · ' + esc(rec.reason) : ''}</span>
      ${sch[0] ? `<span class="pill">🕘 Office ${m12(t2m(sch[0]))} – ${m12(t2m(sch[1]))}</span>` : ''}
      <button class="pill" data-act="setTarget">🎯 ${hm(targetMin(k) || tgt)} ✎</button>
    </div>
    <div class="ring-wrap">
      <svg viewBox="0 0 120 120"><circle class="ring-bg" cx="60" cy="60" r="52" fill="none" stroke-width="9"/>
      <circle id="ring" class="ring-fg" cx="60" cy="60" r="52" fill="none" stroke-width="9" stroke-dasharray="326.7" stroke-dashoffset="326.7"/></svg>
      <div class="ring-center"><div class="clock" id="clk">00:00:00</div><div class="clock-sub" id="clkSub">today</div><div class="delta" id="dlt"></div></div>
    </div>
    <div class="muted small" id="finishAt" style="margin-bottom:10px"></div>
    <button class="btn punch-btn ${S.active || rec.out ? 'bad' : 'ok'}" data-act="punch" id="punchBtn">${S.active ? '■  Punch Out' : rec.out ? '↻  Punch Out again' : '▶  Punch In'}</button>
    ${rec.in || S.active ? `<div class="row between" style="margin-top:10px;text-align:left">
      <div class="small"><div>In: <b>${ts12(S.active ? S.active.in : rec.in)}</b></div><div>Out: <b>${rec.out && !S.active ? ts12(rec.out) + ((rec.outs || []).length > 1 ? ` (${ORD(rec.outs.length)})` : '') : '—'}</b></div></div>
      <button class="btn sm" data-act="editDay" data-k="${k}">✎ Edit time</button></div>${S.active ? '' : outHistoryHTML(rec)}` : ''}
  </div>

  <div class="card">
    <h3>Progress <span class="sub">${st().countAll ? 'Count-all mode' : 'Leave/weekend excluded'}</span></h3>
    <div class="chips">${[['today', 'Today'], ['week', 'Week'], ['seg', '10 days'], ['month', 'Month']].map(([k2, l]) => `<button class="chip sm ${st().progressShow[k2] ? 'on' : ''}" data-act="togProg" data-p="${k2}">${l}</button>`).join('')}</div>
    <div id="progs"></div>
  </div>

  <div class="card">
    <h3>Today's classes <span class="sub">${todays.length} class${todays.length === 1 ? '' : 'es'}</span></h3>
    ${todays.length ? todays.map((c, i) => classCard(c, { today: true, next: i === nextIdx })).join('') : `<div class="empty">${S.classes.length ? 'আজ কোনো class নেই 🎉' : 'Routine PDF upload করুন (Classes tab)'}</div>`}
    ${nx && !(dkey(nx.date) === k) ? `<div class="daytitle">Next class · ${DOWL[nx.date.getDay()]} ${fmtD(nx.date)}</div>${classCard(nx.c)}` : ''}
  </div>

  ${upcomingReminders(7).length ? `<div class="card"><h3>Reminders <span class="sub">next 7 days</span></h3>${upcomingReminders(7).map(reminderRow).join('')}</div>` : ''}
  <div class="card">
    <h3>Day status</h3>
    <div class="chips" id="statusChips">
      ${['work', 'cl', 'ml', 'holiday', 'weekend'].map(s => `<button class="chip ${s} ${status === s ? 'on' : ''}" data-act="setStatus" data-s="${s}">${{ work: 'Working', cl: 'Casual Leave', ml: 'Medical Leave', holiday: 'Holiday', weekend: 'Weekend' }[s]}</button>`).join('')}
    </div>
    <div id="reasonBox" class="${status === 'holiday' || status === 'cl' || status === 'ml' ? '' : 'hidden'}">
      <label class="lbl">Reason</label><input id="reason" placeholder="e.g. Kali Puja, Semester break" value="${esc(rec.reason || '')}">
    </div>
    <label class="lbl">Note (optional)</label>
    <textarea id="note" placeholder="আজকের জন্য কিছু লিখে রাখুন…">${esc(rec.note || '')}</textarea>
  </div>`;
  const deb = (fn) => { let t; return e => { clearTimeout(t); t = setTimeout(() => fn(e), 400); }; };
  $('#note').oninput = deb(() => { dayRec(k).note = $('#note').value; save(); });
  const r = $('#reason'); if (r) r.oninput = deb(() => { dayRec(k).reason = r.value; save(); });
  tick(true);
}
function dayRec(k) { return (S.days[k] = S.days[k] || {}); }

function tick(full) {
  if (tab !== 'home' || !$('#clk')) return;
  const now = new Date(), k = dkey(now);
  if (tick._day && tick._day !== k) { tick._day = k; return renderHome(); }
  tick._day = k;
  const w = workedMin(k, now.getTime()), tgt = targetMin(k) || dailyMin();
  $('#clk').textContent = hms(w * 60000);
  $('#clkSub').textContent = S.active ? `running since ${ts12(S.active.in)}` : 'worked today';
  const diff = w - tgt;
  const d = $('#dlt'); d.textContent = diff >= 0 ? `+${hms(diff * 60000)}` : `-${hms(-diff * 60000)}`; d.className = 'delta ' + (diff >= 0 ? 'plus' : 'minus');
  const ring = $('#ring'); const p = Math.min(1, w / tgt);
  ring.style.strokeDashoffset = (326.7 * (1 - p)).toFixed(1); ring.classList.toggle('over', diff >= 0);
  $('#finishAt').textContent = S.active && diff < 0 ? `🎯 ${hm(tgt)} complete হবে ${ts12(now.getTime() + (-diff) * 60000)} এ` : diff >= 0 ? '✅ আজকের target complete' : '';
  // progress (refresh every 30s or on full render)
  if (full || !tick._p || Date.now() - tick._p > 30000) {
    tick._p = Date.now();
    const wk = weekOf(now), cy = cycleOf(now), sg = segOf(now);
    const sw = summarize(wk.start, wk.end), sc = summarize(cy.start, cy.end), ssg = summarize(sg.start, sg.end);
    const todayNeed = Math.max(0, targetMin(k) - w);
    const ps = st().progressShow;
    $('#progs').innerHTML =
      (ps.today ? progressHTML('Today', '', creditMin(k), targetMin(k), { extra: todayNeed > 0 ? `আজ আরও ${hm(todayNeed)}` : '' }) : '') +
      (ps.week ? progressHTML('This week', rangeLabel(wk), sw.credit, sw.target, { extra: `due till today ${hm(sw.targetToDate)}` }) : '') +
      (ps.seg ? progressHTML('10 days', rangeLabel(sg), ssg.credit, ssg.target) : '') +
      (ps.month ? progressHTML('This month', rangeLabel(cy), sc.credit, sc.target, { extra: `${sc.counts.work} working days` }) : '') ||
      '<div class="empty">উপরের button থেকে কোন progress দেখাবে select করুন</div>';
  }
}
setInterval(() => tick(false), 1000);

async function punch() {
  const now = Date.now(), k = todayKey(), r = dayRec(k);
  if (S.active) {
    const ak = dkey(new Date(S.active.in)), ar = dayRec(ak);
    ar.in = S.active.in; ar.out = now; ar.outs = [...(ar.outs || []), { at: now, type: 'punch' }];
    S.active = null; save();
    toast(`Punched out at ${ts12(now)}`);
  } else if (r.in && r.out) {
    const n = (r.outs || []).length + 1;
    if (!(await confirmBox('Replace punch-out time?', `আজ already ${ts12(r.out)} এ punch out করেছেন।<br>নতুন punch out <b>${ts12(now)}</b> (${ORD(n)}) দিয়ে replace করবেন? শেষেরটাই count হবে।`, 'Replace'))) return;
    r.out = now; r.outs = [...(r.outs || []), { at: now, type: 'punch' }]; save();
    toast(`${ORD(n)} punch out: ${ts12(now)}`);
  } else {
    S.active = { in: now }; r.in = now; delete r.out; r.outs = []; save();
    toast(`Punched in at ${ts12(now)}`);
  }
  renderHome();
  schedulePunchNotifications();
}

async function setStatus(s) {
  const k = todayKey(), r = dayRec(k);
  const auto = st().weekend.includes(new Date().getDay()) ? 'weekend' : 'work';
  r.status = s === auto ? 'auto' : s;
  save(); renderHome(); scheduleAll();
}

// ---- HISTORY (calendar) ----
let histAnchor = new Date();
function renderHistory() {
  const cy = cycleOf(histAnchor); const sum = summarize(cy.start, cy.end);
  header('Days', `Month ${rangeLabel(cy)}`);
  const ws = weekStartDay();
  const cells = [];
  const lead = (cy.start.getDay() - ws + 7) % 7;
  for (let i = 0; i < lead; i++) cells.push('<div class="d out"></div>');
  const tk = todayKey();
  for (const d of sum.days) {
    const fut = d.key > tk;
    const cls = [d.type !== 'work' ? d.type : '', d.key === tk ? 'today' : '', fut ? 'future' : '', d.type === 'work' && !fut && d.key !== tk ? (d.worked >= d.target ? 'good' : 'short') : ''].join(' ');
    cells.push(`<button class="d ${cls}" data-act="editDay" data-k="${d.key}"><span class="n">${d.date.getDate()}</span>
      <span class="h">${d.worked > 0 ? (d.worked / 60).toFixed(1) + 'h' : ''}</span><span class="t">${d.type !== 'work' ? TYPE_SHORT[d.type] : (d.rec && d.rec.note ? '✎' : '')}</span></button>`);
  }
  view.innerHTML = `
  <div class="card">
    <div class="row between" style="margin-bottom:10px">
      <button class="btn sm" data-act="histPrev">‹ Prev</button><b>${rangeLabel(cy)}</b><button class="btn sm" data-act="histNext">Next ›</button>
    </div>
    <div class="cal">${[0, 1, 2, 3, 4, 5, 6].map(i => `<div class="dow">${DOW[(ws + i) % 7]}</div>`).join('')}${cells.join('')}</div>
    <div class="legend"><span class="pill work">Work</span><span class="pill weekend">Weekend</span><span class="pill cl">CL</span><span class="pill ml">ML</span><span class="pill holiday">Holiday</span></div>
    <p class="muted small">যেকোনো দিনে tap করে punch time, leave, holiday, note edit/add করুন।</p>
  </div>
  <div class="card">
    ${progressHTML('This month', rangeLabel(cy), sum.credit, sum.target)}
    <div class="stats"><div class="stat"><div class="v">${sum.counts.work}</div><div class="k">Working days</div></div>
    <div class="stat"><div class="v">${sum.counts.cl + sum.counts.ml}</div><div class="k">Leave (CL ${sum.counts.cl} · ML ${sum.counts.ml})</div></div>
    <div class="stat"><div class="v">${sum.counts.holiday}</div><div class="k">Holidays</div></div></div>
  </div>`;
}

function editDay(k) {
  const r = recOf(k); const d = pkey(k);
  const isActive = S.active && dkey(new Date(S.active.in)) === k;
  const tm = ts => ts ? m2t(new Date(ts).getHours() * 60 + new Date(ts).getMinutes()) : '';
  const origIn = isActive ? S.active.in : r.in, origOut = isActive ? null : r.out;
  let status = dayType(k);
  let vIn = tm(origIn), vOut = tm(origOut), reason = r.reason || '', note = r.note || '';
  let vTarget = r.target != null ? +(r.target / 60).toFixed(2) : '';
  const draw = () => {
    openModal(`<h2>${fmtDL(d)}</h2><div class="muted small">${TYPE_LABEL[dayType(k)]} · target ${hm(targetMin(k))}</div>
    <label class="lbl">Status</label>
    <div class="chips">${['work', 'cl', 'ml', 'holiday', 'weekend'].map(s => `<button class="chip ${s} ${status === s ? 'on' : ''}" data-st="${s}">${{ work: 'Working', cl: 'CL', ml: 'ML', holiday: 'Holiday', weekend: 'Weekend' }[s]}</button>`).join('')}</div>
    <label class="lbl">Reason / Holiday name</label><input id="edReason" value="${esc(reason)}" placeholder="optional">
    <div class="grid2"><div><label class="lbl">Punch in</label><input type="time" id="edIn" value="${vIn}"></div>
    <div><label class="lbl">Punch out ${isActive ? '(running)' : ''}</label><input type="time" id="edOut" value="${vOut}" ${isActive ? 'disabled' : ''}></div></div>
    ${outHistoryHTML(r)}
    <label class="lbl">Target for this day (hours) — খালি রাখলে default ${hm(weekdayTarget(d.getDay()))}</label><input type="number" step="0.25" min="0" max="24" id="edTarget" value="${vTarget}" placeholder="${(weekdayTarget(d.getDay()) / 60).toFixed(2).replace(/\.?0+$/, '')}">
    ${vIn || vOut ? '<button class="btn sm" id="edClear" style="margin-top:8px">Clear time</button>' : ''}
    <label class="lbl">Note</label><textarea id="edNote">${esc(note)}</textarea>
    <div class="grid2" style="margin-top:14px"><button class="btn" id="edCancel">Cancel</button><button class="btn primary" id="edSave">Save</button></div>`);
    $$('#sheet [data-st]').forEach(b => b.onclick = () => { collect(); status = b.dataset.st; draw(); });
    if ($('#edClear')) $('#edClear').onclick = () => { collect(); vIn = ''; vOut = ''; draw(); };
    $('#edCancel').onclick = closeModal;
    $('#edSave').onclick = async () => {
      collect();
      const base = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const nIn = vIn ? base + t2m(vIn) * 60000 : null;
      let nOut = !isActive && vOut ? base + t2m(vOut) * 60000 : null;
      if (nIn && nOut && nOut < nIn) nOut += 86400000;
      const changes = [];
      if ((nIn || null) !== (origIn || null)) changes.push(`Punch in: ${origIn ? ts12(origIn) : '—'} → <b>${nIn ? ts12(nIn) : '—'}</b>`);
      if (!isActive && (nOut || null) !== (origOut || null)) changes.push(`Punch out: ${origOut ? ts12(origOut) : '—'} → <b>${nOut ? ts12(nOut) : '—'}</b>`);
      if (changes.length && !(await confirmBox('Change time?', changes.join('<br>'), 'Yes, change'))) return draw();
      const rec = dayRec(k);
      const auto = st().weekend.includes(d.getDay()) ? 'weekend' : 'work';
      rec.status = status === auto ? 'auto' : status;
      rec.reason = reason.trim(); rec.note = note;
      if (vTarget !== '' && !isNaN(parseFloat(vTarget))) rec.target = Math.round(parseFloat(vTarget) * 60); else delete rec.target;
      if (isActive) { if (nIn) { S.active.in = nIn; rec.in = nIn; } else { S.active = null; delete rec.in; } }
      else {
        if (nIn) rec.in = nIn; else delete rec.in;
        if (nOut && nOut !== origOut) rec.outs = [...(rec.outs || []), { at: nOut, type: 'edit', when: Date.now() }];
        if (nOut) rec.out = nOut; else { delete rec.out; rec.outs = []; }
        if (nIn && nIn !== origIn) rec.ins = [...(rec.ins || []), { at: nIn, type: 'edit', when: Date.now() }];
      }
      if (!rec.in && !rec.out && rec.status === 'auto' && !rec.note && !rec.reason && rec.target == null) delete S.days[k];
      save(); closeModal(); render(); scheduleAll(); toast('Saved ✓');
    };
  };
  const collect = () => {
    const i = $('#edIn'), o = $('#edOut'), rr = $('#edReason'), n = $('#edNote');
    if (i) vIn = i.value; if (o && !o.disabled) vOut = o.value; if (rr) reason = rr.value; if (n) note = n.value;
    const tg = $('#edTarget'); if (tg) vTarget = tg.value;
  };
  draw();
}

// ---- REPORT ----
let rep = { kind: 'cycle', start: null, end: null };
function periodContaining(kind, date) {
  if (kind === 'week') return weekOf(date);
  if (kind === 'seg') return segOf(date);
  return cycleOf(date);
}
function renderReport() {
  if (!rep.start) Object.assign(rep, periodContaining(rep.kind, new Date()));
  const sum = summarize(rep.start, rep.end);
  const cy = cycleOf(rep.start);
  const segLabels = [0, 1, 2].map(i => { const s = segOf(cy.start, i); return { i, label: `${pad(s.start.getDate())}–${pad(s.end.getDate())}`, s }; });
  const curSeg = rep.kind === 'seg' ? segOf(rep.start).idx : -1;
  header('Report', rangeLabel(rep));
  const bal = sum.credit - sum.target, balDue = sum.creditToDate - sum.targetToDate;
  view.innerHTML = `
  <div class="card">
    <div class="seg">
      <button class="chip ${rep.kind === 'week' ? 'on' : ''}" data-act="repKind" data-k="week">Weekly</button>
      <button class="chip ${rep.kind === 'cycle' ? 'on' : ''}" data-act="repKind" data-k="cycle">Monthly</button>
      ${segLabels.map(s => `<button class="chip ${curSeg === s.i ? 'on' : ''}" data-act="repSeg" data-i="${s.i}">${s.label}</button>`).join('')}
      <button class="chip ${rep.kind === 'custom' ? 'on' : ''}" data-act="repCustom">Manual</button>
    </div>
    ${rep.kind === 'custom' ? `<div class="grid2" style="margin-top:8px"><input type="date" id="rcFrom" value="${dkey(rep.start)}"><input type="date" id="rcTo" value="${dkey(rep.end)}"></div>` : ''}
    <div class="row between" style="margin-top:10px">
      <button class="btn sm" data-act="repPrev" ${rep.kind === 'custom' ? 'disabled' : ''}>‹</button><b>${rangeLabel(rep)}</b><button class="btn sm" data-act="repNext" ${rep.kind === 'custom' ? 'disabled' : ''}>›</button>
    </div>
    <div class="switch"><span><b>Count all days</b><br><span class="muted small">Leave/weekend/holiday = ${hm(dailyMin())} ধরে হিসাব</span></span><input type="checkbox" id="countAll" ${st().countAll ? 'checked' : ''}></div>
  </div>
  <div class="card">
    <div class="stats">
      <div class="stat"><div class="v">${hm(sum.credit)}</div><div class="k">Total ${st().countAll ? 'counted' : 'worked'}</div></div>
      <div class="stat"><div class="v">${hm(sum.target)}</div><div class="k">Required</div></div>
      <div class="stat"><div class="v ${bal >= 0 ? 'plus' : 'minus'}">${bal >= 0 ? '+' : ''}${hm(bal)}</div><div class="k">${bal >= 0 ? 'Extra' : 'Still needed'}</div></div>
      <div class="stat"><div class="v ${balDue >= 0 ? 'plus' : 'minus'}">${balDue >= 0 ? '+' : ''}${hm(balDue)}</div><div class="k">Balance till today</div></div>
      <div class="stat"><div class="v">${sum.counts.work}</div><div class="k">Working days</div></div>
      <div class="stat"><div class="v">${sum.counts.cl}/${sum.counts.ml}/${sum.counts.holiday}</div><div class="k">CL / ML / Holiday</div></div>
    </div>
    ${progressHTML('Progress', '', sum.credit, sum.target)}
  </div>
  <div class="card">
    <h3>Day by day <button class="btn sm" data-act="exportCsv">⇩ CSV</button></h3>
    <table class="t"><thead><tr><th>Date</th><th>Time</th><th class="r">Hours</th></tr></thead><tbody>
    ${sum.days.map(d => {
    const ses = d.rec && d.rec.in ? `${ts12(d.rec.in)}–${d.rec.out ? ts12(d.rec.out) : (S.active && d.key === dkey(new Date(S.active.in)) ? 'running' : '?')}${(d.rec.outs || []).length > 1 ? ` <span class="muted small">(${ORD(d.rec.outs.length)} out)</span>` : ''}` : '';
    const tag = d.type !== 'work' ? `<span class="pill ${d.type}">${TYPE_LABEL[d.type]}</span> ` : '';
    return `<tr data-act="editDay" data-k="${d.key}"><td><b>${DOW[d.date.getDay()]} ${fmtD(d.date)}</b>${d.rec && (d.rec.reason || d.rec.note) ? `<div class="muted small">${esc(d.rec.reason || '')}${d.rec.reason && d.rec.note ? ' · ' : ''}${esc(d.rec.note || '')}</div>` : ''}</td>
      <td>${tag}${ses || (d.type === 'work' && d.key < todayKey() ? '<span class="muted">—</span>' : '')}</td><td class="r">${d.credit ? hm(d.credit) : ''}</td></tr>`;
  }).join('')}
    </tbody></table>
  </div>`;
  $('#countAll').onchange = e => { st().countAll = e.target.checked; save(); renderReport(); };
  const f = $('#rcFrom'), t = $('#rcTo');
  if (f) { const upd = () => { if (f.value && t.value && f.value <= t.value) { rep.start = pkey(f.value); rep.end = pkey(t.value); renderReport(); } }; f.onchange = upd; t.onchange = upd; }
}
function exportCsv() {
  const sum = summarize(rep.start, rep.end);
  const rows = [['Date', 'Day', 'Type', 'Reason', 'In-Out', 'Worked (h)', 'Counted (h)', 'Target (h)', 'Note']];
  sum.days.forEach(d => rows.push([d.key, DOW[d.date.getDay()], TYPE_LABEL[d.type], d.rec?.reason || '',
    d.rec && d.rec.in && d.rec.out ? `${ts12(d.rec.in)}-${ts12(d.rec.out)}` : '', (d.worked / 60).toFixed(2), (d.credit / 60).toFixed(2), (d.target / 60).toFixed(2), d.rec?.note || '']));
  rows.push(['TOTAL', '', '', '', '', (sum.worked / 60).toFixed(2), (sum.credit / 60).toFixed(2), (sum.target / 60).toFixed(2), '']);
  const csv = rows.map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n');
  shareFile(`office-hours_${dkey(rep.start)}_to_${dkey(rep.end)}.csv`, csv, 'text/csv');
}

// ---- CLASSES ----
let facQuery = '';
function renderClasses() {
  const R = S.routine;
  header('Classes', R ? `${R.semester || ''} · routine from ${R.effective || '?'}` : 'Routine upload করুন');
  const byDay = [6, 0, 1, 2, 3, 4, 5].map(d => ({ d, list: S.classes.filter(c => +c.day === d).sort((a, b) => a.start - b.start) })).filter(x => x.list.length);
  const mySecs = [...new Set(S.classes.map(c => `${c.program || 'CSE'}|${c.section}`))].sort();
  const crs = (R && R.crs) || [];
  const fac = ((R && R.faculty) || []).filter(f => !facQuery || `${f.name} ${f.initial} ${f.designation} ${f.subject}`.toLowerCase().includes(facQuery.toLowerCase()));
  view.innerHTML = `
  <div class="card">
    <div class="grid2">
      <button class="btn primary" data-act="uploadPdf">📄 Upload routine PDF</button>
      <button class="btn" data-act="addClass">＋ Add class</button>
      <button class="btn" data-act="calAdd" ${S.classes.length ? '' : 'disabled'}>📅 Add all to Calendar</button>
      <button class="btn" data-act="saveCRs" ${crs.length && S.classes.length ? '' : 'disabled'}>👥 Save my CR/ACR</button>
    </div>
    <p class="muted small" style="margin:10px 0 0">PDF থেকে <b>${esc(st().initial || '?')}</b> initial এর class, teacher list আর CR/ACR list auto নেবে। Class শুরুর ${st().notifyMins.join(' ও ')} min আগে notification আসবে।</p>
  </div>
  <div class="card">
    <h3>My weekly routine <span class="sub">${S.classes.length} classes</span></h3>
    ${byDay.length ? byDay.map(x => `<div class="daytitle">${DOWL[x.d]}</div>${x.list.map(c => classCard(c, { edit: true })).join('')}`).join('') : '<div class="empty">No classes yet</div>'}
  </div>
  ${mySecs.length && crs.length ? `<div class="card"><h3>My sections — CR / ACR <span class="sub">${esc(st().semester || R?.semester || '')}</span></h3>
    ${mySecs.map(ks => { const [p, s] = ks.split('|'); const list = crs.filter(c => c.program === p && c.section === s); return list.map(c => personRow(`${c.role} · ${p} ${s}`, c.name || c.role, c.phone, 'cr', `${p}|${s}|${c.role}`)).join(''); }).join('')}
  </div>` : ''}
  <div class="card">
    <h3>Teachers <span class="sub">${(R && R.faculty || []).length}</span></h3>
    ${R && R.faculty && R.faculty.length ? `<input id="facQ" placeholder="Search name / initial" value="${esc(facQuery)}">
    <div style="margin-top:6px">${fac.map(f => personRow(`${f.initial || '—'} · ${f.designation || ''}${f.subject ? ' · ' + f.subject : ''}`, f.name, f.phone, 'fac', f.initial || f.name, f.initial)).join('')}</div>
    <button class="btn block" style="margin-top:8px" data-act="saveAllFac">👥 Save all teachers to Contacts</button>` : '<div class="empty">Routine PDF upload করলে teacher list এখানে আসবে</div>'}
  </div>
  ${S.calendarIds.length ? `<div class="card"><div class="row between"><span class="muted small">${S.calendarIds.length} class events in your calendar</span><button class="btn sm" data-act="calRemove">Remove from Calendar</button></div></div>` : ''}`;
  const q = $('#facQ'); if (q) q.oninput = () => { facQuery = q.value; const pos = q.selectionStart; renderClasses(); const n = $('#facQ'); n.focus(); n.setSelectionRange(pos, pos); };
}
function personRow(sub, name, phone, kind, key, av) {
  return `<div class="li"><div class="avatar">${esc((av || name || '?').slice(0, 4))}</div><div class="grow"><b>${esc(name)}</b><span>${esc(sub)} · ${esc(phone || 'no number')}</span></div>
    ${phone ? `<button class="call cr" data-act="dial" data-num="${esc(phone)}">📞</button><button class="call" data-act="saveOne" data-kind="${kind}" data-key="${esc(key)}">＋👤</button>` : ''}</div>`;
}

function classForm(c) {
  const isNew = !c; c = c || { id: uid(), day: new Date().getDay(), start: 510, end: 570, room: '', section: '', course: '', program: 'CSE', source: 'manual' };
  openModal(`<h2>${isNew ? 'Add class' : 'Edit class'}</h2>
    <label class="lbl">Day</label><select id="cDay">${[6, 0, 1, 2, 3, 4, 5].map(d => `<option value="${d}" ${+c.day === d ? 'selected' : ''}>${DOWL[d]}</option>`).join('')}</select>
    <div class="grid2"><div><label class="lbl">Start</label><input type="time" id="cStart" value="${m2t(c.start)}"></div><div><label class="lbl">End</label><input type="time" id="cEnd" value="${m2t(c.end)}"></div></div>
    <div class="grid2"><div><label class="lbl">Room</label><input id="cRoom" value="${esc(c.room)}" placeholder="205"></div><div><label class="lbl">Section</label><input id="cSec" value="${esc(c.section)}" placeholder="4B"></div></div>
    <div class="grid2"><div><label class="lbl">Course code</label><input id="cCourse" value="${esc(c.course)}" placeholder="CSE 2217"></div><div><label class="lbl">Program</label><select id="cProg"><option ${c.program === 'CSE' ? 'selected' : ''}>CSE</option><option ${c.program === 'ECSE' ? 'selected' : ''}>ECSE</option></select></div></div>
    <div class="grid2" style="margin-top:14px">${isNew ? '<button class="btn" id="cCancel">Cancel</button>' : '<button class="btn bad" id="cDel">Delete</button>'}<button class="btn primary" id="cSave">Save</button></div>`);
  if ($('#cCancel')) $('#cCancel').onclick = closeModal;
  if ($('#cDel')) $('#cDel').onclick = () => { S.classes = S.classes.filter(x => x.id !== c.id); save(); closeModal(); render(); scheduleClassNotifications(); };
  $('#cSave').onclick = () => {
    const n = { ...c, day: +$('#cDay').value, start: t2m($('#cStart').value), end: t2m($('#cEnd').value), room: $('#cRoom').value.trim(), section: $('#cSec').value.trim().toUpperCase(), course: $('#cCourse').value.trim().toUpperCase(), program: $('#cProg').value };
    if (n.start == null || n.end == null || !n.section) return toast('Time আর section দিন');
    S.classes = S.classes.filter(x => x.id !== c.id).concat(n); save(); closeModal(); render(); scheduleClassNotifications();
  };
}

// PDF import
let pdfjsLib = null;
async function loadPdfJs() {
  if (pdfjsLib) return pdfjsLib;
  pdfjsLib = await import('../vendor/pdf.min.mjs');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
  return pdfjsLib;
}
async function uploadPdf() {
  const f = await pickFile('application/pdf,.pdf');
  if (!f) return;
  toast('Reading PDF…', 5000);
  let parsed;
  try {
    const lib = await loadPdfJs();
    const doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
    parsed = await RoutineParser.parseRoutinePdf(doc);
  } catch (e) { console.error(e); return toast('PDF পড়া গেল না: ' + e.message, 4000); }
  if (!parsed.classes.length && !parsed.faculty.length && !parsed.crs.length) return toast('এই PDF এ routine পাওয়া যায়নি', 4000);
  // detect my initial
  let ini = st().initial;
  if (!ini && st().name) { const m = parsed.faculty.find(x => x.name.toLowerCase().replace(/\W/g, '') === st().name.toLowerCase().replace(/\W/g, '')); if (m) ini = m.initial; }
  const counts = {}; parsed.classes.forEach(c => counts[c.teacher] = (counts[c.teacher] || 0) + 1);
  const opts = parsed.faculty.filter(x => x.initial && counts[x.initial]).sort((a, b) => a.name.localeCompare(b.name));
  const drawPrev = () => {
    const mine = parsed.classes.filter(c => c.teacher === ini);
    openModal(`<h2>Routine found ✓</h2>
      <div class="muted small">${esc(parsed.semester)} · effective ${esc(parsed.effective || '?')} · ${parsed.classes.length} classes · ${parsed.faculty.length} teachers · ${parsed.crs.length} CR/ACR</div>
      <label class="lbl">Teacher (your initial)</label>
      <select id="pIni"><option value="">— select —</option>${opts.map(o => `<option value="${esc(o.initial)}" ${o.initial === ini ? 'selected' : ''}>${esc(o.name)} (${esc(o.initial)}) · ${counts[o.initial]}</option>`).join('')}</select>
      <div style="margin-top:10px;max-height:38vh;overflow:auto">${mine.length ? mine.map(c => `<div class="li"><div class="avatar">${DOW[c.day]}</div><div class="grow"><b>Room ${esc(c.room)} · Sec ${esc(c.section)}</b><span>${m12(c.start)}–${m12(c.end)} · ${esc(c.course)}${c.program === 'ECSE' ? ' · ECSE' : ''}</span></div></div>`).join('') : '<div class="empty">Initial select করুন</div>'}</div>
      <div class="grid2" style="margin-top:14px"><button class="btn" id="pCancel">Cancel</button><button class="btn primary" id="pOk" ${ini ? '' : 'disabled'}>Import ${mine.length} classes</button></div>
      <p class="muted small">Manual ভাবে add করা class গুলো থেকে যাবে; আগের PDF এর class replace হবে।</p>`);
    $('#pIni').onchange = e => { ini = e.target.value; drawPrev(); };
    $('#pCancel').onclick = closeModal;
    $('#pOk').onclick = () => {
      const me = parsed.faculty.find(x => x.initial === ini);
      st().initial = ini; if (me && !st().name) st().name = me.name;
      if (parsed.semester) st().semester = parsed.semester;
      S.routine = { semester: parsed.semester, effective: parsed.effective, faculty: parsed.faculty, crs: parsed.crs, classes: parsed.classes, importedAt: Date.now() };
      const mine = parsed.classes.filter(c => c.teacher === ini).map(c => ({ id: uid(), day: c.day, start: c.start, end: c.end, room: c.room, section: c.section, course: c.course, program: c.program, source: 'pdf' }));
      S.classes = S.classes.filter(c => c.source !== 'pdf').concat(mine);
      save(); closeModal(); render(); scheduleClassNotifications();
      toast(`${mine.length} classes imported ✓`);
    };
  };
  drawPrev();
}
function reapplyInitial() { // when initial changes in settings and a routine is stored
  if (!S.routine || !S.routine.classes) return 0;
  const mine = S.routine.classes.filter(c => c.teacher === st().initial).map(c => ({ id: uid(), day: c.day, start: c.start, end: c.end, room: c.room, section: c.section, course: c.course, program: c.program, source: 'pdf' }));
  S.classes = S.classes.filter(c => c.source !== 'pdf').concat(mine);
  return mine.length;
}

// Calendar
async function calAdd() {
  if (!S.classes.length) return;
  if (!isNative || !NT) return toast('Calendar শুধু Android app এ কাজ করে');
  const endDefault = dkey(addDays(new Date(), 120));
  openModal(`<h2>Add classes to Calendar</h2><p class="muted small">প্রতিটা class weekly repeat event হিসেবে আপনার phone calendar এ যাবে, ${st().notifyMins.join(' ও ')} min আগে reminder সহ। আগের add করা event গুলো replace হবে।</p>
   <label class="lbl">Repeat until (semester end)</label><input type="date" id="calEnd" value="${st().semesterEnd || endDefault}">
   <div class="grid2" style="margin-top:14px"><button class="btn" id="calNo">Cancel</button><button class="btn primary" id="calYes">Add ${S.classes.length} classes</button></div>`);
  $('#calNo').onclick = closeModal;
  $('#calYes').onclick = async () => {
    const until = $('#calEnd').value; st().semesterEnd = until; save(); closeModal();
    if (S.calendarIds.length) await safe(() => NT.removeCalendarEvents({ ids: S.calendarIds }));
    const u = pkey(until); const untilStr = `${u.getFullYear()}${pad(u.getMonth() + 1)}${pad(u.getDate())}T235959Z`;
    const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    const today = new Date();
    const events = S.classes.map(c => {
      let d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      while (d.getDay() !== +c.day) d = addDays(d, 1);
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(c.start / 60), c.start % 60).getTime();
      const crInfo = crFor(c).map(p => `${p.role}: ${p.name || ''} ${p.phone}`).join('\n');
      return { title: `Room ${c.room} · Sec ${c.section} · ${c.course}`, location: `Room ${c.room}`, description: `${c.program || 'CSE'} ${c.section} — ${c.course}\n${crInfo}`, start, durationMin: c.end - c.start, rrule: `FREQ=WEEKLY;BYDAY=${BYDAY[c.day]};UNTIL=${untilStr}`, reminders: st().notifyMins };
    });
    try {
      const r = await NT.addCalendarEvents({ events, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Dhaka' });
      S.calendarIds = r.ids || []; save(); render(); toast(`📅 ${S.calendarIds.length} classes calendar এ add হয়েছে`, 3500);
    } catch (e) { toast(e.message || 'Calendar error', 4000); }
  };
}
async function calRemove() {
  if (!(await confirmBox('Remove from Calendar?', `${S.calendarIds.length}টা class event calendar থেকে মুছে যাবে।`, 'Remove', true))) return;
  const r = await safe(() => NT.removeCalendarEvents({ ids: S.calendarIds }));
  S.calendarIds = []; save(); render(); toast(`Removed ${r ? r.removed : 0}`);
}

// Contacts
const sem = () => st().semester || (S.routine && S.routine.semester) || '';
function contactForFac(f) { return { name: `${f.name}${f.initial ? ` (${f.initial})` : ''} NUBTK`, phone: f.phone, email: f.email, note: `${f.designation || ''} ${f.subject || ''}`.trim() }; }
function contactForCR(c) { return { name: `${c.name || c.role} ${c.role} ${c.program} ${c.section} ${sem()} NUBTK`.replace(/\s+/g, ' '), phone: c.phone, email: c.email, note: `Student ID ${c.studentId || ''}` }; }
async function saveContacts(list, what) {
  list = list.filter(x => x.phone);
  if (!list.length) return toast('কোনো number নেই');
  if (!isNative || !NT) return toast('Contacts শুধু Android app এ কাজ করে');
  if (!(await confirmBox('Save to Contacts', `${list.length}টা ${what} contact "${esc(st().contactGroup)}" group এ save হবে।<br><span class="small">e.g. ${esc(list[0].name)}</span>`, 'Save'))) return;
  try {
    const r = await NT.saveContacts({ contacts: list, group: st().contactGroup || 'NUBTK' });
    toast(`✓ ${r.saved} saved${r.skipped ? `, ${r.skipped} already existed` : ''} · group ${r.group}`, 3500);
  } catch (e) { toast(e.message || 'Contacts error', 4000); }
}
function myCRs() {
  const secs = new Set(S.classes.map(c => `${c.program || 'CSE'}|${c.section}`));
  return ((S.routine && S.routine.crs) || []).filter(c => secs.has(`${c.program}|${c.section}`));
}

// ---- SETTINGS ----
function renderSettings() {
  const s = st();
  header('Settings', 'Job, schedule, backup');
  view.innerHTML = `
  <div class="card"><h3>Profile</h3>
    <label class="lbl">Your name</label><input id="sName" value="${esc(s.name)}" placeholder="Shovon Mandal">
    ${S.routine && S.routine.faculty && S.routine.faculty.length ? `<label class="lbl">Select teacher from routine</label>
    <select id="sTeacher"><option value="">— choose —</option>${S.routine.faculty.filter(f => f.initial).sort((a, b) => a.name.localeCompare(b.name)).map(f => `<option value="${esc(f.initial)}" ${f.initial === s.initial ? 'selected' : ''}>${esc(f.name)} (${esc(f.initial)})</option>`).join('')}</select>` : ''}
    <div class="grid2"><div><label class="lbl">Initial (routine e)</label><input id="sIni" value="${esc(s.initial)}" placeholder="SM"></div>
    <div><label class="lbl">Semester</label><input id="sSem" value="${esc(s.semester)}" placeholder="Fall 2026"></div></div>
  </div>
  <div class="card"><h3>Job settings</h3>
    <div class="grid2"><div><label class="lbl">Office hours / week</label><input type="number" id="sWeekly" min="1" max="90" step="0.5" value="${s.weeklyHours}"></div>
    <div><label class="lbl">Per working day</label><input disabled value="${hm(dailyMin())}"></div></div>
    <label class="lbl">Weekend</label>
    <div class="chips">${[6, 0, 1, 2, 3, 4, 5].map(d => `<button class="chip ${s.weekend.includes(d) ? 'on weekend' : ''}" data-act="toggleWeekend" data-d="${d}">${DOW[d]}</button>`).join('')}</div>
    <div class="grid2"><div><label class="lbl">Month starts on day</label><input type="number" id="sCS" min="1" max="31" value="${s.cycleStart}"></div>
    <div><label class="lbl">Month ends on day</label><input type="number" id="sCE" min="1" max="31" value="${s.cycleEnd}"></div></div>
    <label class="lbl">Week starts</label>
    <select id="sWS"><option value="auto" ${s.weekStartMode === 'auto' ? 'selected' : ''}>Auto — day after weekend (${DOWL[weekStartDay()]})</option>
      ${[6, 0, 1, 2, 3, 4, 5].map(d => `<option value="${d}" ${s.weekStartMode === 'manual' && +s.weekStart === d ? 'selected' : ''}>${DOWL[d]}</option>`).join('')}</select>
    <div class="switch"><span><b>Count all days</b><br><span class="muted small">Leave/weekend/holiday কে ${hm(dailyMin())} ধরে হিসাব</span></span><input type="checkbox" id="sCount" ${s.countAll ? 'checked' : ''}></div>
  </div>
  <div class="card"><h3>Weekly office schedule & target <span class="sub">week total ${hm([0, 1, 2, 3, 4, 5, 6].filter(d => !s.weekend.includes(d)).reduce((a, d) => a + weekdayTarget(d), 0))}</span></h3>
    <div class="row muted small" style="margin-bottom:4px"><span style="width:44px"></span><span class="grow">Start</span><span class="grow">End</span><span style="width:64px">Target h</span></div>
    ${[6, 0, 1, 2, 3, 4, 5].map(d => `<div class="row" style="margin-bottom:6px"><b style="width:44px">${DOW[d]}</b>
      ${s.weekend.includes(d) ? '<span class="muted small grow">Weekend</span>' : `<input type="time" class="grow" data-sch="${d}" data-i="0" value="${(s.schedule[d] || [])[0] || ''}"><input type="time" class="grow" data-sch="${d}" data-i="1" value="${(s.schedule[d] || [])[1] || ''}"><input type="number" step="0.25" min="0" max="24" style="width:64px;padding:10px 6px" data-tgt="${d}" value="${s.dayTargets[d] ?? ''}" placeholder="${(dailyMin() / 60).toFixed(2).replace(/\.?0+$/, '')}">`}</div>`).join('')}
    <p class="muted small">Target খালি রাখলে = weekly hours ÷ working days। কোনো নির্দিষ্ট দিনের target বদলাতে Today তে 🎯 এ tap করুন বা Days থেকে সেই দিন edit করুন।</p>
    <button class="btn sm" data-act="copySch">Copy ${DOW[weekStartDay()]} time to all days</button>
    <p class="muted small">Count সবসময় Punch In থেকে Punch Out পর্যন্ত হয় — preset শুধু দেখানোর জন্য।</p>
  </div>
  <div class="card"><h3>Notifications</h3>
    <div class="switch"><span><b>Class reminders</b><br><span class="muted small">Room → Section → Time → Course</span></span><input type="checkbox" id="sNC" ${s.notifyClass ? 'checked' : ''}></div>
    <label class="lbl">Minutes before class (comma separated)</label><input id="sNM" value="${s.notifyMins.join(', ')}">
    <div class="switch"><span><b>Punch reminders</b><br><span class="muted small">Office শুরুর সময় punch in reminder + target complete alert</span></span><input type="checkbox" id="sNP" ${s.notifyPunch ? 'checked' : ''}></div>
    <div class="grid2"><button class="btn sm" data-act="testNotif">Test notification</button><button class="btn sm" data-act="exactAlarm">Allow exact alarms</button></div>
    <label class="lbl">Contacts group name</label><input id="sGroup" value="${esc(s.contactGroup)}">
  </div>
  <div class="card"><h3>Backup & restore</h3>
    <p class="muted small">সব data এই phone এ থাকে। Backup file টা Drive/WhatsApp/Files এ রেখে দিন — app reinstall করলে Restore করলেই সব ফিরে আসবে।</p>
    <div class="grid2"><button class="btn primary" data-act="backup">⇩ Backup now</button><button class="btn" data-act="restore">⇧ Restore</button></div>
    <div class="switch"><span><b>Daily auto-backup</b><br><span class="muted small">Documents/OfficeTimeTracker ফোল্ডারে ${S.meta.lastAutoBackup ? `· last ${esc(S.meta.lastAutoBackup)}` : ''}</span></span><input type="checkbox" id="sAB" ${s.autoBackup ? 'checked' : ''}></div>
    <button class="btn sm bad" data-act="resetAll">Delete all data</button>
  </div>
  <div class="card"><h3>App</h3>
    <div class="row between"><span class="muted small" id="verTxt">Version …</span><button class="btn sm" data-act="checkUpdate">Check for update</button></div>
    <p class="muted small">নতুন feature লাগলে GitHub repo তে change করলে নতুন APK auto build হয় — এখান থেকে update করুন, data থেকে যাবে।</p>
  </div>
  <div style="text-align:center;padding:18px 10px 8px" class="muted small">
    <div style="font-size:13px">Developed by</div>
    <div style="font-size:16px;font-weight:800;color:var(--text);margin:2px 0">Shovon Mandal</div>
    <div>Lecturer, Department of CSE</div>
    <div>Northern University of Business and Technology Khulna</div>
  </div>`;
  const bind = (id, fn, ev = 'change') => { const el = $('#' + id); if (el) el.addEventListener(ev, fn); };
  const setTeacher = ini => { s.initial = ini; const n = reapplyInitial(); save(); scheduleClassNotifications(); if (S.routine) toast(`${n} classes loaded for ${ini}`); renderSettings(); };
  bind('sName', e => {
    s.name = e.target.value.trim(); save();
    const f = ((S.routine && S.routine.faculty) || []).find(x => x.initial && x.name.toLowerCase().replace(/\W/g, '') === s.name.toLowerCase().replace(/\W/g, ''));
    if (f && f.initial !== s.initial) setTeacher(f.initial);
  });
  bind('sIni', e => setTeacher(e.target.value.trim().toUpperCase()));
  bind('sTeacher', e => { const f = S.routine.faculty.find(x => x.initial === e.target.value); if (!f) return; s.name = f.name; setTeacher(f.initial); });
  bind('sSem', e => { s.semester = e.target.value.trim(); save(); });
  bind('sWeekly', e => { const v = parseFloat(e.target.value); if (v > 0) { s.weeklyHours = v; save(); renderSettings(); } });
  bind('sCS', e => { const v = +e.target.value; if (v >= 1 && v <= 31) { s.cycleStart = v; if (!e.target.dataset.touched) s.cycleEnd = v === 1 ? 31 : v - 1; save(); renderSettings(); } });
  bind('sCE', e => { const v = +e.target.value; if (v >= 1 && v <= 31) { s.cycleEnd = v; save(); } });
  bind('sWS', e => { if (e.target.value === 'auto') s.weekStartMode = 'auto'; else { s.weekStartMode = 'manual'; s.weekStart = +e.target.value; } save(); });
  bind('sCount', e => { s.countAll = e.target.checked; save(); });
  bind('sNC', e => { s.notifyClass = e.target.checked; save(); scheduleClassNotifications(); });
  bind('sNM', e => { const v = e.target.value.split(/[,\s]+/).map(Number).filter(n => n > 0 && n < 180); s.notifyMins = v.length ? v : [5, 2]; save(); scheduleClassNotifications(); });
  bind('sNP', e => { s.notifyPunch = e.target.checked; save(); schedulePunchNotifications(); });
  bind('sGroup', e => { s.contactGroup = e.target.value.trim() || 'NUBTK'; save(); });
  bind('sAB', e => { s.autoBackup = e.target.checked; save(); });
  $$('[data-tgt]').forEach(i => i.onchange = () => { const v = parseFloat(i.value); if (i.value === '' || isNaN(v)) delete s.dayTargets[i.dataset.tgt]; else s.dayTargets[i.dataset.tgt] = v; save(); renderSettings(); });
  $$('[data-sch]').forEach(i => i.onchange = () => { const d = i.dataset.sch; s.schedule[d] = s.schedule[d] || ['', '']; s.schedule[d][+i.dataset.i] = i.value; save(); schedulePunchNotifications(); });
  showVersion();
}
async function showVersion() {
  const v = await getVersion(); const el = $('#verTxt'); if (el) el.textContent = `Version ${v.versionName || 'dev'}${v.commit ? ' (' + v.commit + ')' : ''}`;
}
async function getVersion() { try { return await (await fetch('version.json', { cache: 'no-store' })).json(); } catch { return {}; } }
async function fetchLatest() {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const rel = await r.json(); const v = await getVersion();
  const latest = +(String(rel.tag_name || '').split('.').pop()) || 0;
  const asset = (rel.assets || []).find(a => /\.apk$/i.test(a.name));
  const cur = +v.versionCode || 0;
  return { latest, cur, tag: rel.tag_name, url: asset && asset.browser_download_url, notes: rel.body || '' };
}
// silent check on open/resume (max every 3 h) -> banner + one notification per new version
async function autoCheckUpdate(force) {
  if (!force && Date.now() - (S.meta.lastUpdateCheck || 0) < 3 * 3600000) return;
  try {
    const u = await fetchLatest();
    S.meta.lastUpdateCheck = Date.now();
    S.meta.update = u.cur && u.latest > u.cur && u.url ? { tag: u.tag, url: u.url, code: u.latest } : null;
    if (S.meta.update && S.meta.notifiedVersion !== u.latest && isNative && LN) {
      S.meta.notifiedVersion = u.latest;
      if (await notifReady()) await safe(() => LN.schedule({ notifications: [{ id: 40, title: '🆕 Office Time Tracker update', body: `New version ${u.tag} available — app খুলে Update চাপুন`, schedule: { at: new Date(Date.now() + 1500) }, channelId: 'timer', smallIcon: 'ic_stat_notify' }] }));
    }
    localStorage.setItem(KEY, JSON.stringify(S));
    if (tab === 'home') renderHome();
  } catch { /* offline — ignore */ }
}
async function doUpdate() {
  const u = S.meta.update; if (!u) return checkUpdate();
  if (await confirmBox('Update available', `New version <b>${esc(u.tag)}</b>. Download করে install করুন — data থাকবে। (আগে একটা backup নিয়ে রাখা ভালো)`, 'Download')) openExternal(u.url);
}
async function checkUpdate() {
  toast('Checking…');
  try {
    await autoCheckUpdate(true);
    if (S.meta.update) doUpdate(); else toast('You have the latest version ✓');
  } catch (e) { toast('Internet লাগবে update check এর জন্য', 3000); }
}
function openExternal(url) { if (isNative) window.location.href = url; else window.open(url, '_blank'); }

// ---- REMINDERS ----
const remAt = r => { const d = pkey(r.date); const m = t2m(r.time || '09:00'); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m).getTime(); };
function upcomingReminders(days) {
  const now = Date.now(), lim = now + days * 86400000;
  return S.reminders.filter(r => !r.done && remAt(r) >= now - 3600000 && remAt(r) <= lim).sort((a, b) => remAt(a) - remAt(b));
}
function reminderRow(r) {
  const at = remAt(r), d = new Date(at), left = at - Date.now();
  const when = left < 0 ? 'passed' : left < 86400000 ? `in ${hm(left / 60000)}` : `in ${Math.ceil(left / 86400000)} days`;
  return `<div class="li" style="${r.done ? 'opacity:.5' : ''}"><div class="avatar">${pad(d.getDate())}<br>${MON[d.getMonth()]}</div>
    <div class="grow" data-act="editRem" data-id="${r.id}"><b>${esc(r.title)}</b><span>${DOW[d.getDay()]} ${m12(d.getHours() * 60 + d.getMinutes())} · ${when}${r.note ? ' · ' + esc(r.note) : ''}</span></div>
    <button class="call" data-act="doneRem" data-id="${r.id}">${r.done ? '↺' : '✓'}</button></div>`;
}
function renderReminders() {
  header('Reminders', 'Meeting, class test, presentation…');
  const now = Date.now();
  const up = S.reminders.filter(r => !r.done && remAt(r) >= now - 3600000).sort((a, b) => remAt(a) - remAt(b));
  const past = S.reminders.filter(r => r.done || remAt(r) < now - 3600000).sort((a, b) => remAt(b) - remAt(a)).slice(0, 30);
  view.innerHTML = `
  <div class="card"><button class="btn primary block" data-act="addRem">＋ New reminder</button>
    <p class="muted small" style="margin:8px 0 0">প্রতিটা reminder এর <b>1 দিন আগে</b> আর <b>${st().remMins || 5} min আগে</b> notification আসবে।</p></div>
  <div class="card"><h3>Upcoming <span class="sub">${up.length}</span></h3>${up.length ? up.map(reminderRow).join('') : '<div class="empty">কোনো reminder নেই</div>'}</div>
  ${past.length ? `<div class="card"><h3>Done / past</h3>${past.map(reminderRow).join('')}</div>` : ''}`;
}
function reminderForm(r) {
  const isNew = !r;
  const tmr = dkey(addDays(new Date(), 1));
  r = r || { id: uid(), title: '', note: '', date: tmr, time: '10:00', done: false };
  openModal(`<h2>${isNew ? 'New reminder' : 'Edit reminder'}</h2>
    <label class="lbl">What</label><input id="rTitle" value="${esc(r.title)}" placeholder="e.g. Meeting, Class test 3B, Presentation">
    <div class="chips" style="margin-top:8px">${['Meeting', 'Class test', 'Presentation', 'Exam duty', 'Deadline'].map(x => `<button class="chip" data-q="${x}">${x}</button>`).join('')}</div>
    <div class="grid2"><div><label class="lbl">Date</label><input type="date" id="rDate" value="${r.date}"></div><div><label class="lbl">Time</label><input type="time" id="rTime" value="${r.time}"></div></div>
    <div class="chips" style="margin-top:8px"><button class="chip" data-d="0">Today</button><button class="chip" data-d="1">Tomorrow</button><button class="chip" data-d="7">Next week</button></div>
    <label class="lbl">Note</label><textarea id="rNote" placeholder="Room, section, details…">${esc(r.note)}</textarea>
    <div class="grid2" style="margin-top:14px">${isNew ? '<button class="btn" id="rCancel">Cancel</button>' : '<button class="btn bad" id="rDel">Delete</button>'}<button class="btn primary" id="rSave">Save</button></div>`);
  $$('#sheet [data-q]').forEach(b => b.onclick = () => { const t = $('#rTitle'); t.value = t.value ? t.value + ' · ' + b.dataset.q : b.dataset.q; });
  $$('#sheet [data-d]').forEach(b => b.onclick = () => { $('#rDate').value = dkey(addDays(new Date(), +b.dataset.d)); });
  if ($('#rCancel')) $('#rCancel').onclick = closeModal;
  if ($('#rDel')) $('#rDel').onclick = async () => { closeModal(); if (await confirmBox('Delete reminder?', esc(r.title), 'Delete', true)) { S.reminders = S.reminders.filter(x => x.id !== r.id); save(); render(); scheduleReminderNotifications(); } };
  $('#rSave').onclick = () => {
    const n = { ...r, title: $('#rTitle').value.trim(), date: $('#rDate').value, time: $('#rTime').value || '09:00', note: $('#rNote').value.trim() };
    if (!n.title || !n.date) return toast('কী আর কবে — দুটোই দিন');
    S.reminders = S.reminders.filter(x => x.id !== r.id).concat(n); save(); closeModal(); render(); scheduleReminderNotifications();
    toast('Reminder set ✓');
  };
}
const N_REM_BASE = 7000;
async function scheduleReminderNotifications() {
  if (!(await notifReady())) return;
  await cancelRange(N_REM_BASE, N_REM_BASE + 2000);
  const now = Date.now(); const list = []; let id = N_REM_BASE;
  for (const r of S.reminders) {
    if (r.done) continue;
    const at = remAt(r), d = new Date(at), whenTxt = `${DOW[d.getDay()]} ${fmtD(d)}, ${m12(d.getHours() * 60 + d.getMinutes())}`;
    const before = [{ ms: 86400000, label: 'কাল' }, { ms: (st().remMins || 5) * 60000, label: `${st().remMins || 5} min পরে` }];
    for (const b of before) {
      const t = at - b.ms;
      if (t > now + 3000 && id < N_REM_BASE + 1990) list.push({ id: id++, title: `🔔 ${r.title}`, body: `${b.label} · ${whenTxt}${r.note ? '\n' + r.note : ''}`, schedule: { at: new Date(t), allowWhileIdle: true }, channelId: 'classes', smallIcon: 'ic_stat_notify' });
    }
  }
  if (list.length) await safe(() => LN.schedule({ notifications: list }));
}

// ---------------- Backup ----------------
function backupJSON() { return JSON.stringify({ app: 'office-time-tracker', format: 1, exportedAt: new Date().toISOString(), data: S }, null, 1); }
async function shareFile(name, text, mime = 'application/json') {
  if (isNative && FS && ShareP) {
    try {
      const w = await FS.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
      await ShareP.share({ title: name, files: [w.uri], dialogTitle: 'Save / send file' });
      return;
    } catch (e) { if (!/cancel/i.test(e.message || '')) toast('Share failed: ' + e.message); else return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; a.click();
}
async function backupNow() {
  const name = `OfficeTimeTracker-backup-${dkey(new Date())}.json`;
  await autoBackup(true);
  await shareFile(name, backupJSON());
}
async function autoBackup(force) {
  if (!isNative || !FS || (!st().autoBackup && !force)) return;
  const k = todayKey(); if (!force && S.meta.lastAutoBackup === k) return;
  const ok = await safe(() => FS.writeFile({ path: `OfficeTimeTracker/backup-${k.slice(0, 7)}.json`, data: backupJSON(), directory: 'DOCUMENTS', encoding: 'utf8', recursive: true }), false);
  if (ok !== false && ok !== null) { S.meta.lastAutoBackup = k; localStorage.setItem(KEY, JSON.stringify(S)); }
}
async function restore() {
  const f = await pickFile('application/json,.json,*/*'); if (!f) return;
  let obj; try { obj = JSON.parse(await f.text()); } catch { return toast('Invalid backup file'); }
  const data = obj && obj.data ? obj.data : obj;
  if (!data || !data.settings) return toast('এটা Office Time Tracker backup না');
  const nDays = Object.keys(data.days || {}).length;
  if (!(await confirmBox('Restore backup?', `${nDays} days, ${(data.classes || []).length} classes। বর্তমান data replace হবে।`, 'Restore', true))) return;
  S = normalize(data); save(); applyTheme(); go('home'); scheduleAll(); toast('Restored ✓');
}

// ---------------- Notifications ----------------
const N_CLASS_BASE = 1000, N_PUNCH_ONGOING = 50, N_PUNCH_DONE = 51, N_PUNCH_REMIND = 60;
async function notifReady() {
  if (!isNative || !LN) return false;
  const p = await safe(() => LN.checkPermissions());
  if (p && p.display === 'granted') return true;
  const r = await safe(() => LN.requestPermissions());
  return !!(r && r.display === 'granted');
}
async function cancelRange(lo, hi) {
  const p = await safe(() => LN.getPending(), { notifications: [] });
  const ids = (p.notifications || []).map(n => +n.id).filter(id => id >= lo && id < hi);
  if (ids.length) await safe(() => LN.cancel({ notifications: ids.map(id => ({ id })) }));
}
async function scheduleClassNotifications() {
  if (!(await notifReady())) return;
  await cancelRange(N_CLASS_BASE, N_CLASS_BASE + 5000);
  if (!st().notifyClass || !S.classes.length) return;
  const now = Date.now(); const list = []; let id = N_CLASS_BASE;
  for (let i = 0; i < 14; i++) {
    const d = addDays(new Date(), i), k = dkey(d);
    if (dayType(k) !== 'work') continue;
    for (const c of classesOn(d)) {
      for (const m of st().notifyMins) {
        const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, c.start - m).getTime();
        if (at <= now + 5000) continue;
        const cr = crFor(c).map(p => `${p.role} ${p.phone}`).join(' · ');
        list.push({ id: id++, title: `🏫 Room ${c.room} · Sec ${c.section}`, body: `${m12(c.start)} · ${c.course} — ${m} min পরে শুরু${cr ? '\n' + cr : ''}`, schedule: { at: new Date(at), allowWhileIdle: true }, channelId: 'classes', smallIcon: 'ic_stat_notify' });
      }
    }
  }
  if (list.length) await safe(() => LN.schedule({ notifications: list }));
}
async function schedulePunchNotifications() {
  if (!(await notifReady())) return;
  await safe(() => LN.cancel({ notifications: [{ id: N_PUNCH_ONGOING }, { id: N_PUNCH_DONE }] }));
  await cancelRange(N_PUNCH_REMIND, N_PUNCH_REMIND + 20);
  if (S.active) {
    const k = dkey(new Date(S.active.in));
    await safe(() => LN.schedule({ notifications: [{ id: N_PUNCH_ONGOING, title: '⏱ Office timer running', body: `Punched in at ${ts12(S.active.in)} — app বন্ধ করলেও time count হতে থাকবে`, ongoing: true, autoCancel: false, channelId: 'timer', smallIcon: 'ic_stat_notify' }] }));
    const left = targetMin(k) - workedMin(k);
    if (st().notifyPunch && left > 0) await safe(() => LN.schedule({ notifications: [{ id: N_PUNCH_DONE, title: '🎉 Today\'s target complete', body: `${hm(targetMin(k))} done. Punch out করতে ভুলবেন না।`, schedule: { at: new Date(Date.now() + left * 60000), allowWhileIdle: true }, channelId: 'timer', smallIcon: 'ic_stat_notify' }] }));
  }
  if (!st().notifyPunch) return;
  const list = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(new Date(), i), k = dkey(d), sch = st().schedule[d.getDay()];
    if (dayType(k) !== 'work' || !sch || !sch[0]) continue;
    if (i === 0 && (S.active || recOf(k).in)) continue;
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, t2m(sch[0])).getTime();
    if (at > Date.now()) list.push({ id: N_PUNCH_REMIND + i, title: '🕘 Office time', body: `আজ office ${m12(t2m(sch[0]))} – ${m12(t2m(sch[1]))}. Punch in করতে ভুলবেন না।`, schedule: { at: new Date(at), allowWhileIdle: true }, channelId: 'timer', smallIcon: 'ic_stat_notify' });
  }
  if (list.length) await safe(() => LN.schedule({ notifications: list }));
}
async function setupChannels() {
  if (!isNative || !LN) return;
  await safe(() => LN.createChannel({ id: 'classes', name: 'Class reminders', importance: 5, vibration: true, visibility: 1 }));
  await safe(() => LN.createChannel({ id: 'timer', name: 'Office timer', importance: 3, vibration: false, visibility: 1 }));
}
async function scheduleAll() { await scheduleClassNotifications(); await schedulePunchNotifications(); await scheduleReminderNotifications(); }

// ---------------- Global actions ----------------
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act;
  switch (a) {
    case 'punch': return punch();
    case 'setStatus': return setStatus(el.dataset.s);
    case 'editDay': return editDay(el.dataset.k);
    case 'histPrev': histAnchor = addDays(cycleOf(histAnchor).start, -1); return renderHistory();
    case 'histNext': histAnchor = addDays(cycleOf(histAnchor).end, 1); return renderHistory();
    case 'repKind': rep = { kind: el.dataset.k, ...periodContaining(el.dataset.k, rep.start && rep.kind !== 'custom' ? rep.start : new Date()) }; return renderReport();
    case 'repSeg': { const base = rep.start || new Date(); rep = { kind: 'seg', ...segOf(cycleOf(base).start, +el.dataset.i) }; return renderReport(); }
    case 'repCustom': rep = { kind: 'custom', start: rep.start || new Date(), end: rep.end || new Date() }; return renderReport();
    case 'repPrev': rep = { kind: rep.kind, ...periodContaining(rep.kind, addDays(rep.start, -1)) }; return renderReport();
    case 'repNext': rep = { kind: rep.kind, ...periodContaining(rep.kind, addDays(rep.end, 1)) }; return renderReport();
    case 'exportCsv': return exportCsv();
    case 'uploadPdf': return uploadPdf();
    case 'addClass': return classForm(null);
    case 'editClass': return classForm(S.classes.find(c => c.id === el.dataset.id));
    case 'calAdd': return calAdd();
    case 'calRemove': return calRemove();
    case 'dial': return dial(el.dataset.num);
    case 'saveCRs': return saveContacts(myCRs().map(contactForCR), 'CR/ACR');
    case 'saveAllFac': return saveContacts(((S.routine && S.routine.faculty) || []).map(contactForFac), 'teacher');
    case 'saveOne': {
      if (el.dataset.kind === 'fac') { const f = S.routine.faculty.find(x => (x.initial || x.name) === el.dataset.key); return saveContacts([contactForFac(f)], 'teacher'); }
      const [p, s, r] = el.dataset.key.split('|'); const c = S.routine.crs.find(x => x.program === p && x.section === s && x.role === r); return saveContacts([contactForCR(c)], r);
    }
    case 'toggleWeekend': { const d = +el.dataset.d, w = st().weekend; st().weekend = w.includes(d) ? w.filter(x => x !== d) : [...w, d].sort(); save(); renderSettings(); return scheduleAll(); }
    case 'copySch': { const src = st().schedule[weekStartDay()]; for (let d = 0; d < 7; d++) st().schedule[d] = [...src]; save(); renderSettings(); return toast('Copied'); }
    case 'testNotif': {
      if (!(await notifReady())) return toast('Notification permission দিন');
      await safe(() => LN.schedule({ notifications: [{ id: 9999, title: '🏫 Room 205 · Sec 4B', body: '10:30 AM · CSE 2217 — 5 min পরে শুরু', schedule: { at: new Date(Date.now() + 3000) }, channelId: 'classes', smallIcon: 'ic_stat_notify' }] }));
      return toast('3 sec পরে test notification আসবে');
    }
    case 'exactAlarm': { if (!isNative) return; const r = await safe(() => LN.checkExactNotificationSetting()); if (r && r.exact_alarm === 'granted') return toast('Exact alarm already allowed ✓'); await safe(() => LN.changeExactNotificationSetting()); return; }
    case 'backup': return backupNow();
    case 'restore': return restore();
    case 'resetAll': if (await confirmBox('Delete everything?', 'সব punch, leave, class, settings মুছে যাবে। আগে backup নিয়ে নিন।', 'Delete', true)) { localStorage.removeItem(KEY); S = normalize(null); save(); go('home'); } return;
    case 'checkUpdate': return checkUpdate();
    case 'doUpdate': return doUpdate();
    case 'addRem': return reminderForm(null);
    case 'togProg': { const p = el.dataset.p; st().progressShow[p] = !st().progressShow[p]; save(); return renderHome(); }
    case 'setTarget': {
      const k = todayKey(), r = recOf(k), def = weekdayTarget(new Date().getDay());
      openModal(`<h2>আজকের target</h2><p class="muted small">Default ${hm(def)}। শুধু আজকের জন্য কম/বেশি করুন।</p>
        <label class="lbl">Hours</label><input type="number" step="0.25" min="0" max="24" id="tgH" value="${r.target != null ? +(r.target / 60).toFixed(2) : +(def / 60).toFixed(2)}">
        <div class="chips" style="margin-top:8px">${[4, 5, 6, 7, 8].map(h => `<button class="chip" data-h="${h}">${h}h</button>`).join('')}</div>
        <div class="grid2" style="margin-top:14px"><button class="btn" id="tgReset">Default</button><button class="btn primary" id="tgOk">Save</button></div>`);
      $$('#sheet [data-h]').forEach(b => b.onclick = () => { $('#tgH').value = b.dataset.h; });
      $('#tgReset').onclick = () => { delete dayRec(k).target; save(); closeModal(); renderHome(); schedulePunchNotifications(); };
      $('#tgOk').onclick = () => { const v = parseFloat($('#tgH').value); if (isNaN(v)) return; if (Math.round(v * 60) === def) delete dayRec(k).target; else dayRec(k).target = Math.round(v * 60); save(); closeModal(); renderHome(); schedulePunchNotifications(); toast(`আজকের target ${hm(v * 60)}`); };
      return;
    }
    case 'editRem': return reminderForm(S.reminders.find(r => r.id === el.dataset.id));
    case 'doneRem': { const r = S.reminders.find(x => x.id === el.dataset.id); r.done = !r.done; save(); render(); return scheduleReminderNotifications(); }
  }
});
async function dial(num) {
  if (!num) return;
  if (isNative && NT) { const ok = await safe(() => NT.dial({ number: num }), false); if (ok !== false) return; }
  window.location.href = 'tel:' + num;
}

// ---------------- Onboarding ----------------
function onboarding() {
  openModal(`<h2>👋 Welcome</h2><p class="muted small">Login লাগবে না — সব data আপনার phone এ থাকবে।</p>
    <label class="lbl">Your name</label><input id="obName" placeholder="e.g. Shovon Mandal">
    <label class="lbl">Initial in routine (optional)</label><input id="obIni" placeholder="e.g. SM">
    <label class="lbl">Office hours per week</label><input type="number" id="obW" value="36">
    <label class="lbl">Weekend</label>
    <div class="chips" id="obWk">${[6, 0, 1, 2, 3, 4, 5].map(d => `<button class="chip ${d === 1 ? 'on weekend' : ''}" data-d="${d}">${DOW[d]}</button>`).join('')}</div>
    <button class="btn primary block" id="obGo" style="margin-top:16px">Start</button>
    <button class="btn block" id="obRestore" style="margin-top:8px">⇧ Restore from backup file</button>`);
  const wk = new Set([1]);
  $$('#obWk .chip').forEach(b => b.onclick = () => { const d = +b.dataset.d; wk.has(d) ? wk.delete(d) : wk.add(d); b.classList.toggle('on'); b.classList.toggle('weekend'); });
  $('#obGo').onclick = () => {
    st().name = $('#obName').value.trim(); st().initial = $('#obIni').value.trim().toUpperCase();
    if (!st().initial && S.routine) { const f = S.routine.faculty.find(x => x.initial && x.name.toLowerCase().replace(/\W/g, '') === st().name.toLowerCase().replace(/\W/g, '')); if (f) st().initial = f.initial; }
    if (st().initial) reapplyInitial();
    st().weeklyHours = parseFloat($('#obW').value) || 36; st().weekend = [...wk].sort();
    save(); closeModal(); render(); scheduleAll();
  };
  $('#obRestore').onclick = () => { closeModal(); restore(); };
}

// ---------------- Boot ----------------
async function loadBundledRoutine() {
  if (S.routine) return;
  try {
    const r = await (await fetch('data/routine.json', { cache: 'no-store' })).json();
    S.routine = { ...r, importedAt: Date.now(), bundled: true };
    if (!st().semester) st().semester = r.semester || '';
    if (st().initial && !S.classes.some(c => c.source === 'pdf')) reapplyInitial();
    save();
  } catch { }
}
async function boot() {
  await restoreFromMirror();
  const firstRun = !localStorage.getItem(KEY);
  await loadBundledRoutine();
  applyTheme(); render();
  if (firstRun) { save(); onboarding(); }
  if (isNative) {
    await setupChannels();
    scheduleAll(); autoBackup(false); autoCheckUpdate(false);
    if (AppP) {
      AppP.addListener('appStateChange', s => { if (s.isActive) { render(); scheduleAll(); autoBackup(false); autoCheckUpdate(false); } });
      AppP.addListener('backButton', () => {
        if (!$('#modal').classList.contains('hidden')) return closeModal();
        if (tab !== 'home') return go('home');
        AppP.minimizeApp();
      });
    }
  }
}
boot();

// expose for debugging / tests
window.OTT = { get S() { return S; }, summarize, cycleOf, weekOf, segOf, dailyMin, normalize, setState: d => { S = normalize(d); save(); render(); } };
