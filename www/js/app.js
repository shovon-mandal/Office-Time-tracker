// FacultyDay (formerly FacultyDay) — offline, no login. Data lives on the phone.
import RoutineParser from './parser.js';

const REPO = 'shovon-mandal/Office-Time-tracker';
const APK_LINK = `https://github.com/${REPO}/releases/latest/download/FacultyDay.apk`;
const SHARE_MSG = `📲 FacultyDay
You can try this app to make your day easier.

✨ Features
• Punch in/out with live timer and balance at 6h/day (today, week, 10 days, month)
• Class routine from the official PDF, reminders 5 & 2 min before class
• Exam duty list with reminders (9 PM before, 1 hr, 15 min, 1 min)
• 9 PM summary of tomorrow: office time, classes, duties, reminders
• Leave tracker (CL / ML remaining), holidays and notes
• Call or save CR/ACR & teacher contacts, add classes to calendar
• Add or edit classes, duties, teachers and CR/ACR manually
• Reports, own pay period / blocks, daily auto backup, dark mode

⬇️ Download: ${APK_LINK}
Open the file → Install. If Android or Play Protect warns, tap "Install anyway".

📄 To start, upload the official PDF:
• Classes → Upload PDF (routine)
• Exam Duty → Upload (invigilator list)
No PDF? You can add classes and duties manually.
Old data (Work Log etc.): Settings → Import from another app.

📴 Works fully offline. Your data stays on your phone.`;
const KEY = 'ott_data_v1';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---------------- Capacitor plugins (graceful on web) ----------------
const capx = window.capacitorExports;
const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const plugin = n => { try { return capx && capx.registerPlugin ? capx.registerPlugin(n) : null; } catch { return null; } };
const CH = plugin('CapacitorHttp'), LN = plugin('LocalNotifications'), FS = plugin('Filesystem'), ShareP = plugin('Share'), AppP = plugin('App'), NT = plugin('NativeTools');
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
const hm = min => { const neg = min < -0.5, s = neg ? '-' : ''; min = neg ? Math.ceil(Math.abs(min) - 1e-3) : Math.floor(Math.abs(min) + 1e-6); return `${s}${Math.floor(min / 60)}h ${pad(min % 60)}m`; };
const hms = ms => { ms = Math.max(0, ms); const s = Math.floor(ms / 1000); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
const hmc = min => { min = Math.floor(min + 1e-6); return `${Math.floor(min / 60)}:${pad(min % 60)}`; }; // 6:05
// "6:30" | "6.5" | "6" | "6h 30m" -> minutes (null if empty/invalid)
const parseDur = v => { v = String(v ?? '').trim().toLowerCase(); if (!v) return null; let m;
  if ((m = v.match(/^(\d{1,3})\s*[:.h]\s*(\d{1,2})\s*m?$/)) && !/^\d+\.\d+$/.test(v)) return +m[1] * 60 + Math.min(59, +m[2]);
  if ((m = v.match(/^(\d+(?:\.\d+)?)\s*h?$/))) return Math.round(parseFloat(m[1]) * 60);
  if ((m = v.match(/^(\d+)\s*m(in)?$/))) return +m[1];
  return null; };
const DUR_ATTR = 'type="text" inputmode="decimal" autocomplete="off" placeholder="6:00"';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);

// ---------------- State ----------------
const DEFAULT_SCHEDULE = { 0: ['08:30', '14:30'], 1: ['08:30', '14:30'], 2: ['08:30', '14:30'], 3: ['08:30', '14:30'], 4: ['08:30', '14:30'], 5: ['08:30', '14:30'], 6: ['08:30', '14:30'] };
const DEFAULTS = {
  settings: {
    name: '', initial: '', weekend: [1], weeklyHours: 36, cycleStart: 26, cycleEnd: 25, showManFlag: true, showHelp: true, autoUpdate: false, fontSize: 'n', cz: {}, hintOpen: false, animations: true, animStyle: 'tab', animSpeed: 'normal', swipeTabs: true, scrollReveal: true, splash: true, timerNotif: true, payMode: 'month', payDays: 15, payAnchor: '', segMode: 'default', segEvery: 10, segStarts: [],
    weekStartMode: 'auto', weekStart: 2, schedule: DEFAULT_SCHEDULE, theme: 'auto', countAll: false, countWeekend: false, countLeave: false, countHoliday: false, leaveCL: 15, leaveML: 10, leaveStart: '12-26',
    notifyClass: true, notifyMins: [5, 2], classEndOn: true, classEndMins: [3], tnNow: true, tnNext: true, nbNow: true, nbNext: true, nbAlways: false, nbNeed: true, nbFinish: false, nbBal: false, dutyEndOn: true, dutyEndMins: [10, 5, 1], notifyPunch: true, outMins: [30], outLate: ['22:00'], remMins: 5, invigOn: true, invigNotify: true, classesOn: true, showPct: false, balKind: 'auto', targetFromSchedule: false, needHint: true, hintKind: 'seg', nightSummary: true, nightTime: '21:00', monthSummary: true, dayTargets: {}, progressShow: { today: true, week: true, seg: true, month: true }, contactGroup: 'NUBTK', semester: '', semesterEnd: '',
    autoBackup: true, backupTime: '23:00', driveMaxMB: 500,
  },
  days: {},          // 'YYYY-MM-DD' -> { status, reason, note, in, out, outs:[{at,type,when}], ins:[...] }
  reminders: [],     // { id, title, note, date, time, done }
  holidays: [],      // { id, from, to, name }  (holiday list / academic calendar)
  invig: null,       // exam invigilation duty list { duties, meta, faculty, file, at, facFile }
  invigCalIds: [],
  active: null,      // { in: ms }  (persisted, so killing the app never stops the timer)
  classes: [],       // { id, day, start, end, room, section, course, program, source }
  routine: null,     // { semester, effective, faculty, crs, classes, importedAt }
  docs: { groups: [], items: [] }, // documents: groups { id, name }, items { id, g, name, at, files: [{ f, size, w, h, label }] }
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
  if (out.settings.payMode === 'days' && ![1, 7].includes(+out.settings.payDays)) out.settings.payMode = 'month';
  if (out.settings.segMode === 'every' && +out.settings.segEvery !== 7) out.settings.segMode = 'default';
  if (out.settings.segMode === 'days' && !(out.settings.segStarts || []).length) out.settings.segMode = 'default';
  if (!out.settings.countSplit) { out.settings.countSplit = true; out.settings.countWeekend = out.settings.countLeave = out.settings.countHoliday = false; out.settings.countAll = false; } // separate switches, all off
  if (!out.settings.countAllOff2) { out.settings.countAllOff2 = true; out.settings.countAllDefault = true; out.settings.countAll = false; } // default: weekends not counted (option to turn on)
  if (!out.settings.balAutoMig) { out.settings.balAutoMig = true; out.settings.balKind = 'auto'; } // Hours card opens on whichever needs more (10 days or month)
  if (!out.settings.autoKindMig) { out.settings.autoKindMig = true; out.settings.hintKind = 'auto'; }
  if (!out.settings.target6fix) { out.settings.target6fix = true; out.settings.targetFromSchedule = false; out.settings.dayTargets = {}; } // targets back to weekly ÷ working days
  if (!out.settings.invigDefault2) { out.settings.invigOn = true; out.settings.invigDefault2 = true; } // duty tab is on by default (one-time switch-on)
  out.meta = { ...DEFAULTS.meta, ...(d.meta || {}) };
  if (!out.meta.animTab) { if (!out.settings.animStyle || ['slide', 'bounce'].includes(out.settings.animStyle)) out.settings.animStyle = 'tab'; out.meta.animTab = true; out.meta.animBounce = true; }
  if (!out.meta.leave26) { if (out.settings.leaveStart === '12-25') out.settings.leaveStart = '12-26'; out.meta.leave26 = true; }
  // tracking start: days before you started using the app (or your oldest imported data) are not counted as missing hours
  { const ks = Object.keys(out.days || {}).filter(k => { const r = out.days[k]; return r && (r.in || r.status); }).sort();
    if (!out.meta.since) out.meta.since = ks[0] || dkey(new Date());
    else if (ks[0] && ks[0] < out.meta.since) out.meta.since = ks[0]; }
  if (out.settings.initial) out.settings.initial = String(out.settings.initial).toUpperCase();
  { const D = out.docs || {}; out.docs = { groups: Array.isArray(D.groups) ? D.groups : [], items: (Array.isArray(D.items) ? D.items : []).filter(d => d && Array.isArray(d.files)) }; }
  out.days = out.days || {}; out.classes = out.classes || []; out.reminders = out.reminders || []; out.holidays = out.holidays || [];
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
  if (typeof _autoK !== 'undefined') _autoK.t = 0;
  if (typeof tick === 'function') tick._n = null;
  { const ks = Object.keys(S.days).filter(k => S.days[k] && (S.days[k].in || S.days[k].status)).sort(); if (ks[0] && (!S.meta.since || ks[0] < S.meta.since)) S.meta.since = ks[0]; }
  localStorage.setItem(KEY, JSON.stringify(S));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(mirrorToFile, 1500);
  clearTimeout(save._n); save._n = setTimeout(syncNative, 300);
}
// punch timer in the notification bar + home-screen widget
function syncNative() {
  if (!isNative || !NT) return;
  if (NT.setAutoUpdate && syncNative.au !== st().autoUpdate) { syncNative.au = st().autoUpdate; NT.setAutoUpdate({ on: st().autoUpdate !== false }).catch(() => { }); }
  try {
    const k = todayKey(), act = S.active && S.active.in ? S.active.in : 0, hk = effKind(st().hintKind || 'seg');
    const need = targetMin(k) > 0 ? Math.round(needTodayMin(hk).need) : 0;
    const lbl = { today: 'Today', week: 'Week', seg: segLabel(), month: payLabel() }[hk] + ' avg';
    const s0 = st(), extra = [];
    if (s0.nbFinish && act && need > 0) { const left = need - workedMin(k); extra.push(left > 0 ? `🏁 Today's need done at ${ts12(Date.now() + left * 60000)}` : '✅ Today\'s need is done'); }
    if (s0.nbBal) { const bk = effKind(s0.balKind || 'auto'), n0 = new Date(), r = bk === 'today' ? { start: n0, end: n0 } : bk === 'week' ? weekOf(n0) : bk === 'seg' ? segOf(n0) : cycleOf(n0), q = summarize(r.start, r.end), b = q.creditToDate - q.targetToDate; extra.push(`⚖️ ${{ today: 'Today', week: 'Week', seg: segLabel(), month: payLabel() }[bk]}: ${b >= 0 ? '+' : '−'}${hm(Math.abs(b))} ${b >= 0 ? 'ahead' : 'behind'}`); }
    NT.setTimerState({ activeIn: act, needMin: need, doneMin: act ? 0 : Math.round(workedMin(k)), label: lbl, day: k, offDays: offDaysJson(), showNotif: s0.timerNotif !== false, tasks: notifTasks(),
      nbNow: s0.nbNow !== false, nbNext: s0.nbNext !== false, nbAlways: !!s0.nbAlways, nbNeed: s0.nbNeed !== false, extra: extra.join('\n') }).catch(() => { });
  } catch { }
}
// off days (weekend / leave / holiday, no punch needed) for the next 60 days, so the widget is right even if the app is not opened
function offDaysJson() {
  const o = {};
  for (let i = 0; i < 60; i++) {
    const k = dkey(addDays(new Date(), i)), t = dayType(k), r = S.days[k] || {};
    if (t !== 'work' && !r.present && !r.in) o[k] = { t: `${DAY_EMO[t] ? DAY_EMO[t] + ' ' : ''}${TYPE_LABEL[t]}`, r: reasonOf(k) };
  }
  return JSON.stringify(o);
}
// today's and tomorrow's classes / exam duties / reminders for the notification bar ("ends 12:00 PM · Next starts 1:00 PM")
function notifTasks() {
  let l = []; try { l = upcomingItems(1).filter(x => x.sub !== 'All day').slice(0, 30).map(x => ({ s: x.at, e: x.end || 0, t: x.kind === 'rem' ? x.title : '', k: x.kind || '', r: x.room || '' })); } catch { }
  return (syncNative._tj = JSON.stringify(l));
}
// links from widget / shortcuts / notification: facultyday://punch | note | next | open
async function handleDeep(url) {
  const w = String(url || '').replace(/^facultyday:\/\//, '').replace(/\/.*/, '');
  if (!w) return;
  closeModal(); homeView = w === 'next' ? 'next' : 'today';
  if (tab !== 'home') go('home'); else renderHome();
  if (w === 'punch') { await punch(); }
  if (w === 'note') { noteOpen = true; renderHome(); }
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

function holidayOf(key) { return S.holidays.find(h => key >= h.from && key <= (h.to || h.from)); }
function autoType(key) { return holidayOf(key) ? 'holiday' : st().weekend.includes(pkey(key).getDay()) ? 'weekend' : 'work'; }
function dayType(key) {
  const d = S.days[key];
  if (d && d.status && d.status !== 'auto') return d.status;
  return autoType(key);
}
function reasonOf(key) { const r = S.days[key]; if (r && r.reason) return r.reason; const h = dayType(key) === 'holiday' && holidayOf(key); return h ? h.name : ''; }
const TYPE_LABEL = { work: 'Working day', weekend: 'Weekend 😊', cl: 'Casual Leave', ml: 'Medical Leave', ol: 'Other Leave', holiday: 'Holiday' };
// leave year (default 25 Dec → 24 Dec) and leave counts
function leaveYearOf(d) {
  const [mm, dd] = String(st().leaveStart || '12-26').split('-').map(Number);
  let st0 = new Date(d.getFullYear(), (mm || 12) - 1, dd || 26); if (d < st0) st0 = new Date(d.getFullYear() - 1, (mm || 12) - 1, dd || 26);
  const en = new Date(st0.getFullYear() + 1, st0.getMonth(), st0.getDate() - 1); return { start: st0, end: en };
}
function leaveCount(type, start, end) { const a = dkey(start), b = dkey(end); return Object.keys(S.days).filter(k => k >= a && k <= b && S.days[k] && S.days[k].status === type).length; }
function leaveInfo(d = new Date()) {
  const y = leaveYearOf(d), m = cycleOf(d), q = { cl: +st().leaveCL || 0, ml: +st().leaveML || 0 }, o = {};
  ['cl', 'ml', 'ol'].forEach(t => { o[t] = { year: leaveCount(t, y.start, y.end), month: leaveCount(t, m.start, m.end) }; if (q[t] != null) o[t].rem = q[t] - o[t].year; });
  return o;
}
const manFlag = x => st().showManFlag === false ? '' : x && (x.source === 'manual' || x.manual) ? ' <span class="manflag">✏️ Added manually</span>' : x && x.edited ? ' <span class="manflag">✏️ Edited</span>' : '';
const DAY_EMO = { holiday: '🔐', cl: '😄', ml: '🩺', ol: '🌴' };
const TYPE_SHORT = { work: 'Work', weekend: 'Weekend',  cl: 'CL', ml: 'ML', ol: 'OL', holiday: 'Hol' };

function recOf(key) { return S.days[key] || {}; }
function workedMin(key, now = Date.now()) {
  if (S.active && dkey(new Date(S.active.in)) === key) return Math.max(0, now - S.active.in) / 60000; // live (seconds shown on Today)
  const r = recOf(key);
  return r.in && r.out ? Math.floor(Math.max(0, r.out - r.in) / 60000) : 0; // whole minutes per day, like Work Log
}
const ORD = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
function outHistoryHTML(r) {
  const o = r.outs || []; if (o.length < 2) return '';
  return `<details class="muted small" style="margin-top:6px"><summary>Earlier punch outs (${o.length - 1})</summary>${o.slice(0, -1).map((x, i) => `${ORD(i + 1)} punch out: ${ts12(x.at)}${x.type === 'edit' ? ' (edited)' : ''}`).join('<br>')}<br>Last: ${ts12(o[o.length - 1].at)} ✓ counted</details>`;
}
function schedMin(dow) { const sc = st().schedule[dow] || []; const a = t2m(sc[0]), b = t2m(sc[1]); if (a == null || b == null) return null; const d = b > a ? b - a : b + 1440 - a; return d > 0 && d < 1440 ? d : null; }
function weekdayTarget(dow) {
  const h = st().dayTargets[dow]; if (h !== undefined && h !== null && h !== '') return Math.round(h * 60);
  if (st().targetFromSchedule !== false) { const m = schedMin(dow); if (m) return m; }
  return dailyMin();
}
// personal target = your own office time for that weekday (start → end); office balance uses the 6h average (targetMin)
function myWeekdayMin(dow) { return schedMin(dow) || dailyMin(); }
function myTargetMin(key) {
  const t = dayType(key), r = S.days[key];
  if (r && r.target != null && r.target !== '') return t === 'work' || countsAsDay(t) ? Math.round(r.target) : 0;
  if (t !== 'work') return countsAsDay(t) ? dailyMin() : 0;
  return myWeekdayMin(pkey(key).getDay());
}
const myWeekTotal = () => [0, 1, 2, 3, 4, 5, 6].filter(d => !st().weekend.includes(d)).reduce((a, d) => a + myWeekdayMin(d), 0);
// a day you still have to work for (counted weekend/leave/holiday get their hours automatically)
const needsWork = d => d.target - (d.credit - d.worked) > 0;
// how much is needed today so the period balance (office 6h average) is back to zero
function needTodayMin(kind) {
  const now = new Date(), tk = todayKey(); kind = kind === 'auto' ? autoKind() : effKind(kind || st().hintKind || 'seg');
  if (kind === 'today') return { need: targetMin(tk), deficit: 0, kind, left: 1 };
  const r = kind === 'week' ? weekOf(now) : kind === 'seg' ? segOf(now) : cycleOf(now);
  let deficit = 0;
  const y = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), -1);
  if (r.start <= y) { const sm = summarize(r.start, y); deficit = sm.target - sm.credit; }
  // spread what is behind over the working days left in the period (today included)
  const left = Math.max(1, summarize(new Date(now.getFullYear(), now.getMonth(), now.getDate()), r.end).days.filter(d => needsWork(d)).length);
  const extra = deficit / left; // behind -> more today, ahead -> less today
  return { need: Math.max(0, targetMin(tk) + extra), deficit, kind, left };
}
// ONE place for "what is left in a period and how much per day" — used by Today, Balance, Report, Next day, widget
// two boxes under the timer: average needed per working day for the 10-days block (or week) and for the month
function twinBox(kind) {
  const x = `<button class="tw-x" data-act="twinHide" data-v="${kind === 'month' ? 'm' : 'a'}" aria-label="Hide">✕</button>`;
  const r = periodOf(kind), pl = aheadPlan(r), q = pl.q, tk = todayKey();
  const title = kind === 'seg' ? `${segLabel()} block` : kind === 'week' ? 'This week' : (st().payMode === 'days' ? 'Pay period' : 'This month');
  const sur = Math.round(q.creditToDate - q.targetToDate);
  if (pl.need <= 0) return `<div class="tw ok">${x}<div class="tw-h">${title}</div><div class="tw-v">✓ Complete</div><div class="tw-s">${hm(q.credit - q.target)} extra already</div></div>`;
  if (!pl.days) return `<div class="tw bad">${x}<div class="tw-h">${title}</div><div class="tw-v">${hm(pl.need)}</div><div class="tw-s">short · no working day left</div></div>`;
  return `<div class="tw ${pl.avg <= dailyMin() ? 'ok' : 'warn'}">${x}<div class="tw-h">${title}</div><div class="tw-v">${hm(pl.avg)}<small>/day</small></div>
    <div class="tw-s">${pl.days} working day${pl.days === 1 ? '' : 's'} left</div>
    <div class="tw-b ${sur >= 0 ? 'plus' : 'minus'}">${sur >= 0 ? 'Surplus +' : 'Deficit −'}${hm(Math.abs(sur))}</div></div>`;
}
function twinHTML() {
  const a = hasBlocks() ? 'seg' : 'week', h = st().twinHide || {}, show = [!h.a && twinBox(a), !h.m && twinBox('month')].filter(Boolean);
  const hidden = [h.a && (a === 'seg' ? segLabel() + ' block' : 'Week'), h.m && (st().payMode === 'days' ? 'Pay period' : 'Month')].filter(Boolean);
  const back = hidden.length ? `<button class="linkbtn tw-show" data-act="twinShow">Show ${hidden.join(' & ')} average ▾</button>` : '';
  if (!show.length) return `<div class="tw-cap">${back}</div>`;
  return `<div class="tw-cap">Average you need per working day ${ib('twin')}</div><div class="tw-row ${show.length === 1 ? 'one' : ''}">${show.join('')}</div>${back ? `<div class="tw-cap" style="margin-top:4px">${back}</div>` : ''}`;
}
function aheadPlan(r) {
  const tk = todayKey(), q = summarize(r.start, r.end), n0 = q.target - q.credit, need = n0 < 1 ? 0 : n0;
  const fut = q.days.filter(d => d.key > tk && needsWork(d)).length;
  const todayIn = dkey(r.start) <= tk && tk <= dkey(r.end) && targetMin(tk) > 0;
  const outDone = !(S.active && dkey(new Date(S.active.in)) === tk) && !!recOf(tk).out, w = todayIn ? workedMin(tk) : 0;
  const avgInc = (need + w) / (fut + 1);
  const inc = todayIn && !outDone && w < avgInc - 0.5;           // today still open and not yet enough
  const days = fut + (inc ? 1 : 0), avg = inc ? avgInc : fut ? need / fut : 0;
  return { need, fut, inc, days, avg, todayLeft: inc ? avgInc - w : 0, q };
}
const periodOf = (kind, d = new Date()) => kind === 'today' ? { start: new Date(d.getFullYear(), d.getMonth(), d.getDate()), end: new Date(d.getFullYear(), d.getMonth(), d.getDate()) } : kind === 'week' ? weekOf(d) : kind === 'seg' ? segOf(d) : cycleOf(d);
const periodWord = kind => ({ today: 'today', week: 'this week', seg: `this ${segLabel()} block`, month: st().payMode === 'days' ? 'this pay period' : 'this month' })[kind];
// "about X a day for N days" — or a clear note when no working day is left / the amount is impossible
function perDayText(pl, short) {
  if (pl.need <= 0) return '';
  if (!pl.days) return short ? ' · no working day left' : `<div class="small muted" style="padding:2px 0">No working day left in this period — it ends <b>${hm(pl.need)}</b> short.</div>`;
  const big = pl.avg > 14 * 60 ? ' (more than one day can hold)' : '';
  return short ? ` · ${daysWord(pl)} left · about <b>${hm(pl.avg)}</b>/day${big}` : `<div class="small muted" style="padding:2px 0">That is about <b>${hm(pl.avg)}</b> a day for ${daysWord(pl)}${big}.</div>`;
}
const daysWord = pl => `<b>${pl.days}</b> working day${pl.days === 1 ? '' : 's'}${pl.inc ? (pl.fut ? ` (today + ${pl.fut} more)` : ' (today)') : ''}`;
// expected need on a coming day (Next day view, 9 PM summary): the same per-day average
function needAhead(key) {
  const t = targetMin(key), kind = effKind(st().hintKind || 'seg');
  if (!t || kind === 'today') return t;
  const r = periodOf(kind); if (key > dkey(r.end)) return t;
  const pl = aheadPlan(r); return pl.days ? Math.round(pl.avg) : 0;
}
const weekTotalMin = () => [0, 1, 2, 3, 4, 5, 6].filter(d => !st().weekend.includes(d)).reduce((a, d) => a + weekdayTarget(d), 0);
// which off-days are counted as a full day (all off by default = only working days count)
function countsAsDay(t) { const s0 = st(); return t === 'weekend' ? !!s0.countWeekend : (t === 'cl' || t === 'ml' || t === 'ol') ? !!s0.countLeave : t === 'holiday' ? !!s0.countHoliday : false; }
const anyCounted = () => !!(st().countWeekend || st().countLeave || st().countHoliday);
function targetMin(key) {
  if (S.meta.since && key < S.meta.since) return 0;
  const t = dayType(key), r = S.days[key];
  if (r && r.target != null && r.target !== '') return t === 'work' || countsAsDay(t) ? Math.round(r.target) : 0;
  if (t === 'work') return weekdayTarget(pkey(key).getDay());
  return countsAsDay(t) ? dailyMin() : 0;
}
function creditMin(key, now) {
  const w = workedMin(key, now);
  const t = dayType(key);
  if (t !== 'work' && countsAsDay(t) && !(S.meta.since && key < S.meta.since)) return w + dailyMin();
  return w;
}
function summarize(start, end, now = Date.now()) {
  const res = { worked: 0, credit: 0, target: 0, targetToDate: 0, creditToDate: 0, days: [], counts: { work: 0, weekend: 0, cl: 0, ml: 0, ol: 0, holiday: 0 } };
  const tk = todayKey();
  for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
    const k = dkey(d), type = dayType(k), w = workedMin(k, now), c = creditMin(k, now), t = targetMin(k);
    res.worked += w; res.credit += c; res.target += t; res.counts[type]++;
    // today still open (not punched out): count only what is done so far, so you are not "behind" before the day ends
    if (k < tk) { res.targetToDate += t; res.creditToDate += c; }
    else if (k === tk) { const open = t > 0 && (!recOf(k).out || (S.active && dkey(new Date(S.active.in)) === k)); res.todayOpen = open; res.targetToDate += open ? Math.min(t, c) : t; res.creditToDate += c; }
    res.days.push({ key: k, date: new Date(d), type, worked: w, credit: c, target: t, rec: S.days[k] });
  }
  return res;
}

// periods
function cycleOf(date) {
  if (st().payMode === 'days') {
    const N = Math.max(1, +st().payDays || 15), A = st().payAnchor ? pkey(st().payAnchor) : new Date(2026, 0, 1);
    const d0 = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const n = Math.floor(Math.round((d0 - A) / 86400000) / N), start = addDays(A, n * N);
    return { start, end: addDays(start, N - 1) };
  }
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
  let start = addDays(new Date(date.getFullYear(), date.getMonth(), date.getDate()), -diff), end = addDays(start, 6);
  if (st().weekInMonth !== false) { // weeks never cross the month cycle (26 → 25)
    const c = cycleOf(date);
    if (start < c.start) start = c.start;
    if (end > c.end) end = c.end;
  }
  return { start, end };
}
function segsOf(c) { // blocks inside one pay period
  const S0 = st(), mode = S0.segMode || 'default';
  const nextWithDay = (from, day) => { let d = addDays(from, 1); for (let i = 0; i < 40 && d <= c.end; i++, d = addDays(d, 1)) if (d.getDate() === day) return d; return null; };
  let starts = [c.start];
  if (mode === 'none') starts = [c.start];
  else if (S0.payMode === 'days' && mode !== 'every') starts = [c.start];
  else if (mode === 'every') { const N = Math.max(1, +S0.segEvery || 10); for (let d = addDays(c.start, N); d <= c.end; d = addDays(d, N)) starts.push(d); }
  else if (mode === 'custom' && (S0.segBlocks || []).length) {
    const out = [];
    S0.segBlocks.forEach(b => { const sd = +b.s, ed = +b.e; if (!(sd >= 1 && sd <= 31)) return;
      let st1 = null; for (let d = new Date(c.start); d <= c.end; d = addDays(d, 1)) if (d.getDate() === sd) { st1 = new Date(d); break; }
      if (!st1) return; let en = null; if (ed >= 1 && ed <= 31) for (let d = new Date(st1); d <= c.end; d = addDays(d, 1)) if (d.getDate() === ed) { en = new Date(d); break; }
      out.push({ start: st1, end: en || c.end }); });
    out.sort((a, b) => a.start - b.start);
    if (out.length) return out;
  }
  else if (mode === 'days' && (S0.segStarts || []).length) { let prev = c.start; const days = [...new Set(S0.segStarts.map(Number).filter(x => x >= 1 && x <= 31 && x !== c.start.getDate()))];
    const found = days.map(dd => nextWithDay(c.start, dd)).filter(Boolean).sort((a, b) => a - b); starts = [c.start, ...found]; }
  else { // default: 3 blocks of 10 days by calendar date (26–05, 06–15, 16–25)
    const s0 = S0.cycleStart, b1 = nextWithDay(c.start, ((s0 - 1 + 10) % 30) + 1), b2 = b1 && nextWithDay(b1, ((s0 - 1 + 20) % 30) + 1);
    starts = [c.start, b1, b2].filter(Boolean); }
  return starts.map((st0, i) => ({ start: st0, end: i < starts.length - 1 ? addDays(starts[i + 1], -1) : c.end }));
}
function segOf(date, idx) {
  const segs = segsOf(cycleOf(date));
  if (idx != null) { const i = Math.min(idx, segs.length - 1); return { ...segs[i], idx: i }; }
  const k = dkey(date);
  const i = segs.findIndex(s => k >= dkey(s.start) && k <= dkey(s.end));
  return { ...segs[Math.max(0, i)], idx: Math.max(0, i) };
}
function daysInfo(r) { let n = 0, wk = 0; for (let d = new Date(r.start); d <= r.end; d = addDays(d, 1)) { n++; if (dayType(dkey(d)) === 'work') wk++; } return { n, wk }; }
const daysTxt = r => { const x = daysInfo(r); return `${x.n} day${x.n === 1 ? '' : 's'} · ${x.wk} working`; };
const hasBlocks = () => segsOf(cycleOf(new Date())).length > 1;
// 'auto' = whichever needs more per day right now: the 10-days block (or week) or the month — changes by itself
let _autoK = { t: 0, k: 'month', d: '' };
function autoKind() {
  const now = Date.now(), tk = todayKey();
  if (now - _autoK.t < 20000 && _autoK.d === tk + (S.active ? 'a' : '') + (recOf(tk).out || '')) return _autoK.k;
  const a = hasBlocks() ? 'seg' : 'week', na = needTodayMin(a).need, nm = needTodayMin('month').need;
  _autoK = { t: now, k: na > nm + 0.5 ? a : 'month', d: tk + (S.active ? 'a' : '') + (recOf(tk).out || '') };
  return _autoK.k;
}
const effKind = k => k === 'auto' ? autoKind() : (k === 'seg' && !hasBlocks()) ? 'month' : k;   // no blocks inside the pay period → use the whole period
const kindChips = () => [['today', 'Today'], ['week', 'Week'], ...(hasBlocks() ? [['seg', segLabel()]] : []), ['month', payLabel()]];
function segLabel() { const c = cycleOf(new Date()), g = segsOf(c); if (g.length <= 1) return payLabel(); const n = Math.round((Math.round((c.end - c.start) / 86400000) + 1) / g.length); return n === 7 ? 'Week block' : `${n} days`; }
function payLabel() { if (st().payMode !== 'days') return 'Month'; const N = +st().payDays || 15; return N === 1 ? 'Day' : N === 7 ? 'Pay week' : `${N}-day pay`; }
const rangeLabel = r => `${fmtD(r.start)} – ${fmtD(r.end)}`;

// ---------------- UI helpers ----------------
function toast(msg, ms = 2400) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
let modalOnClose = null;
function openModal(html, onClose) {
  exitFull(); $('#sheet').innerHTML = html; $('#modal').classList.remove('hidden'); modalOnClose = onClose || null;
}
function closeModal() {
  exitFull();
  if (st().animations !== false && !$('#modal').classList.contains('hidden') && $('#sheet').innerHTML) { // slide the closing sheet down (a copy, so the app is free at once)
    const g = document.createElement('div'); g.className = 'ghost-modal'; const sh = $('#sheet').cloneNode(true); sh.removeAttribute('id'); sh.style.overflow = 'hidden'; sh.scrollTop = $('#sheet').scrollTop;
    g.appendChild(sh); document.body.appendChild(g); setTimeout(() => g.remove(), 260);
  }
  $('#modal').classList.add('hidden'); $('#sheet').innerHTML = ''; const f = modalOnClose; modalOnClose = null; if (f) f(); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
// ---- zoom with the fingers and full screen, for every document, PDF and picture ----
// box: the element (class "zoom fsbox") that holds the pages (.dvfile or .pvpage). Two fingers zoom it in place, a tap opens it in full screen,
// Back leaves full screen at the normal size. onEnd(1 / -1): a drag past the end / the start, or a swipe to the side (next / previous document)
const ZHINT = 'Pinch to zoom · tap for full screen', ZMAX = 5;
let fullZm = null;
function exitFull() { if (!fullZm) return false; fullZm.full(false); return true; }
function zoomer(box, onEnd) {
  const zm = { z: 1, box, subs: [] }, sheet = $('#sheet'), redraw = () => zm.subs.forEach(f => f());
  // the page under a point of the screen, and where on that page the point is
  const grab = (x, y) => {
    let best = null, far = Infinity;
    for (const el of $$('.dvfile,.pvpage', box)) {
      if (el.querySelector('.pvpage')) continue;
      const q = el.getBoundingClientRect(), d = Math.max(q.top - y, y - q.bottom, 0); if (d < far) { far = d; best = { el, fx: (x - q.left) / (q.width || 1), fy: (y - q.top) / (q.height || 1) }; }
      if (!d) break;
    }
    return best;
  };
  const put = (a, x, y) => { // scroll so that the grabbed point is at x, y again
    if (!a || !a.el.isConnected) return;
    for (const s of fullZm === zm ? [box] : [box, sheet]) { const q = a.el.getBoundingClientRect(); s.scrollLeft += q.left + a.fx * q.width - x; s.scrollTop += q.top + a.fy * q.height - y; }
  };
  const size = z => { zm.z = Math.min(ZMAX, Math.max(1, z)); box.style.setProperty('--z', zm.z); };
  const mid = () => { const q = box.getBoundingClientRect(); return [q.left + q.width / 2, q.top + Math.min(q.height, innerHeight - q.top) / 2]; };
  zm.set = (z, x, y) => { if (x === undefined) [x, y] = mid(); const a = grab(x, y); size(z); put(a, x, y); redraw(); };
  zm.full = (on, x, y) => {
    if (on === (fullZm === zm)) return;
    const a = box.isConnected ? grab(...(on && x !== undefined ? [x, y] : mid())) : null;
    fullZm = on ? zm : null; if (!on) size(1); $('#modal').classList.toggle('full', on);
    if (on) zm.top = sheet.scrollTop; else sheet.scrollTop = zm.top || 0;
    if (!a) return;
    const t = mid(); if (!on) { a.fx = 0.5; } put(a, on && x !== undefined ? x : t[0], on && y !== undefined ? y : t[1]); if (!on) { sheet.scrollTop = zm.top || 0; box.scrollLeft = 0; } redraw();
  };
  let pin = null, one = null, moved = 0, last = null, raf = 0;
  const two = e => { const [a, b] = e.touches; return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; };
  const atEnd = k => (fullZm === zm ? [box] : [box, sheet]).every(s => k > 0 ? s.scrollTop + s.clientHeight >= s.scrollHeight - 2 : s.scrollTop <= 2);
  box.addEventListener('touchstart', e => {
    if (e.touches.length === 2) { if (e.cancelable) e.preventDefault(); const t = two(e); pin = { d: t.d, z: zm.z, a: grab(t.x, t.y) }; one = null; }
    else if (e.touches.length === 1) { const t = e.touches[0]; one = { x: t.clientX, y: t.clientY, end: atEnd(1), start: atEnd(-1) }; }
  }, { passive: false });
  box.addEventListener('touchmove', e => {
    if (!pin || e.touches.length < 2) return;
    if (e.cancelable) e.preventDefault();
    const t = two(e); cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (pin) { size(pin.z * t.d / pin.d); put(pin.a, t.x, t.y); } });
  }, { passive: false });
  const done = e => {
    if (pin) { if (e.touches.length < 2) { pin = null; moved = Date.now(); if (zm.z < 1.05) size(1); redraw(); } return; }
    const o = one; one = null; if (!o || !onEnd || e.type !== 'touchend' || zm.z > 1) return;
    const t = e.changedTouches[0], dx = t.clientX - o.x, dy = t.clientY - o.y, ax = Math.abs(dx), ay = Math.abs(dy);
    const k = ax > 70 && ax > ay * 2 ? (dx < 0 ? 1 : -1) : ay > 90 && ay > ax * 2 && (dy < 0 ? o.end : o.start) ? (dy < 0 ? 1 : -1) : 0;
    if (k) { moved = Date.now(); onEnd(k); }
  };
  box.addEventListener('touchend', done); box.addEventListener('touchcancel', done);
  box.addEventListener('click', e => {
    if (e.target.closest('a') || Date.now() - moved < 400) return;
    if (fullZm !== zm) { last = null; return zm.full(true, e.clientX, e.clientY); }
    if (last && e.timeStamp - last.t < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) { last = null; return zm.set(zm.z > 1 ? 1 : 2.5, e.clientX, e.clientY); } // double tap
    last = { t: e.timeStamp, x: e.clientX, y: e.clientY };
  });
  let w0 = box.clientWidth; new ResizeObserver(() => { if (box.clientWidth !== w0) { w0 = box.clientWidth; redraw(); } }).observe(box);
  return zm;
}
const zoomPic = src => `<div class="dvfile"><img src="${src}" alt=""></div>`;
$('#fsx').onclick = exitFull;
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
  document.documentElement.classList.toggle('noanim', st().animations === false);
  document.documentElement.dataset.anim = st().animStyle || 'tab';
  document.documentElement.dataset.fs = st().fontSize || 'n';
  document.documentElement.style.setProperty('--spd', { fast: .65, normal: 1, slow: 1.6 }[st().animSpeed] || 1);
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
  // instead of repeating "done", show where you should be by today and what the average needs from now
  let info = st().showPct ? pct.toFixed(0) + '% done' : '';
  if (opts.toDate != null && opts.toDate > 0 && opts.toDate < need) { const d = done - opts.toDate; info = `By today ${hm(opts.toDate)} · <span class="${d >= 0 ? 'plus' : 'minus'}">${d >= 0 ? '+' : '−'}${hm(Math.abs(d))} ${d >= 0 ? 'ahead' : 'behind'}</span>`; }
  if (opts.extra) info += (info ? ' · ' : '') + opts.extra;
  const pl = opts.plan, perDay = pl && pl.need > 0 ? (pl.days ? `Average needed: <b>${hm(pl.avg)}</b>/day for ${pl.days} working day${pl.days === 1 ? '' : 's'}${pl.inc ? (pl.fut ? ' (today + ' + pl.fut + ')' : ' (today)') : ''}` : 'No working day left') : '';
  return `<div class="prog"><div class="prog-top"><span><b>${esc(label)}</b> <span class="muted small">${esc(sub || '')}</span></span><span><b>${hm(done)}</b> <span class="muted">/ ${hm(need)}</span></span></div>
    <div class="bar"><i class="${left <= 0 && need > 0 ? 'over' : ''}" style="width:${pct.toFixed(1)}%"></i></div>
    <div class="prog-bot"><span>${info}</span>${left > 0 ? `<span class="minus">${hm(left)} left</span>` : `<span class="plus">+${hm(-left)} extra</span>`}</div>${perDay ? `<div class="prog-bot" style="margin-top:2px"><span class="muted">${perDay}</span></div>` : ''}</div>`;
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
  const isToday = opts.today || (opts.dow != null && opts.dow === now.getDay() && dayType(todayKey()) === 'work');
  if (isToday) {
    if (nm >= c.end) { cls = 'done'; extra = '<span class="countdown donetag">✅ Completed</span>'; }
    else if (nm >= c.start) { cls = 'now'; extra = `<span class="countdown">● Running · ends in ${c.end - nm} min</span>`; }
    else if (opts.next) extra = `<span class="countdown">Starts in ${hm(c.start - nm)}</span>`;
  }
  return `<div class="cls ${cls}">
    <div class="room"><b>${esc(c.room || '—')}</b><span>Room</span></div>
    <div class="info"><div class="l1">Sec ${esc(c.section)} · ${m12(c.start)}</div>
      <div class="l2">${esc(c.course)} · ${m12(c.start)}–${m12(c.end)}${c.program === 'ECSE' ? ' · ECSE' : ''}${manFlag(c)}</div>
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
  const dir = TAB_ORDER.indexOf(t) >= TAB_ORDER.indexOf(tab) ? 'r' : 'l'; const same = t === tab;

  tab = t; $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  render(); window.scrollTo(0, 0);
  { const b = $(`#tabs [data-tab=${t}]`), v = $('#view'); if (b && v) { const r = b.getBoundingClientRect(), vr = v.getBoundingClientRect(); v.style.setProperty('--ox', (r.left + r.width / 2 - vr.left) + 'px'); v.style.setProperty('--oy', (r.top + r.height / 2 - vr.top) + 'px'); } }
  if (!same) animEnter(dir);
}
// page-enter animation (cards slide in one after another); off when Settings → Animations is off
const TAB_ORDER = ['home', 'history', 'classes', 'duty', 'reminders', 'settings'];
function animEnter(dir = 'u') { if (st().animations === false) return; const v = $('#view'); if (!v) return; v.classList.remove('enter'); v.dataset.dir = dir; void v.offsetWidth; v.classList.add('enter'); clearTimeout(animEnter._t); animEnter._t = setTimeout(() => v.classList.remove('enter'), 1100); }
// cards below the screen fade up when you scroll to them
let revealObs = null;
function setupReveal() {
  if (revealObs) revealObs.disconnect();
  if (st().animations === false || st().scrollReveal === false || !('IntersectionObserver' in window)) return;
  revealObs = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('rv-in'); revealObs.unobserve(e.target); } }), { rootMargin: '0px 0px -30px 0px' });
  $$('#view > .card, #view > div > .card').forEach(c => { if (c.getBoundingClientRect().top > innerHeight - 20) { c.classList.add('rv'); revealObs.observe(c); } });
}
// swipe left / right on the page to change tab
(() => { let x0 = null, y0 = 0, t0 = 0;
  document.addEventListener('touchstart', e => { const t = e.target; if (st().swipeTabs === false || !$('#modal').classList.contains('hidden') || $('#tourOv') || (t.closest && t.closest('input, textarea, select, .chips, .seg, .cal, [data-noswipe]'))) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); }, { passive: true });
  document.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - t0 > 700) return;
    const tabs = TAB_ORDER.filter(t => { const b = $(`#tabs [data-tab=${t}]`); return b && !b.classList.contains('hidden'); }), i = tabs.indexOf(tab);
    const n = tabs[i + (dx < 0 ? 1 : -1)]; if (n) go(n); }, { passive: true });
})();
// opening animation
function splash() {
  if (st().animations === false || st().splash === false) return;
  const d = document.createElement('div'); d.id = 'splash';
  d.innerHTML = `<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="48" stroke="var(--line)" stroke-width="7" fill="none" opacity=".5"/><circle class="sp-ring" cx="60" cy="60" r="48"/><line class="sp-hand" x1="60" y1="60" x2="60" y2="30"/><line class="sp-hand" x1="60" y1="60" x2="80" y2="70"/><circle class="sp-dot" cx="60" cy="60" r="6"/></svg><div class="sp-name">FacultyDay</div><div class="sp-sub">Your office day, made easy</div>`;
  document.body.appendChild(d); const end = () => { d.classList.add('out'); setTimeout(() => d.remove(), 500); };
  d.onclick = end; setTimeout(end, 1500);
}
// Android-style touch ripple
document.addEventListener('pointerdown', e => {
  if (st().animations === false) return;
  const el = e.target.closest && e.target.closest('.btn, .chip, .call, .li, .cal .d, #tabs button, .icon-btn');
  if (!el || el.disabled) return;
  const r = el.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2, sp = document.createElement('span');
  el.classList.add('rpl'); sp.className = 'ripple'; Object.assign(sp.style, { width: d + 'px', height: d + 'px', left: (e.clientX - r.left - d / 2) + 'px', top: (e.clientY - r.top - d / 2) + 'px' });
  el.appendChild(sp); setTimeout(() => sp.remove(), 600);
}, { passive: true });
function render() {
  applyTheme(); showUpdateBar(); updHelpBtn(); setTimeout(setupReveal, 30);
  $('#tabDuty').classList.toggle('hidden', !st().invigOn);
  $('#tabs [data-tab=classes]').classList.toggle('hidden', st().classesOn === false);
  if ((tab === 'duty' && !st().invigOn) || (tab === 'classes' && st().classesOn === false)) tab = 'home';
  if (tab === 'report') tab = 'history';
  if (tab !== 'settings') { setQ = ''; view.classList.remove('searching'); }
  ({ home: renderHome, history: renderHistory, report: renderHistory, classes: renderClasses, reminders: renderReminders, settings: renderSettings, duty: renderDuty })[tab]();
}
// ---- collapsible cards: tap a card's title to fold it; the choice is remembered. Settings start folded.
const czSlug = t => String(t || '').replace(/[^a-zA-Z ]/g, '').trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40);
function applyCollapse() {
  const cz = st().cz || (st().cz = {}), base = tab === 'report' ? 'history' : tab;
  $$('#view > .card').forEach(c => {
    const h = c.querySelector(':scope > h3'); if (!h || c.dataset.nocz) return;
    const sp = h.querySelector('span'), id = c.dataset.cz || (base + ':' + czSlug(sp ? sp.textContent : h.textContent)); c.dataset.cz = id;
    c.classList.add('cz'); const def = base === 'settings' ? false : true;
    c.classList.toggle('closed', !(id in cz ? cz[id] : def));
    if (!c.querySelector(':scope > .cz-peek')) { let t = ''; try { t = czPeek(id, c); } catch { } const sb = h.querySelector('.sub'); if (t && sb && sb.textContent.trim() === String(t).replace(/<[^>]*>/g, '').trim()) t = ''; if (t) { const pk = document.createElement('div'); pk.className = 'cz-peek'; pk.innerHTML = t; const nx = h.nextElementSibling; (nx && nx.classList.contains('setdesc') ? nx : h).after(pk); } }
  });
}
// one important line shown when a card is folded
function czPeek(id, c) {
  const s = st(), key = id.replace(/-i$/, ''), txt = el => el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  const FS = { xs: 'Extra small', s: 'Small', n: 'Normal', l: 'Large' };
  const leaveY = (() => { const [m, d] = (s.leaveStart || '12-26').split('-').map(Number); return `${d} ${MON[m - 1]}`; })();
  const fixed = {
    'settings:profile': `${esc(s.name || '—')} · ${esc(s.initial || '—')}${s.designation ? ' · ' + esc(s.designation) : ''}${s.dept ? ', ' + esc(s.dept) : ''}${s.empId ? ' · ID ' + esc(s.empId) : ''}`,
    'settings:documents': S.docs.items.length ? `${S.docs.items.length} saved` : 'Nothing saved yet',
    'settings:job-settings': `${hm(dailyMin())}/day · ${s.weeklyHours || 36}h/week · weekend ${(s.weekend || []).map(d => DOW[d]).join(', ') || '—'}`,
    'settings:text-size': FS[s.fontSize || 'n'],
    'settings:animations': s.animations === false ? 'Off' : `On · ${s.animStyle || 'tab'}`,
    'settings:tutorial': s.showHelp !== false ? '? Help button on' : '? Help button off',
    'settings:leave-per-year': `CL ${s.leaveCL} · ML ${s.leaveML} · year starts ${leaveY}`,
    'settings:holiday-list': `${S.holidays.length} saved`,
    'settings:features': `Classes ${s.classesOn === false ? 'off' : 'on'} · Exam duty ${s.invigOn ? 'on' : 'off'}`,
    'settings:notifications': `Class ${s.notifyClass ? (s.notifyMins || []).join(' & ') + ' min before' : 'off'} · Ends: exam ${s.dutyEndOn !== false ? (s.dutyEndMins || [10, 5, 1]).join('/') + ' min' : 'off'}, class ${s.classEndOn !== false ? (s.classEndMins || [3]).join('/') + ' min' : 'off'}`,
    'settings:backup-restore': s.autoBackup ? `Auto backup ${s.backupTime || '23:00'}` : 'Auto backup off',
    'history:holiday-list': `${S.holidays.length} saved`,
  }[key];
  if (fixed != null) return fixed;
  const cut = t => t ? esc(t.length > 80 ? t.slice(0, 78) + '…' : t) : '';
  const progLine = () => { const ps = c.querySelectorAll('.prog'), pr = ps[ps.length - 1]; if (!pr) return ''; const tp = pr.querySelectorAll('.prog-top > span'), bt = pr.querySelectorAll('.prog-bot')[0]; return `${txt(tp[0] && tp[0].querySelector('b'))}: ${txt(tp[1])} · ${txt(bt && bt.lastElementChild)}`; };
  const statLine = el => el ? `${txt(el.querySelector('.k'))}: ${txt(el.querySelector('.v'))}` : '';
  const sch = s.schedule[new Date().getDay()] || [];
  switch (key) {
    case 'home:next-up': { const nb = c.querySelector('.nextbig'); return nb ? cut(`${txt(nb.querySelector('.grow b'))} · ${txt(nb.querySelector('.pill'))}`) : ''; }
    case 'home:todays-tasks': { const all = c.querySelectorAll('.cls'); if (!all.length) return ''; const nx = c.querySelector('.cls:not(.done)'); return nx ? cut('Next: ' + txt(nx.querySelector('.l1')) + ' · Room ' + txt(nx.querySelector('.room b'))) : '✅ All done for today'; }
    case 'home:upcoming': { const f = c.querySelector('.li'); return f ? cut(`${txt(f.querySelector('.grow b'))} · ${txt(f.querySelector('.grow span'))} · ${txt(f.querySelector('.pill'))}`) : cut(txt(c.querySelector('.empty'))); }
    case 'home:hours': { const st3 = c.querySelectorAll('.stats .stat'); return cut(statLine(st3[2])); }
    case 'home:balance-till-today': case 'home:progress': case 'history:this-month': return cut(progLine());
    case 'history:report': return 'Choose week / month / manual range — totals are below';
    case 'history:calendar': return 'Tap a day to edit its time or leave';
    case 'history:day-by-day': { const n = c.querySelectorAll('tr[data-act=editDay]').length; return n ? `${n} day${n === 1 ? '' : 's'} in this list` : ''; }
    case 'history:by-your-office-hours': return cut(txt(c.querySelector('div[style*="font-size:15px"]')));
    case 'classes:my-weekly-routine': { const nx = nextClass(); return nx ? cut(`${S.classes.length} classes/week · Next: ${DOWL[nx.date.getDay()]} ${m12(nx.c.start)} · ${nx.c.course} · Room ${nx.c.room || '—'}`) : `${S.classes.length} classes/week`; }
    case 'classes:cr-acr': case 'classes:teachers': { const n = c.querySelectorAll('[data-act=dial]').length; return n ? `${n} contact${n === 1 ? '' : 's'} — tap to see and call` : ''; }
    case 'reminders:upcoming': { const r = c.querySelector('.li b, b'); return cut(txt(r)); }
    case 'settings:schedule-target': return sch[0] ? `Today ${m12(t2m(sch[0]))} – ${m12(t2m(sch[1]))}` : '';
  }
  return '';
}
document.addEventListener('click', e => {
  const h = e.target.closest && e.target.closest('#view > .card.cz > h3'); if (!h) return;
  if (e.target.closest('button, a, input, select, textarea, label, .info-i, [data-act]')) return;
  const c = h.parentElement, open = c.classList.contains('closed'); c.classList.toggle('closed', !open);
  (st().cz || (st().cz = {}))[c.dataset.cz] = open; save();
});
new MutationObserver(() => applyCollapse()).observe(document.getElementById('view'), { childList: true });
// every date box shows day / month / year (e.g. 19/12/2026), whatever the phone's language is
const dmy = v => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
function dmyInputs(root = document) {
  // date boxes show dd/mm/yyyy, time boxes always show AM / PM (whatever the phone's 12/24-hour setting is)
  root.querySelectorAll('input[type=date]:not([data-dmy]), input[type=time]:not([data-dmy])').forEach(inp => {
    inp.dataset.dmy = '1'; const isT = inp.type === 'time';
    const w = document.createElement('span'); w.className = 'dmywrap'; inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    if (inp.style.width) { w.style.width = inp.style.width; w.style.flex = 'none'; inp.style.width = '100%'; }
    const t = document.createElement('span'); t.className = 'dmytxt'; w.appendChild(t);
    const upd = () => { t.textContent = isT ? (/^\d{1,2}:\d{2}/.test(inp.value) ? m12(t2m(inp.value)) : '--:-- AM') : (dmy(inp.value) || 'dd/mm/yyyy'); t.classList.toggle('empty', !inp.value); };
    inp.addEventListener('input', upd); inp.addEventListener('change', upd); inp.addEventListener('blur', upd); upd();
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    Object.defineProperty(inp, 'value', { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); upd(); } });
  });
}
new MutationObserver(ms => { if (ms.some(m => m.addedNodes.length)) dmyInputs(); }).observe(document.body, { childList: true, subtree: true });
dmyInputs();
function header(title, sub, extra) {
  $('#hdrTitle').textContent = title; $('#hdrSub').textContent = sub || '';
  let x = $('#tbExtra'); if (!x) { x = document.createElement('span'); x.id = 'tbExtra'; const hb = $('#helpBtn'); hb.parentNode.insertBefore(x, hb); }
  x.innerHTML = extra || '';
}

// ---- HOME ----
let homeView = 'today';
const daySwitch = () => `<div class="seg" style="margin-bottom:10px"><button class="chip ${homeView === 'today' ? 'on' : ''}" data-act="homeView" data-v="today">Today</button><button class="chip ${homeView === 'next' ? 'on' : ''}" data-act="homeView" data-v="next">Next day →</button></div>`;
function renderHome() {
  if (homeView === 'next') return renderNextDay();
  const now = new Date(), k = dkey(now), type = dayType(k), rec = S.days[k] || {};
  header('Today', fmtDL(now), '<button class="tbnav" data-act="homeView" data-v="next">Next day →</button>');
  const sch = st().schedule[now.getDay()] || [];
  const tgt = targetMin(k) || dailyMin();
  const status = rec.status && rec.status !== 'auto' ? rec.status : type;
  const todays = st().classesOn !== false && (type === 'work' || rec.status === 'work') ? classesOn(now) : [];
  const nm = now.getHours() * 60 + now.getMinutes();
  const nextIdx = todays.findIndex(c => c.start > nm);
  const nx = nextClass(now);
  const banner = !st().name ? `<div class="banner">👋 Set your name / initial in Settings — your classes will load from the routine automatically.</div>` : '';
  const upd = S.meta.update;
  const updBanner = '' && upd ? `<div class="banner" style="background:var(--primary-soft);color:var(--primary);display:flex;align-items:center;gap:8px"><span class="grow">🆕 New version <b>${esc(upd.tag)}</b> available</span><button class="btn sm primary" data-act="doUpdate">Update</button></div>` : '';
  const isLeave = ['cl', 'ml', 'ol'].includes(status), showPhoto = isLeave || (status !== 'work' && (rec.present || rec.in || S.active));
  const punchedOut = rec.out && !S.active;
   const idStrip = st().name || st().empId ? `<div class="idstrip"><div class="idav">${esc(((st().name || st().initial || '?').match(/\b\w/g) || ['?']).slice(0, 2).join('').toUpperCase())}</div><div class="grow"><div class="idname">${esc(st().name || '')}${st().initial ? ` <span class="muted">(${esc(st().initial)})</span>` : ''}</div>${st().designation || st().dept ? `<div class="idsub">${esc([st().designation, st().dept].filter(Boolean).join(' · '))}</div>` : ''}<div class="idsub">${st().empId ? `🪪 Employee ID: <b>${esc(st().empId)}</b>` : `<a data-act="goSettings" class="linkbtn">＋ Add your employee ID</a>`}</div></div><div class="idbtns"><button class="btn sm" data-act="idCard">🪪 ID card${idPages().length ? '' : ' ＋'}</button><button class="btn sm" data-act="docs">📁 Documents</button></div></div>` : '';
  view.innerHTML = `${updBanner}${banner}${idStrip}
  <div class="card punch" style="position:relative">
    <div class="topline"><span class="tl-st ${status}">${{ work: '🏢', cl: '😄', ml: '🩺', ol: '🌴', holiday: '🔐', weekend: '😊' }[status] || ''} <b>${TYPE_LABEL[status]}${reasonOf(k) ? ' · ' + esc(reasonOf(k)) : ''}${rec.present && status !== 'work' ? ' · Present' : ''}</b></span>${sch[0] && status === 'work' ? `<span class="tl-dot">·</span><span>Your target ${m12(t2m(sch[0]))} – ${m12(t2m(sch[1]))} ${ib('myTarget')}</span>` : ''}<span class="tl-i">${ib('punch')}</span></div>
    <div class="ring-wrap">
      <svg viewBox="0 0 120 120"><defs><linearGradient id="rgGo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset="1" stop-color="#a78bfa"/></linearGradient><linearGradient id="rgOk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#22c55e"/></linearGradient></defs>
      <circle class="ring-disc" cx="60" cy="60" r="46"/><circle class="ring-bg" cx="60" cy="60" r="52" fill="none" stroke-width="7"/>
      <circle id="ring" class="ring-fg" cx="60" cy="60" r="52" fill="none" stroke-width="7" stroke-dasharray="326.7" stroke-dashoffset="326.7"/></svg>
      <div class="ring-center"><div class="ring-pct" id="ringPct"></div><div class="clock" id="clk">00:00:00</div><div class="clock-sub" id="clkSub">today</div><div class="delta" id="dlt"></div>
        <div class="ringleft" id="dlLeftBox"><span id="dlLeftLbl"></span> <b id="dlLeft"></b></div><div class="ringnext" id="ringNext"></div></div>
    </div>
    <div class="muted small" id="finishAt" style="margin:-4px 0 10px"></div><div class="small" id="myTime"></div>
    <div class="twin" id="twin"></div>

    ${status !== 'work' && !rec.present && !S.active && !rec.in ? `<div class="banner" style="text-align:center;margin:0">${{ holiday: '🔐', cl: '😄', ml: '🩺', ol: '🌴', weekend: '😊' }[status] || ''} <b>${TYPE_LABEL[status]}${reasonOf(k) ? ' — ' + esc(reasonOf(k)) : ''}</b><br><span class="small">No punch needed today.</span></div>
      <button class="btn block" style="margin-top:8px" data-act="present">🏢 Present / office today anyway</button>` : `
    ${S.active && dkey(new Date(S.active.in)) !== k ? `<div class="banner" style="margin:0 0 8px">⚠️ You did not punch out on <b>${fmtD(new Date(S.active.in))}</b>. Tap the button to set that day's punch-out time.</div>` : ''}
    ${punchedOut ? '' : `<button class="btn punch-btn ${S.active ? 'bad' : 'ok'}" data-act="punch" id="punchBtn">${S.active && dkey(new Date(S.active.in)) !== k ? '✎  Fix missed punch out' : S.active ? '■  Punch Out' : '▶  Punch In'}</button>`}
    ${status !== 'work' && rec.present && !rec.in && !S.active ? '<button class="btn sm ghost" data-act="notPresent" style="margin-top:6px">Undo — not working today</button>' : ''}`}
    ${punchedOut ? `<div class="row between doneRow"><span class="ok-t">✅ Punched out</span><button class="btn sm punch-mini" data-act="punch" id="punchBtn">↻ Punch Out</button></div>` : ''}
    <div class="tasknow" id="taskNow"></div>
    <div class="actrow">
      ${dayStatusPicker(k, status, rec, 'sel')}
      <button class="pillbtn ${rec.note ? 'on' : ''}" data-act="noteEdit">📝 Note${rec.note ? ' ✓' : ''}</button>
      ${rec.in || S.active ? `<button class="pillbtn" data-act="editDay" data-k="${k}">✎ In ${ts12(S.active ? S.active.in : rec.in)}${punchedOut ? ' · Out ' + ts12(rec.out) : ''}</button>` : ''}
      ${showPhoto ? `<button class="pillbtn" data-act="photos" data-k="${k}">📎${photosOf(k).length ? ' ' + photosOf(k).length : ''} ${isLeave ? 'Leave form' : 'Notice'}</button>` : ''}
    </div>
    ${dayStatusPicker(k, status, rec, 'rest')}
    ${punchedOut ? outHistoryHTML(rec) : ''}
    ${noteOpen || rec.note ? `<div style="margin-top:8px;text-align:left"><textarea id="note" placeholder="Write a note for today…" style="min-height:56px">${esc(rec.note || '')}</textarea><button class="btn sm" id="noteSave" style="margin-top:6px">💾 Save note</button></div>` : ''}
    <div id="needHint" style="margin-top:10px"></div>
  </div>

  ${nextUpCard(now, todays, nextIdx, nx, k)}
  <div class="card" id="balCard">${balanceCardInner()}</div>
`;
  const rs = $('#stReason'); if (rs) rs.oninput = () => { homePick.reason = rs.value; };
  const ss = $('#stSel'); if (ss) ss.onchange = () => { const r2 = $('#stReason'); if (r2) homePick.reason = r2.value; homePick.s = ss.value; renderHome(); };
  if ($('#noteSave')) $('#noteSave').onclick = () => { const v = $('#note').value.trim(), d = dayRec(k); if (v) d.note = v; else delete d.note; save(); toast(v ? 'Note saved ✓' : 'Note removed'); renderHome(); };
  const nt = $('#note'); if (nt) { let t0; nt.oninput = () => { clearTimeout(t0); t0 = setTimeout(() => { const v = nt.value.trim(), d = dayRec(k); if (v) d.note = v; else delete d.note; save(); }, 400); }; if (noteOpen && !rec.note) { nt.focus(); } }
  tick(true);
}
let homePick = null, noteOpen = false; // pending status choice on Today (saved only on Submit)
function dayStatusPicker(k, status, rec, part) {
  if (!homePick || homePick.k !== k || homePick.base !== status + '|' + reasonOf(k)) homePick = { k, s: status, reason: reasonOf(k) || '', base: status + '|' + reasonOf(k) };
  const p = homePick, changed = p.s !== status || (p.reason || '') !== (reasonOf(k) || '');
  const needReason = ['cl', 'ml', 'ol', 'holiday'].includes(p.s);
  const LI = leaveInfo();
  const off = status !== 'work';
  const selHTML = `<select id="stSel" class="stsel pillsel ${p.s}" aria-label="Today is">${['work', 'cl', 'ml', 'ol', 'holiday', 'weekend'].map(s => `<option value="${s}" ${p.s === s ? 'selected' : ''}>${{ work: '🏢 Working', cl: '😄 Casual Leave', ml: '🩺 Medical Leave', ol: '🌴 Other Leave', holiday: '🔐 Holiday', weekend: '😊 Weekend' }[s]}${LI[s] && LI[s].rem != null ? ` (${LI[s].rem < 0 ? `over by ${-LI[s].rem}` : `${LI[s].rem} left`})` : ''}</option>`).join('')}</select>`;
  if (part === 'sel') return selHTML;
  return `<div style="text-align:left;margin:0">
    <div class="muted small leaveline">${ib('status')} Leave this month: CL ${LI.cl.month} · ML ${LI.ml.month} · Other ${LI.ol.month} &nbsp;|&nbsp; Year left: CL ${LI.cl.rem < 0 ? `over by ${-LI.cl.rem}` : `${LI.cl.rem}/${+st().leaveCL || 0}`} · ML ${LI.ml.rem < 0 ? `over by ${-LI.ml.rem}` : `${LI.ml.rem}/${+st().leaveML || 0}`}</div>
    ${needReason ? `${['cl', 'ml', 'ol'].includes(p.s) ? '<label class="lbl" style="margin-top:10px">📝 Note for this leave</label>' : ''}<input id="stReason" style="margin-top:${['cl', 'ml', 'ol'].includes(p.s) ? 4 : 8}px" placeholder="${p.s === 'holiday' ? 'Reason (e.g. Semester break, Govt holiday)' : p.s === 'ol' ? 'Write the leave (e.g. Adjustment)' : p.s === 'ml' ? 'e.g. Fever, doctor visit' : 'e.g. Family program, personal work'}" value="${esc(p.reason || '')}">
    ${['cl', 'ml', 'ol'].includes(p.s) ? evidenceBox(k, p) + `<button class="btn sm" data-act="leaveForm" data-k="${k}" style="margin-top:8px">📄 Leave application form</button>` : ''}
    ${p.s === 'ol' ? `<div class="chips" style="margin-top:6px">${['Adjustment', 'Duty leave', 'Earned leave'].map(x => `<button class="chip sm" data-act="pickReason" data-v="${x}">${x}</button>`).join('')}</div>` : ''}
    ${p.s === 'holiday' ? `<div class="chips" style="margin-top:6px">${['Semester break', 'Govt holiday', 'University holiday'].map(x => `<button class="chip sm" data-act="pickReason" data-v="${x}">${x}</button>`).join('')}</div>` : ''}` : ''}
    ${changed ? `<button class="btn primary block" style="margin-top:8px" data-act="submitStatus">✓ Submit — mark today as ${TYPE_LABEL[p.s]}</button>` : ''}
    ${off && !changed ? `<div class="muted small" style="margin-top:6px;text-align:center">${countsAsDay(status) ? `Counted as ${hm(dailyMin())} (turned on in Settings)` : `No target today · only working days are counted`}</div>` : ''}
  </div>`;
}
// leave evidence: compact once a file is uploaded, details on tap
let evOpen = false;
function evidenceBox(k, p) {
  const n = photosOf(k).length, def = p.s === 'ml' ? 'Leave form / doctor paper' : 'Leave form';
  if (p.evLabel == null) p.evLabel = n ? photosOf(k)[n - 1].kind : def;
  const head = n ? `<button class="evhead" data-act="evToggle"><span>📎 <b>${n} photo${n > 1 ? 's' : ''} uploaded</b> · ${esc(photosOf(k)[n - 1].kind || def)}</span><span class="chev">${evOpen ? 'Hide ▴' : 'Details ▾'}</span></button>`
    : `<div><b>📎 Evidence (optional)</b> — keep a photo of your <b>${esc(def.toLowerCase())}</b> or anything else for this leave.</div>`;
  if (n && !evOpen) return `<div class="evbox">${head}</div>`;
  return `<div class="evbox">${head}
    <label class="lbl" style="margin-top:8px">What is in the photo?</label>
    <input id="evLabel" value="${esc(p.evLabel)}" placeholder="${esc(def)}">
    <div class="muted small" style="margin-top:6px">The photo is saved inside the app on this phone and inside every backup file. Restore the backup on a new phone and the photos come back.</div>
    <div class="grid2" style="margin-top:8px"><button class="btn sm" data-act="evPhoto" data-cam="1">📷 Take photo</button><button class="btn sm" data-act="evPhoto">🖼 From gallery</button></div>
    ${n ? `<button class="btn sm ghost block" data-act="photos" data-k="${k}" style="margin-top:6px">👁 View / delete uploaded photos</button>` : ''}</div>`;
}
function noteForm(k, offDay) {
  const r = S.days[k] || {};
  openModal(`<h2>📝 Note</h2>${offDay ? `<div class="banner" style="margin:0 0 8px">Today is ${TYPE_LABEL[dayType(k)]}. Write why you are working (optional).</div>` : ''}
    <textarea id="nfTxt" placeholder="Write a note for today…" style="min-height:110px">${esc(r.note || '')}</textarea>
    <div class="grid2" style="margin-top:12px"><button class="btn" id="nfNo">${offDay ? 'Skip' : 'Cancel'}</button><button class="btn primary" id="nfOk">Save</button></div>`);
  setTimeout(() => { const t = $('#nfTxt'); if (t) t.focus(); }, 50);
  $('#nfNo').onclick = closeModal;
  $('#nfOk').onclick = () => { const v = $('#nfTxt').value.trim(), d = dayRec(k); if (v) d.note = v; else delete d.note; save(); closeModal(); if (tab === 'home') renderHome(); toast('Note saved'); };
}
function dayRec(k) { return (S.days[k] = S.days[k] || {}); }

function tick(full) {
  if (tab !== 'home' || !$('#clk')) return;
  const now = new Date(), k = dkey(now);
  if (tick._day && tick._day !== k) { tick._day = k; return renderHome(); }
  tick._day = k;
  taskNowTick(full);
  $$('[data-wl]').forEach(e => { const [a, b] = e.dataset.wl.split('|').map(Number), v = whenLabel(a, b || undefined); if (e.textContent !== v) e.textContent = v; });
  const hk = effKind(st().hintKind || 'seg');
  if (!tick._n || tick._nk !== hk + k || Date.now() - tick._nt > 30000) { tick._n = needTodayMin(hk); tick._nk = hk + k; tick._nt = Date.now();
    const n0 = new Date(), r0 = hk === 'week' ? weekOf(n0) : hk === 'seg' ? segOf(n0) : hk === 'month' ? cycleOf(n0) : null;
    if (r0) { const q0 = summarize(r0.start, r0.end); tick._pn = Math.max(0, q0.target - q0.credit); tick._pw = workedMin(k, n0.getTime()); } else tick._pn = null; }
  const w = workedMin(k, now.getTime()), realT = targetMin(k) > 0, tgt = realT ? Math.round(tick._n.need) : 0;
  const np = $('#needPill'); if (np) np.textContent = realT ? hm(tgt) : '—';
  const myT = schedMin(now.getDay()), mt = $('#myTime');
  if (mt) mt.innerHTML = '';
  $('#clk').textContent = hms(w * 60000);
  $('#clkSub').textContent = S.active ? `running since ${ts12(S.active.in)}` : 'worked today';
  const diff = realT ? w - tgt : w;
  const d = $('#dlt');
  if (!realT) { d.textContent = w > 0 ? `+${hms(w * 60000)} extra` : TYPE_LABEL[dayType(k)]; d.className = 'delta plus'; }
  else { d.textContent = ''; d.className = 'delta'; }
  const dd = $('#dlDone'), dlL = $('#dlLeft'), dlLbl = $('#dlLeftLbl'), box = $('#dlLeftBox');
  if (dlL) {
    if (dd) dd.textContent = hms(w * 60000);
    const over = realT ? diff >= 0 : true;
    const KN = { today: 'Today', week: 'Week', seg: segLabel(), month: payLabel() }[hk] || segLabel();
    const outNow = !S.active && !!recOf(k).out;
    if (((realT && (over || outNow)) || (!realT && !w)) && tick._pn != null) {
      const pl = Math.max(0, tick._pn - (w - tick._pw));
      dlLbl.textContent = '📅'; dlL.textContent = pl > 0 ? `${hm(pl)} left · ${KN}` : `${KN} complete`;
      box.className = 'ringleft ' + (pl > 0 ? 'minus' : 'plus');
    } else {
      dlLbl.textContent = !realT ? '' : (over ? '➕' : '⏳');
      dlL.textContent = realT ? hms(Math.abs(diff) * 60000) + (over ? ' extra' : ' left') : '';
      box.className = 'ringleft ' + (over ? 'plus' : 'minus');
    }
  }
  const ring = $('#ring'); const p = realT && tgt > 0 ? Math.min(1, w / tgt) : 1;
  ring.style.strokeDashoffset = (326.7 * (1 - p)).toFixed(1); ring.classList.toggle('over', diff >= 0);
  const rp = $('#ringPct'); if (rp) rp.textContent = realT && tgt > 0 ? `${Math.min(999, Math.round((w / tgt) * 100))}% of today` : '';
  $('#finishAt').textContent = !realT ? '' : `Need ${hm(tgt)} today (${{ today: 'Today', week: 'Week', seg: segLabel(), month: payLabel() }[hk] || segLabel()} avg${st().hintKind === 'auto' ? ' · higher one' : ''})${S.active && diff < 0 ? ` · complete at ${ts12(now.getTime() + (-diff) * 60000)}` : ''}`;
  // progress (refresh every 30s or on full render)
  if (full || !tick._p || Date.now() - tick._p > 30000) {
    tick._p = Date.now();
    const tw = $('#twin'); if (tw) tw.innerHTML = twinHTML();
    const rn = $('#ringNext'); if (rn) { const ups = upcomingItems().filter(x => x.sub !== 'All day'), nx0 = (S.active && ups.find(x => x.at > Date.now())) || ups[0], nk = nx0 ? dkey(new Date(nx0.at)) : '', wl = !nx0 ? '' : nx0.at <= Date.now() ? (nx0.end ? `Ends ${ts12(nx0.end)}` : ts12(nx0.at)) : `${nk === k ? 'Today' : nk === dkey(addDays(now, 1)) ? 'Tomorrow' : `${DOW[new Date(nx0.at).getDay()]}, ${fmtD(new Date(nx0.at))}`} · ${ts12(nx0.at)}`; // always show the next class / duty / reminder here, also while the timer runs (what is running now is in the Now box)
      rn.innerHTML = nx0 ? `<span class="rn-l">${nx0.at <= Date.now() ? 'Now' : 'Next'}</span> ${nx0.icon} <b>${esc(nx0.title.replace('Exam duty', 'Duty'))}</b><br><span class="rn-w">${esc(wl)}</span>` : ''; }
    const wk = weekOf(now), cy = cycleOf(now), sg = segOf(now);
    const sw = summarize(wk.start, wk.end), sc = summarize(cy.start, cy.end), ssg = summarize(sg.start, sg.end);
    const todayNeed = Math.max(0, tgt - w);
    const nh = $('#needHint');
    if (nh) {
      const n = needTodayMin(hk), my = targetMin(k), outDone = !S.active && recOf(k).out;
      const KL = { today: 'Today', week: 'Week', seg: segLabel(), month: payLabel() };
      const sel = `<div class="chips" style="justify-content:flex-start;margin-bottom:6px">${[['auto', '⚡ Highest (auto)'], ...kindChips()].map(([a, l]) => `<button class="chip sm ${(st().hintKind === 'auto' ? a === 'auto' : hk === a) ? 'on' : ''}" data-act="hintKind" data-v="${a}">${l}</button>`).join('')}</div>${st().hintKind === 'auto' ? `<div class="muted small" style="margin:-2px 0 6px">Auto picks whichever needs more today — now: <b>${{ week: 'Week', seg: segLabel(), month: payLabel() }[hk]}</b>.</div>` : ''}`;
      const r0 = hk === 'today' ? { start: new Date(now.getFullYear(), now.getMonth(), now.getDate()), end: new Date(now.getFullYear(), now.getMonth(), now.getDate()) } : hk === 'week' ? weekOf(now) : hk === 'seg' ? segOf(now) : cycleOf(now);
      const q = summarize(r0.start, r0.end), need = Math.max(0, q.target - q.credit), dl = q.days.filter(d => (d.key > k || (d.key === k && !outDone)) && needsWork(d)).length;
      const tl = Math.max(0, Math.round(n.need) - w);
      const line = (a, b) => `<div class="row between" style="padding:3px 0"><span>${a}</span><span>${b}</span></div>`;
      const pl = aheadPlan(periodOf(hk));
      const body = hk === 'today'
        ? (!my ? `<div style="padding:2px 0">No office today (${TYPE_LABEL[dayType(k)]}).</div>` : pl.need > 0 ? `<div style="padding:2px 0">Still needed today: <b style="color:var(--warn)">${hm(pl.need)}</b></div>` : `<div style="padding:2px 0">✅ <b>Today complete.</b></div>`)
        : pl.need <= 0 ? `<div style="padding:2px 0">✅ <b>${KL[hk]} complete.</b> Nothing more needed for ${periodWord(hk)}.</div>`
        : `<div style="padding:2px 0">Still needed for ${periodWord(hk)}: <b style="color:var(--warn)">${hm(pl.need)}</b></div>${perDayText(pl)}`;
      const sumLine = `Today's need uses: <b>${hk === 'today' ? 'today only' : KL[hk] + ' average'}</b>${st().hintKind === 'auto' ? ' (⚡ auto)' : ''}`;
      const open = !!st().hintOpen;
      nh.innerHTML = st().needHint === false ? '' : `<div class="stat hintbox ${open ? 'open' : ''}" style="margin:0 0 10px;text-align:left"><div class="row between hint-sum" data-act="togHint"><span>📅 ${open ? '<b>Average for today\'s need</b>' : sumLine}${open ? '' : '<small class="hint-tap">Tap to see details or change the average</small>'}</span><span class="chev">${open ? 'Hide ▴' : 'Details ▾'}</span></div>${open ? `<div style="margin-top:8px">${sel}<div class="muted small">This sets the average used for "Need … today" above. The full numbers are in Balance till today below.</div></div>` : ''}</div>`;
    }
    const bc = $('#balCard'); if (bc) bc.innerHTML = balanceCardInner();
    const ps = st().progressShow;
    const shownK = effKind(st().balKind || 'auto');
    if ($('#progs')) {
      const D = { today: [creditMin(k), tgt, null], week: [sw.credit, sw.target, sw.targetToDate], seg: [ssg.credit, ssg.target, ssg.targetToDate], month: [sc.credit, sc.target, sc.targetToDate] };
      $('#progs').innerHTML = `<table class="psum"><thead><tr><th></th><th>Done</th><th>Ahead / behind</th><th>Left</th></tr></thead><tbody>${kindChips().map(([q, l]) => { const [dn, nd, td] = D[q] || [0, 0, null], lf = nd - dn, ah = td == null ? null : dn - td;
        return `<tr class="${q === shownK ? 'on' : ''}" data-act="balKind" data-v="${q}"><td>${esc(l)}</td><td><b>${hm(dn)}</b></td><td>${ah == null ? '<span class="muted">—</span>' : `<span style="color:var(${ah >= 0 ? '--ok' : '--bad'})">${ah >= 0 ? '+' : '−'}${hm(Math.abs(ah))}</span>`}</td><td>${lf > 0 ? `<span style="color:var(--warn)">${hm(lf)}</span>` : '✅'}</td></tr>`; }).join('')}</tbody></table>`;
    }
  }
}
setInterval(() => tick(false), 1000);

// undo bar: one tap brings back the state before the last punch
function undoBar(msg, snap) {
  let u = $('#undoBar'); if (!u) { u = document.createElement('div'); u.id = 'undoBar'; document.body.appendChild(u); }
  u.innerHTML = `<span>${msg}</span><button id="undoBtn">↶ Undo</button>`; u.className = 'show';
  clearTimeout(undoBar._t); undoBar._t = setTimeout(() => { u.className = ''; }, 6000);
  $('#undoBtn').onclick = () => { clearTimeout(undoBar._t); u.className = '';
    S.active = snap.active; if (snap.day) S.days[snap.k] = snap.day; else delete S.days[snap.k];
    save(); renderHome(); schedulePunchNotifications(); syncNative(); toast('Undone ✓'); };
}
async function punch() {
  const now = Date.now(), k = todayKey(), r = dayRec(k);
  if (S.active && dkey(new Date(S.active.in)) !== k) return forgotPunchOut();
  const snapK = S.active ? dkey(new Date(S.active.in)) : k, snap = { k: snapK, active: S.active ? { ...S.active } : null, day: S.days[snapK] && (S.days[snapK].in || S.days[snapK].out || S.days[snapK].status || S.days[snapK].note) ? JSON.parse(JSON.stringify(S.days[snapK])) : null };
  if (S.active) {
    const ak0 = dkey(new Date(S.active.in)), w0 = (now - S.active.in) / 60000, t0 = ak0 === todayKey() ? needTodayMin().need : targetMin(ak0), d0 = w0 - t0;
    if (!(await confirmBox('Punch out now?', `Punch out at <b>${ts12(now)}</b> (in at ${ts12(S.active.in)}).<br>In office <b>${hm(w0)}</b>${t0 ? ` · ${d0 >= 0 ? `<span style="color:var(--ok)">+${hm(d0)} extra</span>` : `<span style="color:var(--warn)">${hm(-d0)} still left</span>`}` : ''}.`, 'Yes, punch out'))) return;
    const ak = dkey(new Date(S.active.in)), ar = dayRec(ak);
    ar.in = S.active.in; ar.out = now; ar.outs = [...(ar.outs || []), { at: now, type: 'punch' }];
    S.active = null; save();
    undoBar(`Punched out at ${ts12(now)}`, snap);
  } else if (r.in && r.out) {
    const n = (r.outs || []).length + 1;
    if (!(await confirmBox('Replace punch-out time?', `You already punched out at ${ts12(r.out)} today.<br>Replace it with the new punch out <b>${ts12(now)}</b> (${ORD(n)})? The last one is counted.`, 'Replace'))) return;
    r.out = now; r.outs = [...(r.outs || []), { at: now, type: 'punch' }]; save();
    undoBar(`${ORD(n)} punch out: ${ts12(now)}`, snap);
  } else {
    S.active = { in: now }; r.in = now; delete r.out; r.outs = []; save();
    undoBar(`Punched in at ${ts12(now)}`, snap);
  }
  renderHome(); { const pb = $('#punchBtn'); if (pb) pb.classList.add('just'); }
  schedulePunchNotifications(); scheduleMonthSummary(); scheduleWeekSummary();
}

// punched in on an earlier day and never punched out → ask for that day's out time
function forgotPunchOut() {
  const ak = dkey(new Date(S.active.in)), day = pkey(ak), sc = st().schedule[day.getDay()] || [];
  const inM = new Date(S.active.in).getHours() * 60 + new Date(S.active.in).getMinutes(), def = Math.max(inM + 1, t2m(sc[1]) || inM + dailyMin());
  openModal(`<h2>Forgot to punch out?</h2><p class="muted">You punched in on <b>${fmtDL(day)}</b> at <b>${ts12(S.active.in)}</b> and did not punch out.<br>When did you leave that day?</p>
    <label class="lbl">Punch-out time on ${fmtD(day)}</label><input type="time" id="fpT" value="${m2t(Math.min(def, 1439))}">
    <div class="grid2" style="margin-top:14px"><button class="btn" id="fpNo">Cancel</button><button class="btn primary" id="fpOk">Save</button></div>`);
  $('#fpNo').onclick = closeModal;
  $('#fpOk').onclick = () => { const m = t2m($('#fpT').value); if (m == null || m <= inM) return toast('Choose a time after ' + ts12(S.active.in));
    const r = dayRec(ak), out = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m).getTime();
    r.in = S.active.in; r.out = out; r.outs = [...(r.outs || []), { at: out, type: 'edit' }]; S.active = null; save(); closeModal();
    toast(`Saved: out at ${ts12(out)} on ${fmtD(day)}. Now you can punch in for today.`, 4000); renderHome(); schedulePunchNotifications(); };
}
// from the 10 PM reminder: only a box, which can be cancelled. The time by hand is set in Edit.
function latePunchBox() {
  const k = dkey(new Date(S.active.in));
  if (k !== todayKey()) return forgotPunchOut();
  openModal(`<h2>🌙 You have not punched out</h2><p class="muted">Punched in today at <b>${ts12(S.active.in)}</b>.<br>If you forgot, you can set the time by hand in Edit.</p>
    <button class="btn block" id="lpEdit" style="margin-top:14px">✎ Edit</button>
    <div class="grid2" style="margin-top:8px"><button class="btn" id="lpNo">Cancel</button><button class="btn bad" id="lpOut">■ Punch Out</button></div>`);
  $('#lpNo').onclick = closeModal;
  $('#lpEdit').onclick = () => editDay(k);
  $('#lpOut').onclick = () => { closeModal(); punch(); };
}
async function setStatus(s) {
  const k = todayKey(), r = dayRec(k);
  const auto = autoType(todayKey());
  r.status = s === auto ? 'auto' : s;
  save(); renderHome(); scheduleAll();
}

// ---- HISTORY (calendar) ----
let histAnchor = new Date();
function renderHistory() {
  const cy = cycleOf(histAnchor); const sum = summarize(cy.start, cy.end);
  header('Days & Report', `Month ${rangeLabel(cy)}`);
  if (!rep.start) Object.assign(rep, periodContaining(rep.kind, new Date()));
  const ws = weekStartDay();
  const cells = [];
  const lead = (cy.start.getDay() - ws + 7) % 7;
  for (let i = 0; i < lead; i++) cells.push('<div class="d out"></div>');
  const tk = todayKey();
  for (const d of sum.days) {
    const fut = d.key > tk;
    const cls = [d.type !== 'work' ? d.type : '', d.key === tk ? 'today' : '', fut ? 'future' : '', d.type === 'work' && !fut && d.key !== tk ? (d.worked >= d.target ? 'good' : 'short') : ''].join(' ');
    cells.push(`<button class="d ${cls}" data-act="editDay" data-k="${d.key}"><span class="n">${d.date.getDate()}</span>
      <span class="h">${d.worked > 0 ? hmc(d.worked) : ''}</span><span class="t">${d.type === 'weekend' ? '<span style="font-size:15px;line-height:1">😊</span><br>Weekend' : d.type !== 'work' ? `${DAY_EMO[d.type] ? `<span style="font-size:15px;line-height:1">${DAY_EMO[d.type]}</span><br>` : ''}${TYPE_SHORT[d.type]}` : (d.rec && d.rec.note ? '✎' : '')}${d.rec && d.rec.photos && d.rec.photos.length ? '📎' : ''}</span></button>`);
  }
  view.innerHTML = `
  <div class="card">
    <h3><span>📆 Calendar</span><span class="sub">${rangeLabel(cy)}</span></h3>
    <div class="row between" style="margin-bottom:10px">
      <button class="btn sm" data-act="histPrev">‹ Prev</button><b>${rangeLabel(cy)}</b><button class="btn sm" data-act="histNext">Next ›</button>
    </div>
    <div class="cal">${[0, 1, 2, 3, 4, 5, 6].map(i => `<div class="dow">${DOW[(ws + i) % 7]}</div>`).join('')}${cells.join('')}</div>
    <div class="legend"><span class="pill work">Work</span><span class="pill weekend">Weekend 😊</span><span class="pill cl">CL 😄</span><span class="pill ml">ML 🩺</span><span class="pill holiday">Holiday 🔐</span></div>
    <p class="muted small">Tap any day to edit punch time, leave, holiday or note.</p>
  </div>
  <div class="card"><h3><span>Holiday list ${ib('holidays')}</span><span class="sub">${S.holidays.length} saved</span></h3>
    ${(() => { const up = S.holidays.filter(h => (h.to || h.from) >= todayKey()).sort((a, b) => a.from.localeCompare(b.from)).slice(0, 4); return up.length ? up.map(h => `<div class="li"><div class="avatar">${pkey(h.from).getDate()}<br>${MON[pkey(h.from).getMonth()]}</div><div class="grow"><b>${esc(h.name)}</b><span>${hRange(h)}</span></div></div>`).join('') : '<div class="muted small">No upcoming holidays. Add your academic calendar holiday list once — those days become holidays automatically.</div>'; })()}
    <button class="btn block" style="margin-top:8px" data-act="holidays">📅 Manage holiday list</button>
  </div>
  <div class="card"><h3><span>🏖 Leave</span><span class="sub">${(L => `CL ${L.cl.rem} left · ML ${L.ml.rem} left`)(leaveInfo())}</span></h3>
    <button class="btn block" data-act="leaves">🏖 Leave Management</button>
  </div>
  ${reportHTML()}`;
  attachReport();
}

function editDay(k) {
  const r = recOf(k); const d = pkey(k);
  const isActive = S.active && dkey(new Date(S.active.in)) === k;
  const tm = ts => ts ? m2t(new Date(ts).getHours() * 60 + new Date(ts).getMinutes()) : '';
  const origIn = isActive ? S.active.in : r.in, origOut = isActive ? null : r.out;
  let status = dayType(k);
  let vIn = tm(origIn), vOut = tm(origOut), reason = reasonOf(k) || '', note = r.note || '';
  let vTarget = r.target != null ? hmc(r.target) : '', moveTo = '', lvTo = '', showPunch = false, extras = [];
  const wasLeave = ['cl', 'ml', 'ol'].includes(dayType(k));
  const draw = () => {
    openModal(`<h2>${fmtDL(d)}</h2><div class="muted small">${TYPE_LABEL[dayType(k)]} · target ${hm(targetMin(k))}</div>
    <label class="lbl">Status</label>
    <div class="chips">${['work', 'cl', 'ml', 'ol', 'holiday', 'weekend'].map(s => `<button class="chip ${s} ${status === s ? 'on' : ''}" data-st="${s}">${{ work: 'Working', cl: 'CL', ml: 'ML', ol: 'Other', holiday: 'Holiday', weekend: 'Weekend 😊' }[s]}</button>`).join('')}</div>
    ${wasLeave && ['cl', 'ml', 'ol'].includes(status) ? `<label class="lbl">Move this leave to another date <span class="muted">(optional)</span></label><input type="date" id="edMove" value="${moveTo}"><div class="muted small">This day goes back to normal and the leave moves to the date you pick.</div>` : ''}
    ${!wasLeave && ['cl', 'ml', 'ol'].includes(status) ? `<div class="grid2"><div><label class="lbl">Leave from</label><input type="date" value="${k}" disabled></div><div><label class="lbl">To <span class="muted">(optional)</span></label><input type="date" id="edLvTo" value="${lvTo}" min="${k}"></div></div><div class="muted small">For more than one day, pick the last day. Only working days are counted.</div>` : ''}
    ${['cl', 'ml', 'ol'].includes(status) ? `${extras.map((x, i) => `<div class="row between" style="align-items:center;margin-top:8px"><span class="small"><b>Another day</b></span><button class="linkbtn" data-exdel="${i}">✕ Remove</button></div><input type="date" data-ex="${i}" value="${x}">`).join('')}<button class="btn sm" id="edAddDay" style="margin-top:8px">＋ Add another day</button>` : ''}
    <label class="lbl">${['cl', 'ml', 'ol'].includes(status) ? 'Leave reason' : 'Reason / Holiday name'}</label><input id="edReason" value="${esc(reason)}" placeholder="optional">
    ${['cl', 'ml', 'ol', 'holiday', 'weekend'].includes(status) && !vIn && !vOut && !isActive && !showPunch ? `<button class="btn sm" id="edShowPunch" style="margin-top:10px">🕘 Add punch time / target (optional)</button>` : `
    <div class="grid2"><div><label class="lbl">Punch in${['cl', 'ml', 'ol'].includes(status) ? ' <span class="muted">(optional)</span>' : ''}</label><input type="time" id="edIn" value="${vIn}"></div>
    <div><label class="lbl">Punch out ${isActive ? '(running)' : ''}</label><input type="time" id="edOut" value="${vOut}"></div></div>
    ${k === todayKey() ? outHistoryHTML(r) : ''}
    <label class="lbl">Target for this day (h:mm) — leave empty for default ${hm(weekdayTarget(d.getDay()))}</label><input ${DUR_ATTR} id="edTarget" value="${vTarget}" placeholder="${(weekdayTarget(d.getDay()) / 60).toFixed(2).replace(/\.?0+$/, '')}">
    ${vIn || vOut ? '<button class="btn sm" id="edClear" style="margin-top:8px">Clear time</button>' : ''}`}
    <label class="lbl">Note</label><textarea id="edNote">${esc(note)}</textarea>
    <button class="btn sm block" id="edPhotos" style="margin-top:8px">📎 Leave form / notice photo${photosOf(k).length ? ` (${photosOf(k).length})` : ' — optional'}</button>
    <div class="grid2" style="margin-top:14px"><button class="btn" id="edCancel">Cancel</button><button class="btn primary" id="edSave">Save</button></div>`);
    $$('#sheet [data-st]').forEach(b => b.onclick = () => { collect(); status = b.dataset.st; draw(); });
    if ($('#edClear')) $('#edClear').onclick = () => { collect(); vIn = ''; vOut = ''; draw(); };
    if ($('#edAddDay')) $('#edAddDay').onclick = () => { collect(); const last = extras.filter(Boolean).sort().pop() || lvTo || k; extras.push(dkey(addDays(pkey(last), 1))); draw(); };
    $$('#sheet [data-exdel]').forEach(b => b.onclick = () => { collect(); extras.splice(+b.dataset.exdel, 1); draw(); });
    if ($('#edShowPunch')) $('#edShowPunch').onclick = () => { collect(); showPunch = true; draw(); };
    $('#edCancel').onclick = closeModal;
    $('#edPhotos').onclick = () => { collect(); photosModal(k, draw); };
    $('#edSave').onclick = async () => {
      collect();
      const base = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const nIn = vIn ? base + t2m(vIn) * 60000 : null;
      let nOut = vOut ? base + t2m(vOut) * 60000 : null;
      if (nIn && nOut && nOut < nIn) nOut += 86400000;
      if (isActive && nOut && (!nIn || nOut > Date.now())) return toast(nIn ? 'Punch out must be after punch in and not later than now' : 'Enter the punch-in time too');
      const changes = [];
      if ((nIn || null) !== (origIn || null)) changes.push(`Punch in: ${origIn ? ts12(origIn) : '—'} → <b>${nIn ? ts12(nIn) : '—'}</b>`);
      if ((nOut || null) !== (origOut || null)) changes.push(`Punch out: ${origOut ? ts12(origOut) : '—'} → <b>${nOut ? ts12(nOut) : '—'}</b>`);
      if (status !== dayType(k)) changes.push(`Status: ${TYPE_LABEL[dayType(k)]} → <b>${TYPE_LABEL[status]}</b>`);
      { const tm0 = parseDur(vTarget); if ((tm0 == null ? null : tm0) !== (r.target == null ? null : r.target)) changes.push(`Target: → <b>${tm0 == null ? 'default' : hm(tm0)}</b>`); }
      if (reason.trim() !== (reasonOf(k) || '')) changes.push(`Reason: <b>${esc(reason.trim()) || '—'}</b>`);
      if (note !== (r.note || '')) changes.push('Note updated');
      const mvOk = moveTo && moveTo !== k && ['cl', 'ml', 'ol'].includes(status);
      const rangeOk = !wasLeave && lvTo && lvTo > k && ['cl', 'ml', 'ol'].includes(status);
      if (rangeOk) changes.push(`Leave till: <b>${fmtDL(pkey(lvTo))}</b>`);
      const exDays = ['cl', 'ml', 'ol'].includes(status) ? [...new Set(extras.filter(x => x && x !== k))].sort() : [];
      if (exDays.length) changes.push(`Also leave on: <b>${exDays.map(x => fmtD(pkey(x))).join(', ')}</b>`);
      if (mvOk) changes.push(`Leave moved to: <b>${fmtDL(pkey(moveTo))}</b>`);
      if (!changes.length) { closeModal(); return toast('No changes'); }
      if (!(await confirmBox('Save changes?', `${fmtDL(d)}<br><br>${changes.join('<br>')}`, 'Yes, save'))) return draw();
      const rec = dayRec(k);
      const auto = autoType(k);
      rec.status = status === auto ? 'auto' : status;
      rec.reason = holidayOf(k) && reason.trim() === holidayOf(k).name ? '' : reason.trim(); rec.note = note;
      { const tm = parseDur(vTarget); if (tm != null) rec.target = tm; else delete rec.target; }
      if (isActive && !nOut) { if (nIn) { S.active.in = nIn; rec.in = nIn; } else { S.active = null; delete rec.in; } }
      else {
        if (isActive) S.active = null; // the time by hand ends the running timer
        if (nIn) rec.in = nIn; else delete rec.in;
        if (nOut && nOut !== origOut) rec.outs = [...(rec.outs || []), { at: nOut, type: 'edit', when: Date.now() }];
        if (nOut) rec.out = nOut; else { delete rec.out; rec.outs = []; }
        if (nIn && nIn !== origIn) rec.ins = [...(rec.ins || []), { at: nIn, type: 'edit', when: Date.now() }];
      }
      rec.edited = true;
      let extra = 0;
      if (rangeOk) { const nx = dkey(addDays(d, 1)); let rr = applyLeave(status, nx, lvTo, rec.reason, true); if (rr.punched && await confirmBox('Mark punched days as leave?', `${rr.punched} day${rr.punched === 1 ? ' has' : 's have'} a punch time. Mark ${rr.punched === 1 ? 'it' : 'them'} as leave too? The punch times are kept.`, 'Yes, mark as leave')) rr = applyLeave(status, nx, lvTo, rec.reason, true, true); extra = rr.added; }
      if (exDays.length) { const pun = exDays.filter(x => (S.days[x] || {}).in).length; const force = pun ? await confirmBox('Mark punched days as leave?', `${pun} day${pun === 1 ? ' has' : 's have'} a punch time. Mark ${pun === 1 ? 'it' : 'them'} as leave too? The punch times are kept.`, 'Yes, mark as leave') : false; exDays.forEach(x => { const rr = applyLeave(status, x, x, rec.reason, false, force); if (rr.added) { extra++; dayRec(x).edited = true; } }); }
      if (mvOk) { const tg = dayRec(moveTo); tg.status = status; tg.reason = rec.reason; tg.edited = true; rec.status = 'auto'; rec.reason = ''; }
      if (!rec.in && !rec.out && rec.status === 'auto' && !rec.note && !rec.reason && rec.target == null && !(rec.photos && rec.photos.length)) delete S.days[k];
      save(); closeModal(); render(); scheduleAll(); toast(mvOk ? `Saved ✓ · leave moved to ${fmtD(pkey(moveTo))}` : extra ? `Saved ✓ · ${extra + 1} days of leave` : 'Saved ✓');
    };
  };
  const collect = () => {
    const i = $('#edIn'), o = $('#edOut'), rr = $('#edReason'), n = $('#edNote');
    if (i) vIn = i.value; if (o && !o.disabled) vOut = o.value; if (rr) reason = rr.value; if (n) note = n.value;
    const tg = $('#edTarget'); if (tg) vTarget = tg.value;
    const mv = $('#edMove'); if (mv) moveTo = mv.value;
    const lt = $('#edLvTo'); if (lt) lvTo = lt.value;
    $$('#sheet [data-ex]').forEach(e => { extras[+e.dataset.ex] = e.value; });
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
function reportHTML() {
  if (!rep.start) Object.assign(rep, periodContaining(rep.kind, new Date()));
  const sum = summarize(rep.start, rep.end);
  const cy = cycleOf(rep.start);
  const segLabels = segsOf(cy).map((x, i) => { const s = { ...x, idx: i }; return { i, label: `${pad(s.start.getDate())}–${pad(s.end.getDate())}`, s }; });
  const curSeg = rep.kind === 'seg' ? segOf(rep.start).idx : -1;
  const bal = sum.credit - sum.target, balDue = sum.creditToDate - sum.targetToDate;
  const tk = todayKey(), ongoing = dkey(rep.start) <= tk && dkey(rep.end) > tk, future = dkey(rep.start) > tk;
  const asOf = fmtD(new Date());
  const avg = sum.counts.work ? sum.worked / Math.max(1, sum.days.filter(d => d.type === 'work' && d.key <= tk && d.worked > 0).length) : 0;
  const html = `
  <div class="card"><h3><span>📊 Report</span><span class="sub">${daysTxt(rep)}</span></h3>
    ${(() => { const F = st().repFold || {}; const hb = (k, closed) => `<button class="foldbtn" data-act="repFold" data-k="${k}">${closed ? 'Expand ▾' : 'Hide ▴'}</button>`;
      const kindName = rep.kind === 'week' ? 'Weekly' : rep.kind === 'custom' ? 'Manual dates' : rep.kind === 'seg' ? `${segLabel()} block` : (st().payMode === 'days' ? 'Pay period' : 'Monthly');
      return `<div class="repwrap ${F.all ? 'closed' : ''}"><div class="repwrap-h"><span>📅 <b>${rangeLabel(rep)}</b> <span class="muted small">· ${esc(kindName)}</span></span>${hb('all', F.all)}</div>
      ${F.all ? `<div class="row between" style="margin-top:6px"><button class="btn sm" data-act="repPrev" ${rep.kind === 'custom' ? 'disabled' : ''}>‹ Previous</button><button class="btn sm" data-act="repNext" ${rep.kind === 'custom' ? 'disabled' : ''}>Next ›</button></div>` : `
    <div class="repgrp ${F.period ? 'closed' : ''}"><div class="repgrp-h">${ib('periods')} Period ${hb('period', F.period)}</div><div class="seg" style="flex-wrap:wrap;overflow:visible;margin:0">
      <button class="chip ${rep.kind === 'week' ? 'on' : ''}" data-act="repKind" data-k="week">Weekly</button>
      <button class="chip ${rep.kind === 'cycle' ? 'on' : ''}" data-act="repKind" data-k="cycle">${st().payMode === 'days' ? 'Pay period' : 'Monthly'}</button>
      <button class="chip ${rep.kind === 'custom' ? 'on' : ''}" data-act="repCustom">Manual dates</button>
    </div></div>
    ${segLabels.length < 2 ? '' : `<div class="repgrp ${F.blocks ? 'closed' : ''}"><div class="repgrp-h">${esc(segLabel())} blocks ${hb('blocks', F.blocks)}</div><div class="seg" style="flex-wrap:wrap;overflow:visible;margin:0">${segLabels.map(s => `<button class="chip ${curSeg === s.i ? 'on' : ''}" data-act="repSeg" data-i="${s.i}">${s.label} <span class="small" style="opacity:.75">${daysInfo(s.s).n}d</span></button>`).join('')}</div></div>`}
    <div class="repgrp ${F.date ? 'closed' : ''}"><div class="repgrp-h">Selected dates ${hb('date', F.date)}</div><div>
    ${rep.kind === 'custom' ? `<div class="grid2" style="margin-top:2px"><input type="date" id="rcFrom" value="${dkey(rep.start)}"><input type="date" id="rcTo" value="${dkey(rep.end)}"></div>` : ''}
    <div class="row between" style="margin-top:6px">
      <button class="btn sm" data-act="repPrev" ${rep.kind === 'custom' ? 'disabled' : ''}>‹</button><b>${rangeLabel(rep)}</b><button class="btn sm" data-act="repNext" ${rep.kind === 'custom' ? 'disabled' : ''}>›</button>
    </div></div></div>`}</div>`; })()}
    <div class="muted small" style="margin-top:8px">${ib('countAll')} Counting: <b>${anyCounted() ? 'working days + ' + [st().countWeekend && 'weekend', st().countLeave && 'leave', st().countHoliday && 'holiday'].filter(Boolean).join(' + ') + ` (${hm(dailyMin())} each)` : 'working days only'}</b> — change in Settings → Job settings.</div>
  </div>
  <div class="card">
    ${ongoing ? '' : `<div class="stats">
      <div class="stat"><div class="v">${hm(sum.credit)}</div><div class="k">${anyCounted() ? 'Counted' : 'In office'}</div></div>
      <div class="stat"><div class="v">${hm(sum.target)}</div><div class="k">Required</div></div>
      <div class="stat"><div class="v ${bal >= 0 ? 'plus' : 'minus'}">${bal >= 0 ? '+' : ''}${hm(Math.abs(bal))}</div><div class="k">${bal >= 0 ? 'Extra' : 'Still needed'}</div></div>
      ${ongoing ? `<div class="stat"><div class="v">${hm(sum.targetToDate)}</div><div class="k">Required up to ${asOf}</div></div>
      <div class="stat"><div class="v ${balDue >= 0 ? 'plus' : 'minus'}">${balDue >= 0 ? '+' : '−'}${hm(Math.abs(balDue))}</div><div class="k">Balance as of ${asOf}</div></div>` : ''}
    </div>`}
    <details class="morebox"><summary>More numbers — average, working days, leave, holidays</summary><div class="stats" style="margin-top:8px">
      <div class="stat"><div class="v">${hm(avg)}</div><div class="k">Average on days you worked</div></div>
      <div class="stat"><div class="v">${sum.counts.work}</div><div class="k">Working days</div></div>
      <div class="stat"><div class="v">${sum.counts.cl} / ${sum.counts.ml} / ${sum.counts.ol}</div><div class="k">Casual / Medical / Other leave</div></div>
      <div class="stat"><div class="v">${sum.counts.holiday} / ${sum.counts.weekend}</div><div class="k">Holidays / Weekends</div></div>
    </div></details>
    ${(() => { if (!ongoing) return ''; const pl = aheadPlan(rep), needAll = pl.need;
      return needAll <= 0 ? `<div class="stat" style="margin-bottom:8px">✅ This range is already complete (+${hm(sum.credit - sum.target)}).</div>`
        : `<div class="stat" style="margin-bottom:8px;text-align:left"><div class="k">Still to do in this range</div>${pl.days ? `<div style="font-size:15px;margin-top:4px">${daysWord(pl)} left ➜ Average <b>${hm(pl.avg)}</b> per day${pl.avg > 14 * 60 ? ' (more than one day can hold)' : ''}</div>` : '<div class="small muted" style="margin-top:4px">No working day left in this range.</div>'}<div class="small muted" style="margin-top:2px">Office counts ${hm(dailyMin())}/day</div></div>`; })()}
    ${future ? '<div class="muted small" style="margin-bottom:6px">This range is in the future.</div>' : ''}
    ${progressHTML('Progress', '', sum.credit, sum.target, ongoing ? { toDate: sum.targetToDate } : {})}
    <div class="muted small" style="margin:8px 0">${ib('balance')} How balance is calculated</div>
    <button class="btn block" data-act="punchDl">⬇ Download punch in / out data</button>
  </div>
  <div class="card">
    <h3><span>📋 Day by day ${ib('dayByDay')}</span><button class="btn sm" data-act="punchDl">⬇ Download</button></h3>
    <div class="reqline">Required: <b>${hm(dailyMin()).replace(' 00m', '')} per working day</b> · <span class="plus">+ more</span> / <span class="minus">− less</span> than that</div>
    <div class="row between" style="align-items:center;margin:6px 0 2px"><span class="muted small">Order</span><button class="btn sm" data-act="dbdSort">${st().dbdDesc ? '↓ Newest first' : '↑ Oldest first'}</button></div>
    ${(() => { const { rows } = punchRows({ start: rep.start, end: rep.end }), tot = rows.reduce((a, x) => a + (x.sur || 0), 0), wk = rows.reduce((a, x) => a + x.worked, 0), rq = rows.reduce((a, x) => a + x.target, 0);
      return `<table class="t dbd"><thead><tr><th>Date</th><th>In / Out</th><th class="r">In office</th><th class="r">+ / −</th></tr></thead><tbody>
      ${(st().dbdDesc ? rows.slice().reverse() : rows).map(x => { const rec = S.days[x.key] || {}, ph = rec.photos && rec.photos.length;
        return `<tr data-act="editDay" data-k="${x.key}" class="${['cl', 'ml', 'ol'].includes(x.type) ? 'lv' : ['holiday', 'weekend'].includes(x.type) ? 'off' : ''}">
        <td><b>${fmtD(x.date)}</b>${ph ? ' 📎' : ''}<div class="dbd-dow">${DOWL[x.date.getDay()]}</div>${rec.edited ? manFlag({ edited: 1 }) : ''}${x.type !== 'work' ? `<div><span class="pill ${x.type}">${TYPE_LABEL[x.type]}</span></div>` : ''}${x.note ? ` <button class="info-i" data-act="dayNote" data-k="${x.key}" aria-label="Show note">i</button>` : ''}</td>
        <td>${x.in ? `<span class="io">In</span> ${x.in}<br><span class="io">Out</span> ${x.out || '—'}` : '<span class="muted">—</span>'}</td>
        <td class="r">${x.worked ? `<b>${hm(x.worked)}</b>` : '—'}</td>
        <td class="r"><b class="${x.sur == null ? 'muted' : x.sur >= 0 ? 'plus' : 'minus'}">${x.sur == null ? '—' : sgn(x.sur)}</b></td></tr>`; }).join('')}
      <tr class="tot"><td><b>Total</b></td><td></td><td class="r"><b>${hm(wk)}</b><br><span class="muted small">of ${hm(rq)}</span></td><td class="r"><b class="${tot >= 0 ? 'plus' : 'minus'}">${sgn(tot)}</b></td></tr>
      </tbody></table>`; })()}
  </div>
    ${(() => { const ds = sum.days.filter(d => d.key <= tk && (d.worked > 0 || (d.type === 'work' && schedMin(pkey(d.key).getDay()))));
      if (!ds.length) return '';
      const gT = ds.reduce((a, d) => a + (d.type === 'work' ? (schedMin(pkey(d.key).getDay()) || 0) : 0), 0), wT = ds.reduce((a, d) => a + d.worked, 0), dT = wT - gT;
      const rows = ds.map(d => { const dt = pkey(d.key), g = d.type === 'work' ? schedMin(dt.getDay()) || 0 : 0, df = d.worked - g, pct = g ? Math.min(100, Math.round(d.worked / g * 100)) : 100;
        return `<tr><td><b>${DOW[dt.getDay()]} ${fmtD(dt)}</b>${d.type !== 'work' ? `<div><span class="pill ${d.type}">${TYPE_LABEL[d.type]}</span></div>` : ''}<div class="ohbar"><i class="${df >= 0 ? 'ok' : 'low'}" style="width:${pct}%"></i></div></td>
          <td class="r muted">${g ? hm(g) : '—'}</td><td class="r"><b>${hm(d.worked)}</b></td><td class="r"><b class="${df >= 0 ? 'plus' : 'minus'}">${sgn(df)}</b></td></tr>`; }).join('');
      return `<div class="card ohcard"><h3><span>🎯 Your target ${ib('myHours')}</span><span class="sub">till ${asOf}</span></h3>
        <div class="muted small" style="margin:-4px 0 10px">Compared with the target <b>you</b> set from your office hours for each weekday (Settings → Schedule). For your information only — the office balance above uses ${hm(dailyMin()).replace(' 00m', '')} per working day.</div>
        <div class="stats"><div class="stat"><div class="v">${hm(gT)}</div><div class="k">Your target</div></div><div class="stat"><div class="v">${hm(wT)}</div><div class="k">In office</div></div><div class="stat"><div class="v ${dT >= 0 ? 'plus' : 'minus'}">${sgn(dT)}</div><div class="k">${dT >= 0 ? 'Above your target' : 'Below your target'}</div></div></div>
        <details class="morebox" style="margin-top:6px"><summary>Per day (${ds.length} days)</summary>
          <table class="t dbd oh" style="margin-top:6px"><thead><tr><th>Date</th><th class="r">Your target</th><th class="r">In office</th><th class="r">+ / −</th></tr></thead><tbody>${rows}</tbody></table></details></div>`; })()}
`;
  return html;
}
function attachReport() {

  const f = $('#rcFrom'), t = $('#rcTo');
  if (f) { const upd = () => { if (f.value && t.value && f.value <= t.value) { rep.start = pkey(f.value); rep.end = pkey(t.value); renderReport(); } }; f.onchange = upd; t.onchange = upd; }
}
function renderReport() { const y = scrollY; renderHistory(); window.scrollTo(0, y); }
// ---- Download punch data: first punch in + last punch out per day (never the extra punch outs) ----
let pdlPick = { r: 'month', fmt: 'pdf' };
function punchDlRange(key) {
  const n = new Date(), d0 = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  if (key === 'today') return { start: d0, end: d0 };
  if (key === 'seg') return segOf(n);
  if (key === 'week') return weekOf(n);
  if (key === 'report') return { start: rep.start, end: rep.end };
  if (key === 'custom') { const a = pkey(pdlPick.from || dkey(d0)), b = pkey(pdlPick.to || dkey(d0)); return a <= b ? { start: a, end: b } : { start: b, end: a }; }
  return cycleOf(n);
}
function punchDlModal() {
  const opts = [['today', 'Today (1 day)'], ['week', 'This week'], ...(hasBlocks() ? [['seg', `This ${segLabel()} block`]] : []), ['month', st().payMode === 'days' ? 'This pay period' : 'This month'], ['report', `Report range (${rangeLabel(rep)})`], ['custom', 'Choose dates']];
  if (!opts.some(o => o[0] === pdlPick.r)) pdlPick.r = 'month';
  const r = punchDlRange(pdlPick.r);
  const draw = () => {
    openModal(`<h2>⬇ Download punch data</h2><div class="muted small">For each day: punch in, punch out, worked, required, <b>surplus / deficit</b> (+ more than required, − less), status and note.</div>
      <label class="lbl" style="margin-top:12px">Which days?</label>
      <div class="chips">${opts.map(([k2, l]) => `<button class="chip sm ${pdlPick.r === k2 ? 'on' : ''}" data-pr="${k2}">${esc(l)}</button>`).join('')}</div>
      ${pdlPick.r === 'custom' ? `<div class="grid2" style="margin-top:8px"><input type="date" id="pdFrom" value="${pdlPick.from || dkey(r.start)}"><input type="date" id="pdTo" value="${pdlPick.to || dkey(r.end)}"></div>` : ''}
      <div class="stat" style="margin-top:10px;text-align:left"><div class="k">Range</div><div style="font-size:15px;margin-top:2px"><b>${rangeLabel(punchDlRange(pdlPick.r))}</b></div></div>
      <label class="lbl" style="margin-top:12px">File type</label>
      <div class="chips"><button class="chip sm ${pdlPick.fmt === 'pdf' ? 'on' : ''}" data-pf="pdf">📄 PDF (to print / share)</button><button class="chip sm ${pdlPick.fmt === 'csv' ? 'on' : ''}" data-pf="csv">📊 Excel / CSV</button></div>
      <div class="grid2" style="margin-top:14px"><button class="btn" id="pdNo">Cancel</button><button class="btn primary" id="pdGo">${pdlPick.fmt === 'pdf' ? 'Make PDF' : '⬇ Download'}</button></div>`);
    $$('#sheet [data-pr]').forEach(b => b.onclick = () => { pdlPick.r = b.dataset.pr; draw(); });
    $$('#sheet [data-pf]').forEach(b => b.onclick = () => { pdlPick.fmt = b.dataset.pf; draw(); });
    ['pdFrom', 'pdTo'].forEach(id => { const e = $('#' + id); if (e) e.onchange = () => { pdlPick[id === 'pdFrom' ? 'from' : 'to'] = e.value; draw(); }; });
    $('#pdNo').onclick = closeModal;
    $('#pdGo').onclick = () => { const rg = punchDlRange(pdlPick.r); closeModal(); pdlPick.fmt === 'pdf' ? punchPdf(rg) : punchCsv(rg); };
  };
  draw();
}
const sgn = m => m == null ? '' : `${m >= 0 ? '+' : '−'}${hm(Math.abs(m))}`;
// the numbers behind a punch-data download (finished days = before today, or today after punch out)
function punchSummary(rows, sum) {
  const fin = rows.filter(x => x.done), work = rows.filter(x => x.target > 0), workFin = fin.filter(x => x.target > 0);
  const reqAll = sum.target, reqTill = fin.reduce((a, x) => a + x.target, 0), wTill = fin.reduce((a, x) => a + x.worked, 0), diff = wTill - reqTill;
  const lastFin = fin.length ? fin[fin.length - 1].date : null, left = work.filter(x => !x.done);
  const need = Math.max(0, reqAll - sum.worked), per = left.length ? need / left.length : 0;
  return { perDay: dailyMin(), workAll: work.length, workTill: workFin.length, reqAll, reqTill, wTill, wAll: sum.worked, diff, asOf: lastFin, leftDays: left.length, need, per };
}
const sgnC = m => m == null ? '' : `${m >= 0 ? '+' : '-'}${hmc(Math.abs(m))}`;
function punchRows(rg) {
  const sum = summarize(rg.start, rg.end);
  return { sum, rows: sum.days.map(d => { const r = d.rec || {}, live = S.active && d.key === dkey(new Date(S.active.in));
    const done = d.key < todayKey() || (d.key === todayKey() && r.out && !live);
    return { done, key: d.key, date: d.date, type: d.type, in: r.in ? ts12(r.in) : '', out: r.out && !live ? ts12(r.out) : live ? 'running' : '', worked: d.worked, target: d.target, sur: done && (d.target || d.worked) ? d.worked - d.target : null, note: [reasonOf(d.key), r.note].filter(Boolean).join(' · ') }; }) };
}
async function punchCsv(rg) {
  const { sum, rows } = punchRows(rg);
  const out = [['Date', 'Day', 'Status', 'Punch in', 'Punch out', 'In office (h:mm)', `Required by office (h:mm, ${hmc(dailyMin())}/working day)`, 'Surplus / Deficit (h:mm)', 'Note']];
  rows.forEach(x => out.push([x.key, DOWL[x.date.getDay()], TYPE_LABEL[x.type].replace(/[^\x20-\x7E]/g, '').trim(), x.in, x.out, x.worked ? hmc(x.worked) : '', x.target ? hmc(x.target) : '', sgnC(x.sur), x.note]));
  const tot = rows.reduce((a, x) => a + (x.sur || 0), 0);
  out.push(['TOTAL', '', '', '', '', hmc(sum.worked), hmc(sum.target), sgnC(tot), 'Surplus/Deficit counts finished days only']);
  const P = punchSummary(rows, sum), asOf = P.asOf ? fmtD(P.asOf) : '-';
  out.push([]); out.push(['SUMMARY']);
  [['Required per working day', hmc(P.perDay)], ['Working days in this range', P.workAll], [`Working days till ${asOf}`, P.workTill], ['Required in this range', hmc(P.reqAll)], [`Required till ${asOf}`, hmc(P.reqTill)], [`In office till ${asOf}`, hmc(P.wTill)], [`Surplus / Deficit till ${asOf}`, sgnC(P.diff)], ['Working days left', P.leftDays], ['Still needed in this range', hmc(P.need)], ['Needed per remaining working day', P.leftDays ? hmc(P.per) : '-']].forEach(([a, b]) => out.push([a, '', '', '', '', '', '', String(b), '']));
  const csv = '\ufeff' + out.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const name = `Punch-data-${(st().initial || 'my').replace(/[^A-Za-z0-9]/g, '')}-${dkey(rg.start)}-to-${dkey(rg.end)}-${dlStamp()}.csv`;
  const b64 = btoa(unescape(encodeURIComponent(csv)));
  if (isNative && NT && NT.saveToDownloads) { try { const r = await NT.saveToDownloads({ name, data: b64, mime: 'text/csv' }); return savedBox(r, name, b64, 'text/csv'); } catch { } }
  shareBinary(name, b64, 'text/csv');
}
async function punchPdf(rg) {
  toast('Making PDF…');
  let J; try { J = await loadPdfMaker(); } catch (e) { return toast(e.message || 'PDF error'); }
  const { sum, rows } = punchRows(rg), who = `${st().name || ''}${st().initial ? ' (' + st().initial + ')' : ''}${st().empId ? ' · ID ' + st().empId : ''}`.trim();
  const nowD = new Date(), stamp = `Generated on ${fmtDL(nowD)} at ${ts12(nowD.getTime())}`;
  const q = window.qrcode(0, 'M'); q.addData(`https://github.com/${REPO}/releases/latest/download/FacultyDay.apk`); q.make();
  const ALT = [244, 246, 250], OFF = [236, 253, 245], LEAVE = [254, 243, 199], BLUE = [37, 99, 235];
  const bal = rows.reduce((a, x) => a + (x.sur || 0), 0);
  const build = (fs, compact) => {
    const doc = new J.jsPDF({ unit: 'pt', format: 'a4' }), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), FOOT = 84;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(`Punch in / out - ${who}`, 36, 40);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(90);
    doc.text(`${rangeLabel(rg)}  ·  Required: ${hm(dailyMin()).replace(' 00m', '')} per working day  ·  surplus (+) / deficit (-) = in office minus required`, 36, 56, { maxWidth: W - 72 });
    doc.setTextColor(0);
    let x = 36; doc.setFontSize(8.5); [[[255, 255, 255], 'Working day'], [ALT, 'Working day (alternate row)'], [LEAVE, 'Leave'], [OFF, 'Holiday / weekend']].forEach(([f, l]) => { doc.setFillColor(...f); doc.setDrawColor(190); doc.rect(x, 65, 14, 9, 'FD'); doc.setTextColor(60); doc.text(l, x + 18, 72); x += 18 + doc.getTextWidth(l) + 16; }); doc.setTextColor(0);
    const L1 = v => String(v || '').replace(/[^\x20-\xFF\u2013\u2014\u00B7]/g, '').replace(/\s+/g, ' ').trim(); // PDF fonts: Latin only (no emoji)
    const sg = m => m == null ? '-' : `${m >= 0 ? '+' : '-'}${hm(Math.abs(m))}`;
    const body = rows.map(r => [`${DOW[r.date.getDay()]} ${fmtD(r.date)}`, L1(TYPE_LABEL[r.type]), r.in || '-', r.out || '-', r.worked ? hm(r.worked) : '-', sg(r.sur), L1(r.note)]);
    body.push(['Total', '', '', '', hm(sum.worked), sg(bal), '']);
    const P = punchSummary(rows, sum), asOf = P.asOf ? fmtD(P.asOf) : '-';
    const sm = [['Required per working day', hm(P.perDay), 'Working days in this range', String(P.workAll)],
      ['Required in this range', hm(P.reqAll), `Working days till ${asOf}`, String(P.workTill)],
      [`Required till ${asOf}`, hm(P.reqTill), `In office till ${asOf}`, hm(P.wTill)],
      [`Surplus / Deficit till ${asOf}`, `${P.diff >= 0 ? '+' : '-'}${hm(Math.abs(P.diff))}`, 'Working days left', String(P.leftDays)],
      ['Still needed in this range', hm(P.need), 'Needed per remaining day', P.leftDays ? hm(P.per) : '-']];
    doc.autoTable({ startY: 82, margin: { left: 36, right: 36 }, body: sm, theme: 'grid', styles: { fontSize: Math.min(9, fs), cellPadding: compact ? 1.6 : 3, lineColor: [225, 228, 235], lineWidth: .4 },
      columnStyles: { 0: { fillColor: [241, 245, 249], textColor: 60 }, 1: { fontStyle: 'bold', halign: 'right' }, 2: { fillColor: [241, 245, 249], textColor: 60 }, 3: { fontStyle: 'bold', halign: 'right' } },
      didParseCell: h => { if (h.row.index === 3 && h.column.index === 1) h.cell.styles.textColor = P.diff >= 0 ? [21, 128, 61] : [185, 28, 28]; } });
    doc.autoTable({ startY: doc.lastAutoTable.finalY + 8, margin: { left: 36, right: 36, bottom: FOOT + 8 }, head: [['Date', 'Status', 'Punch in', 'Punch out', 'In office', 'Surplus / Deficit', 'Note']], body,
      styles: { fontSize: fs, cellPadding: compact ? 1.4 : Math.max(2, fs * .35), lineColor: [225, 228, 235], lineWidth: .4, overflow: 'linebreak' }, headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 70, fontStyle: 'bold' }, 1: { cellWidth: 72 }, 2: { cellWidth: 62 }, 3: { cellWidth: 62 }, 4: { cellWidth: 56 }, 5: { cellWidth: 70, fontStyle: 'bold', halign: 'right' } },
      didParseCell: h => { if (h.section !== 'body') return; const r = rows[h.row.index]; if (!r) { h.cell.styles.fontStyle = 'bold'; h.cell.styles.fillColor = [226, 232, 240]; return; }
        h.cell.styles.fillColor = ['cl', 'ml', 'ol'].includes(r.type) ? LEAVE : ['holiday', 'weekend'].includes(r.type) ? OFF : (h.row.index % 2 ? ALT : [255, 255, 255]);
        if (h.column.index === 5 && r.sur != null) h.cell.styles.textColor = r.sur >= 0 ? [21, 128, 61] : [185, 28, 28]; } });
    const y0 = H - FOOT, mc = q.getModuleCount(), size = 60, cell = size / mc;
    doc.setPage(1); doc.setDrawColor(210); doc.setLineWidth(.6); doc.line(36, y0, W - 36, y0);
    doc.setTextColor(60); doc.setFontSize(9); doc.text(stamp, 36, y0 + 16);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...BLUE); doc.text('FacultyDay', 36, y0 + 33);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(60);
    doc.text('Developed by Shovon Mandal, Lecturer, Department of CSE', 36, y0 + 47);
    doc.text('Northern University of Business and Technology Khulna  ·  shovon-mandal.github.io', 36, y0 + 60);
    const qx = W - 36 - size, qy = y0 + 10; doc.setFillColor(0);
    for (let a = 0; a < mc; a++) for (let c = 0; c < mc; c++) if (q.isDark(a, c)) doc.rect(qx + c * cell, qy + a * cell, cell + .05, cell + .05, 'F');
    doc.setFontSize(7.5); doc.text('Scan to download', qx - 6, qy + 26, { align: 'right' }); doc.text('the FacultyDay app', qx - 6, qy + 36, { align: 'right' });
    return doc;
  };
  let doc = null;
  fit: for (const compact of [false, true]) for (let fs = compact ? 7 : 10, lo = compact ? 3 : 6; fs >= lo; fs -= .5) { doc = build(fs, compact); if (doc.internal.getNumberOfPages() === 1) break fit; }
  // a very long custom range may need more pages: keep them all (footer is on page 1)
  pdfViewer(doc.output('datauristring').split(',')[1], `Punch-data-${(st().initial || 'my').replace(/[^A-Za-z0-9]/g, '')}-${dkey(rg.start)}-to-${dkey(rg.end)}`, 'Punch in / out');
}
function exportCsv() {
  const sum = summarize(rep.start, rep.end);
  const rows = [['Date', 'Day', 'Type', 'Reason', 'In-Out', 'In office (h:mm)', 'Counted (h:mm)', 'Target (h:mm)', 'Note']];
  sum.days.forEach(d => rows.push([d.key, DOW[d.date.getDay()], TYPE_LABEL[d.type], d.rec?.reason || '',
    d.rec && d.rec.in && d.rec.out ? `${ts12(d.rec.in)}-${ts12(d.rec.out)}` : '', hmc(d.worked), hmc(d.credit), hmc(d.target), d.rec?.note || '']));
  rows.push(['TOTAL', '', '', '', '', hmc(sum.worked), hmc(sum.credit), hmc(sum.target), '']);
  const csv = rows.map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n');
  shareFile(`office-hours_${dkey(rep.start)}_to_${dkey(rep.end)}.csv`, csv, 'text/csv');
}

// ---- CLASSES ----
const SRC_NOTE = `<div class="srcnote">ⓘ This data is retrieved from the officially shared PDF. To avoid anomalies, please recheck with the main shared file.</div>`;
const BIG_CHECK = `<details class="bigcheck slim"><summary>⚠️ <b>Always match with the main officially shared invigilator list.</b> <span class="chev">Why? ▾</span></summary><span>This app reads the PDF/Excel automatically — mistakes are possible. The official file is final. If you find any mismatch, you can easily fix it with <b>✏️ Edit manually</b>.</span></details>`;
const CLASS_CHECK = () => `<details class="bigcheck slim"><summary>⚠️ <b>Always match with the officially shared class routine.</b> <span class="chev">Why? ▾</span></summary><span>This app reads the PDF automatically — mistakes are possible. The official routine is final. If you find any mismatch, you can easily fix it with <b>✏️ Edit manually</b> below.</span></details>`;
const UPLOAD_NOTE = 'Please upload the latest officially shared file.';
const editMode = { classes: false, duty: false };
// two buttons at the very top of Classes and Exam duty: jump to the teacher list / CR-ACR list (both are cards in Classes)
const listJumpBar = () => {
  const cl = st().classesOn !== false, b = (k, t) => `<button class="btn" data-act="goList" data-k="${k}">${t}</button>`;
  const btns = [cl || S.invig ? b('fac', '👩‍🏫 Teacher list') : '', cl ? b('cr', '👥 CR / ACR list') : ''].filter(Boolean);
  return btns.length ? `<div class="listjump">${btns.join('')}</div>` : '';
};
function goList(kind) {
  if (st().classesOn === false) { dutyView = 'teachers'; dutyQuery = ''; return renderDuty(); } // Classes tab is off: the list inside Exam duty
  if (tab !== 'classes') go('classes');
  setTimeout(() => { // after the cards are folded / unfolded
    const c = $(kind === 'cr' ? '#crCard' : '#facCard'); if (!c) return;
    if (c.classList.contains('closed')) { c.classList.remove('closed'); (st().cz || (st().cz = {}))[c.dataset.cz] = true; save(); }
    let y = 0; for (let e = c; e; e = e.offsetParent) y += e.offsetTop; // not getBoundingClientRect: the card may still be sliding in
    window.scrollTo({ top: y - $('.topbar').offsetHeight - 6, behavior: st().animations === false ? 'auto' : 'smooth' });
  }, 0);
}
let facQuery = '', crAll = false; const selMode = { cr: false, fac: false }; const selected = { cr: new Set(), fac: new Set() };
function renderClasses() {
  if (S.routine) ensureIds();
  const R = S.routine;
  const upd = (R && R.updated) || {};
  const updTxt = k => upd[k] ? `updated ${new Date(upd[k].at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}${upd[k].file ? ' · ' + esc(upd[k].file) : ''}` : (R && R.bundled ? 'built-in Fall 2026' : '');
  header('Classes', R ? `${R.semester || ''} · routine from ${R.effective || '?'}` : 'Upload a routine');
  const byDay = [6, 0, 1, 2, 3, 4, 5].map(d => ({ d, list: S.classes.filter(c => +c.day === d).sort((a, b) => a.start - b.start) })).filter(x => x.list.length);
  const mySecs = [...new Set(S.classes.map(c => `${c.program || 'CSE'}|${c.section}`))].sort();
  const crs = (R && R.crs) || [];
  visible.fac = ((R && R.faculty) || []).filter(f => !facQuery || `${f.name} ${f.initial} ${f.designation} ${f.subject}`.toLowerCase().includes(facQuery.toLowerCase())).map(f => f.id);
  const crSecs = crAll ? [...new Set(crs.map(c => `${c.program}|${c.section}`))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) : mySecs;
  const visCR = crSecs.flatMap(ks => { const [p, s] = ks.split('|'); return crs.filter(c => c.program === p && c.section === s).sort((a, b) => a.role.length - b.role.length); });
  visible.cr = visCR.map(c => c.id);
  const fac = ((R && R.faculty) || []).filter(f => !facQuery || `${f.name} ${f.initial} ${f.designation} ${f.subject}`.toLowerCase().includes(facQuery.toLowerCase()));
  view.innerHTML = `${listJumpBar()}${S.classes.length || (R && R.classes && R.classes.length) ? CLASS_CHECK() : ''}
  ${(R && R.classes && R.classes.length) && st().invigOn && !(S.invig && S.invig.duties && S.invig.duties.length) ? `<div class="card" style="display:flex;gap:10px;align-items:center"><div class="grow"><b>📝 Exam duty</b><div class="muted small">Upload the officially shared invigilator list (PDF or Excel) to get your exam duties.</div></div><button class="btn sm primary" data-act="dutyUpload">Upload</button></div>` : ''}
  <div class="card">
    <div class="grid2">
      <button class="btn primary" data-act="uploadPdf">📄 Upload PDF</button>
      <button class="btn ${editMode.classes ? 'primary' : ''}" data-act="toggleEdit" data-k="classes">${editMode.classes ? '✓ Done editing' : '✏️ Edit manually'}</button>
      <button class="btn" data-act="calAdd" ${S.classes.length ? '' : 'disabled'}>📅 Add all to Calendar</button>
      <button class="btn" data-act="pdfMine" data-from="classes" ${S.classes.length ? '' : 'disabled'}>📄 Download PDF</button>
      <button class="btn" data-act="saveCRs" ${crs.length && S.classes.length ? '' : 'disabled'}>👥 Save my CR/ACR</button>
    </div>
    <div class="banner" style="margin:10px 0 0;font-weight:600">📄 ${UPLOAD_NOTE}</div>
    ${editMode.classes ? '<div class="banner" style="margin:8px 0 0;background:var(--primary-soft);color:var(--primary)">✏️ Edit mode: tap ✎ on any class, teacher or CR/ACR to change or delete it. ＋ buttons add new ones.</div>' : ''}
    <p class="muted small" style="margin:10px 0 0">${ib('classButtons')} Only the parts found in the PDF (routine / teacher list / CR-ACR list) are updated — the latest upload is used. <b>${esc(st().initial || '?')}</b> = your initial. ${updTxt('classes') ? `Routine: ${updTxt('classes')}.` : ''} Notifications ${st().notifyMins.join(' & ')} min before each class.</p>
  </div>
  <div class="card">
    <h3><span>My weekly routine ${ib('routine')}</span><span class="sub">${S.classes.length} classes</span></h3>
    ${routineDateHTML()}
    ${editMode.classes ? '<button class="btn sm primary" data-act="addClass" style="margin-bottom:8px">＋ Add class</button>' : ''}
    ${byDay.length ? byDay.map(x => `<div class="daytitle">${DOWL[x.d]}</div>${x.list.map(c => classCard(c, { edit: editMode.classes, dow: x.d })).join('')}`).join('') + SRC_NOTE : needRoutine('classes')}
  </div>
  <div class="card" id="crCard"><h3><span>CR / ACR ${ib('crs')}</span><span class="sub">${updTxt('crs')}</span></h3>
    <div class="chips" style="margin-bottom:6px"><button class="chip sm ${!crAll ? 'on' : ''}" data-act="crMode" data-v="0">My sections</button><button class="chip sm ${crAll ? 'on' : ''}" data-act="crMode" data-v="1">All sections (${crs.length})</button></div>
    ${bulkBar('cr', visCR.length)}
    ${visCR.map(c => personRow(`${c.role} · ${c.program} ${c.section}`, c.name || c.role, c.phone, 'cr', c.id)).join('') || (crs.length ? '<div class="empty">No CR/ACR for your sections</div>' : needRoutine('crs'))}
    ${crs.length ? SRC_NOTE : ''}
    <div class="grid2" style="margin-top:8px"><button class="btn sm" data-act="addPerson" data-kind="cr">＋ Add CR/ACR</button>${crs.length ? '<button class="btn sm" data-act="uploadPdf" data-part="crs">📄 Upload CR/ACR list</button>' : ''}</div>
  </div>
  <div class="card" id="facCard">
    <h3><span>Teachers (${(R && R.faculty || []).length}) ${ib('teachers')}</span><span class="sub">${updTxt('faculty')}</span></h3>
    ${R && R.faculty && R.faculty.length ? `<input id="facQ" placeholder="Search name / initial" value="${esc(facQuery)}">
    ${bulkBar('fac', fac.length)}
    <div style="margin-top:6px">${fac.map(f => personRow(`${f.initial || '—'} · ${f.designation || ''}${f.subject ? ' · ' + f.subject : ''}`, f.name, f.phone, 'fac', f.id, f.initial)).join('')}</div>${SRC_NOTE}
` : needRoutine('faculty')}
    <div class="grid2" style="margin-top:8px"><button class="btn sm" data-act="addPerson" data-kind="fac">＋ Add teacher</button>${R && R.faculty && R.faculty.length ? '<button class="btn sm" data-act="uploadPdf" data-part="faculty">📄 Upload teacher list</button>' : ''}</div>
  </div>
  ${S.calendarIds.length ? `<div class="card"><div class="row between"><span class="muted small">${S.calendarIds.length} class events in your calendar</span><button class="btn sm" data-act="calRemove">Remove from Calendar</button></div></div>` : ''}`;
  $$('[data-sel]').forEach(cb => cb.onchange = () => { const set = selected[cb.dataset.sel]; cb.checked ? set.add(cb.value) : set.delete(cb.value); renderClasses(); });
  const q = $('#facQ'); if (q) q.oninput = () => { facQuery = q.value; const pos = q.selectionStart; renderClasses(); const n = $('#facQ'); n.focus(); n.setSelectionRange(pos, pos); };
}
const visible = { cr: [], fac: [] };
function bulkBar(kind, n) {
  const sm = selMode[kind], k = selected[kind].size;
  if (!n) return '';
  return sm ? `<div class="row wrap" style="gap:6px;margin:6px 0"><button class="btn sm" data-act="selAll" data-kind="${kind}">${k === n ? 'Unselect all' : 'Select all'}</button><button class="btn sm primary" data-act="saveSel" data-kind="${kind}" ${k ? '' : 'disabled'}>👥 Save selected (${k})</button><button class="btn sm ghost" data-act="selMode" data-kind="${kind}">Cancel</button></div>`
    : `<div class="row wrap" style="gap:6px;margin:6px 0"><button class="btn sm primary" data-act="saveShown" data-kind="${kind}">👥 Save all ${n} to Contacts</button><button class="btn sm" data-act="selMode" data-kind="${kind}">☑ Select</button></div>`;
}
function personRow(sub, name, phone, kind, id, av) {
  if (selMode[kind]) return `<label class="li" style="cursor:pointer"><input type="checkbox" data-sel="${kind}" value="${esc(id)}" ${selected[kind].has(id) ? 'checked' : ''} ${phone ? '' : 'disabled'} style="width:22px;height:22px;flex:none"><div class="grow"><b>${esc(name)}</b><span>${esc(sub)} · ${esc(phone || 'no number')}</span></div></label>`;
  const po = S.routine && [...(S.routine.faculty || []), ...(S.routine.crs || [])].find(x => x.id === id);
  return `<div class="li"><div class="avatar">${esc((av || name || '?').slice(0, 4))}</div><div class="grow"${kind === 'fac' ? ' ' + profAttr(av, id) : ''}><b>${esc(name)}</b>${manFlag(po)}<span>${esc(sub)} · ${esc(phone || 'no number')}</span></div>
    ${phone ? `<button class="call cr" data-act="dial" data-num="${esc(phone)}">📞</button><button class="call" data-act="saveOne" data-kind="${kind}" data-key="${esc(id)}">＋👤</button>` : ''}${editMode.classes ? `<button class="call" data-act="editPerson" data-kind="${kind}" data-key="${esc(id)}">✎</button>` : ''}</div>`;
}

function classForm(c) {
  const isNew = !c; c = c || { id: uid(), day: new Date().getDay(), start: 510, end: 570, room: '', section: '', course: '', program: 'CSE', source: 'manual' };
  openModal(`<h2>${isNew ? 'Add class' : 'Edit class'}</h2>
    <label class="lbl">Day</label><select id="cDay">${[6, 0, 1, 2, 3, 4, 5].map(d => `<option value="${d}" ${+c.day === d ? 'selected' : ''}>${DOWL[d]}</option>`).join('')}</select>
    <div class="grid2"><div><label class="lbl">Start</label><input type="time" id="cStart" value="${m2t(c.start)}"></div><div><label class="lbl">End</label><input type="time" id="cEnd" value="${m2t(c.end)}"></div></div>
    <div class="grid2"><div><label class="lbl">Room</label><input id="cRoom" value="${esc(c.room)}" placeholder="205"></div><div><label class="lbl">Section</label><input id="cSec" data-upper autocapitalize="characters" autocorrect="off" spellcheck="false" value="${esc(c.section)}" placeholder="4B"></div></div>
    <div class="grid2"><div><label class="lbl">Course code</label><input id="cCourse" value="${esc(c.course)}" placeholder="CSE 2217"></div><div><label class="lbl">Program</label><select id="cProg"><option ${c.program === 'CSE' ? 'selected' : ''}>CSE</option><option ${c.program === 'ECSE' ? 'selected' : ''}>ECSE</option></select></div></div>
    <div class="grid2" style="margin-top:14px">${isNew ? '<button class="btn" id="cCancel">Cancel</button>' : '<button class="btn bad" id="cDel">Delete</button>'}<button class="btn primary" id="cSave">Save</button></div>`);
  if ($('#cCancel')) $('#cCancel').onclick = closeModal;
  if ($('#cDel')) $('#cDel').onclick = () => { S.classes = S.classes.filter(x => x.id !== c.id); save(); closeModal(); render(); scheduleClassNotifications(); };
  $('#cSave').onclick = () => {
    const n = { ...c, day: +$('#cDay').value, start: t2m($('#cStart').value), end: t2m($('#cEnd').value), room: $('#cRoom').value.trim(), section: $('#cSec').value.trim().toUpperCase(), course: $('#cCourse').value.trim().toUpperCase(), program: $('#cProg').value };
    if (n.start == null || n.end == null || !n.section) return toast('Enter time and section');
    if (!isNew && c.source !== 'manual') n.edited = true;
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
async function uploadPdf(prefer) {
  const f = await pickFile('application/pdf,.pdf');
  if (!f) return;
  toast('Reading PDF…', 5000);
  let parsed;
  try {
    const lib = await loadPdfJs();
    const doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
    parsed = await RoutineParser.parseRoutinePdf(doc);
  } catch (e) { console.error(e); return toast('Could not read PDF: ' + e.message, 4000); }
  if (!parsed.faculty.length && (prefer === 'faculty' || (!parsed.classes.length && !parsed.crs.length))) {
    try { const P = await loadInvigParser(); const fm = P.pdfItemsToFaculty(await pdfItemsAll(await f.arrayBuffer())) || {};
      parsed.faculty = Object.values(fm).map(x => ({ name: x.name || '', initial: (x.initial || '').toUpperCase(), designation: x.designation || '', subject: x.subject || '', phone: (x.phones || [])[0] || '', email: x.email || '' })).filter(x => x.name || x.initial); } catch { }
  }
  const has = { classes: parsed.classes.length > 0, faculty: parsed.faculty.length > 0, crs: parsed.crs.length > 0 };
  if (!has.classes && !has.faculty && !has.crs) return toast('No routine / teacher list / CR list found in this PDF', 4000);
  const use = { ...has };
  if (prefer && has[prefer]) { for (const k in use) use[k] = k === prefer; }
  const R0 = S.routine || {};
  const facShort = has.faculty && prefer !== 'faculty' && facIncomplete(parsed.faculty.length); if (facShort) use.faculty = false;
  const facForPick = has.faculty && !facShort ? parsed.faculty : (R0.faculty || []);
  let ini = st().initial;
  if (!ini && st().name) { const m = facForPick.find(x => x.name.toLowerCase().replace(/\W/g, '') === st().name.toLowerCase().replace(/\W/g, '')); if (m) ini = m.initial; }
  const counts = {}; parsed.classes.forEach(c => counts[c.teacher] = (counts[c.teacher] || 0) + 1);
  const opts = Object.keys(counts).filter(Boolean).map(i => ({ initial: i, name: (facForPick.find(x => x.initial === i) || {}).name || i })).sort((a, b) => a.name.localeCompare(b.name));
  const drawPrev = () => {
    const mine = parsed.classes.filter(c => c.teacher === ini);
    const part = (k, label, n, old) => has[k] ? `<label class="switch" style="padding:6px 0"><span><b>${label}</b> <span class="muted small">${n} found${k === 'faculty' && facShort && !use[k] ? ` · looks incomplete, previous ${old} kept` : old != null ? ` · replaces ${old}` : ''}</span></span><input type="checkbox" data-use="${k}" ${use[k] ? 'checked' : ''}></label>` : `<div class="muted small" style="padding:4px 0">${label}: not in this PDF — previous one is kept</div>`;
    openModal(`<h2>PDF found ✓</h2>
      <div class="muted small">${esc(f.name)}${parsed.semester ? ' · ' + esc(parsed.semester) : ''}${parsed.effective ? ' · effective ' + esc(parsed.effective) : ''}</div>
      <div style="margin-top:8px">
        ${part('classes', 'Class routine', `${parsed.classes.length} classes`, R0.classes ? R0.classes.length : null)}
        ${part('faculty', 'Teacher list', parsed.faculty.length, R0.faculty ? R0.faculty.length : null)}
        ${part('crs', 'CR / ACR list', parsed.crs.length, R0.crs ? R0.crs.length : null)}
      </div>
      ${has.classes && use.classes ? `<label class="lbl">Teacher (your initial)</label>
      <select id="pIni"><option value="">— select —</option>${opts.map(o => `<option value="${esc(o.initial)}" ${o.initial === ini ? 'selected' : ''}>${esc(o.name)} (${esc(o.initial)}) · ${counts[o.initial]}</option>`).join('')}</select>
      <div style="margin-top:10px;max-height:30vh;overflow:auto">${mine.length ? mine.map(c => `<div class="li"><div class="avatar">${DOW[c.day]}</div><div class="grow"><b>Room ${esc(c.room)} · Sec ${esc(c.section)}</b><span>${m12(c.start)}–${m12(c.end)} · ${esc(c.course)}${c.program === 'ECSE' ? ' · ECSE' : ''}</span></div></div>`).join('') : '<div class="empty">Select an initial</div>'}</div>` : ''}
      <div class="grid2" style="margin-top:14px"><button class="btn" id="pCancel">Cancel</button><button class="btn primary" id="pOk" ${(use.classes && !ini) || !(use.classes || use.faculty || use.crs) ? 'disabled' : ''}>Update</button></div>
      <div class="banner" style="margin-top:10px">📄 ${UPLOAD_NOTE} After importing, recheck with the main shared file to avoid anomalies.</div>
      <p class="muted small">Only the checked parts are updated. Manual edits in those parts are replaced by the new upload.</p>`);
    $$('#sheet [data-use]').forEach(c => c.onchange = () => { use[c.dataset.use] = c.checked; drawPrev(); });
    if ($('#pIni')) $('#pIni').onchange = e => { ini = e.target.value; drawPrev(); };
    $('#pCancel').onclick = closeModal;
    $('#pOk').onclick = () => {
      const R = ensureRoutine(); const stamp = { at: Date.now(), file: f.name };
      R.bundled = false;
      if (use.faculty) { R.faculty = parsed.faculty; R.updated.faculty = stamp; }
      if (use.crs) { R.crs = parsed.crs; R.updated.crs = stamp; }
      if (parsed.semester && (use.classes || use.crs)) { R.semester = parsed.semester; st().semester = parsed.semester; }
      let n = null;
      if (use.classes) {
        R.classes = parsed.classes; R.effective = parsed.effective; R.updated.classes = stamp;
        st().initial = ini; const me = R.faculty.find(x => x.initial === ini); if (me && !st().name) st().name = me.name;
        n = reapplyInitial();
      }
      ensureIds(); save(); closeModal(); render(); scheduleClassNotifications();
      toast(['✓ Updated', use.classes ? `${n} classes` : '', use.faculty ? `${parsed.faculty.length} teachers` : '', use.crs ? `${parsed.crs.length} CR/ACR` : ''].filter(Boolean).join(' · '), 3500);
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
  if (!isNative || !NT) return toast('Calendar works only in the Android app');
  const endDefault = dkey(addDays(new Date(), 120));
  openModal(`<h2>Add classes to Calendar</h2><p class="muted small">Each class is added to your phone calendar as a weekly repeating event with reminders ${st().notifyMins.join(' & ')} min before. Previously added events are replaced.</p>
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
      S.calendarIds = r.ids || []; save(); render(); toast(`📅 ${S.calendarIds.length} classes added to calendar`, 3500);
    } catch (e) { toast(e.message || 'Calendar error', 4000); }
  };
}
async function calRemove() {
  if (!(await confirmBox('Remove from Calendar?', `${S.calendarIds.length} class events will be removed from the calendar.`, 'Remove', true))) return;
  const r = await safe(() => NT.removeCalendarEvents({ ids: S.calendarIds }));
  S.calendarIds = []; save(); render(); toast(`Removed ${r ? r.removed : 0}`);
}

// People (teachers / CR-ACR) — always the last upload, editable by hand
function ensureRoutine() { if (!S.routine) S.routine = { semester: st().semester || '', effective: '', faculty: [], crs: [], classes: [], updated: {} }; S.routine.updated = S.routine.updated || {}; S.routine.faculty = S.routine.faculty || []; S.routine.crs = S.routine.crs || []; return S.routine; }
function ensureIds() { const R = ensureRoutine(); R.faculty.forEach(f => f.id = f.id || uid()); R.crs.forEach(c => c.id = c.id || uid()); }
function personForm(kind, id) {
  const R = ensureRoutine(); const list = kind === 'fac' ? R.faculty : R.crs;
  const isNew = !id; const p = isNew ? (kind === 'fac' ? { id: uid(), name: '', initial: '', designation: 'Lecturer', subject: 'CSE', phone: '', email: '' } : { id: uid(), program: 'CSE', section: '', role: 'CR', name: '', studentId: '', phone: '', email: '' }) : { ...list.find(x => x.id === id) };
  const f = (k, l, ph = '', type = 'text') => `<label class="lbl">${l}</label><input id="pf_${k}" type="${type}"${k === 'initial' || k === 'section' ? ' data-upper autocapitalize="characters" autocorrect="off" spellcheck="false"' : ''} value="${esc(p[k] || '')}" placeholder="${ph}">`;
  openModal(`<h2>${isNew ? 'Add' : 'Edit'} ${kind === 'fac' ? 'teacher' : 'CR / ACR'}</h2>
    ${kind === 'fac' ? `${f('name', 'Name', 'Shovon Mandal')}<div class="grid2"><div>${f('initial', 'Initial', 'SM')}</div><div>${f('subject', 'Subject', 'CSE')}</div></div>${f('designation', 'Designation', 'Lecturer')}`
      : `<div class="grid3"><div><label class="lbl">Program</label><select id="pf_program">${['CSE', 'ECSE'].map(x => `<option ${p.program === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div><div>${f('section', 'Section', '4B')}</div><div><label class="lbl">Role</label><select id="pf_role">${['CR', 'ACR'].map(x => `<option ${p.role === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>${f('name', 'Name')}${f('studentId', 'Student ID')}`}
    ${f('phone', 'Phone', '01XXXXXXXXX', 'tel')}${f('email', 'Email', '', 'email')}
    <div class="grid2" style="margin-top:14px">${isNew ? '<button class="btn" id="pfCancel">Cancel</button>' : '<button class="btn bad" id="pfDel">Delete</button>'}<button class="btn primary" id="pfSave">Save</button></div>`);
  if ($('#pfCancel')) $('#pfCancel').onclick = closeModal;
  if ($('#pfDel')) $('#pfDel').onclick = async () => { closeModal(); if (await confirmBox('Delete?', esc(p.name || p.role), 'Delete', true)) { if (kind === 'fac') R.faculty = R.faculty.filter(x => x.id !== p.id); else R.crs = R.crs.filter(x => x.id !== p.id); save(); render(); } };
  $('#pfSave').onclick = () => {
    $$('#sheet [id^=pf_]').forEach(i => { p[i.id.slice(3)] = i.value.trim(); });
    if (p.section) p.section = p.section.toUpperCase(); if (p.initial) p.initial = p.initial.toUpperCase();
    p.phone = (p.phone || '').replace(/[^\d+]/g, '');
    if (!p.name && kind === 'fac') return toast('Enter a name');
    if (kind === 'cr' && !p.section) return toast('Enter a section');
    if (isNew) p.manual = true; else p.edited = true;
    const arr = kind === 'fac' ? R.faculty : R.crs; const i = arr.findIndex(x => x.id === p.id);
    if (i >= 0) arr[i] = p; else arr.push(p);
    save(); closeModal(); render(); toast('Saved ✓');
  };
}

// Contacts
const sem = () => st().semester || (S.routine && S.routine.semester) || '';
function contactForFac(f) { return { name: `${f.name}${f.initial ? ` (${f.initial})` : ''} NUBTK`, phone: f.phone, email: f.email, note: `${f.designation || ''} ${f.subject || ''}`.trim() }; }
function contactForCR(c) { return { name: `${c.name || c.role} ${c.role} ${c.program} ${c.section} ${sem()} NUBTK`.replace(/\s+/g, ' '), phone: c.phone, email: c.email, note: `Student ID ${c.studentId || ''}` }; }
async function saveContacts(list, what) {
  list = list.filter(x => x.phone);
  if (!list.length) return toast('No phone numbers');
  if (!isNative || !NT) return toast('Contacts work only in the Android app');
  if (!(await confirmBox('Save to Contacts', `${list.length} ${what} contact(s) will be saved to the "${esc(st().contactGroup)}" group.<br><span class="small">e.g. ${esc(list[0].name)}</span>`, 'Save'))) return;
  try {
    toast(`Saving ${list.length} contacts…`, 20000);
    const r = await NT.saveContacts({ contacts: list, group: st().contactGroup || 'NUBTK' });
    toast(`✓ ${r.saved} new${r.merged ? ` · ${r.merged} merged with existing` : ''}${r.skipped ? ` · ${r.skipped} already saved` : ''} · group ${r.group}`, 4500);
  } catch (e) { toast(e.message || 'Contacts error', 4000); }
}
function myCRs() {
  const secs = new Set(S.classes.map(c => `${c.program || 'CSE'}|${c.section}`));
  return ((S.routine && S.routine.crs) || []).filter(c => secs.has(`${c.program}|${c.section}`));
}

// ---- SETTINGS ----
function periodSettingsHTML(s) {
  const pm = s.payMode === 'days' ? (+s.payDays === 1 ? 'p1' : 'p7') : (+s.cycleStart === 26 && +s.cycleEnd === 25 ? 'pm' : 'pmc');
  const half = ((s.cycleStart - 1 + 15) % 30) + 1;
  const sm = s.segMode === 'none' ? 'none' : s.segMode === 'every' ? 's7' : s.segMode === 'custom' ? 'sd' : s.segMode === 'days' ? ((s.segStarts || []).length === 1 && +s.segStarts[0] === half ? 's15' : 'sd') : 'def';
  const c = cycleOf(new Date()), g = segsOf(c);
  const chip = (act, v, cur, l) => `<button class="chip sm ${cur === v ? 'on' : ''}" data-act="${act}" data-v="${v}">${l}</button>`;
  return `<div class="stat" style="text-align:left;margin:10px 0">
    <div class="k" style="margin-bottom:6px">📅 Pay period</div>
    <div class="chips">${chip('payPreset', 'pm', pm, 'Monthly 26 → 25')}${chip('payPreset', 'pmc', pm, 'Choose start & end day')}${chip('payPreset', 'p7', pm, 'Weekly')}${chip('payPreset', 'p1', pm, 'Daily')}</div>
    ${s.payMode !== 'days' ? `<div class="grid2"><div><label class="lbl">Month starts on day</label><input type="number" id="sCS" min="1" max="31" value="${s.cycleStart}"></div>
      <div><label class="lbl">Month ends on day</label><input type="number" id="sCE" min="1" max="31" value="${s.cycleEnd}"></div></div>`
      : ''}
    <div class="muted small" style="margin-top:6px">Current pay period: <b>${rangeLabel(c)}</b> · ${daysTxt(c)}</div>
    <div class="k" style="margin:12px 0 6px">🧩 Blocks inside the pay period</div>
    ${s.payMode === 'days' ? '<div class="muted small">Blocks are for monthly pay periods.</div>' : `<div class="chips">${chip('segPreset', 'def', sm, `3 blocks (${pad(s.cycleStart)}, ${pad(((s.cycleStart - 1 + 10) % 30) + 1)}, ${pad(((s.cycleStart - 1 + 20) % 30) + 1)})`)}${chip('segPreset', 's15', sm, `2 blocks (${pad(s.cycleStart)}, ${pad(half)})`)}${chip('segPreset', 's7', sm, 'Weekly blocks')}${chip('segPreset', 'sd', sm, '✏️ Set blocks manually')}${chip('segPreset', 'none', sm, 'No blocks')}</div>`}
    ${sm === 'sd' ? `<div style="margin-top:8px">${(s.segBlocks || []).map((b, i) => `<div class="row" style="gap:6px;margin-bottom:6px;align-items:center"><b class="small" style="width:58px">Block ${i + 1}</b>
        <input type="number" min="1" max="31" data-blk="${i}" data-f="s" value="${b.s}" style="width:70px;padding:8px" placeholder="Start"><span class="small muted">to</span>
        <input type="number" min="1" max="31" data-blk="${i}" data-f="e" value="${b.e}" style="width:70px;padding:8px" placeholder="End">
        <button class="call" data-act="blkDel" data-i="${i}" title="Delete">✕</button></div>`).join('')}
      <div class="muted small" style="margin-bottom:6px">Day of the month: start day → end day (e.g. 26 → 5).</div>
      <button class="btn sm" data-act="blkAdd">＋ Add block</button></div>` : ''}
    ${g.length > 1 ? `<div style="margin-top:6px">${g.map(x => `<div class="row between small" style="padding:2px 0"><span>${fmtD(x.start)} – ${fmtD(x.end)}</span><span class="muted">${daysTxt(x)}</span></div>`).join('')}</div>` : ''}
  </div>`;
}
// ---- Settings: groups, a short "what's inside" line on each card, and your own order ----
const SET_GROUPS = [['top', '⭐ Most used'], ['phone', '📱 Phone, alerts & backup'], ['look', '🎨 Look & help'], ['more', '⚙️ More']];
const SET_DEFAULT = { top: ['profile', 'documents', 'features', 'job-settings', 'schedule-target', 'leave-per-year', 'leave-form', 'holiday-list', 'notifications'], phone: ['widget-shortcuts', 'notification-bar-now-next', 'permissions', 'backup-restore'], look: ['text-size', 'animations', 'tutorial'], more: ['manual-changes', 'share-this-app'] };
const SET_DESC = {
  'profile': 'Name, initial, designation, department, employee ID', 'documents': 'Certificates, letters, NID and other papers', 'job-settings': 'Office hours a day / week, weekend, pay month',
  'schedule-target': 'Your own office time for each weekday', 'leave-per-year': 'CL / ML quota and when the leave year starts', 'leave-form': 'NUBTK form, or upload your own Word form',
  'holiday-list': 'Add holidays one by one or paste many', 'notifications': 'Class, exam / class end, punch, night and month-end reminders',
  'widget-shortcuts': 'Home-screen widget, timer in the notification bar', 'notification-bar-now-next': 'What the notification bar and the Now / Next boxes show', 'permissions': 'Notifications, exact alarm, battery saver',
  'backup-restore': 'Auto backup, Google Drive, save to file, restore on a new phone', 'text-size': 'Make all text smaller or bigger',
  'animations': 'Page animations on / off and their style', 'tutorial': 'Step-by-step tours and the ? help button',
  'features': 'Turn the Classes and Exam Duty tabs on / off', 'manual-changes': 'Show the "Added manually" / "Edited" tags',
  'share-this-app': 'Send the download link to colleagues' };
let setReorder = false;
function setLayout() {
  const L = st().setLayout && typeof st().setLayout === 'object' ? st().setLayout : SET_DEFAULT, out = {};
  SET_GROUPS.forEach(([g]) => out[g] = (L[g] || []).slice());
  return out;
}
function organizeSettings() {
  const cards = {}, list = $$('#view > .card').filter(c => !c.dataset.nocz && !c.classList.contains('updcard'));
  list.forEach(c => { const sp = c.querySelector(':scope > h3 > span'); if (!sp) return; const sl = czSlug(sp.textContent), k = sl.replace(/-i$/, ''); c.dataset.cz = 'settings:' + sl; c.dataset.sk = k; cards[k] = c; });
  const L = setLayout(), placed = new Set(Object.values(L).flat());
  Object.keys(cards).forEach(k => { if (!placed.has(k)) L.more.push(k); });
  const anchor = $('#view > .card[data-nocz]'), parent = $('#view');
  const bar = document.createElement('div'); bar.className = 'setbar';
  bar.innerHTML = setReorder ? `<span class="small"><b>Reorder:</b> ▲ ▼ move a setting, ⭐ puts it in Most used</span><span class="row" style="gap:6px"><button class="btn sm ghost" data-act="setReset">Reset</button><button class="btn sm primary" data-act="setReorder">✓ Done</button></span>`
    : `<span class="muted small">Tap a setting to open it</span><button class="btn sm" data-act="setReorder">↕ Reorder</button>`;
  parent.insertBefore(bar, anchor);
  SET_GROUPS.forEach(([g, title]) => {
    const ks = L[g].filter(k => cards[k]); if (!ks.length && !setReorder) return;
    const h = document.createElement('div'); h.className = 'setgrp'; h.textContent = title; parent.insertBefore(h, anchor);
    if (!ks.length) { const e = document.createElement('div'); e.className = 'muted small setempty'; e.textContent = 'Empty — move a setting here with ▲ ▼'; parent.insertBefore(e, anchor); }
    ks.forEach((k, i) => {
      const c = cards[k]; parent.insertBefore(c, anchor);
      if (!c.querySelector(':scope > .cardsave') && c.querySelector('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select') && ![...c.querySelectorAll('button')].some(b => /^\W*save\b/i.test(b.textContent.trim()))) { const sb = document.createElement('button'); sb.className = 'btn sm block cardsave'; sb.dataset.act = 'cardSave'; sb.style.marginTop = '10px'; sb.textContent = '💾 Save'; c.appendChild(sb); }
      if (SET_DESC[k] && !c.querySelector(':scope > .setdesc')) { const d = document.createElement('div'); d.className = 'setdesc'; d.textContent = SET_DESC[k]; c.querySelector(':scope > h3').after(d); }
      if (setReorder) { const m = document.createElement('div'); m.className = 'setmv';
        m.innerHTML = `<button class="btn sm" data-act="setMv" data-k="${k}" data-d="-1">▲</button><button class="btn sm" data-act="setMv" data-k="${k}" data-d="1">▼</button><button class="btn sm ${g === 'top' ? 'primary' : ''}" data-act="setStar" data-k="${k}">${g === 'top' ? '⭐ In Most used' : '☆ Most used'}</button>`;
        const ds = c.querySelector(':scope > .setdesc'); (ds || c.querySelector(':scope > h3')).after(m); c.classList.add('reord'); }
    });
  });
}
function setMove(k, dir) {
  const L = setLayout(), G = SET_GROUPS.map(x => x[0]);
  let gi = G.findIndex(g => L[g].includes(k)); if (gi < 0) { L.more.push(k); gi = G.length - 1; }
  const arr = L[G[gi]], i = arr.indexOf(k), j = i + dir;
  if (j >= 0 && j < arr.length) { [arr[i], arr[j]] = [arr[j], arr[i]]; }
  else if (dir < 0 && gi > 0) { arr.splice(i, 1); L[G[gi - 1]].push(k); }
  else if (dir > 0 && gi < G.length - 1) { arr.splice(i, 1); L[G[gi + 1]].unshift(k); }
  st().setLayout = L; save();
}
function setStar(k) {
  const L = setLayout(), G = SET_GROUPS.map(x => x[0]);
  G.forEach(g => { L[g] = L[g].filter(x => x !== k); });
  if ((setLayout().top || []).includes(k)) { const home = G.find(g => g !== 'top' && SET_DEFAULT[g].includes(k)) || 'more'; L[home].unshift(k); }
  else L.top.push(k);
  st().setLayout = L; save();
}
// ---- Settings search: finds a setting by its title, by what is written in it, or by these other words for it (English / Bangla) ----
const SET_WORDS = {
  'user-guide': 'manual help pdf how to tutorial bangla english গাইড সাহায্য নিয়ম', 'app-update': 'new version upgrade download install latest আপডেট নতুন ভার্সন',
  'profile': 'teacher photo picture id card নাম প্রোফাইল পদবি আইডি কার্ড ছবি', 'documents': 'certificate paper file pdf nid passport letter photo group ডকুমেন্ট কাগজ সার্টিফিকেট ফাইল', 'job-settings': 'salary pay period month cycle block week percent off day friday অফিস সময় ঘণ্টা মাস সাপ্তাহিক ছুটি বেতন',
  'schedule-target': 'office time start end hours weekday routine অফিস সময় শুরু শেষ', 'leave-per-year': 'casual medical sick vacation quota ছুটি বছর', 'leave-form': 'application docx word template ছুটি আবেদন ফর্ম',
  'holiday-list': 'vacation off day calendar festival ছুটি বন্ধ', 'notifications': 'alert alarm reminder sound summary minutes contact group নোটিফিকেশন এলার্ম রিমাইন্ডার',
  'widget-shortcuts': 'home screen icon timer punch উইজেট টাইমার', 'notification-bar-now-next': 'timer status bar নোটিফিকেশন বার', 'permissions': 'allow alarm battery autostart পারমিশন অনুমতি ব্যাটারি',
  'backup-restore': 'save data google drive limit space mb gb size login gmail account cloud whatsapp export import reset delete new phone recover ব্যাকআপ ডাটা মুছে ফেরত', 'text-size': 'font big small large zoom letter লেখা বড় ছোট',
  'animations': 'motion effect speed swipe opening style slide এনিমেশন', 'tutorial': 'help tour question how to use শেখা সাহায্য', 'features': 'classes exam duty tab invigilation hide show ক্লাস পরীক্ষা ডিউটি',
  'manual-changes': 'edited added tag label', 'share-this-app': 'send link colleague invite friend শেয়ার লিংক', 'app': 'offline privacy about data'
};
let setQ = '';
const setNorm = t => String(t || '').normalize('NFC').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{M}\p{N}%]+/gu, ' ').trim();
// each word typed must begin a word of the text ("holidays" also finds "holiday")
const setHas = (hay, w) => (' ' + hay).includes(' ' + w) || (w.length > 3 && w.endsWith('s') && (' ' + hay).includes(' ' + w.slice(0, -1)));
const setText = (el, drop) => { const c = el.cloneNode(true); c.querySelectorAll('.info-i, .pill, .sub, .ripple' + (drop || '')).forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); };
function setIndex() {
  const out = [];
  $$('#view > .card').forEach(card => {
    const h = card.querySelector(':scope > h3 > span') || card.querySelector('b'); if (!h) return;
    const title = setText(h), k = czSlug(title), desc = SET_DESC[k] || '', items = [];
    const main = { card, el: card, title, desc, hay: setNorm(`${title} ${desc} ${SET_WORDS[k] || ''}`) };
    card.querySelectorAll('.switch, .lbl, .k, summary, button, .chips, .row > .grow.small').forEach(el => {
      if (el.matches('.info-i, .chip, .cardsave, .call') || el.closest('.setmv') || (el.tagName !== 'BUTTON' && el.parentElement.closest('.switch'))) return;
      if (el.matches('.chips')) { const p = el.previousElementSibling, it = p && items.find(x => x.el === p) || main; it.hay += ' ' + setNorm([...el.children].map(c => c.textContent).join(' ')); return; }
      const b = el.matches('.switch') && el.querySelector('b'), t = b ? setText(b) : setText(el); if (!t) return;
      items.push({ card, el, title: t, desc: title, hay: setNorm(setText(el)) });
    });
    out.push(main, ...items);
  });
  out.push({ el: $('#themeBtn'), title: '🌗 Light / dark theme', desc: 'The button at the top right', hay: setNorm('light dark night auto theme mode colour color black থিম ডার্ক রং') });
  return out;
}
function setFind(q) {
  const ws = setNorm(q).split(' ').filter(Boolean); if (!ws.length) return [];
  const score = x => {
    const t = setNorm(x.title), own = ws.filter(w => setHas(x.hay, w)).length; if (!own) return 0;
    if (own < ws.length && !(x.card && x.el !== x.card && ws.every(w => setHas(x.hay + ' ' + setNorm(x.desc), w)))) return 0;
    return (ws.every(w => setHas(t, w)) ? 4 : ws.some(w => setHas(t, w)) ? 2 : 1) + (x.el === x.card ? .5 : 0);
  };
  return setIndex().map(x => ({ x, n: score(x) })).filter(r => r.n).sort((a, b) => b.n - a.n).map(r => r.x);
}
function setSearch(q) {
  setQ = q; const on = !!setNorm(q), box = $('#setRes'); if (!box) return;
  view.classList.toggle('searching', on); $('#setQx').classList.toggle('hidden', !q);
  const res = on ? setFind(q) : [];
  box.innerHTML = !on ? '' : res.length ? res.map((r, i) => `<button class="setres" data-sr="${i}"><span class="grow"><b>${esc(r.title)}</b>${r.desc ? `<span class="muted small">${esc(r.desc)}</span>` : ''}</span><span class="muted">›</span></button>`).join('')
    : `<div class="muted small setnone">Nothing found for "${esc(q.trim())}". Try another word, e.g. backup, leave, reminder.</div>`;
  box.querySelectorAll('[data-sr]').forEach(b => b.onclick = () => setOpen(res[+b.dataset.sr]));
  if (on) window.scrollTo(0, 0);
}
function setClear() { const i = $('#setQ'); if (i) i.value = ''; setSearch(''); }
// open the card of a result, scroll to the setting and mark it for a moment
function setOpen(r) {
  if (document.activeElement) document.activeElement.blur();
  setClear();
  const { card, el } = r;
  if (card && card.classList.contains('cz')) { card.classList.remove('closed'); (st().cz || (st().cz = {}))[card.dataset.cz] = true; save(); }
  if (card) { card.classList.add('rv-in'); el.scrollIntoView({ block: el === card ? 'start' : 'center' }); }
  el.classList.add('setfound'); setTimeout(() => el.classList.remove('setfound'), 2600);
}
function renderSettings() {
  const s = st();
  header('Settings', 'Job, schedule, backup');
  view.innerHTML = `
  <div class="card updcard" id="guideCard"><b>📖 User guide</b>
    <p class="muted small" style="margin:4px 0 8px">Every job step by step, with pictures. You can also download or share the PDF.</p>
    ${GUIDE_BTNS}
  </div>
  <div class="setsearch" id="setSearch"><div class="setbox"><span aria-hidden="true">🔍</span><input id="setQ" placeholder="Search settings" aria-label="Search settings" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" value="${esc(setQ)}"><button id="setQx" class="hidden" aria-label="Clear search">✕</button></div><div id="setRes"></div></div>
  <div class="card updcard"><div class="row between" style="align-items:center"><b>🆕 App update</b><span class="muted small" id="verTxt">Version …</span></div>
    <button class="btn primary block" data-act="checkUpdate" style="margin-top:8px">🔄 Check for update</button>
    ${S.meta.updateInfo ? `<div class="muted small" style="margin-top:6px">Last check ${new Date(S.meta.updateInfo.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}: ${S.meta.updateInfo.err ? `<span style="color:var(--bad)">failed — ${esc(S.meta.updateInfo.err)}</span>` : `latest is <b>${esc(S.meta.updateInfo.latest || '?')}</b>${S.meta.update ? ' — <b>update available</b>' : ' — you are up to date ✓'}`}</div>` : ''}
    <div class="switch" style="margin-top:8px"><span><b>🔄 Auto update</b><br><span class="muted small">New versions download and install by themselves — when you open the app, and in the background every few hours. Your data stays. The first time Android may ask once; after that it is silent (Android 12+).</span></span><input type="checkbox" data-cnt="autoUpdate" ${st().autoUpdate !== false ? 'checked' : ''}></div>
    <button class="btn sm ghost" data-act="whatsNew" style="margin-top:6px">🆕 What's new</button>
  </div>
  <div class="card"><h3><span>Profile ${ib('profile')}</span></h3>
    <button class="btn block" data-act="idCardEdit" style="margin-bottom:10px">🪪 ID card pictures${idPages().length ? ` (${idPages().length})` : ' — add front / back'}</button>
    <label class="lbl">Your name</label><input id="sName" value="${esc(s.name)}" placeholder="Shovon Mandal">
    ${S.routine && S.routine.faculty && S.routine.faculty.length ? `<label class="lbl">Select teacher from routine</label>
    <select id="sTeacher"><option value="">— choose —</option>${S.routine.faculty.filter(f => f.initial).sort((a, b) => a.name.localeCompare(b.name)).map(f => `<option value="${esc(f.initial)}" ${f.initial === s.initial ? 'selected' : ''}>${esc(f.name)} (${esc(f.initial)})</option>`).join('')}</select>` : ''}
    <div class="grid2"><div><label class="lbl">Initial (as in routine)</label><input id="sIni" data-upper autocapitalize="characters" autocorrect="off" spellcheck="false" value="${esc(s.initial)}" placeholder="SM"></div>
    <div><label class="lbl">Semester</label><input id="sSem" value="${esc(s.semester)}" placeholder="Fall 2026"></div></div>
    <label class="lbl">Designation</label><input id="sDes" list="desList" value="${esc(s.designation || '')}" placeholder="Choose or type, e.g. Lecturer">
    <datalist id="desList">${['Lecturer', 'Senior Lecturer', 'Assistant Professor', 'Associate Professor', 'Professor', 'Lecturer & Coordinator', 'Head of the Department', 'Officer', 'Assistant Officer', 'Senior Officer', 'Lab Instructor'].map(x => `<option value="${x}">`).join('')}</datalist>
    <label class="lbl">Department</label><input id="sDept" list="deptList" value="${esc(s.dept || '')}" placeholder="Choose or type, e.g. CSE">
    <datalist id="deptList">${['CSE', 'EEE', 'Civil Engineering', 'BBA', 'English', 'Law', 'Economics', 'Mathematics', 'Registrar Office', 'Accounts', 'Library'].map(x => `<option value="${x}">`).join('')}</datalist>
    <label class="lbl">Employee ID</label><input id="sEmpId" value="${esc(s.empId || '')}" placeholder="e.g. NUBTK-0123" autocorrect="off" spellcheck="false">
    <div class="muted small" style="margin-top:4px">Shown on Today under your name, on PDFs and on the leave form.</div>
  </div>
  <div class="card"><h3><span>Documents ${ib('documents')}</span></h3>
    <p class="muted small" style="margin-top:0">Keep important papers as photos or PDF, in groups with your own names. Also on Today, beside your name.</p>
    <button class="btn primary block" data-act="docs">📁 Open Documents</button>
  </div>
  <div class="card"><h3><span>Job settings ${ib('job')}</span></h3>
    <div class="grid2"><div><label class="lbl">Office hours / week (h:mm)</label><input ${DUR_ATTR} id="sWeekly" value="${hmc(s.weeklyHours * 60)}"></div>
    <div><label class="lbl">Per working day</label><input disabled value="${hm(dailyMin())}"></div></div>
    <label class="lbl">Weekend 😊</label>
    <div class="chips">${[6, 0, 1, 2, 3, 4, 5].map(d => `<button class="chip ${s.weekend.includes(d) ? 'on weekend' : ''}" data-act="toggleWeekend" data-d="${d}">${DOW[d]}</button>`).join('')}</div>
    ${periodSettingsHTML(s)}
    <label class="lbl">Week starts</label>
    <select id="sWS"><option value="auto" ${s.weekStartMode === 'auto' ? 'selected' : ''}>Auto — day after weekend (${DOWL[weekStartDay()]})</option>
      ${[6, 0, 1, 2, 3, 4, 5].map(d => `<option value="${d}" ${s.weekStartMode === 'manual' && +s.weekStart === d ? 'selected' : ''}>${DOWL[d]}</option>`).join('')}</select>
    <div class="switch"><span><b>Show progress in %</b><br><span class="muted small">Off = hours & minutes (e.g. 4h 10m done)</span></span><input type="checkbox" id="sPct" ${s.showPct ? 'checked' : ''}></div>
    <div class="switch"><span><b>Weeks stay inside the month</b><br><span class="muted small">First week = month start → weekend, last week ends on day ${s.cycleEnd}</span></span><input type="checkbox" id="sWIM" ${s.weekInMonth !== false ? 'checked' : ''}></div>
    <div class="muted small" style="margin:8px 0 2px"><b>Count these days as ${hm(dailyMin())}</b> ${ib('countAll')} <span class="muted">(off = working days only)</span></div>
    <div class="switch"><span>😊 Weekend</span><input type="checkbox" data-cnt="countWeekend" ${st().countWeekend ? 'checked' : ''}></div>
    <div class="switch"><span>🏖 Leave (CL / ML / Other)</span><input type="checkbox" data-cnt="countLeave" ${st().countLeave ? 'checked' : ''}></div>
    <div class="switch"><span>🔐 Holiday</span><input type="checkbox" data-cnt="countHoliday" ${st().countHoliday ? 'checked' : ''}></div>
  </div>
  <div class="card"><h3><span>🔤 Text size</span></h3>
    <div class="chips">${[['xs', 'Extra small'], ['s', 'Small'], ['n', 'Normal'], ['l', 'Large']].map(([v, l]) => `<button class="chip ${(s.fontSize || 'n') === v ? 'on' : ''}" data-act="fontSize" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="muted small" style="margin-top:6px">Changes the size of everything in the app. Normal is the default.</div>
  </div>
  <div class="card"><h3><span>✨ Animations</span></h3>
    <div class="switch"><span><b>Animations</b><br><span class="muted small">Turn off for a still app (no movement anywhere).</span></span><input type="checkbox" data-cnt="animations" ${s.animations !== false ? 'checked' : ''}></div>
    ${s.animations === false ? '' : `<label class="lbl">Page change style — tap to try</label>
    <div class="chips">${[['tab', '📲 From tab'], ['bounce', '🎈 Bounce'], ['slide', '↔ Slide'], ['swap', '🃏 Card swap'], ['fade', '🌫 Fade'], ['zoom', '🔍 Zoom'], ['flip', '🔄 Flip'], ['up', '⬆ Rise']].map(([v, l]) => `<button class="chip sm ${(s.animStyle || 'tab') === v ? 'on' : ''}" data-act="animStyle" data-v="${v}">${l}</button>`).join('')}</div>
    <label class="lbl">Speed</label>
    <div class="chips">${[['fast', 'Fast'], ['normal', 'Normal'], ['slow', 'Slow']].map(([v, l]) => `<button class="chip sm ${(s.animSpeed || 'normal') === v ? 'on' : ''}" data-act="animSpeed" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="switch" style="margin-top:8px"><span><b>👆 Swipe to change tab</b><br><span class="muted small">Swipe left / right on the page</span></span><input type="checkbox" data-cnt="swipeTabs" ${s.swipeTabs !== false ? 'checked' : ''}></div>
    <div class="switch"><span><b>📜 Cards appear while scrolling</b></span><input type="checkbox" data-cnt="scrollReveal" ${s.scrollReveal !== false ? 'checked' : ''}></div>
    <div class="switch"><span><b>🚀 Opening animation</b><br><span class="muted small">Logo animation when the app opens</span></span><input type="checkbox" data-cnt="splash" ${s.splash !== false ? 'checked' : ''}></div>
    <button class="btn sm" data-act="splashTry" style="margin-top:6px">▶ Play opening animation</button>`}
  </div>
  <div class="card"><h3><span>❓ Tutorial</span></h3>
    <div class="switch"><span><b>Show the ? Help button</b><br><span class="muted small">Top-right corner. Tap it on any tab to see step by step how that tab works.</span></span><input type="checkbox" data-cnt="showHelp" ${s.showHelp !== false ? 'checked' : ''}></div>
    <button class="btn block" data-act="tutorials" style="margin-top:8px">▶ Open tutorials</button>
  </div>
  <div class="card"><h3><span>✏️ Manual changes</span></h3>
    <div class="switch"><span><b>Show "Added manually" / "Edited" tag</b><br><span class="muted small">On classes, exam duties, teachers and CR/ACR. Everything can be added or changed by hand — Classes → ✏️ Edit manually, Exam Duty → ✏️ Edit manually.</span></span><input type="checkbox" data-cnt="showManFlag" ${s.showManFlag !== false ? 'checked' : ''}></div>
  </div>
  <div class="card"><h3><span>📄 Leave form</span></h3>
    <div class="small">Now using: <b>${S.meta.lfTpl ? esc(S.meta.lfTpl.name) + ' (your form)' : 'Northern University (NUBTK) leave form — built-in'}</b></div>
    <button class="btn block" data-act="lfTplUp" style="margin-top:10px">⬆ ${S.meta.lfTpl ? 'Upload another Word form' : 'Use my own Word form (.docx)'}</button>
    ${S.meta.lfTpl ? '<button class="btn block" data-act="lfTplReset" style="margin-top:8px">↩ Back to the NUBTK form</button>' : ''}
    <button class="btn block" data-act="lfTplSample" style="margin-top:8px">⬇ Sample Word form with the fields</button>
    <details class="small" style="margin-top:8px"><summary><b>How to make your own form</b></summary><div style="line-height:1.6;margin-top:6px">Open your office form in Word and type these words where the app should fill in (with the curly brackets), then save as <b>.docx</b> and upload:<br>
    <code>{NAME}</code> <code>{ID}</code> <code>{DESIGNATION}</code> <code>{DEPT}</code> <code>{DATES}</code> — e.g. 19.12.2026 and 23.12.2026, <code>{TOTAL}</code> — Two (02), <code>{DAYS}</code> — 2, <code>{TYPE}</code> — Casual Leave, <code>{REASON}</code>, <code>{DATE}</code> — application date, <code>{YEAR}</code>, <code>{CL}</code> <code>{ML}</code> <code>{OTHER}</code> — ☑ / ☐ tick boxes.<br>Old .doc files: open in Word → Save As → Word Document (.docx). The easiest start is the sample form above.</div></details>
  </div>
  <div class="card"><h3><span>🏖 Leave per year</span></h3>
    <div class="grid2"><div><label class="lbl">Casual Leave (CL)</label><input type="number" min="0" data-lv="leaveCL" value="${+s.leaveCL || 0}"></div>
    <div><label class="lbl">Medical Leave (ML)</label><input type="number" min="0" data-lv="leaveML" value="${+s.leaveML || 0}"></div></div>
    <label class="lbl">Leave year starts on</label>
    <input type="date" data-lv="leaveStart" value="${(() => { const y = leaveYearOf(new Date()); return dkey(y.start); })()}">
    <button class="btn block" data-act="leaves" style="margin-top:10px">🏖 Leave Management</button>
    <div class="muted small" style="margin-top:6px">Current leave year: ${(y => `${fmtD(y.start)} ${y.start.getFullYear()} – ${fmtD(y.end)} ${y.end.getFullYear()}`)(leaveYearOf(new Date()))}. Other Leave (e.g. Adjustment) has no limit — just write what it is.</div>
  </div>
  <div class="card"><h3><span>Schedule & target ${ib('schedule')}</span></h3>
    <div class="row muted small" style="margin-bottom:4px"><span style="width:36px"></span><span class="grow">Office start</span><span class="grow">Office end</span><span style="width:52px;text-align:center">Length</span></div>
    ${[6, 0, 1, 2, 3, 4, 5].map(d => { const man = s.dayTargets[d] !== undefined && s.dayTargets[d] !== null && s.dayTargets[d] !== ''; return `<div class="row" style="margin-bottom:6px"><b style="width:36px">${DOW[d]}</b>
      ${s.weekend.includes(d) ? '<span class="muted small grow">Weekend 😊</span>' : `<input type="time" class="grow schtime" data-sch="${d}" data-i="0" value="${(s.schedule[d] || [])[0] || ''}"><input type="time" class="grow schtime" data-sch="${d}" data-i="1" value="${(s.schedule[d] || [])[1] || ''}">
      <b style="width:52px;text-align:center">${hmc(myWeekdayMin(d))}</b>`}</div>`; }).join('')}
    <div class="stat" style="margin:8px 0;display:flex;justify-content:space-between;align-items:center">
      <div><div class="k">My week (from times)</div><div class="v">${hm(myWeekTotal())}</div></div>
      <div style="text-align:right"><div class="k">Office needs (avg ${hm(dailyMin())}/day)</div><div class="v ${myWeekTotal() >= s.weeklyHours * 60 - 0.5 ? 'plus' : 'minus'}">${hm(s.weeklyHours * 60)}</div></div>
    </div>
    ${myWeekTotal() < s.weeklyHours * 60 - 0.5 ? `<div class="banner" style="margin-bottom:8px">⚠️ Your weekly times add up to ${hm(myWeekTotal())}, ${hm(s.weeklyHours * 60 - myWeekTotal())} less than the office needs.</div>` : ''}
    <p class="muted small"><b>Your office time</b> above is only shown for your information (on Today: "Your target 11:00 AM – 7:00 PM").<br><b>All calculations</b> — Left, Hours, Balance, Surplus / Deficit — use the office rule: <b>${hm(dailyMin())} per working day</b> and the average of the period you choose (today, week, 10 days or month).</p>
    <div class="switch"><span><b>Warn me if I need more than ${hm(dailyMin())} today</b><br><span class="muted small">Shown on Today when the average needs extra time today</span></span><input type="checkbox" id="sNeed" ${s.needHint !== false ? 'checked' : ''}></div>
    <button class="btn sm ghost" data-act="copySch" style="color:var(--muted)">Copy ${DOW[weekStartDay()]} time to all days…</button>
    <p class="muted small">Time in office is always counted from Punch In to Punch Out.</p>
  </div>
  <div class="card"><h3><span>Features ${ib('invig')}</span></h3>
    <div class="switch"><span><b>📚 Classes</b><br><span class="muted small">Class routine tab, class reminders, CR/ACR</span></span><input type="checkbox" id="sClassesOn" ${s.classesOn !== false ? 'checked' : ''}></div>
    <div class="switch"><span><b>📝 Exam duty (invigilation)</b><br><span class="muted small">Exam Duty tab — upload the invigilator list and see your exam duties</span></span><input type="checkbox" id="sInvig" ${s.invigOn ? 'checked' : ''}></div>
    ${s.invigOn ? `<div class="switch"><span><b>Duty reminders</b><br><span class="muted small">9 PM the evening before, then 1 hour, 15 min and 1 min before</span></span><input type="checkbox" id="sInvigN" ${s.invigNotify ? 'checked' : ''}></div>` : ''}
  </div>
  <div class="card"><h3><span>📅 Holiday list ${ib('holidays')}</span><span class="sub">${S.holidays.length} saved</span></h3><button class="btn block" data-act="holidays">📅 Manage holiday list</button></div>
  <div class="card"><h3><span>Permissions</span></h3><p class="muted small" style="margin-top:0">See which permissions are given and allow the missing ones.</p><button class="btn block" data-act="perms">🔐 Check app permissions</button></div>
  <div class="card"><h3><span>📱 Widget & shortcuts</span></h3>
    <div class="switch"><span><b>⏱ Timer in notification bar</b><br><span class="muted small">After Punch In, a pinned timer stays in the notification bar until you punch out (with a Punch out button)</span></span><input type="checkbox" data-cnt="timerNotif" ${s.timerNotif !== false ? 'checked' : ''}></div>
    <div class="grid2" style="margin-top:8px"><button class="btn" data-act="pinWidget">➕ Add widget</button><button class="btn" data-act="pinShortcut">➕ Punch shortcut</button></div>
    <p class="muted small" style="margin:8px 0 0">Widget: timer + Punch In/Out on your home screen. Or long-press the empty home screen → Widgets → FacultyDay. Long-press the app icon for Punch, Add note and Tomorrow.</p>
  </div>
  <div class="card"><h3><span>📲 Notification bar & Now / Next</span></h3>
    <div class="lbl" style="margin-top:0">On the Today page</div>
    <div class="switch"><span><b>Now box</b><br><span class="muted small">Running class / exam duty and how long it has left</span></span><input type="checkbox" data-cnt="tnNow" ${s.tnNow !== false ? 'checked' : ''}></div>
    <div class="switch"><span><b>Next box</b><br><span class="muted small">What comes next and how long until it starts</span></span><input type="checkbox" data-cnt="tnNext" ${s.tnNext !== false ? 'checked' : ''}></div>
    <div class="lbl">In the notification bar</div>
    <div class="switch"><span><b>▶ Current task ends</b><br><span class="muted small">e.g. "Exam duty · Room 106 ends 12:00 PM"</span></span><input type="checkbox" data-cnt="nbNow" ${s.nbNow !== false ? 'checked' : ''}></div>
    <div class="switch"><span><b>⏭ Next task starts</b><br><span class="muted small">e.g. "Next: Room 405 starts 1:00 PM"</span></span><input type="checkbox" data-cnt="nbNext" ${s.nbNext !== false ? 'checked' : ''}></div>
    <div class="switch"><span><b>Show these even when not punched in</b> <span class="pill" style="font-size:10px;padding:1px 6px">new</span><br><span class="muted small">Otherwise they appear only with the punch timer</span></span><input type="checkbox" data-cnt="nbAlways" ${s.nbAlways ? 'checked' : ''}></div>
    <div class="switch"><span><b>⏱ Need today</b><br><span class="muted small">Hours needed today, with the punch timer</span></span><input type="checkbox" data-cnt="nbNeed" ${s.nbNeed !== false ? 'checked' : ''}></div>
    <div class="switch"><span><b>🏁 Need done at</b> <span class="pill" style="font-size:10px;padding:1px 6px">new</span><br><span class="muted small">The time today's need will be complete</span></span><input type="checkbox" data-cnt="nbFinish" ${s.nbFinish ? 'checked' : ''}></div>
    <div class="switch"><span><b>⚖️ Balance till today</b> <span class="pill" style="font-size:10px;padding:1px 6px">new</span><br><span class="muted small">Ahead / behind for the period shown in Balance till today</span></span><input type="checkbox" data-cnt="nbBal" ${s.nbBal ? 'checked' : ''}></div>
    <p class="muted small" style="margin:6px 0 0">The punch timer itself is switched in Widget & shortcuts.</p>
  </div>
  <div class="card"><h3><span>Notifications ${ib('notifications')}</span></h3>
    <div class="switch"><span><b>🌙 Night-before summary</b><br><span class="muted small">One notification with tomorrow's office time, classes, exam duties and reminders</span></span><input type="checkbox" id="sNight" ${s.nightSummary ? 'checked' : ''}></div>
    ${s.nightSummary ? `<div class="row" style="margin-bottom:8px"><span class="grow small"><b>Summary time</b></span><input type="time" id="sNightT" value="${esc(s.nightTime || '21:00')}" style="width:140px"></div>` : ''}
    <div class="switch"><span><b>📊 ${st().payMode === 'days' ? 'Pay period' : 'Month'}-end summary</b><br><span class="muted small">The morning after the ${st().payMode === 'days' ? 'pay period' : 'month'} ends (9 AM): worked, required and surplus / deficit. Tap it for the report or PDF.</span></span><input type="checkbox" id="sMonthSum" ${s.monthSummary !== false ? 'checked' : ''}></div>
    <div class="switch"><span><b>🗓 Week summary</b><br><span class="muted small">The morning after each week ends (9 AM): hours in office, required and surplus / deficit for that week.</span></span><input type="checkbox" id="sWeekSum" ${s.weekSummary !== false ? 'checked' : ''}></div>
    <div class="switch"><span><b>Class reminders</b> ${ib('classNotif')}<br><span class="muted small">Room → Section → Time → Course</span></span><input type="checkbox" id="sNC" ${s.notifyClass ? 'checked' : ''}></div>
    <label class="lbl">Minutes before class (comma separated)</label><input id="sNM" value="${s.notifyMins.join(', ')}">
    <div class="lbl" style="margin-top:12px">⏰ Before it ends</div>
    <div class="switch"><span><b>Exam duty ends</b><br><span class="muted small">Notification before your exam duty ends</span></span><input type="checkbox" id="sDE" ${s.dutyEndOn !== false ? 'checked' : ''}></div>
    ${s.dutyEndOn !== false ? `<label class="lbl">Minutes before exam ends (comma separated — add or remove)</label><input id="sDEM" inputmode="numeric" value="${(s.dutyEndMins || [10, 5, 1]).join(', ')}">` : ''}
    <div class="switch"><span><b>Class ends</b><br><span class="muted small">Notification before each class ends</span></span><input type="checkbox" id="sCE" ${s.classEndOn !== false ? 'checked' : ''}></div>
    ${s.classEndOn !== false ? `<label class="lbl">Minutes before class ends (comma separated — add or remove)</label><input id="sCEM" inputmode="numeric" value="${(s.classEndMins || [3]).join(', ')}">` : ''}
    <div class="switch"><span><b>Punch reminders</b><br><span class="muted small">At office start. If you have not punched in: two more, starting 30 min after office start or your first class / duty / reminder. If you have not punched out: after office time or your last class / duty ends, and late in the evening (times below). Also when today's need is complete.</span></span><input type="checkbox" id="sNP" ${s.notifyPunch ? 'checked' : ''}></div>
    ${s.notifyPunch ? `<label class="lbl">Punch-out reminder: minutes after office time / duty ends (comma separated — add or remove, up to ${MAX_OUT})</label><input id="sOM" inputmode="numeric" placeholder="Off" value="${(s.outMins || []).join(', ')}">
    <label class="lbl">Still not punched out: remind me at</label>
    ${(s.outLate || []).map((t, i) => `<div class="row" style="margin-bottom:8px"><input type="time" class="grow" data-late="${i}" value="${esc(t)}"><button class="btn sm" data-late-x="${i}" aria-label="Remove ${m12(t2m(t))}">✕</button></div>`).join('')}
    ${(s.outLate || []).length < MAX_OUT ? '<button class="btn sm" id="sLateAdd" style="margin-bottom:10px">＋ Add a time</button>' : ''}` : ''}
    <div class="grid2"><button class="btn sm" data-act="testNotif">Test notification</button><button class="btn sm" data-act="perms">Permissions</button></div>
    <label class="lbl">Contacts group name</label><input id="sGroup" value="${esc(s.contactGroup)}">
  </div>
  <div class="card"><h3><span>Backup & restore ${ib('backup')}</span></h3>
    <p class="muted small">All data stays on this phone, unless you connect your own Google Drive below. Keep the backup file in Drive/WhatsApp/Files — after reinstalling, Restore brings everything back.</p>
    <div class="banner ${bkDaysAgo() == null || bkDaysAgo() > 30 ? '' : 'okb'}" style="margin-bottom:8px">💾 Saved outside the phone (Drive / WhatsApp): <b>${bkDaysAgo() == null ? 'never yet' : bkDaysAgo() === 0 ? 'today' : bkDaysAgo() + ' days ago'}</b></div>
    <div class="grid2"><button class="btn primary" data-act="backup">⇩ Backup now</button><button class="btn" data-act="restore">⇧ Restore</button></div>
    <div class="switch"><span><b>Monthly reminder</b><br><span class="muted small">Every 30 days a notification reminds you to save the backup to Drive or WhatsApp, with a "Save backup now" button</span></span><input type="checkbox" id="sBkRem" ${s.bkRemind !== false ? 'checked' : ''}></div>
    <div class="switch"><span><b>Daily auto-backup</b><br><span class="muted small">Every day at the time below, even if the app is closed → Documents/FacultyDay/FacultyDay-backup.json (same file, replaced each time)</span></span><input type="checkbox" id="sAB" ${s.autoBackup ? 'checked' : ''}></div>
    <div class="row" style="margin-bottom:8px"><span class="grow small"><b>Backup time</b></span><input type="time" id="sABt" value="${esc(s.backupTime || '23:00')}" style="width:140px"></div>
    <div class="muted small" id="bkInfo" style="margin-bottom:10px">${backupInfoHTML()}</div>
    <div style="margin-bottom:4px"><b>☁️ Google Drive auto-backup</b></div>
    <div id="drInfo" style="margin-bottom:12px">${driveInfoHTML()}</div>
    <div class="row"><span class="grow small"><b>Google Drive limit</b></span><select id="sDrMax" style="width:120px">${DRIVE_MAX.map(m => `<option value="${m}" ${m === (s.driveMaxMB || 500) ? 'selected' : ''}>${driveMaxTxt(m)}</option>`).join('')}</select></div>
    <div class="muted small" style="margin:4px 0 12px">The most space the backup may take in your Drive. Documents go first, then the newest photos.</div>
    <div class="row" style="margin-bottom:8px"><button class="btn grow" data-act="importOther">📥 Import from another app</button>${ib('worklog')}</div>
    <button class="btn sm bad" data-act="resetAll">Delete all data</button>
  </div>
  <div class="card"><h3><span>Share this app</span></h3>
    <p class="muted small" style="margin-top:0">Copies a short message with the download link, then opens share (WhatsApp, Messenger…).</p>
    <button class="btn primary block" data-act="shareApp">📤 Copy & share app link</button>
  </div>
  <div class="card" data-nocz="1"><h3><span>App ${ib('app')}</span></h3>
    <div class="welcomebox" style="margin-bottom:10px"><div>📴 <b>Works fully offline, only on this phone.</b></div><div>🔒 Your data is stored only on this phone, and in your own Google Drive if you connect it in Backup & restore. Keep the backup file safe to move it to a new phone.</div></div>
    <p class="muted small">New versions are built automatically from the GitHub repo. Updating keeps your data.</p>
  </div>
  <div style="text-align:center;padding:18px 10px 8px" class="muted small">
    <div style="font-size:18px;font-weight:800;color:var(--primary);margin-bottom:6px">FacultyDay</div>
    <div style="font-size:13px">Developed by</div>
    <div style="font-size:16px;font-weight:800;color:var(--text);margin:2px 0">Shovon Mandal</div>
    <div>Lecturer, Department of CSE</div>
    <div>Northern University of Business and Technology Khulna</div>
    <button class="btn sm ghost" data-act="openSite" style="color:var(--primary);margin-top:4px">🌐 shovon-mandal.github.io</button>
    <div style="margin-top:4px">© December 2026</div>
  </div>`;
  organizeSettings();
  $('#setQ').oninput = e => setSearch(e.target.value);
  $('#setQ').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
  $('#setQx').onclick = () => { setClear(); $('#setQ').focus(); };
  if (setQ) setSearch(setQ);
  const bind = (id, fn, ev = 'change') => { const el = $('#' + id); if (el) el.addEventListener(ev, fn); };
  const setTeacher = ini => { s.initial = ini; const n = reapplyInitial(); save(); scheduleClassNotifications(); if (S.routine) toast(`${n} classes loaded for ${ini}`); renderSettings(); };
  bind('sName', e => {
    s.name = e.target.value.trim(); save();
    const f = ((S.routine && S.routine.faculty) || []).find(x => x.initial && x.name.toLowerCase().replace(/\W/g, '') === s.name.toLowerCase().replace(/\W/g, ''));
    if (f && f.initial !== s.initial) setTeacher(f.initial);
  });
  bind('sIni', e => setTeacher(e.target.value.trim().toUpperCase()));
  bind('sTeacher', e => { const f = S.routine.faculty.find(x => x.initial === e.target.value); if (!f) return; s.name = f.name; setTeacher(f.initial); });
  bind('sDes', e => { s.designation = e.target.value.trim(); save(); toast('Designation saved'); });
  bind('sDept', e => { s.dept = e.target.value.trim(); save(); toast('Department saved'); });
  bind('sEmpId', e => { s.empId = e.target.value.trim(); save(); toast(s.empId ? 'Employee ID saved' : 'Employee ID removed'); });
  bind('sSem', e => { s.semester = e.target.value.trim(); save(); });
  bind('sWeekly', e => { const v = parseDur(e.target.value); if (v > 0) { s.weeklyHours = v / 60; save(); renderSettings(); } else toast('Write like 36:00'); });
  bind('sCS', e => { const v = +e.target.value; if (v >= 1 && v <= 31) { s.cycleStart = v; if (!e.target.dataset.touched) s.cycleEnd = v === 1 ? 31 : v - 1; save(); renderSettings(); } });
  bind('sCE', e => { const v = +e.target.value; if (v >= 1 && v <= 31) { s.cycleEnd = v; save(); } });
  bind('sWS', e => { if (e.target.value === 'auto') s.weekStartMode = 'auto'; else { s.weekStartMode = 'manual'; s.weekStart = +e.target.value; } save(); });
  bind('sNeed', e => { s.needHint = e.target.checked; save(); });
  bind('sPct', e => { s.showPct = e.target.checked; save(); });
  bind('sWIM', e => { s.weekInMonth = e.target.checked; save(); });

  bind('sNC', e => { s.notifyClass = e.target.checked; save(); scheduleClassNotifications(); });
  bind('sNM', e => { const v = e.target.value.split(/[,\s]+/).map(Number).filter(n => n > 0 && n < 180); s.notifyMins = v.length ? v : [5, 2]; save(); scheduleClassNotifications(); });
  const minsOf = (v, def) => { const a = [...new Set(String(v).split(/[,\s]+/).map(Number).filter(n => n > 0 && n < 180))].sort((x, y) => y - x); return a.length ? a : def; };
  bind('sDE', e => { s.dutyEndOn = e.target.checked; save(); scheduleDutyNotifications(); renderSettings(); });
  bind('sDEM', e => { s.dutyEndMins = minsOf(e.target.value, [10, 5, 1]); e.target.value = s.dutyEndMins.join(', '); save(); scheduleDutyNotifications(); toast('Saved'); });
  bind('sCE', e => { s.classEndOn = e.target.checked; save(); scheduleClassNotifications(); renderSettings(); });
  bind('sCEM', e => { s.classEndMins = minsOf(e.target.value, [3]); e.target.value = s.classEndMins.join(', '); save(); scheduleClassNotifications(); toast('Saved'); });
  bind('sNP', e => { s.notifyPunch = e.target.checked; save(); schedulePunchNotifications(); renderSettings(); });
  bind('sOM', e => { s.outMins = [...new Set(e.target.value.split(/[,\s]+/).map(Number).filter(n => Number.isInteger(n) && n > 0 && n <= 600))].sort((a, b) => a - b).slice(0, MAX_OUT); e.target.value = s.outMins.join(', '); save(); schedulePunchNotifications(); toast(s.outMins.length ? 'Saved' : 'Punch-out reminder after office / duty is off'); });
  const setLate = l => { s.outLate = [...new Set(l)].sort(); save(); schedulePunchNotifications(); renderSettings(); };
  $$('[data-late]').forEach(i => i.onchange = () => { const l = [...s.outLate]; if (i.value) { l[+i.dataset.late] = i.value; setLate(l); toast(`Reminder at ${m12(t2m(i.value))}`); } else renderSettings(); });
  $$('[data-late-x]').forEach(b => b.onclick = () => setLate(s.outLate.filter((_, i) => i !== +b.dataset.lateX)));
  if ($('#sLateAdd')) $('#sLateAdd').onclick = () => { const l = s.outLate || []; let m = l.length ? t2m(l[l.length - 1]) + 30 : 22 * 60; while (l.includes(m2t(m))) m += 30; setLate([...l, m2t(m)]); };
  bind('sGroup', e => { s.contactGroup = e.target.value.trim() || 'NUBTK'; save(); });
  bind('sInvig', e => { s.invigOn = e.target.checked; save(); render(); scheduleDutyNotifications(); toast(s.invigOn ? 'Exam Duty tab on' : 'Exam Duty tab off'); });
  bind('sNight', e => { s.nightSummary = e.target.checked; save(); renderSettings(); scheduleAll(); });
  bind('sWeekSum', e => { s.weekSummary = e.target.checked; save(); scheduleWeekSummary(); });
  bind('sDrMax', e => { s.driveMaxMB = +e.target.value; save(); toast(`Google Drive limit: ${driveMaxTxt()} ✓ Used from the next backup`, 3500); });
  bind('sBkRem', e => { s.bkRemind = e.target.checked; save(); scheduleBackupNudge(); });
  bind('sMonthSum', e => { s.monthSummary = e.target.checked; save(); scheduleMonthSummary(); });
  bind('sNightT', e => { s.nightTime = e.target.value || '21:00'; save(); scheduleNightSummary(); toast(`Summary at ${m12(t2m(s.nightTime))}`); });
  bind('sClassesOn', e => { s.classesOn = e.target.checked; save(); render(); scheduleClassNotifications(); toast(s.classesOn ? 'Classes on' : 'Classes off'); });
  bind('sInvigN', e => { s.invigNotify = e.target.checked; save(); scheduleDutyNotifications(); });
  bind('sAB', e => { s.autoBackup = e.target.checked; save(); configureBackup(); });
  bind('sABt', e => { s.backupTime = e.target.value || '23:00'; save(); configureBackup(); toast(`Daily backup at ${m12(t2m(s.backupTime))}`); });
  if (isNative && NT) safe(() => NT.backupInfo()).then(showBackupInfo);
  $$('[data-tgt]').forEach(i => i.onchange = () => { const v = parseDur(i.value); if (v == null) delete s.dayTargets[i.dataset.tgt]; else s.dayTargets[i.dataset.tgt] = v / 60; save(); renderSettings(); });
  $$('[data-sch]').forEach(i => i.onchange = () => { const d = i.dataset.sch; s.schedule[d] = s.schedule[d] || ['', '']; s.schedule[d][+i.dataset.i] = i.value; save(); renderSettings(); schedulePunchNotifications(); });
  showVersion();
}
async function showVersion() {
  const v = await getVersion(); const el = $('#verTxt'); if (el) el.textContent = `Version ${v.versionName || 'dev'}${v.commit ? ' (' + v.commit + ')' : ''}`;
}
async function getVersion() { try { return await (await fetch('version.json', { cache: 'no-store' })).json(); } catch { return {}; } }
// compare versions part by part: 1.1.0 > 1.0.101
function cmpVer(a, b) { const p = x => String(x || '').replace(/^v/i, '').split('.').map(n => +n || 0); const A = p(a), B = p(b); for (let i = 0; i < Math.max(A.length, B.length); i++) { const d = (A[i] || 0) - (B[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; }
async function fetchLatest() {
  const v = await getVersion(); const cur = v.versionName && v.versionName !== 'dev' ? v.versionName : '';
  const url = `https://github.com/${REPO}/releases/latest/download/FacultyDay.apk`;
  const make = ver => { const tag = 'v' + String(ver || '').replace(/^v/i, ''); return { latest: tag, newer: !!cur && cmpVer(tag, cur) > 0, cur, tag, url }; };
  // 1) native: version.json kept in the "latest" release (follows GitHub's redirect, no API rate limit)
  if (isNative && CH) {
    try {
      const r = await CH.get({ url: `https://github.com/${REPO}/releases/latest/download/version.json?t=${Date.now()}`, responseType: 'text', connectTimeout: 10000, readTimeout: 10000 });
      const j = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
      if (j && j.versionName) return make(j.versionName);
    } catch (e) { console.warn('native update check failed', e); }
  }
  // 2) fallback: GitHub API — the latest release's title carries the version ("FacultyDay v1.1.3 (latest)")
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store' });
  if (!r.ok) throw new Error('GitHub HTTP ' + r.status);
  const rel = await r.json();
  const m = String(rel.name || '').match(/v?(\d+\.\d+\.\d+)/);
  return make(m ? m[1] : rel.tag_name);
}
// silent check on open/resume (max every 3 h) -> banner + one notification per new version
async function autoCheckUpdate(force) {
  if (!force && Date.now() - (S.meta.lastUpdateCheck || 0) < 20 * 60000) return;
  try {
    const u = await fetchLatest();
    S.meta.lastUpdateCheck = Date.now();
    S.meta.updateInfo = { at: Date.now(), latest: u.tag, cur: u.cur, err: '' };
    S.meta.update = u.newer && u.url ? { tag: u.tag, url: u.url, code: u.latest } : null;
    if (S.meta.update && S.meta.notifiedVersion !== u.latest && isNative && LN) {
      S.meta.notifiedVersion = u.latest;
      const perm = await safe(() => LN.checkPermissions());
      if (perm && perm.display === 'granted') safe(() => LN.schedule({ notifications: [{ id: 40, title: '🆕 New version available', body: `FacultyDay ${u.tag} — tap to download`, schedule: { at: new Date(Date.now() + 1500) }, channelId: 'timer', smallIcon: 'ic_stat_notify' }] }));
    }
    localStorage.setItem(KEY, JSON.stringify(S));
    if (tab === 'home') renderHome();
    if (S.meta.update && !force) promptUpdateWhenFree();
    if (S.meta.update && st().autoUpdate !== false && isNative && NT) autoInstallSoon();
  } catch (e) { autoCheckUpdate.lastError = e.message || String(e); S.meta.updateInfo = { at: Date.now(), err: autoCheckUpdate.lastError }; localStorage.setItem(KEY, JSON.stringify(S)); if (force) throw e; }
}
function promptUpdateWhenFree() { showUpdateBar(); }
// auto update: count down 10 s on the update card, then download + install (Later cancels for this session)
let autoInstT = null;
async function autoInstallSoon() {
  if (autoInstT || updating) return;
  const u = S.meta.update; if (!u || sessionStorage.getItem('updHidden') === String(u.code)) return;
  const c = await safe(() => NT.canInstall()); if (!c || !c.allowed) return; // needs the one-time permission: keep the normal Download button
  showUpdateBar(); let n = 10;
  const step = () => {
    const t = $('#updTxt'); if (!$('#updBar') || !S.meta.update) { autoInstT = null; return; }
    if (n <= 0) { autoInstT = null; return doUpdate(); }
    if (t) t.innerHTML = `Auto update: installing in <b>${n}s</b>… tap ✕ for later. Your data stays.`; n--; autoInstT = setTimeout(step, 1000);
  };
  step();
}
// top "notification" card for a new version (any tab)
function showUpdateBar() {
  const u = S.meta.update; let bar = $('#updBar');
  if (!u) { if (bar) bar.remove(); return; }
  if (sessionStorage.getItem('updHidden') === String(u.code)) return;
  if (!bar) { bar = document.createElement('div'); bar.id = 'updBar'; bar.className = 'updbar'; const tb = $('.topbar'); tb ? tb.prepend(bar) : document.body.appendChild(bar); }
  bar.innerHTML = `<div class="grow"><b>🆕 New version ${esc(u.tag)} available</b><div class="small" id="updTxt">Tap Download — it installs over this one, your data stays.</div><div class="bar hidden" id="updProg" style="margin-top:6px"><i style="width:0%"></i></div></div>
    <button class="btn sm primary" data-act="doUpdate" id="updBtn">Download</button><button class="updx" data-act="hideUpd" aria-label="Close">✕</button>`;
}
let updating = false, waitingInstallPerm = false;
async function doUpdate() {
  const u = S.meta.update; if (!u) return checkUpdate();
  showUpdateBar();
  if (!isNative || !NT) return openExternal(u.url);
  if (updating) return; updating = true;
  const txt = () => $('#updTxt'), prog = () => $('#updProg'), btn = () => $('#updBtn');
  if (btn()) btn().disabled = true;
  if (txt()) txt().textContent = 'Downloading…'; if (prog()) prog().classList.remove('hidden');
  let h = null;
  try {
    h = await NT.addListener('updateProgress', e => { const p = prog(); if (p) p.firstElementChild.style.width = e.percent + '%'; if (txt()) txt().textContent = `Downloading… ${e.percent}%`; });
    const r = await NT.installUpdate({ url: u.url });
    if (r && r.needsPermission) {
      waitingInstallPerm = true;
      if (txt()) txt().innerHTML = 'Allow <b>Install unknown apps</b> for FacultyDay on the screen that just opened, then come back — the download starts by itself.';
    } else if (txt()) txt().textContent = 'Installing… if Android asks, tap Update. The app restarts with the new version.';
  } catch (e) {
    if (txt()) txt().textContent = 'In-app download failed — opening the browser instead.';
    openExternal(u.url);
  } finally { updating = false; if (btn()) btn().disabled = false; if (h && h.remove) h.remove(); }
}
async function checkUpdate() {
  toast('Checking…');
  try {
    await autoCheckUpdate(true);
    if (tab === 'settings') renderSettings();
    if (S.meta.update) { sessionStorage.removeItem('updHidden'); showUpdateBar(); doUpdate(); } else toast(`You have the latest version ✓ (${(await getVersion()).versionName || 'dev'})`);
  } catch (e) { toast('Update check failed: ' + (e.message || 'no internet'), 4000); }
}
function openExternal(url) { if (isNative) window.location.href = url; else window.open(url, '_blank'); }

function routineDateHTML(compact) {
  const R = S.routine; if (!R || !R.effective) return '';
  const e = pkey(R.effective), eff = `${pad(e.getDate())} ${MON[e.getMonth()]} ${e.getFullYear()}`;
  const up = R.updated && R.updated.classes ? new Date(R.updated.classes.at) : null;
  if (compact) return `<span class="pill" style="font-size:11px">📅 Routine from ${eff}</span>`;
  return `<div class="pill work" style="display:block;margin-bottom:8px;white-space:normal;line-height:1.5">📅 Routine effective from <b>${eff}</b>${R.semester ? ` · ${esc(R.semester)}` : ''}${up ? ` · uploaded ${pad(up.getDate())} ${MON[up.getMonth()]}` : R.bundled ? ' · built-in' : ''}</div>`;
}

// ---- HOLIDAY LIST ----
const hRange = h => { const a = pkey(h.from), b = pkey(h.to || h.from); const n = Math.round((b - a) / 86400000) + 1; return h.to && h.to !== h.from ? `${DOW[a.getDay()]} ${fmtD(a)} – ${DOW[b.getDay()]} ${fmtD(b)} · ${n} days` : `${DOWL[a.getDay()]}, ${fmtD(a)} ${a.getFullYear()}`; };
const MONTHS_IDX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function parseDateToken(t, yearHint) {
  t = t.trim(); let m;
  if ((m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) return new Date(+m[1], +m[2] - 1, +m[3]);
  if ((m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) return new Date(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]);
  if ((m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,})\.?,?[\s-]*(\d{4})?$/)) && MONTHS_IDX[m[2].slice(0, 3).toLowerCase()] !== undefined) return new Date(m[3] ? +m[3] : yearHint, MONTHS_IDX[m[2].slice(0, 3).toLowerCase()], +m[1]);
  if ((m = t.match(/^([A-Za-z]{3,})\.?[\s-]+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?$/)) && MONTHS_IDX[m[1].slice(0, 3).toLowerCase()] !== undefined) return new Date(m[3] ? +m[3] : yearHint, MONTHS_IDX[m[1].slice(0, 3).toLowerCase()], +m[2]);
  return null;
}
// one holiday per line: "16 Dec 2026 Victory Day", "2026-12-25 Christmas", "10-11-2026 to 13-11-2026 Semester break"
function parseHolidayLines(text) {
  const out = [], bad = [], year = new Date().getFullYear(); let last = null;
  const DATE = String.raw`(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?[\s-]+[A-Za-z]{3,}\.?,?(?:[\s-]*\d{4})?|[A-Za-z]{3,}\.?[\s-]+\d{1,2}(?:st|nd|rd|th)?,?(?:\s*\d{4})?)`;
  const re = new RegExp(String.raw`^\s*(?:\d+[.)]\s+)?` + DATE + String.raw`(?:\s*(?:to|–|—|-|till|until)\s*` + DATE + String.raw`)?\s*[:,|\-–]?\s*(.*)$`, 'i');
  for (const line of text.split(/\n+/)) {
    if (!line.trim()) continue;
    const m = line.match(re); let a = m && parseDateToken(m[1], year), b = m && m[2] ? parseDateToken(m[2], a ? a.getFullYear() : year) : null;
    if (!a || isNaN(a)) { bad.push(line.trim()); continue; }
    // no year written: keep the list in order and never jump into the past
    if (!/\d{4}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2}/.test(m[1])) { const lim = addDays(new Date(), -60); while (a < lim) { a = new Date(a.getFullYear() + 1, a.getMonth(), a.getDate()); if (b) b = new Date(b.getFullYear() + 1, b.getMonth(), b.getDate()); } }
    last = a;
    if (b && b < a) [a, b] = [b, a];
    out.push({ id: uid(), from: dkey(a), to: b ? dkey(b) : '', name: (m[3] || 'Holiday').trim() || 'Holiday' });
  }
  return { out, bad };
}
function holidayManager() {
  const list = [...S.holidays].sort((a, b) => a.from.localeCompare(b.from));
  openModal(`<h2>Holiday list</h2><p class="muted small">Days in this list automatically become holidays (no punch, no class reminders). Tap "Present" on the day if you work anyway.</p>
    <div class="grid2"><div><label class="lbl">From</label><input type="date" id="hFrom" value="${todayKey()}"></div><div><label class="lbl">To (optional)</label><input type="date" id="hTo"></div></div>
    <label class="lbl">Name</label><input id="hName" placeholder="e.g. Semester break, Govt holiday">
    <button class="btn primary block" style="margin-top:8px" id="hAdd">＋ Add holiday</button>
    <label class="lbl" style="margin-top:14px">Add many at once — paste from the academic calendar (one per line)</label>
    <textarea id="hBulk" rows="4" placeholder="16 Dec 2026 Govt holiday&#10;25-12-2026 Govt holiday&#10;10 Jan 2027 to 15 Jan 2027 Semester break"></textarea>
    <button class="btn block" style="margin-top:6px" id="hBulkAdd">＋ Add all lines</button>
    <div class="daytitle">Saved (${list.length})</div>
    ${list.length ? list.map(h => `<div class="li" style="${(h.to || h.from) < todayKey() ? 'opacity:.55' : ''}"><div class="grow"><b>${esc(h.name)}</b><span>${hRange(h)}</span></div><button class="call" data-hdel="${h.id}">✕</button></div>`).join('') : '<div class="empty">No holidays yet</div>'}
    <div class="grid2" style="margin-top:14px">${list.length ? '<button class="btn bad" id="hClear">Clear past</button>' : '<span></span>'}<button class="btn" id="hClose">Done</button></div>`);
  const done = () => { save(); scheduleAll(); render(); holidayManager(); };
  $('#hAdd').onclick = () => {
    const f = $('#hFrom').value, t = $('#hTo').value, n = $('#hName').value.trim() || 'Holiday';
    if (!f) return toast('Pick a date');
    S.holidays.push({ id: uid(), from: t && t < f ? t : f, to: t && t !== f ? (t < f ? f : t) : '', name: n }); toast('Holiday added ✓'); done();
  };
  $('#hBulkAdd').onclick = () => {
    const { out, bad } = parseHolidayLines($('#hBulk').value);
    if (!out.length) return toast('No dates found. Use e.g. "16 Dec 2026 Govt holiday"', 3500);
    S.holidays.push(...out); toast(`✓ ${out.length} holidays added${bad.length ? ` · ${bad.length} lines skipped` : ''}`, 3500); done();
  };
  $$('#sheet [data-hdel]').forEach(b => b.onclick = () => { S.holidays = S.holidays.filter(h => h.id !== b.dataset.hdel); done(); });
  if ($('#hClear')) $('#hClear').onclick = () => { S.holidays = S.holidays.filter(h => (h.to || h.from) >= todayKey()); done(); };
  $('#hClose').onclick = closeModal;
}

// ---- Official NUBTK leave application form (A4) — PDF or Word, filled from the app ----
let lfHeader = null;
async function lfHeaderDataUrl() {
  if (lfHeader) return lfHeader;
  try { const b = await (await fetch('img/nubtk-header.jpg')).blob(); lfHeader = await new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(''); f.readAsDataURL(b); }); } catch { lfHeader = ''; }
  return lfHeader;
}
const lfDate = k => { const d = pkey(k); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };
function lfWorkDays(from, to) { let n = 0; for (let d = pkey(from); dkey(d) <= to; d = addDays(d, 1)) { const k = dkey(d), t = dayType(k); if (t === 'work' || ['cl', 'ml', 'ol'].includes(t)) n++; } return n; }
// several dates: each is one day or a from–to run; merged, sorted, working days only
const lfSorted = rs => rs.map(r => ({ from: r.from, to: r.to < r.from ? r.from : r.to })).sort((a, b) => a.from.localeCompare(b.from));
function lfDaysOf(rs) { const set = new Set(); lfSorted(rs).forEach(r => { for (let d = pkey(r.from); dkey(d) <= r.to; d = addDays(d, 1)) { const k = dkey(d), t = dayType(k); if (t === 'work' || ['cl', 'ml', 'ol'].includes(t)) set.add(k); } }); return [...set].sort(); }
function lfDatesText(rs) {
  const m = []; lfSorted(rs).forEach(r => { const l = m[m.length - 1]; if (l && r.from <= dkey(addDays(pkey(l.to), 1))) { if (r.to > l.to) l.to = r.to; } else m.push({ ...r }); });
  const t = m.map(r => r.from === r.to ? lfDate(r.from) : `${lfDate(r.from)} to ${lfDate(r.to)}`);
  return t.length > 1 ? `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}` : (t[0] || '');
}
function leaveFormModal(o = {}) {
  const s = st(), f = { t: o.t || 'cl', ranges: [{ from: o.from || todayKey(), to: o.to || o.from || todayKey() }], reason: o.note || '', appDate: todayKey(), fill: false, keys: o.keys || [],
    name: s.name || '', id: String(s.empId || '').replace(/^\s*NUBTK[\s:\-#]*/i, ''), designation: s.designation || '', dept: s.dept || '' };
  const draw = () => {
    const n = f.keys.length || lfDaysOf(f.ranges).length;
    openModal(`<h2>📄 Leave application form</h2><div class="muted small">${S.meta.lfTpl ? 'Your own Word form, filled in for you. Check the fields, then make the Word file.' : 'The official NUBTK form on A4, filled in for you. Check the fields, then make a PDF or a Word file.'}</div>
      <label class="lbl" style="margin-top:10px">Type of leave</label>
      <div class="chips">${['cl', 'ml', 'ol'].map(t => `<button class="chip ${t} ${f.t === t ? 'on' : ''}" data-lft="${t}">${{ cl: 'Casual leave', ml: 'Medical leave', ol: 'Others' }[t]}</button>`).join('')}</div>
      ${f.ranges.map((r, i) => `<div class="lfr">${i ? `<div class="row between" style="align-items:center;margin-top:6px"><span class="small"><b>Another day</b></span><button class="linkbtn" data-lfdel="${i}">✕ Remove</button></div>` : ''}<div class="grid2"><div><label class="lbl">${i ? 'Date / From' : 'From'}</label><input type="date" data-lfr="${i}" data-f="from" value="${r.from}"></div><div><label class="lbl">To <span class="muted">(only if days in a row)</span></label><input type="date" data-lfr="${i}" data-f="to" value="${r.to !== r.from ? r.to : ''}"></div></div></div>`).join('')}
      <button class="btn sm" id="lfAddDay" style="margin-top:6px">＋ Add another day</button>
      <div class="muted small" style="margin-top:4px">Date applied for: <b>${esc(lfDatesText(f.ranges))}</b></div>
      <div class="muted small" style="margin-top:4px">Total day(s): <b>${esc(LFmod ? LFmod.daysWords(n) : n)}</b> ${f.keys.length ? '' : '(working days, weekends & holidays not counted)'}</div>
      <label class="lbl">Reason</label><input id="lfReason" value="${esc(f.reason)}" placeholder="e.g. Family issue">
      <div class="grid2"><div><label class="lbl">Name</label><input id="lfName" value="${esc(f.name)}"></div><div><label class="lbl">ID: NUBTK</label><input id="lfId" value="${esc(f.id)}" placeholder="3240391"></div></div>
      <div class="grid2"><div><label class="lbl">Designation</label><input id="lfDes" value="${esc(f.designation)}" placeholder="Lecturer"></div><div><label class="lbl">Dept.</label><input id="lfDept" value="${esc(f.dept)}" placeholder="CSE"></div></div>
      <label class="lbl">Date (under your signature)</label><input type="date" id="lfApp" value="${f.appDate}">
      <label class="switch" style="margin-top:8px"><span class="small"><b>Fill the "Leave balance position" table</b><br><span class="muted">That part is for office use — leave it off unless the office asks you to fill it.</span></span><input type="checkbox" id="lfFill" ${f.fill ? 'checked' : ''}></label>
      ${S.meta.lfTpl ? `<div class="pill work" style="display:block;white-space:normal;margin-top:12px;line-height:1.5">📄 Using your own form: <b>${esc(S.meta.lfTpl.name)}</b> (Word only). Change it in Settings → Leave form.</div>
      <div class="grid2" style="margin-top:8px"><button class="btn primary" id="lfDoc">📝 Word</button><button class="btn" id="lfBDoc">📝 Blank Word</button></div>` : `<div class="grid2" style="margin-top:12px"><button class="btn primary" id="lfPdf">📄 PDF</button><button class="btn primary" id="lfDoc">📝 Word</button></div>
      <div class="lfblank"><div class="small"><b>⬜ Blank form</b> <span class="muted">— nothing filled in, to write by hand</span></div><div class="grid2" style="margin-top:6px"><button class="btn" id="lfBPdf">📄 Blank PDF</button><button class="btn" id="lfBDoc">📝 Blank Word</button></div></div>`}
      <button class="btn block" style="margin-top:8px" id="lfX">Close</button>`);
    const grab = () => { $$('#sheet [data-lfr]').forEach(e => { const r = f.ranges[+e.dataset.lfr]; if (r) r[e.dataset.f] = e.value; }); f.ranges.forEach(r => { if (!r.from) r.from = r.to || todayKey(); if (!r.to || r.to < r.from) r.to = r.from; }); f.reason = $('#lfReason').value.trim(); f.name = $('#lfName').value.trim(); f.id = $('#lfId').value.trim(); f.designation = $('#lfDes').value.trim(); f.dept = $('#lfDept').value.trim(); f.appDate = $('#lfApp').value || todayKey(); f.fill = $('#lfFill').checked; };
    $$('#sheet [data-lft]').forEach(b => b.onclick = () => { grab(); f.t = b.dataset.lft; draw(); });
    $$('#sheet [data-lfr]').forEach(e => e.onchange = () => { grab(); f.keys = []; draw(); });
    $$('#sheet [data-lfdel]').forEach(b => b.onclick = () => { grab(); f.ranges.splice(+b.dataset.lfdel, 1); f.keys = []; draw(); });
    $('#lfAddDay').onclick = () => { grab(); const last = f.ranges[f.ranges.length - 1], nx = dkey(addDays(pkey(last.to), 1)); f.ranges.push({ from: nx, to: nx }); f.keys = []; draw(); };
    $('#lfX').onclick = closeModal;
    const data = () => {
      grab();
      if (f.designation !== (s.designation || '') || f.dept !== (s.dept || '')) { s.designation = f.designation; s.dept = f.dept; save(); }
      const days = f.keys.length ? f.keys : lfDaysOf(f.ranges), n2 = days.length, d = pkey(f.appDate), first = lfSorted(f.ranges)[0].from;
      const out = { year: pkey(first).getFullYear(), name: f.name.toUpperCase(), id: f.id, designation: f.designation, dept: f.dept, dates: lfDatesText(f.ranges), total: LFmod.daysWords(n2), type: f.t, reason: f.reason, appDate: `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}` };
      if (f.fill) {
        const y = leaveYearOf(pkey(first)), q = { cl: +s.leaveCL || 0, ml: +s.leaveML || 0 }, B = { total: {}, availed: {}, bal: {}, applied: {}, net: {} };
        const mine = new Set(days);
        ['cl', 'ml'].forEach(t => { const used = Object.keys(S.days).filter(k => k >= dkey(y.start) && k <= dkey(y.end) && S.days[k] && S.days[k].status === t && !mine.has(k)).length;
          B.total[t] = q[t]; B.availed[t] = used; B.bal[t] = q[t] - used; B.applied[t] = t === f.t ? n2 : ''; B.net[t] = q[t] - used - (t === f.t ? n2 : 0); });
        out.balance = B;
      }
      return out;
    };
    const fname = (ext, blank) => blank ? `Leave-Form-Blank-${new Date().getFullYear()}.${ext}` : `Leave-Form-${(st().initial || 'my').replace(/[^A-Za-z0-9]/g, '')}-${lfSorted(f.ranges)[0].from}.${ext}`;
    const blankData = () => ({ year: new Date().getFullYear(), name: '', id: '', designation: '', dept: '', dates: '', total: '', type: '', reason: '', appDate: '' });
    const makePdf = async blank => {
      const d = blank ? blankData() : data(); toast('Making PDF…'); let J; try { J = await loadPdfMaker(); } catch (e) { return toast(e.message || 'PDF error'); }
      const b64 = LFmod.leaveFormPDF(J, d, await lfHeaderDataUrl()); pdfViewer(b64, fname('pdf', blank).replace(/\.pdf$/, ''), blank ? 'Blank leave form' : 'Leave application form');
    };
    const makeDoc = async blank => {
      const d = blank ? blankData() : data(), tpl = S.meta.lfTpl, hd = tpl ? '' : await lfHeaderDataUrl(); let b64;
      if (tpl) { try { b64 = await LFmod.fillTemplate(tpl.b64, { ...d, days: blank ? '' : (f.keys.length || lfDaysOf(f.ranges).length), typeName: blank ? '' : LV_NAME[d.type] || '' }); } catch (e) { return toast('Could not fill your form: ' + (e.message || e), 4000); } } else b64 = LFmod.leaveFormDocx(d, hd ? hd.split(',')[1] : '');
      const name = fname('docx', blank), mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      if (isNative && NT && NT.saveToDownloads) { try { const r = await NT.saveToDownloads({ name, data: b64, mime }); return savedBox(r, name, b64, mime); } catch { } }
      shareBinary(name, b64, mime);
    };
    if ($('#lfPdf')) $('#lfPdf').onclick = () => makePdf(false); $('#lfDoc').onclick = () => makeDoc(false);
    if ($('#lfBPdf')) $('#lfBPdf').onclick = () => makePdf(true); $('#lfBDoc').onclick = () => makeDoc(true);
  };
  if (!LFmod) return import('./leave-form.js').then(m => { LFmod = m; draw(); }).catch(() => toast('Could not open the form'));
  draw();
}
let LFmod = null;

// ---- Leave for many days at once (like the holiday list): a date range, or paste lines ----
const LV_NAME = { cl: 'Casual Leave', ml: 'Medical Leave', ol: 'Other Leave' };
let lvPick = { t: 'cl', skip: true };
// put one leave on each day of a range; weekends / holidays / days with a punch are skipped
function applyLeave(t, from, to, note, skipOff, force) {
  let a = pkey(from), b = pkey(to || from); if (b < a) [a, b] = [b, a];
  const r = { added: 0, off: 0, punched: 0 };
  for (let d = new Date(a); d <= b; d = addDays(d, 1)) {
    const k = dkey(d), x = S.days[k] || {};
    if (!force && (x.in || (S.active && dkey(new Date(S.active.in)) === k))) { r.punched++; continue; }
    if (skipOff && autoType(k) !== 'work') { r.off++; continue; }
    const rec = dayRec(k); rec.status = t; if (note) rec.reason = note; r.added++;
  }
  return r;
}
// consecutive leave days (same type + note; weekends / holidays in between allowed) → one row
function leaveRuns() {
  const ks = Object.keys(S.days).filter(k => ['cl', 'ml', 'ol'].includes(S.days[k] && S.days[k].status)).sort(), out = [];
  const gapOk = (from, to, t) => { for (let d = addDays(pkey(from), 1); dkey(d) < to; d = addDays(d, 1)) { const k = dkey(d); if (dayType(k) !== t && autoType(k) === 'work') return false; } return true; };
  ks.forEach(k => {
    const x = S.days[k], l = out[out.length - 1];
    if (l && l.t === x.status && (l.note || '') === (x.reason || '') && gapOk(l.to, k, x.status)) { l.to = k; l.keys.push(k); l.n++; }
    else out.push({ t: x.status, from: k, to: k, note: x.reason || '', keys: [k], n: 1 });
  });
  return out;
}
function leaveEdit(r) {
  const f = { t: r.t, from: r.from, to: r.to, note: r.note || '', skip: true };
  const draw = () => {
    openModal(`<h2>✏️ Edit leave</h2><div class="muted small">Now: ${LV_NAME[r.t]} · ${fmtD(pkey(r.from))}${r.to !== r.from ? ' – ' + fmtD(pkey(r.to)) : ''} · ${r.n} day${r.n === 1 ? '' : 's'}</div>
      <label class="lbl" style="margin-top:10px">Type</label><div class="chips">${['cl', 'ml', 'ol'].map(t => `<button class="chip ${t} ${f.t === t ? 'on' : ''}" data-let="${t}">${t === 'ol' ? 'Other' : t.toUpperCase()}</button>`).join('')}</div>
      <div class="grid2"><div><label class="lbl">From</label><input type="date" id="leFrom" value="${f.from}"></div><div><label class="lbl">To</label><input type="date" id="leTo" value="${f.to}"></div></div>
      <label class="lbl">Note</label><input id="leNote" value="${esc(f.note)}" placeholder="e.g. Family program">
      <label class="switch" style="margin-top:6px"><span class="small">Skip weekends and holidays</span><input type="checkbox" id="leSkip" ${f.skip ? 'checked' : ''}></label>
      <div class="grid2" style="margin-top:14px"><button class="btn" id="leCancel">Cancel</button><button class="btn primary" id="leSave">Save</button></div>`);
    const collect = () => { f.from = $('#leFrom').value; f.to = $('#leTo').value; f.note = $('#leNote').value.trim(); f.skip = $('#leSkip').checked; };
    $$('#sheet [data-let]').forEach(b => b.onclick = () => { collect(); f.t = b.dataset.let; draw(); });
    $('#leCancel').onclick = () => leaveManager();
    $('#leSave').onclick = async () => {
      collect(); if (!f.from) return toast('Pick a date');
      const to = f.to && f.to >= f.from ? f.to : f.from;
      const old = r.keys.map(k => ({ k, st: S.days[k] && S.days[k].status, rs: S.days[k] && S.days[k].reason }));
      r.keys.forEach(clearLeaveDay);
      let res = applyLeave(f.t, f.from, to, f.note, f.skip);
      if (res.punched && await confirmBox('Mark punched days as leave?', `${res.punched} day${res.punched === 1 ? ' has' : 's have'} a punch time. Mark ${res.punched === 1 ? 'it' : 'them'} as leave too? The punch times are kept.`, 'Yes, mark as leave')) res = applyLeave(f.t, f.from, to, f.note, f.skip, true);
      if (!res.added) { old.forEach(o => { const d = dayRec(o.k); d.status = o.st; d.reason = o.rs || ''; }); save(); toast('No working day in those dates — not changed', 3500); return leaveManager(); }
      for (let d = pkey(f.from); dkey(d) <= to; d = addDays(d, 1)) { const x = S.days[dkey(d)]; if (x && x.status === f.t) x.edited = true; }
      save(); scheduleAll(); render(); leaveManager(); toast(`✓ Leave updated · ${res.added} day${res.added === 1 ? '' : 's'}`, 3500);
    };
  };
  draw();
}
function clearLeaveDay(k) {
  const x = S.days[k]; if (!x) return;
  x.status = 'auto'; x.reason = '';
}
function leaveManager() {
  const L = leaveInfo(), y = leaveYearOf(new Date()), ya = dkey(y.start);
  const runs = leaveRuns().filter(r => r.to >= ya); if (!st().lvAsc) runs.reverse();
  const tchip = t => `<button class="chip ${t} ${lvPick.t === t ? 'on' : ''}" data-lvt="${t}">${t === 'ol' ? 'Other' : t.toUpperCase()}${L[t].rem != null ? ` · ${L[t].rem} left` : ''}</button>`;
  openModal(`<h2>🏖 Leave Management</h2><div class="muted small" style="margin:-4px 0 8px">Add leave for one or many days, see all leave, make the leave form.</div>
    <div class="stats" style="margin-bottom:8px"><div class="stat"><div class="v">${L.cl.rem}</div><div class="k">CL left (of ${+st().leaveCL || 0})</div></div><div class="stat"><div class="v">${L.ml.rem}</div><div class="k">ML left (of ${+st().leaveML || 0})</div></div><div class="stat"><div class="v">${L.ol.year}</div><div class="k">Other leave taken</div></div></div>
    <div class="muted small">Leave year ${fmtD(y.start)} ${y.start.getFullYear()} – ${fmtD(y.end)} ${y.end.getFullYear()}</div>
    <label class="lbl" style="margin-top:12px">Type</label><div class="chips">${['cl', 'ml', 'ol'].map(tchip).join('')}</div>
    <div class="grid2"><div><label class="lbl">From</label><input type="date" id="lvFrom" value="${todayKey()}"></div><div><label class="lbl">To (optional)</label><input type="date" id="lvTo"></div></div>
    <label class="lbl">Note</label><input id="lvNote" placeholder="e.g. Family program, fever, adjustment">
    <label class="switch" style="margin-top:6px"><span class="small">Skip weekends and holidays (leave is counted only on working days)</span><input type="checkbox" id="lvSkip" ${lvPick.skip ? 'checked' : ''}></label>
    <div class="grid2" style="margin-top:8px"><button class="btn primary" id="lvAdd">＋ Add leave</button><button class="btn" id="lvForm">📄 Leave form</button></div>
    <label class="lbl" style="margin-top:14px">Add many at once — one per line (start with CL, ML or Other; without it the type above is used)</label>
    <textarea id="lvBulk" rows="4" placeholder="CL 10 Jan 2027 Family program&#10;ML 15-01-2027 to 17-01-2027 Fever&#10;Other 2 Feb 2027 Adjustment"></textarea>
    <button class="btn block" style="margin-top:6px" id="lvBulkAdd">＋ Add all lines</button>
    <div class="row between" style="align-items:center"><div class="daytitle">This leave year &amp; upcoming (${runs.length})</div>${runs.length > 1 ? `<button class="btn sm" id="lvSort">${st().lvAsc ? '↑ Oldest first' : '↓ Newest first'}</button>` : ''}</div>
    ${runs.length ? runs.map((r, i) => `<div class="li"><span class="pill ${r.t}" style="min-width:44px;text-align:center">${r.t === 'ol' ? 'Other' : r.t.toUpperCase()}</span><div class="grow"><b>${r.from === r.to ? `${DOW[pkey(r.from).getDay()]} ${fmtD(pkey(r.from))}` : `${fmtD(pkey(r.from))} – ${fmtD(pkey(r.to))}`} · ${r.n} day${r.n === 1 ? '' : 's'}</b><span>${esc(r.note || LV_NAME[r.t])}${r.from < ya ? ' · started last leave year' : ''}${r.keys.some(k => S.days[k] && S.days[k].edited) ? manFlag({ edited: 1 }) : ''}</span></div><button class="call" data-lvedit="${i}" title="Edit">✏️</button><button class="call" data-lvform="${i}" title="Leave form">📄</button><button class="call" data-lvdel="${i}">✕</button></div>`).join('') : '<div class="empty">No leave yet</div>'}
    <button class="btn block" style="margin-top:14px" id="lvClose">Done</button>`);
  const done = msg => { save(); scheduleAll(); render(); leaveManager(); if (msg) toast(msg, 4000); };
  const say = (r, n) => `✓ ${r.added} day${r.added === 1 ? '' : 's'} of leave added${n ? ` from ${n} lines` : ''}${r.off ? ` · ${r.off} weekend/holiday skipped` : ''}${r.punched ? ` · ${r.punched} day${r.punched === 1 ? '' : 's'} with a punch skipped` : ''}`;
  $$('#sheet [data-lvt]').forEach(b => b.onclick = () => { lvPick.t = b.dataset.lvt; leaveManager(); });
  $('#lvSkip').onchange = e => { lvPick.skip = e.target.checked; };
  if ($('#lvSort')) $('#lvSort').onclick = () => { st().lvAsc = !st().lvAsc; save(); leaveManager(); };
  $('#lvAdd').onclick = async () => {
    const f = $('#lvFrom').value, t = $('#lvTo').value; if (!f) return toast('Pick a date');
    const note = $('#lvNote').value.trim(); let r = applyLeave(lvPick.t, f, t || f, note, lvPick.skip);
    if (r.punched && await confirmBox('Mark punched days as leave?', `${r.punched} day${r.punched === 1 ? ' has' : 's have'} a punch time. Mark ${r.punched === 1 ? 'it' : 'them'} as leave too? The punch times are kept.`, 'Yes, mark as leave')) { const r2 = applyLeave(lvPick.t, f, t || f, note, lvPick.skip, true); r = { ...r2, punched: 0 }; }
    if (!r.added) { leaveManager(); return toast(r.punched ? 'Those days have a punch — not changed' : 'No working day in that range', 3500); }
    done(say(r));
  };
  $('#lvBulkAdd').onclick = () => {
    const lines = $('#lvBulk').value.split(/\n+/).filter(x => x.trim()); const tot = { added: 0, off: 0, punched: 0 }; let n = 0, bad = 0;
    lines.forEach(line => {
      const m = line.match(/^\s*(cl|ml|ol|other|casual|medical)\b[\s:,-]*/i), t = m ? ({ cl: 'cl', casual: 'cl', ml: 'ml', medical: 'ml' }[m[1].toLowerCase()] || 'ol') : lvPick.t;
      const p = parseHolidayLines(m ? line.slice(m[0].length) : line); if (!p.out.length) { bad++; return; }
      const h = p.out[0], note = h.name === 'Holiday' ? '' : h.name, r = applyLeave(t, h.from, h.to || h.from, note, lvPick.skip);
      tot.added += r.added; tot.off += r.off; tot.punched += r.punched; n++;
    });
    if (!tot.added) return toast(bad ? 'No dates found. Use e.g. "CL 10 Jan 2027 Family program"' : 'No working day in those dates', 3500);
    done(say(tot, n) + (bad ? ` · ${bad} line${bad === 1 ? '' : 's'} not understood` : ''));
  };
  $$('#sheet [data-lvedit]').forEach(b => b.onclick = () => { const r = runs[+b.dataset.lvedit]; if (r) leaveEdit(r); });
  $$('#sheet [data-lvdel]').forEach(b => b.onclick = async () => {
    const r = runs[+b.dataset.lvdel]; if (!r) return;
    if (!(await confirmBox('Remove this leave?', `${LV_NAME[r.t]} · ${r.n} day${r.n === 1 ? '' : 's'}. Those days go back to normal.`, 'Remove', true))) return leaveManager();
    r.keys.forEach(clearLeaveDay); done('Leave removed');
  });
  $('#lvClose').onclick = closeModal;
  $('#lvForm').onclick = () => { const fr = $('#lvFrom').value || todayKey(), to = $('#lvTo').value || fr; leaveFormModal({ t: lvPick.t, from: fr, to: to < fr ? fr : to, note: $('#lvNote').value.trim() }); };
  $$('#sheet [data-lvform]').forEach(b => b.onclick = () => { const r = runs[+b.dataset.lvform]; if (r) leaveFormModal({ t: r.t, from: r.from, to: r.to, note: r.note, keys: r.keys }); });
}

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
    <p class="muted small" style="margin:8px 0 0">You get a notification <b>1 day before</b> and <b>${st().remMins || 5} min before</b> each reminder.</p></div>
  <div class="card"><h3><span>Upcoming ${ib('reminders')}</span><span class="sub">${up.length}</span></h3>${up.length ? up.map(reminderRow).join('') : '<div class="empty">No reminders</div>'}</div>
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
    if (!n.title || !n.date) return toast('Enter what and when');
    S.reminders = S.reminders.filter(x => x.id !== r.id).concat(n); save(); closeModal(); render(); scheduleReminderNotifications(); scheduleNightSummary();
    toast('Reminder set ✓');
  };
}
const N_REM_BASE = 7000;
async function scheduleReminderNotifications() {
  if (!(await notifReady())) return;
  punchNotifSoon();
  await cancelRange(N_REM_BASE, N_REM_BASE + 2000);
  const now = Date.now(); const list = []; let id = N_REM_BASE;
  for (const r of S.reminders) {
    if (r.done) continue;
    const at = remAt(r), d = new Date(at), whenTxt = `${DOW[d.getDay()]} ${fmtD(d)}, ${m12(d.getHours() * 60 + d.getMinutes())}`;
    const before = [{ ms: 86400000, label: 'Tomorrow' }, { ms: (st().remMins || 5) * 60000, label: `In ${st().remMins || 5} min` }];
    for (const b of before) {
      const t = at - b.ms;
      if (t > now + 3000 && id < N_REM_BASE + 1990) list.push({ id: id++, title: `🔔 ${r.title}`, body: `${b.label} · ${whenTxt}${r.note ? '\n' + r.note : ''}`, schedule: { at: new Date(t), allowWhileIdle: true }, channelId: 'classes', smallIcon: 'ic_stat_notify' });
    }
  }
  if (list.length) await safe(() => LN.schedule({ notifications: list }));
}

// ---- Import from another app (SQLite .db, CSV, Excel, JSON) ----
function loadScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  return new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = src; sc.onload = () => res(window[globalName]); sc.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(sc); });
}
async function loadSqlJs() { const init = await loadScript('vendor/sql-wasm.js', 'initSqlJs'); return init({ locateFile: f => 'vendor/' + f }); }
function parseCSV(text) {
  const first = text.split(/\r?\n/)[0] || '';
  const delim = [',', ';', '\t', '|'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x !== '')) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some(x => x !== '')) rows.push(row);
  return rows;
}
const toObjs = (head, rows) => rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
async function readAnyTables(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder().decode(buf.slice(0, 16));
  if (head.startsWith('SQLite format 3')) {
    const SQL = await loadSqlJs(); const db = new SQL.Database(buf);
    const names = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('android_metadata','room_master_table')");
    const tables = [];
    for (const [name] of (names[0] ? names[0].values : [])) {
      try { const r = db.exec(`SELECT * FROM "${name.replace(/"/g, '""')}" LIMIT 20000`); if (r[0] && r[0].values.length) tables.push({ name, cols: r[0].columns, rows: toObjs(r[0].columns, r[0].values) }); } catch { }
    }
    db.close(); return tables;
  }
  if (/\.(xlsx|xls|ods)$/i.test(file.name) || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    const X = await loadScript('vendor/xlsx.full.min.js', 'XLSX');
    const wb = X.read(buf, { type: 'array', cellDates: false });
    return wb.SheetNames.map(n => { const a = X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }); const cols = (a[0] || []).map(String); return { name: n, cols, rows: toObjs(cols, a.slice(1)) }; }).filter(t => t.rows.length);
  }
  const text = new TextDecoder().decode(buf).replace(/^﻿/, '');
  try {
    const j = JSON.parse(text);
    if (j && j.app === 'office-time-tracker') return { ownBackup: true };
    const arrs = Array.isArray(j) ? [['data', j]] : Object.entries(j).filter(([, v]) => Array.isArray(v));
    return arrs.filter(([, v]) => v.length && typeof v[0] === 'object').map(([n, v]) => ({ name: n, cols: [...new Set(v.flatMap(o => Object.keys(o)))], rows: v }));
  } catch { }
  const rows = parseCSV(text); if (rows.length < 2) return [];
  const cols = rows[0].map(c => String(c).trim()); return [{ name: file.name, cols, rows: toObjs(cols, rows.slice(1)) }];
}
const GUESS = {
  date: /^(date|day|work_?date|shift_?date|entry_?date|dt)$/i,
  start: /^(start|start_?(time|at|date|datetime|ts)?|in|in_?time|time_?in|clock_?in|check_?in|punch_?in|begin|from|entry|arrival)$/i,
  end: /^(end|end_?(time|at|date|datetime|ts)?|out|out_?time|time_?out|clock_?out|check_?out|punch_?out|finish|to|exit|departure|leave_?time)$/i,
  hours: /(hours|duration|total|worked|hrs|length)/i,
  note: /(note|notes|comment|description|remark|memo|type|status|reason|title|label)/i,
};
function guessMap(cols) {
  const m = {};
  const norm = c => String(c).trim().replace(/[\s\-.]+/g, '_');
  for (const k of ['start', 'end', 'date', 'hours', 'note']) m[k] = cols.find(c => GUESS[k].test(norm(c)) && !Object.values(m).includes(c)) || '';
  return m;
}
function scoreTable(t) { const m = guessMap(t.cols); return (m.start ? 4 : 0) + (m.end ? 3 : 0) + (m.date ? 2 : 0) + (m.hours ? 2 : 0) + (m.note ? 1 : 0) + Math.min(1, t.rows.length / 100); }
function parseTimeStr(t) {
  const m = String(t).trim().match(/^(\d{1,2})[:.](\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return null; let h = +m[1]; const ap = (m[4] || '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  return h * 60 + +m[2];
}
function parseDT(v, base) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return isNaN(v) ? null : v;
  const n = typeof v === 'number' ? v : (/^-?\d+(\.\d+)?$/.test(String(v).trim()) ? +v : NaN);
  if (!isNaN(n)) {
    if (n > 1e12) return new Date(n);
    if (n > 1e9) return new Date(n * 1000);
    if (n > 20000 && n < 80000) return new Date(Math.round((n - 25569) * 86400000) + new Date().getTimezoneOffset() * 60000); // Excel serial date
    if (n >= 0 && n < 1 && base) { const d = new Date(base); d.setHours(0, Math.round(n * 1440), 0, 0); return d; } // Excel time fraction
    return null;
  }
  const s0 = String(v).trim();
  let m = s0.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) { if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s0)) { const d = new Date(s0); if (!isNaN(d)) return d; } return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)); }
  const tm = parseTimeStr(s0);
  if (tm != null && base) { const d = new Date(base); d.setHours(0, tm, 0, 0); return d; }
  // "date time" e.g. "03/11/2026 08:21 AM"
  m = s0.match(/^(.*?)[\s,T]+(\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:am|pm)?)$/i);
  if (m) { const d = parseDateToken(m[1], new Date().getFullYear()); const t = parseTimeStr(m[2]); if (d && t != null) { d.setHours(0, t, 0, 0); return d; } }
  const d = parseDateToken(s0, new Date().getFullYear()); if (d) return d;
  const d2 = new Date(s0); return isNaN(d2) ? null : d2;
}
function convertRows(rows, map) {
  const days = {}; let skipped = 0;
  for (const row of rows) {
    const dateV = map.date ? parseDT(row[map.date]) : null;
    const base = dateV ? new Date(dateV.getFullYear(), dateV.getMonth(), dateV.getDate()) : null;
    let a = map.start ? parseDT(row[map.start], base) : null;
    let b = map.end ? parseDT(row[map.end], base || a) : null;
    let hrs = map.hours ? parseFloat(String(row[map.hours]).replace(',', '.')) : NaN;
    if (!isNaN(hrs)) { if (hrs > 1440) hrs /= 3600; else if (hrs > 24) hrs /= 60; }
    const note = map.note ? String(row[map.note] ?? '').trim() : '';
    const dayD = a || base; if (!dayD) { skipped++; continue; }
    const k = dkey(dayD), low = note.toLowerCase();
    if (a && b && b < a) b = new Date(b.getTime() + 86400000);
    if (a && !b && !isNaN(hrs)) b = new Date(a.getTime() + hrs * 3600000);
    const midnight = a && a.getHours() === 0 && a.getMinutes() === 0;
    const r = days[k] = days[k] || {};
    let status = null;
    if (/weekend|off ?day/.test(low)) status = 'auto';
    else if (/casual|\bcl\b/.test(low)) status = 'cl';
    else if (/medical|sick|\bml\b/.test(low)) status = 'ml';
    else if (/holiday|vacation|break|puja|eid|govt|festival/.test(low) || (midnight && note)) status = 'holiday';
    if (status && (midnight || !a)) { r.status = status; if (status !== 'auto') r.reason = note; continue; }
    if (!a && base && !isNaN(hrs) && hrs > 0) { const sch = st().schedule[base.getDay()] || ['09:00']; a = new Date(base); a.setHours(0, t2m(sch[0] || '09:00'), 0, 0); b = new Date(a.getTime() + hrs * 3600000); }
    if (!a) { if (note) r.note = note; continue; }
    if (!r.in || a.getTime() < r.in) r.in = a.getTime();
    if (b && (!r.out || b.getTime() > r.out)) { r.out = b.getTime(); r.outs = [{ at: r.out, type: 'punch' }]; }
    if (note) r.note = note;
  }
  for (const k of Object.keys(days)) { const r = days[k]; if (r.status === 'auto' && !r.in && !r.note) delete days[k]; }
  return { days, skipped };
}
async function importOther() {
  const f = await pickFile('*/*'); if (!f) return;
  toast('Reading file…', 4000);
  let tables;
  try { tables = await readAnyTables(f); } catch (e) { return toast('Could not read this file: ' + (e.message || e), 4000); }
  if (tables && tables.ownBackup) { toast('This is an FacultyDay backup — use Restore'); return restore(); }
  if (!tables || !tables.length) return toast('No table data found in this file', 3500);
  tables.sort((a, b) => scoreTable(b) - scoreTable(a));
  let ti = 0, map = guessMap(tables[0].cols), from = '', to = '', over = true;
  const draw = () => {
    const t = tables[ti]; const { days, skipped } = convertRows(t.rows, map);
    const keys = Object.keys(days).sort();
    if (!from || from < keys[0] || from > keys[keys.length - 1]) from = keys[0] || '';
    if (!to || to > keys[keys.length - 1] || to < keys[0]) to = keys[keys.length - 1] || '';
    const sel = keys.filter(k => k >= from && k <= to);
    const clash = sel.filter(k => S.days[k] && (S.days[k].in || (S.days[k].status && S.days[k].status !== 'auto'))).length;
    const sel1 = (k, label) => `<div><label class="lbl">${label}</label><select data-map="${k}"><option value="">— none —</option>${t.cols.map(c => `<option ${map[k] === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>`;
    const prev = sel.slice(-5).map(k => { const r = days[k]; return `<div class="li"><div class="grow"><b>${DOW[pkey(k).getDay()]} ${fmtD(pkey(k))} ${pkey(k).getFullYear()}</b><span>${r.in ? ts12(r.in) + '–' + (r.out ? ts12(r.out) : '?') : ''}${r.status && r.status !== 'auto' ? TYPE_LABEL[r.status] : ''}${r.reason || r.note ? ' · ' + esc(r.reason || r.note) : ''}</span></div><b class="small">${r.in && r.out ? hm((r.out - r.in) / 60000) : ''}</b></div>`; }).join('');
    openModal(`<h2>Import from another app</h2>
      <div class="muted small">${esc(f.name)} · ${t.rows.length} rows${skipped ? ` · ${skipped} rows without a date skipped` : ''}</div>
      ${tables.length > 1 ? `<label class="lbl">Table / sheet</label><select id="imT">${tables.map((x, i) => `<option value="${i}" ${i === ti ? 'selected' : ''}>${esc(x.name)} (${x.rows.length} rows)</option>`).join('')}</select>` : ''}
      <div class="muted small" style="margin-top:8px">Columns were detected automatically — change them if something looks wrong.</div>
      <div class="grid2">${sel1('start', 'Start / punch in')}${sel1('end', 'End / punch out')}${sel1('date', 'Date (if separate)')}${sel1('hours', 'Hours (optional)')}</div>
      ${sel1('note', 'Note / type (leave, holiday…)')}
      ${keys.length ? `<div class="grid2"><div><label class="lbl">From</label><input type="date" id="imFrom" value="${from}"></div><div><label class="lbl">To</label><input type="date" id="imTo" value="${to}"></div></div>
      <div class="chips" style="margin-top:8px"><button class="chip" data-r="cycle">This month</button><button class="chip" data-r="2cycle">Last 2 months</button><button class="chip" data-r="all">All</button></div>
      <div class="daytitle">Preview (last ${Math.min(5, sel.length)} of ${sel.length} days)</div>${prev}
      ${clash ? `<label class="switch"><span><b>Update existing days</b><br><span class="muted small">${clash} days already have data — on = replace them with this file</span></span><input type="checkbox" id="imOver" ${over ? 'checked' : ''}></label>` : ''}` : '<div class="banner" style="margin-top:10px">No days could be read — pick the right Start / Date columns.</div>'}
      <div class="grid2" style="margin-top:14px"><button class="btn" id="imNo">Cancel</button><button class="btn primary" id="imYes" ${sel.length ? '' : 'disabled'}>Import ${sel.length} days</button></div>`);
    if ($('#imT')) $('#imT').onchange = e => { ti = +e.target.value; map = guessMap(tables[ti].cols); from = to = ''; draw(); };
    $$('#sheet [data-map]').forEach(x => x.onchange = () => { map[x.dataset.map] = x.value; draw(); });
    if ($('#imFrom')) { $('#imFrom').onchange = e => { from = e.target.value; draw(); }; $('#imTo').onchange = e => { to = e.target.value; draw(); }; }
    if ($('#imOver')) $('#imOver').onchange = e => { over = e.target.checked; };
    $$('#sheet [data-r]').forEach(b => b.onclick = () => {
      const c = cycleOf(new Date());
      if (b.dataset.r === 'cycle') { from = dkey(c.start); to = dkey(c.end); }
      else if (b.dataset.r === '2cycle') { from = dkey(cycleOf(addDays(c.start, -1)).start); to = dkey(c.end); }
      else { from = keys[0]; to = keys[keys.length - 1]; }
      draw();
    });
    $('#imNo').onclick = closeModal;
    $('#imYes').onclick = () => {
      let n = 0;
      for (const k of sel) {
        const ex = S.days[k];
        if (ex && !over && (ex.in || (ex.status && ex.status !== 'auto'))) continue;
        const nw = { ...days[k] };
        if (ex && ex.note && !nw.note) nw.note = ex.note;
        if (ex && ex.target != null) nw.target = ex.target;
        S.days[k] = nw; n++;
      }
      save(); closeModal(); render(); scheduleAll(); toast(`✓ Imported ${n} days`);
    };
  };
  draw();
}

// ---------------- NEXT DAY + 9 PM summary ----------------
function dayPlan(date) {
  const k = dkey(date), type = dayType(k), r = S.days[k] || {};
  const sch = st().schedule[date.getDay()] || [];
  const classes = st().classesOn !== false && (type === 'work' || r.present) ? classesOn(date) : [];
  const duties = st().invigOn && S.invig && window.Parser ? myDuties().filter(d => d.date === k) : [];
  const rems = S.reminders.filter(x => !x.done && x.date === k).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  return { k, date, type, reason: reasonOf(k), sch, target: targetMin(k), classes, duties, rems };
}
function planLines(p) {
  const L = [];
  L.push(p.type === 'work' ? `🏢 Office ${p.sch[0] ? `${m12(t2m(p.sch[0]))}–${m12(t2m(p.sch[1]))}` : ''} · need about ${hm(needAhead(p.k))}` : `${p.type === 'weekend' ? '😊 ' : '🔐 '}${TYPE_LABEL[p.type]}${p.reason ? ' — ' + p.reason : ''}`);
  if (p.classes.length) L.push(`📚 ${p.classes.length} class${p.classes.length > 1 ? 'es' : ''}: ` + p.classes.map(c => `${m12(c.start)} R${c.room} ${c.section}`).join(', '));
  p.duties.forEach(d => L.push(`📝 Exam duty ${d.time || ''} Room ${d.room}${d.ci ? ' (CI)' : ''}`));
  p.rems.forEach(x => L.push(`🔔 ${x.time ? m12(t2m(x.time)) + ' ' : ''}${x.title}`));
  return L;
}
function nextDay() { return addDays(new Date(), 1); }
async function renderNextDay() {
  if (st().invigOn && S.invig && !window.Parser) await loadInvigParser();
  const d = nextDay(), p = dayPlan(d);
  header('Next day', fmtDL(d));
  const nxtWork = p.type !== 'work' ? (() => { for (let i = 2; i < 10; i++) { const x = addDays(new Date(), i); if (dayType(dkey(x)) === 'work') return x; } })() : null;
  view.innerHTML = `${daySwitch()}
  <div class="card" style="text-align:center">
    <div class="tb-title">${DOWL[d.getDay()]}</div><div class="muted">${fmtD(d)} ${d.getFullYear()}</div>
    <div class="preset" style="margin-top:10px"><span class="pill ${p.type}">${TYPE_LABEL[p.type]}${p.reason ? ' · ' + esc(p.reason) : ''}</span>
      ${p.type === 'work' && p.sch[0] ? `<span class="pill">🕘 ${m12(t2m(p.sch[0]))} – ${m12(t2m(p.sch[1]))}</span><span class="pill">🎯 about ${hm(needAhead(p.k))}</span>` : ''}</div>
    ${p.type !== 'work' ? `<div class="muted small">No office tomorrow.${nxtWork ? ` Next working day: <b>${DOWL[nxtWork.getDay()]}, ${fmtD(nxtWork)}</b>` : ''}</div>` : ''}
  </div>
  ${st().classesOn !== false ? `<div class="card"><h3><span>📚 Classes</span><span class="sub">${p.classes.length}</span></h3>${p.classes.length ? p.classes.map(c => classCard(c)).join('') : S.classes.length ? '<div class="empty">No classes 🎉</div>' : needRoutine('classes')}</div>` : ''}
  ${st().invigOn ? `<div class="card"><h3><span>📝 Exam duty</span><span class="sub">${p.duties.length}</span></h3>${p.duties.length ? p.duties.map(x => dutyCard(x)).join('') + '<div class="srcnote" style="border-color:var(--warn);color:var(--warn)">⚠️ Match with the main sheet — the officially shared invigilator list.</div>' : `<div class="empty">${S.invig ? 'No exam duty 🎉' : 'Invigilator list not uploaded'}</div>`}</div>` : ''}
  <div class="card"><h3><span>🔔 Reminders</span><span class="sub">${p.rems.length}</span></h3>${p.rems.length ? p.rems.map(reminderRow).join('') : '<div class="empty">No reminders</div>'}<button class="btn sm" data-act="addRem" style="margin-top:6px">＋ Add reminder</button></div>
  ${st().nightSummary ? `<div class="muted small" style="text-align:center">🌙 You also get all of this in one notification at ${m12(t2m(st().nightTime || '21:00'))} tonight.</div>` : ''}`;
}
// "Upcoming" — the next things from now (classes, exam duties, reminders, holidays)
let upOpen = false;
// Two short lines under the circle: what is running now (time left) and what comes next (time until it starts)
const leftTxt = ms => { const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), sc = t % 60; return h ? `${h}h ${pad(m)}m ${pad(sc)}s` : m ? `${m}m ${pad(sc)}s` : `${sc}s`; };
function taskNowTick(full) {
  const el = $('#taskNow'); if (!el) return;
  if (full || !taskNowTick._t || Date.now() - taskNowTick._t > 30000) { taskNowTick._t = Date.now(); try { taskNowTick._l = upcomingItems(1).filter(x => x.sub !== 'All day'); } catch { taskNowTick._l = []; }
    if (isNative && NT && syncNative._tj != null) { const j = JSON.stringify(taskNowTick._l.slice(0, 30).map(x => ({ s: x.at, e: x.end || 0, t: x.kind === 'rem' ? x.title : '', k: x.kind || '', r: x.room || '' }))); if (j !== syncNative._tj) syncNative(); } }
  const now = Date.now(), L = taskNowTick._l || [];
  const run = L.filter(x => x.end && x.at <= now && x.end > now).sort((a, b) => a.end - b.end)[0];
  const nxt = L.find(x => x.at > now && x !== run);
  const line = (cls, lbl, x, txt) => `<div class="tn ${cls}"><span class="tn-l">${lbl}</span><span class="tn-t">${x.icon} ${esc(x.title)}</span><span class="tn-w">${txt}</span><button class="tn-x" data-act="tnHide" data-k="${cls === 'run' ? 'tnNow' : 'tnNext'}" aria-label="Hide">×</button></div>`;
  const nd = x => dkey(new Date(x.at)) === todayKey() ? '' : 'tomorrow ';
  const h = (run && st().tnNow !== false ? line('run', 'Now', run, `<b>${leftTxt(run.end - now)}</b> left · ends ${ts12(run.end)}`) : '')
    + (nxt && st().tnNext !== false ? line('next', 'Next', nxt, `starts in <b>${leftTxt(nxt.at - now)}</b> · ${nd(nxt)}${ts12(nxt.at)}`) : '');
  if (el._h !== h) { el.innerHTML = h; el._h = h; }
}
function upcomingItems(days = 14) {
  const now = Date.now(), out = [];
  for (let i = 0; i <= days; i++) {
    const d = addDays(new Date(), i), k = dkey(d), p = dayPlan(d), base = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    if (i > 0 && (p.type === 'holiday' || p.type === 'cl' || p.type === 'ml' || p.type === 'ol')) out.push({ at: base, icon: DAY_EMO[p.type] || '🏖', title: `${TYPE_LABEL[p.type]}${p.reason ? ' — ' + p.reason : ''}`, sub: 'All day' });
    p.classes.forEach(c => out.push({ kind: 'class', room: c.room, at: base + c.start * 60000, end: base + c.end * 60000, icon: '📚', title: `Room ${c.room} · Sec ${c.section}`, sub: `${m12(c.start)} · ${c.course}` }));
    p.duties.forEach(x => out.push({ kind: 'duty', room: x.room, at: base + (x.start || 540) * 60000, end: base + (x.end || ((x.start || 540) + 90)) * 60000, icon: '📝', title: `Exam duty · Room ${x.room}${x.ci ? ' (CI)' : ''}`, sub: `${x.time || ''}${x.with && x.with.length ? ' · with ' + x.with.join(', ') : ''}` }));
    p.rems.forEach(x => out.push({ kind: 'rem', at: base + (t2m(x.time || '09:00')) * 60000, icon: '🔔', title: x.title, sub: `${x.time ? m12(t2m(x.time)) : ''}${x.note ? ' · ' + x.note : ''}` }));
  }
  return out.filter(x => (x.end || x.at + 60000) > now).sort((a, b) => a.at - b.at);
}
function whenLabel(at, end) {
  const d = new Date(at), k = dkey(d), t = todayKey(), tm = dkey(addDays(new Date(), 1));
  const left = at - Date.now();
  if (left <= 0) return end ? `● Running · ends in ${leftTxt(end - Date.now())}` : '● Now';
  if (k === t) return left < 3600000 ? `In ${leftTxt(left)}` : `Today, in ${leftTxt(left)}`;
  if (k === tm) return 'Tomorrow';
  return `${DOW[d.getDay()]}, ${fmtD(d)}`;
}
function upcomingCard() {
  if (st().invigOn && S.invig && !window.Parser) { loadInvigParser().then(() => { if (tab === 'home' && homeView === 'today') renderHome(); }); }
  const items = upcomingItems();
  const row = (x, big) => `<div class="li" style="${big ? 'padding:4px 0 8px' : ''}"><div class="avatar" style="${big ? 'width:46px;height:46px;font-size:22px' : 'font-size:18px'}">${x.icon}</div><div class="grow"><b style="${big ? 'font-size:16px' : ''}">${esc(x.title)}</b><span>${esc(x.sub)}</span></div><span class="pill ${x.at - Date.now() < 3600000 ? 'ok' : ''}" style="white-space:nowrap" data-wl="${x.at}|${x.end || 0}">${whenLabel(x.at, x.end)}</span></div>`;
  if (!items.length) return `<div class="card"><h3><span>⏭ Upcoming</span></h3><div class="empty">Nothing coming up in the next 2 weeks 🎉</div></div>`;
  const more = items.slice(1, 11);
  return `<div class="card"><h3><span>⏭ Upcoming</span><span class="sub">${items.length > 10 ? '10+' : items.length} item${items.length > 1 ? 's' : ''}</span></h3>
    ${row(items[0], true)}
    ${more.length ? (upOpen ? more.map(x => row(x)).join('') + '<button class="btn sm ghost" data-act="upToggle">Show less ▲</button>' : `<button class="btn sm" data-act="upToggle">+${more.length} more ▼</button>`) : ''}
  </div>`;
}
const N_NIGHT_BASE = 8000;
async function scheduleNightSummary() {
  if (!isNative || !LN) return;
  const perm = await safe(() => LN.checkPermissions()); if (!perm || perm.display !== 'granted') return;
  await cancelRange(N_NIGHT_BASE, N_NIGHT_BASE + 20);
  if (!st().nightSummary) return;
  if (st().invigOn && S.invig) await safe(() => loadInvigParser());
  const [h, m] = (st().nightTime || '21:00').split(':').map(Number); const list = [];
  for (let i = 0; i < 10; i++) {
    const eve = addDays(new Date(), i), at = new Date(eve.getFullYear(), eve.getMonth(), eve.getDate(), h || 21, m || 0);
    if (at.getTime() <= Date.now() + 3000) continue;
    const p = dayPlan(addDays(eve, 1));
    if (p.type !== 'work' && !p.classes.length && !p.duties.length && !p.rems.length) continue;
    const L = planLines(p);
    list.push({ id: N_NIGHT_BASE + i, title: `🌙 Tomorrow · ${DOW[p.date.getDay()]}, ${fmtD(p.date)}`, body: L.join('\n'), largeBody: L.join('\n'), summaryText: 'Next day plan', schedule: { at, allowWhileIdle: true }, channelId: 'classes', smallIcon: 'ic_stat_notify' });
  }
  if (list.length) await safe(() => LN.schedule({ notifications: list }));
}

// ---------------- EXAM DUTY (invigilation) ----------------
let dutyView = 'mine', dutyQuery = '', dutyDate = '';
const loadInvigParser = () => loadScript('js/invig-parser.js', 'Parser');
async function pdfItemsAll(buf) {
  const lib = await loadPdfJs(); const doc = await lib.getDocument({ data: new Uint8Array(buf) }).promise; const out = [];
  for (let i = 1; i <= doc.numPages; i++) { const pg = await doc.getPage(i); const vp = pg.getViewport({ scale: 1 }); const tc = await pg.getTextContent(); tc.items.forEach(it => { if (!it.str) return; const t = it.transform; out.push({ str: it.str, x: t[4], y: vp.height - t[5], w: it.width, h: it.height || Math.abs(t[3]), page: i }); }); }
  return out;
}
async function sheetGrids(buf) { const X = await loadScript('vendor/xlsx.full.min.js', 'XLSX'); const wb = X.read(buf, { cellDates: true }); return wb.SheetNames.map(n => X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' })); }
const isPdfBuf = (name, buf) => /\.pdf$/i.test(name) || new Uint8Array(buf.slice(0, 4)).join() === '37,80,68,70';
// A routine or invigilator file often carries only a few names (Head, coordinators) and not the teacher list: then the list already in the app stays.
const facIncomplete = n => n < ((S.routine && S.routine.faculty) || []).length / 2;
function setSharedFaculty(map, file, listOnly) {
  const R = ensureRoutine();
  const list = Object.values(map || {}).filter(f => f && (f.name || f.initial)).map(f => ({ id: uid(), name: f.name || '', initial: (f.initial || '').toUpperCase(), designation: f.designation || '', subject: f.subject || '', phone: (f.phones || [])[0] || f.phone || '', email: f.email || '' }));
  if (!list.length || (!listOnly && facIncomplete(list.length))) return 0;
  R.faculty = list; R.updated.faculty = { at: Date.now(), file }; R.bundled = false;
  return list.length;
}
async function uploadDuty(kind) {
  const f = await pickFile(kind === 'fac' ? '.pdf,.xlsx,.xls,.csv,application/pdf' : '.xlsx,.xls,.csv,.pdf,application/pdf'); if (!f) return;
  toast('Reading file…', 6000);
  try {
    const P = await loadInvigParser(); const buf = await f.arrayBuffer();
    if (kind === 'fac') {
      let fac = {};
      if (isPdfBuf(f.name, buf)) fac = P.pdfItemsToFaculty(await pdfItemsAll(buf)); else (await sheetGrids(buf)).forEach(g => Object.assign(fac, P.parseFacultyGrid(g)));
      if (!Object.keys(fac).length) return toast('No faculty list found in this file', 3500);
      const n = setSharedFaculty(fac, f.name, true);
      S.invig = S.invig || { duties: [], meta: {}, faculty: {} }; S.invig.faculty = {}; S.invig.facFile = f.name; save(); tab === 'duty' ? renderDuty() : render();
      return toast(`✓ ${n} teachers loaded — shared with Classes`);
    }
    let sched = null, fac = {};
    if (isPdfBuf(f.name, buf)) { const items = await pdfItemsAll(buf); sched = P.pdfItemsToSchedule(items); fac = P.pdfItemsToFaculty(items) || {}; }
    else (await sheetGrids(buf)).forEach(g => { const r = P.gridToSchedule(g); if (r && (!sched || r.duties.length > sched.duties.length)) sched = r; Object.assign(fac, P.parseFacultyGrid(g)); });
    if (!sched || !sched.duties.length) return toast('No duty list found in this file', 3500);
    const nFac = Object.keys(fac).length ? setSharedFaculty(fac, f.name) : 0;
    sched.duties.forEach(d => { d.id = uid(); });
    S.invig = { duties: sched.duties, meta: sched.meta || {}, faculty: nFac ? {} : (S.invig && S.invig.faculty) || {}, file: f.name, at: Date.now(), facFile: nFac ? f.name : (S.invig && S.invig.facFile) || '' };
    save(); dutyView = 'mine'; tab === 'duty' ? renderDuty() : render(); scheduleDutyNotifications();
    const mine = S.invig.duties.filter(d => d.fac === st().initial).length;
    toast(`✓ ${sched.duties.length} duties loaded${st().initial ? ` · ${mine} for ${st().initial}` : ''}${!nFac && ((S.routine && S.routine.faculty) || []).length ? ' · previous teacher list kept' : ''}`, 3500);
  } catch (e) { console.error(e); toast('Could not read: ' + (e.message || e), 4000); }
}
function facInfo(ini) {
  const r = ((S.routine && S.routine.faculty) || []).find(x => x.initial === ini);
  if (r) return { id: r.id, name: r.name, phone: r.phone, designation: r.designation, subject: r.subject, email: r.email };
  const f = S.invig && S.invig.faculty && S.invig.faculty[ini];
  if (f) return { name: f.name, phone: (f.phones || [])[0] || f.phone || '', designation: f.designation || '', subject: f.subject || '', email: f.email || '' };
  return { name: '', phone: '' };
}
// Profile of one teacher from the teacher list (opened by tapping a teacher's name)
const profAttr = (ini, id) => `data-act="teacher" data-i="${esc(ini || '')}"${id ? ` data-id="${esc(id)}"` : ''}`;
function teacherProfile(ini, id) {
  if (S.routine) ensureIds();
  const f = (id && ((S.routine && S.routine.faculty) || []).find(x => x.id === id)) || facInfo(ini), known = !!f.name;
  const row = (k, v) => v ? `<div class="li"><div class="grow"><span>${k}</span><b>${esc(v)}</b></div></div>` : '';
  openModal(`<div class="row" style="gap:12px;align-items:center"><div class="avatar" style="width:54px;height:54px;font-size:16px">${esc((ini || f.name || '?').slice(0, 4))}</div><div class="grow"><h2 style="margin:0">${esc(f.name || ini)}</h2><div class="muted small">${esc([f.designation, f.subject].filter(Boolean).join(' · '))}</div></div></div>
    <div style="margin-top:10px">${row('Initial', ini)}${row('Phone', f.phone || (known ? 'No number in the teacher list' : ''))}${row('Email', f.email)}</div>
    ${known ? '' : '<div class="empty">This teacher is not in the teacher list. Upload the list or add them in Classes → Teachers.</div>'}
    ${f.phone ? `<button class="btn primary block" data-act="dial" data-num="${esc(f.phone)}" style="margin-top:14px">📞 Call</button>` : ''}
    <div class="grid2" style="margin-top:8px">${f.phone && f.id ? `<button class="btn" data-act="saveOne" data-kind="fac" data-key="${esc(f.id)}">＋👤 Save contact</button>` : ''}<button class="btn" id="tpClose">Close</button></div>`);
  $('#tpClose').onclick = closeModal;
}
const ciChip = (ini, room) => facChip(ini, room).replace(/^<span class="pill"([^>]*)>/, '<span class="pill cichip"$1><b class="cilbl">⭐ CI</b>');
// info = [{ fac, room }]: the room where each CI of this block has duty
const ciRow = (list, info) => `<div class="cirow">${[...new Set(list)].map(i => ciChip(i, [...new Set((info || []).filter(c => c.fac === i && c.room).map(c => c.room))].join(', '))).join('')}</div>`;
const facChip = (ini, room) => { const i = facInfo(ini); return `<span class="pill" style="margin:2px 4px 2px 0"><span ${profAttr(ini)}>${esc(ini)}${i.name ? ' · ' + esc(i.name) : ''}${room ? `<span class="ciroom">Duty in Room ${esc(room)}</span>` : ''}</span>${i.phone ? ` <a data-act="dial" data-num="${esc(i.phone)}" style="text-decoration:none">📞</a>` : ''}</span>`; };
const dutyDateLbl = d => { const x = pkey(d.date); return `${DOW[x.getDay()]}, ${pad(x.getDate())} ${MON[x.getMonth()]}`; };
function myDuties() {
  if (!S.invig || !window.Parser || !st().initial) return [];
  return window.Parser.facultyDuties({ duties: S.invig.duties, meta: S.invig.meta }, st().initial).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
}
function dutyState(d) {
  const t = todayKey(); if (d.date < t) return 'done'; if (d.date > t) return 'up';
  const n = new Date(), nm = n.getHours() * 60 + n.getMinutes(), st0 = d.start != null && d.start < 9999 ? d.start : null, en = d.end != null && d.end < 9999 ? d.end : (st0 != null ? st0 + 90 : null);
  if (en != null && nm >= en) return 'done'; if (st0 != null && nm >= st0) return 'now'; return 'up';
}
// time slots of one exam day: each slot (R1, R2 … or a different time) gets its own colour and name
const SLOT_COL = ['#2563eb', '#d97706', '#7c3aed', '#059669', '#db2777', '#0891b2'];
const slotKeyOf = d => `${d.start != null ? d.start : ''}|${d.shift || d.slot || d.time || ''}`;
function slotInfo(d) {
  const all = ((S.invig && S.invig.duties) || []).filter(x => x.date === d.date), seen = new Map();
  all.slice().sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999)).forEach(x => { const k = slotKeyOf(x); if (!seen.has(k)) seen.set(k, seen.size); });
  const i = seen.has(slotKeyOf(d)) ? seen.get(slotKeyOf(d)) : 0;
  return { i, n: seen.size, name: d.shift && d.shift.length <= 6 ? d.shift : `Slot ${i + 1}` };
}
const slotColor = d => SLOT_COL[slotInfo(d).i % SLOT_COL.length];
const slotTag = d => { const si = slotInfo(d); return `<span class="slottag" style="background:${SLOT_COL[si.i % SLOT_COL.length]}">${esc(si.name)}</span>`; };
// One person on a duty card: initial, name, number and 📞. For a CI also the room of the CI. Tapping the name opens the profile.
function dutyPerson(ini, ci, room) {
  const i = facInfo(ini);
  return `<div class="dprow"><div class="dperson ${ci ? 'ci' : ''}"><div class="dp-main" ${profAttr(ini)}><span class="dp-av">${esc(ini)}</span><span class="dp-t"><b>${esc(i.name || ini)}${ci ? ' <span class="citag">⭐ CI</span>' : ''}</b>${i.phone ? `<span>${esc(i.phone)}</span>` : ''}</span></div>${i.phone ? `<a class="dp-call" data-act="dial" data-num="${esc(i.phone)}" aria-label="Call ${esc(i.name || ini)}">📞</a>` : ''}</div>${room ? `<span class="dp-room">in Room <b>${esc(room)}</b></span>` : ''}</div>`;
}
function dutyCard(d, opts = {}) {
  const ds = dutyState(d), past = ds === 'done', x = pkey(d.date), withs = [...new Set(d.with || [])], cis = [...new Set(d.ciList || [])];
  const ciRoom = i => [...new Set((d.ciInfo || []).filter(c => c.fac === i && c.room).map(c => c.room))].join(', ');
  const callCi = cis.filter(i => i !== d.fac && facInfo(i).phone);
  const acts = callCi.map(i => `<button class="call dcall" data-act="dial" data-num="${esc(facInfo(i).phone)}">📞 Call CI${callCi.length > 1 ? ' ' + esc(i) : ''}</button>`).join('')
    + (d.id && !past && opts.mine ? `<button class="call" data-act="dutySwap" data-id="${d.id}">🔄 Swap</button>` : '')
    + (d.id && editMode.duty ? `<button class="call" data-act="editDuty" data-id="${d.id}">✎ Edit</button>` : '');
  return `<div class="cls dcard ${past ? 'done' : ''} ${opts.next || ds === 'now' ? 'now' : ''}" style="border-left-color:${slotColor(d)}">
    <div class="ddate"><b>${pad(x.getDate())}</b><span class="m">${MON[x.getMonth()]}</span><span>${DOW[x.getDay()]}</span></div>
    <div class="info"><div class="l1">${slotTag(d)}<span class="dtime">${esc(d.time || d.shiftDisplay || '')}</span>${ds === 'now' ? '<span class="dstate ok">● Running now</span>' : !past && opts.next ? '<span class="dstate ok">Next duty</span>' : ''}${d.date === dkey(addDays(new Date(), 1)) ? '<span class="dstate">Tomorrow</span>' : ''}</div>
      <div class="droom">Room <b>${esc(d.room)}</b></div>
      <div class="l2">Invigilator${d.ci ? ' <span class="citag">⭐ CI</span>' : ''}${d.shift && d.shift !== slotInfo(d).name ? ' · ' + esc(d.shift) : ''}${past ? ' · <b class="donetag">✅ Completed</b>' : ''}${manFlag(d)}${d.clash && d.clash.length ? ` · <span style="color:var(--bad)">clash: ${esc(d.clash.join(', '))}</span>` : ''}</div>
      ${withs.length ? `<div class="dlbl">Duty with</div>${withs.map(i => dutyPerson(i)).join('')}` : ''}
      ${cis.length ? `<div class="dlbl">Chief invigilator of this shift</div>${cis.map(i => dutyPerson(i, true, ciRoom(i))).join('')}` : ''}
      ${d.swapNote ? `<div class="small" style="margin-top:8px"><span class="swaptag">🔄 ${esc(d.swapNote)}</span> <button class="linkbtn" data-act="dutyUnswap" data-id="${d.id}">Undo swap</button></div>` : ''}
      ${acts ? `<div class="acts">${acts}</div>` : ''}
    </div></div>`;
}
function slotCard(g, opts = {}) {
  const ci = [...new Set(g.ciList || [])], facs = [...new Set(g.facs)];
  const ed = f => editMode.duty ? (() => { const o = S.invig.duties.find(x => x.date === g.date && x.slot === g.slot && x.room === g.room && x.fac === f); return o ? `<button class="call" data-act="editDuty" data-id="${o.id}" style="padding:2px 6px">✎</button> ` : ''; })() : '';
  return `<div class="cls" style="border-left-color:${slotColor(g)}"><div class="room"><b>${esc(g.room)}</b><span>Room</span></div><div class="info">${opts.compact ? '' : `<div class="l1">${slotTag(g)}${dutyDateLbl(g)} · ${esc(g.time || g.shiftDisplay || '')}</div>`}
    <div class="small" style="margin-top:4px">${facs.map(f => facChip(f) + ed(f)).join('')}</div>${ci.length ? ciRow(ci, g.ciInfo) : ''}</div></div>`;
}
function balanceCardInner() {
  const now = new Date(), isAuto = (st().balKind || 'auto') === 'auto', kind = effKind(st().balKind || 'auto');
  const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const r = kind === 'today' ? { start: t0, end: t0 } : kind === 'week' ? weekOf(now) : kind === 'seg' ? segOf(now) : cycleOf(now);
  const sum = summarize(r.start, r.end), tk = todayKey();
  const bal = sum.creditToDate - sum.targetToDate;
  const pl = aheadPlan(r), needAll = pl.need;
  return `<h3><span>⚖️ Balance till today ${ib('balToday')}</span></h3>
    <div class="chips" style="justify-content:flex-start;margin-bottom:6px">${[['auto', '⚡ Highest (auto)'], ...kindChips()].map(([a, l]) => `<button class="chip sm ${(isAuto ? a === 'auto' : kind === a) ? 'on' : ''}" data-act="balKind" data-v="${a}">${l}</button>`).join('')}</div>${isAuto ? `<div class="muted small" style="margin:-2px 0 8px">Auto picks whichever needs more today — now: <b>${{ week: 'Week', seg: segLabel(), month: payLabel() }[kind] || kind}</b>.</div>` : ''}
    ${progressHTML({ today: 'Today', week: 'This week', seg: segLabel(), month: st().payMode === 'days' ? 'This pay period' : 'This month' }[kind], kind === 'today' ? '' : rangeLabel(r), sum.credit, sum.target, kind === 'today' ? {} : { toDate: sum.targetToDate })}
    ${(() => { const tDone = !(S.active && dkey(new Date(S.active.in)) === tk) && recOf(tk).out, past = sum.days.filter(d => (d.key < tk || (d.key === tk && tDone)) && d.target > 0); if (!past.length) return ''; const avg = past.reduce((a, d) => a + d.credit, 0) / past.length, per = dailyMin(), dv = avg - per;
      return `<div class="stat" style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:center"><div><div class="k">Your average per day (${past.length} day${past.length === 1 ? '' : 's'})</div><div class="v ${dv >= 0 ? 'plus' : 'minus'}">${hm(avg)}</div><div class="k" style="color:var(${dv >= 0 ? '--ok' : '--warn'})">${dv >= 0 ? '+' : '−'}${hm(Math.abs(dv))}/day vs office ${hm(per)}</div></div><div style="text-align:right"><div class="k">Needed per day · ${{ today: 'today', week: 'this week', seg: `${segLabel()} avg`, month: st().payMode === 'days' ? 'this pay period' : 'this month' }[kind]}</div><div class="v">${kind === 'today' ? hm(targetMin(tk)) : pl.days ? hm(pl.avg) : needAll > 0 ? '—' : '0h 00m'}</div><div class="k">${kind === 'today' ? 'office day' : pl.days ? `for ${pl.days} working day${pl.days === 1 ? '' : 's'} left` : needAll > 0 ? 'no working day left' : 'complete ✓'}</div></div></div>`; })()}
    <div class="muted small">${kind === 'today' && !targetMin(tk) ? `No office today (${TYPE_LABEL[dayType(tk)]}).` : needAll > 0 ? '' : `✅ ${kind === 'today' ? 'Today' : kind === 'week' ? 'Week' : kind === 'seg' ? segLabel() + ' block' : payLabel()} complete (+${hm(sum.credit - sum.target)}).`}</div>
    <button class="linkbtn" data-act="allProg" style="margin-top:8px">${st().allProg ? 'Hide all periods ▴' : 'Compare all periods ▾'}</button>
    ${st().allProg ? `<div class="nu-body"><div id="progs"></div><div class="muted small" style="margin-top:6px">${anyCounted() ? 'Counting ' + [st().countWeekend && 'weekend', st().countLeave && 'leave', st().countHoliday && 'holiday'].filter(Boolean).join(' + ') + ' as 6h' : 'Working days only'} · tap a row to show it above ${ib('progress')}</div></div>` : ''}`;
}
let homeOpen = { today: false };
function nextUpCard(now, todays, nextIdx, nx, k) {
  const t = todayTasksParts(now, todays, nextIdx, nx, k), items = upcomingItems(), first = items[0];
  const showCls = st().classesOn !== false;
  const big = first ? `<div class="li nextbig"><div class="avatar">${first.icon}</div><div class="grow"><b>${esc(first.title)}</b><span>${esc(first.sub)}</span></div><span class="pill ${first.at - Date.now() < 3600000 ? 'ok' : ''}" style="white-space:nowrap" data-wl="${first.at}|${first.end || 0}">${whenLabel(first.at, first.end)}</span></div>`
    : `<div class="empty" style="padding:8px">Nothing coming up in the next 2 weeks 🎉</div>`;
  const cnt = [showCls && t.cls ? `${t.cls} class${t.cls === 1 ? '' : 'es'}` : '', t.duties ? `${t.duties} dut${t.duties === 1 ? 'y' : 'ies'}` : '', t.rems ? `${t.rems} reminder${t.rems === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') || 'nothing';
  const more = items.slice(1, 11);
  return `<div class="card todaycard">
    <h3><span>📋 Next up ${ib('todayClasses')}</span><span class="sub">${items.length > 10 ? '10+' : items.length} upcoming</span></h3>
    ${big}
    <div class="nu-links"><button class="linkbtn" data-act="homeOpen" data-v="today">Today: ${cnt} ${homeOpen.today ? '▴' : '▾'}</button>${more.length ? `<button class="linkbtn" data-act="upToggle">Upcoming: ${more.length} more ${upOpen ? '▴' : '▾'}</button>` : ''}</div>
    ${homeOpen.today ? `<div class="nu-body">${showCls && S.classes.length ? `<div style="text-align:right;margin-bottom:4px">${routineDateHTML(true)}</div>` : ''}${t.html}</div>` : ''}
    ${upOpen && more.length ? `<div class="nu-body"><div class="daytitle">⏭ Upcoming</div>${more.map(x => `<div class="li"><div class="avatar" style="font-size:18px">${x.icon}</div><div class="grow"><b>${esc(x.title)}</b><span>${esc(x.sub)}</span></div><span class="pill" style="white-space:nowrap" data-wl="${x.at}|${x.end || 0}">${whenLabel(x.at, x.end)}</span></div>`).join('')}</div>` : ''}
  </div>`;
}
function todayTasksParts(now, todays, nextIdx, nx, k) {
  const showCls = st().classesOn !== false;
  if (st().invigOn && S.invig && !window.Parser) loadInvigParser().then(() => { if (tab === 'home' && homeView === 'today') renderHome(); });
  const duties = st().invigOn && S.invig && window.Parser ? myDuties().filter(d => d.date === k) : [];
  const rems = S.reminders.filter(x => !x.done && x.date === k).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const n = (showCls ? todays.length : 0) + duties.length + rems.length;
  let html = '';
  if (showCls && todays.length) html += `<div class="daytitle">📚 Classes (${todays.length})</div>` + todays.map((c, i) => classCard(c, { today: true, next: i === nextIdx })).join('');
  if (duties.length) html += `<div class="daytitle">📝 Exam duty (${duties.length})</div>` + duties.map(d => dutyCard(d)).join('') + '<div class="srcnote" style="border-color:var(--warn);color:var(--warn);margin-top:4px">⚠️ Match with the main sheet — the officially shared invigilator list.</div>';
  if (rems.length) html += `<div class="daytitle">🔔 Reminders (${rems.length})</div>` + rems.map(reminderRow).join('');
  if (!n) html = showCls && !S.classes.length ? needRoutine('classes') : '<div class="empty">Nothing scheduled for today 🎉</div>';
  if (showCls && nx && dkey(nx.date) !== k) html += `<div class="daytitle">Next class · ${DOWL[nx.date.getDay()]} ${fmtD(nx.date)}</div>${classCard(nx.c)}`;
  return { html, n, cls: showCls ? todays.length : 0, duties: duties.length, rems: rems.length };
}
function todayTasksCard(now, todays, nextIdx, nx, k) {
  const showCls = st().classesOn !== false;
  if (st().invigOn && S.invig && !window.Parser) loadInvigParser().then(() => { if (tab === 'home' && homeView === 'today') renderHome(); });
  const duties = st().invigOn && S.invig && window.Parser ? myDuties().filter(d => d.date === k) : [];
  const rems = S.reminders.filter(x => !x.done && x.date === k).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const n = (showCls ? todays.length : 0) + duties.length + rems.length;
  let html = '';
  if (showCls && todays.length) html += `<div class="daytitle">📚 Classes (${todays.length})</div>` + todays.map((c, i) => classCard(c, { today: true, next: i === nextIdx })).join('');
  if (duties.length) html += `<div class="daytitle">📝 Exam duty (${duties.length})</div>` + duties.map(d => dutyCard(d)).join('') + '<div class="srcnote" style="border-color:var(--warn);color:var(--warn);margin-top:4px">⚠️ Match with the main sheet — the officially shared invigilator list.</div>';
  if (rems.length) html += `<div class="daytitle">🔔 Reminders (${rems.length})</div>` + rems.map(reminderRow).join('');
  if (!n) html = showCls && !S.classes.length ? needRoutine('classes') : '<div class="empty">Nothing scheduled for today 🎉</div>';
  if (showCls && nx && dkey(nx.date) !== k) html += `<div class="daytitle">Next class · ${DOWL[nx.date.getDay()]} ${fmtD(nx.date)}</div>${classCard(nx.c)}`;
  return `<div class="card todaycard">
    ${showCls && S.classes.length ? `<div style="float:right">${routineDateHTML(true)}</div>` : ''}
    <h3><span>📋 Today's tasks ${ib('todayClasses')}</span><span class="sub">${n} item${n === 1 ? '' : 's'}</span></h3>
    ${html}
  </div>`;
}
function dutyTodayCard() {
  if (!st().invigOn || !S.invig || !window.Parser) { if (st().invigOn && S.invig && !window.Parser) loadInvigParser().then(() => { if (tab === 'home') renderHome(); }); return ''; }
  const t = todayKey(), tm = dkey(addDays(new Date(), 1));
  const ds = myDuties().filter(d => d.date === t || d.date === tm);
  if (!ds.length) return '';
  return `<div class="card"><h3><span>📝 Exam duty</span><span class="sub">today & tomorrow</span></h3>${ds.map(d => dutyCard(d)).join('')}<div class="srcnote" style="border-color:var(--warn);color:var(--warn)">⚠️ Match with the main sheet — the officially shared invigilator list.</div></div>`;
}
function dutyTimeFields(d) {
  const t = `${m12(d.start)}–${m12(d.end)}`; const x = pkey(d.date);
  d.time = t; d.shiftDisplay = d.shift ? `${d.shift} | ${t}` : t; d.dateLabel = `${pad(x.getDate())}.${pad(x.getMonth() + 1)}.${x.getFullYear()}`; d.day = DOWL[x.getDay()];
  const same = S.invig.duties.find(o => o !== d && o.date === d.date && o.start === d.start && o.end === d.end && o.slot);
  d.slot = same ? same.slot : (d.shift || t);
}
function dutyForm(id) {
  const isNew = !id; const orig = isNew ? null : S.invig.duties.find(x => x.id === id);
  const d = orig ? { ...orig } : { id: uid(), date: todayKey(), start: 630, end: 720, room: '', fac: st().initial || '', ci: false, shift: '' };
  openModal(`<h2>${isNew ? 'Add duty' : 'Edit duty'}</h2>
    <label class="lbl">Date</label><input type="date" id="dfDate" value="${d.date}">
    <div class="grid2"><div><label class="lbl">Start</label><input type="time" id="dfS" value="${m2t(d.start || 630)}"></div><div><label class="lbl">End</label><input type="time" id="dfE" value="${m2t(d.end || 720)}"></div></div>
    <div class="grid2"><div><label class="lbl">Room</label><input id="dfRoom" data-upper autocapitalize="characters" value="${esc(d.room)}" placeholder="306"></div><div><label class="lbl">Teacher initial</label><input id="dfFac" data-upper autocapitalize="characters" value="${esc(d.fac)}" placeholder="SM"></div></div>
    <label class="lbl">Shift (optional)</label><input id="dfShift" value="${esc(d.shift || '')}" placeholder="R1, E2…">
    <label class="switch"><span><b>Chief Invigilator (CI)</b></span><input type="checkbox" id="dfCI" ${d.ci ? 'checked' : ''}></label>
    <div class="grid2" style="margin-top:14px">${isNew ? '<button class="btn" id="dfNo">Cancel</button>' : '<button class="btn bad" id="dfDel">Delete</button>'}<button class="btn primary" id="dfOk">Save</button></div>`);
  if ($('#dfNo')) $('#dfNo').onclick = closeModal;
  if ($('#dfDel')) $('#dfDel').onclick = async () => { closeModal(); if (await confirmBox('Delete duty?', `${esc(d.fac)} · Room ${esc(d.room)} · ${esc(d.date)}`, 'Delete', true)) { S.invig.duties = S.invig.duties.filter(x => x.id !== d.id); save(); renderDuty(); scheduleDutyNotifications(); } };
  $('#dfOk').onclick = () => {
    const n = { ...d, date: $('#dfDate').value, start: t2m($('#dfS').value), end: t2m($('#dfE').value), room: $('#dfRoom').value.trim().toUpperCase(), fac: $('#dfFac').value.trim().toUpperCase(), shift: $('#dfShift').value.trim(), ci: $('#dfCI').checked, edited: true };
    if (!n.date || n.start == null || !n.room || !n.fac) return toast('Enter date, time, room and initial');
    if (orig) { if (!orig.manual) n.edited = true; Object.assign(orig, n); } else { n.manual = true; S.invig.duties.push(n); }
    if (!st().initial) st().initial = n.fac;
    dutyTimeFields(orig || n); save(); closeModal(); renderDuty(); scheduleDutyNotifications(); toast('Saved ✓');
  };
}
async function renderDuty() {
  header('Exam duty', S.invig ? `${S.invig.file || ''}` : 'Upload the invigilator list');
  if (!S.invig) {
    view.innerHTML = `${listJumpBar()}${BIG_CHECK}<div class="card"><div class="needbox"><div class="needghost">${[1, 2, 3].map(i => `<div class="cls" style="margin-bottom:6px"><div class="room"><b>30${i}</b><span>Room</span></div><div class="info"><div class="l1">Tue, 0${i} Dec · 10:30 AM</div><div class="l2">Invigilator</div></div></div>`).join('')}</div>
      <div class="needover"><div style="font-size:26px">📝</div><b>To see your exam duties, please upload the invigilator list</b><span class="small muted">${UPLOAD_NOTE} Excel or PDF. Works offline.</span>
      <button class="btn sm primary" data-act="dutyUpload">📄 Upload invigilator list</button>
      <span class="small muted">No list? You can add your duties yourself.</span><button class="btn sm" data-act="addDutyManual">✏️ Add duty manually</button></div></div></div>`;
    return;
  }
  const P = await loadInvigParser(); if (tab !== 'duty') return;
  let idFix = false; S.invig.duties.forEach(d => { if (!d.id) { d.id = uid(); idFix = true; } }); if (idFix) save();
  const sched = { duties: S.invig.duties, meta: S.invig.meta };
  const mine = myDuties(); const t = todayKey(); const nextIdx = mine.findIndex(d => dutyState(d) === 'up');
  const dates = P.allDates(sched);
  if (!dutyDate || !dates.find(d => d.date === dutyDate)) dutyDate = (dates.find(d => d.date >= t) || dates[dates.length - 1] || {}).date || '';
  let body = '';
  const di = dates.findIndex(d => d.date === dutyDate);
  const dateNav = () => `<div class="row" style="gap:6px;margin-bottom:10px;align-items:center"><button class="btn sm" data-act="dutyDate" data-d="${di > 0 ? dates[di - 1].date : ''}" ${di > 0 ? '' : 'disabled'}>‹</button>
      <select id="dutyDateSel" class="stsel">${dates.map(d => `<option value="${d.date}" ${d.date === dutyDate ? 'selected' : ''}>${dutyDateLbl(d)}${d.date === t ? ' (today)' : d.date < t ? ' ✓' : ''}</option>`).join('')}</select>
      <button class="btn sm" data-act="dutyDate" data-d="${di >= 0 && di < dates.length - 1 ? dates[di + 1].date : ''}" ${di >= 0 && di < dates.length - 1 ? '' : 'disabled'}>›</button></div>`;
  if (dutyView === 'mine') {
    body = !st().initial ? needRoutine('classes') : mine.length ? `<div class="row wrap" style="gap:6px;margin-bottom:8px"><button class="btn sm primary" data-act="dutyCal">📅 Add my ${mine.filter(d => dutyState(d) !== 'done').length} duties to Calendar</button><button class="btn sm" data-act="pdfMine" data-from="duty">📄 Download PDF</button></div>` + mine.map((d, i) => dutyCard(d, { next: i === nextIdx, mine: true })).join('') + (givenAway().length ? `<div class="daytitle">🔄 Given away (${givenAway().length})</div>` + givenAway().map(d => `<div class="li"><div class="grow"><b>${slotTag(d)}${dutyDateLbl(d)} · ${esc(d.time || '')}</b><span>Room ${esc(d.room)} · ${esc(d.swapNote || '')}</span></div><button class="btn sm" data-act="dutyUnswap" data-id="${d.id}">Undo</button></div>`).join('') : '') : `<div class="empty">No duties for ${esc(st().initial)} in this list 🎉</div>`;
  } else if (dutyView === 'date') {
    const list = P.dateDuties(sched, dutyDate).sort((a, b) => a.start - b.start || String(a.room).localeCompare(String(b.room), undefined, { numeric: true }));
    const groups = []; list.forEach(g => { const k = slotKeyOf(g), last = groups[groups.length - 1]; if (last && last.k === k) last.items.push(g); else groups.push({ k, first: g, items: [g] }); });
    body = dateNav()
      + groups.map(G => `<div class="slothead" style="--sc:${slotColor(G.first)}">${slotTag(G.first)}<span>${esc(G.first.time || G.first.shiftDisplay || '')}</span><span class="muted small">${G.items.length} room${G.items.length === 1 ? '' : 's'}</span></div>` + G.items.map(x => slotCard(x, { compact: true })).join('')).join('');
  } else if (dutyView === 'search') {
    const q = dutyQuery.trim().toUpperCase().replace(/^ROOM\s*/, '');
    let res = '';
    if (q) {
      const facs = P.allFaculty(sched).filter(i => i === q || (facInfo(i).name || '').toUpperCase().includes(q));
      const rooms = P.allRooms(sched).filter(r => String(r).toUpperCase() === q);
      res = facs.slice(0, 3).map(i => `<div class="daytitle"><span ${profAttr(i)}>${esc(i)} ${esc(facInfo(i).name || '')}</span></div>` + P.facultyDuties(sched, i).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start).map(d => dutyCard(d)).join('')).join('')
        + rooms.map(r => `<div class="daytitle">Room ${esc(r)}</div>` + P.roomDuties(sched, r).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start).map(x => slotCard(x)).join('')).join('');
      if (!res) res = '<div class="empty">Nothing found — type a teacher initial (e.g. AG) or a room number (e.g. 306)</div>';
    }
    body = `<input id="dutyQ" data-upper autocapitalize="characters" placeholder="Teacher initial, name or room (e.g. AG, 306)" value="${esc(dutyQuery)}"><div style="margin-top:8px">${res}</div>`;
  } else if (dutyView === 'teachers') {
    const cnt = {}; S.invig.duties.forEach(d => { cnt[d.fac] = (cnt[d.fac] || 0) + 1; });
    const shared = (S.routine && S.routine.faculty) || [];
    const all = [...shared.map(f => ({ id: f.id, ini: f.initial, name: f.name, des: f.designation, phone: f.phone })), ...Object.keys(cnt).filter(i => !shared.find(f => f.initial === i)).map(i => ({ ini: i, name: '', des: '', phone: '' }))];
    const q = dutyQuery.trim().toLowerCase();
    const list = all.filter(f => !q || `${f.ini} ${f.name} ${f.des}`.toLowerCase().includes(q)).sort((a, b) => (cnt[b.ini] || 0) - (cnt[a.ini] || 0) || String(a.name || a.ini).localeCompare(String(b.name || b.ini)));
    body = `<input id="dutyQ" placeholder="Search teacher name or initial" value="${esc(dutyQuery)}">
      <div class="muted small" style="margin:6px 0">${shared.length} teachers in the shared list · ${Object.keys(cnt).length} have duties</div>
      ${list.map(f => `<div class="li"><div class="avatar">${esc((f.ini || '?').slice(0, 4))}</div><div class="grow" ${profAttr(f.ini, f.id)}><b>${esc(f.name || f.ini)}</b><span>${esc(f.ini || '')}${f.des ? ' · ' + esc(f.des) : ''}${f.phone ? ' · ' + esc(f.phone) : ' · no number'}</span></div>
        ${cnt[f.ini] ? `<button class="call" data-act="dutyOf" data-i="${esc(f.ini)}">${cnt[f.ini]} dut${cnt[f.ini] === 1 ? 'y' : 'ies'}</button>` : '<span class="muted small">—</span>'}${f.phone ? `<button class="call cr" data-act="dial" data-num="${esc(f.phone)}">📞</button>` : ''}</div>`).join('') || '<div class="empty">No teachers found</div>'}
      <button class="btn sm" data-act="dutyFac" style="margin-top:8px">👥 Upload teacher list</button>`;
  } else if (dutyView === 'ci') {
    const rows = P.ciRoster(sched).filter(d => d.date === dutyDate).sort((a, b) => a.start - b.start || String(a.room).localeCompare(String(b.room), undefined, { numeric: true }));
    const groups = []; rows.forEach(d => { const k = slotKeyOf(d), last = groups[groups.length - 1]; if (last && last.k === k) last.items.push(d); else groups.push({ k, first: d, items: [d] }); });
    body = dateNav() + (groups.map(G => `<div class="slothead" style="--sc:${slotColor(G.first)}">${slotTag(G.first)}<span>${esc(G.first.time || G.first.shiftDisplay || '')}</span><span class="muted small">${G.items.length} CI</span></div>`
      + G.items.map(d => `<div class="li"><div class="avatar" style="background:var(--ci);color:var(--ci-on)">${esc(d.fac)}</div><div class="grow" ${profAttr(d.fac)}><b>⭐ CI · ${esc(facInfo(d.fac).name || d.fac)}${d.fac === st().initial ? ' <span class="cimini">You</span>' : ''}</b><span>${facInfo(d.fac).name ? esc(d.fac) + ' · ' : ''}Room ${esc(d.room)}</span></div>${facInfo(d.fac).phone ? `<button class="call cr" data-act="dial" data-num="${esc(facInfo(d.fac).phone)}">📞</button>` : ''}</div>`).join('')).join('') || '<div class="empty">No chief invigilator on this day</div>');
  }
  const nf = Object.keys(S.invig.faculty || {}).length;
  view.innerHTML = `${listJumpBar()}${BIG_CHECK}
  <div class="card">
    <div class="row wrap" style="gap:6px;margin-bottom:8px"><button class="btn sm ${editMode.duty ? 'primary' : ''}" data-act="toggleEdit" data-k="duty">${editMode.duty ? '✓ Done editing' : '✏️ Edit manually'}</button><button class="btn sm" data-act="needHelp">📞 Need help</button>${editMode.duty ? '<button class="btn sm" data-act="addDuty">＋ Add duty</button>' : ''}</div>
    ${editMode.duty ? '<div class="banner" style="margin:0 0 8px;background:var(--primary-soft);color:var(--primary)">✏️ Edit mode: tap ✎ on any duty to change or delete it.</div>' : ''}
    <div class="seg" style="flex-wrap:wrap">${[['mine', `My duties (${mine.length})`], ['date', 'By date'], ['search', 'Search'], ['ci', '⭐ CI'], ['teachers', 'Teachers']].map(([k, l]) => `<button class="chip ${dutyView === k ? 'on' : ''}" data-act="dutyView" data-v="${k}">${l}</button>`).join('')}</div>
  </div>
  <div class="card">${body}${SRC_NOTE}</div>
  <div class="card"><div class="muted small">📄 ${esc(S.invig.file || '')} · ${S.invig.duties.length} duties · uploaded ${new Date(S.invig.at || Date.now()).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}<br>👥 Teachers: ${((S.routine && S.routine.faculty) || []).length} — one shared list with Classes${S.routine && S.routine.updated && S.routine.updated.faculty ? ` (from ${esc(S.routine.updated.faculty.file || 'upload')})` : S.routine && S.routine.bundled ? ' (built-in)' : ''}. Edit names/phones in Classes → Teachers.</div>
    <div class="banner" style="margin:8px 0 0;font-weight:600">📄 ${UPLOAD_NOTE}</div>
    <div class="grid2" style="margin-top:8px"><button class="btn sm" data-act="dutyUpload">📄 Upload new list</button><button class="btn sm" data-act="dutyFac">👥 Upload teacher list</button></div>
    ${S.invigCalIds.length ? `<button class="btn sm ghost" data-act="dutyCalRemove" style="margin-top:6px">Remove ${S.invigCalIds.length} duties from Calendar</button>` : ''}
  </div>
  ${examContactsCard()}`;
  { const ds = $('#dutyDateSel'); if (ds) ds.onchange = () => { dutyDate = ds.value; renderDuty(); }; }
  const q = $('#dutyQ'); if (q) q.oninput = () => { dutyQuery = q.value; const pos = q.selectionStart; renderDuty().then(() => { const n = $('#dutyQ'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }); };
}
// Contacts (Head + 2 coordinators) at the bottom of Exam duty, so anyone can call if needed
const EXAM_ROLES = ['Head', 'Coordinator', 'Coordinator'];
// Head and coordinators found in the uploaded teacher list (routine / invigilator PDF)
function autoExamContacts() {
  const all = [], seen = new Set();
  ((S.routine && S.routine.faculty) || []).forEach(f => all.push({ ini: f.initial, name: f.name, des: f.designation || '', phone: f.phone || '' }));
  Object.values((S.invig && S.invig.faculty) || {}).forEach(f => all.push({ ini: f.initial, name: f.name, des: f.designation || '', phone: (f.phones || [])[0] || '' }));
  const uniq = all.filter(f => { const k = f.ini || f.name; if (!k || seen.has(k)) return false; seen.add(k); return true; });
  const txt = f => `${f.des} ${f.name}`;
  const head = uniq.find(f => /\bhead\b|chairman|chairperson/i.test(txt(f)));
  const co = uniq.filter(f => /co-?ordinator/i.test(txt(f)) && f !== head).slice(0, 2);
  const pick = (f, r) => f ? { role: r, name: `${f.name || f.ini}${f.ini && f.name ? ' (' + f.ini + ')' : ''}`, phone: f.phone, auto: 1 } : null;
  return [pick(head, 'Head'), pick(co[0], 'Coordinator'), pick(co[1], 'Coordinator')];
}
const examContacts = () => { const a = autoExamContacts(), c = ((S.meta && S.meta.examContacts) || []).map((x, i) => x && (x.name || x.phone) ? x : a[i]);
  if (!(S.meta && S.meta.examContacts)) a.forEach((x, i) => { c[i] = x; }); return EXAM_ROLES.map((r, i) => ({ role: ((c[i] && c[i].role) || r).replace(/^exam coordinator$/i, 'Coordinator'), name: (c[i] && c[i].name) || '', phone: (c[i] && c[i].phone) || '', auto: !!(c[i] && c[i].auto) })); };
function examContactsCard() {
  const c = examContacts(), any = c.some(x => x.name || x.phone);
  return `<div class="card" id="helpCard"><h3><span>📞 Need help? Call</span><button class="btn sm" data-act="examContacts">✎ Edit</button></h3>
    ${any ? c.filter(x => x.name || x.phone).map(x => `<div class="li"><div class="avatar">${esc(((x.name.match(/\(([A-Z]{1,6})\)$/) || [])[1]) || (x.name || x.role).replace(/[^A-Za-z\s]/g, '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 3).toUpperCase())}</div><div class="grow"><b>${esc(x.name || '—')}</b><span>${esc(x.role)}${x.phone ? ' · ' + esc(x.phone) : ''}</span></div>${x.phone ? `<button class="call cr" data-act="dial" data-num="${esc(x.phone)}">📞 Call</button>` : ''}</div>`).join('')
      + (c.some(x => x.auto) ? '<div class="muted small" style="margin-top:6px">Taken from the teacher list</div>' : '')
      : '<div class="empty" style="padding:8px">The Head / coordinators were not found in the teacher list. Upload the teacher list, or tap ✎ Edit to add them.</div>'}</div>`;
}
function examContactsModal() {
  const c = examContacts();
  openModal(`<h2>📞 Head & coordinators</h2><p class="muted small">Shown at the bottom of Exam duty so you can call quickly.</p>
    ${c.map((x, i) => `<div style="margin-top:10px"><input id="ecR${i}" value="${esc(x.role)}" placeholder="Role" style="font-weight:700"><div class="grid2" style="margin-top:6px"><input id="ecN${i}" value="${esc(x.name)}" placeholder="Name"><input id="ecP${i}" type="tel" inputmode="tel" value="${esc(x.phone)}" placeholder="Phone"></div></div>`).join('')}
    <div class="grid2" style="margin-top:14px"><button class="btn" id="ecNo">Cancel</button><button class="btn primary" id="ecOk">💾 Save</button></div>`);
  $('#ecNo').onclick = closeModal;
  $('#ecOk').onclick = () => { S.meta.examContacts = EXAM_ROLES.map((r, i) => ({ role: $('#ecR' + i).value.trim() || r, name: $('#ecN' + i).value.trim(), phone: $('#ecP' + i).value.replace(/[^\d+]/g, '') })); save(); closeModal(); renderDuty(); toast('Contacts saved'); };
}
const N_DUTY_BASE = 9000;
async function scheduleDutyNotifications() {
  if (!isNative || !LN) return;
  const perm = await safe(() => LN.checkPermissions()); if (!perm || perm.display !== 'granted') return;
  punchNotifSoon();
  await cancelRange(N_DUTY_BASE, N_DUTY_BASE + 900);
  if (!st().invigOn || (!st().invigNotify && st().dutyEndOn === false) || !S.invig) return;
  await loadInvigParser();
  const now = Date.now(), list = []; let id = N_DUTY_BASE;
  for (const d of myDuties()) {
    const day = pkey(d.date), start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, d.start || 540).getTime();
    if (st().dutyEndOn !== false && d.end) for (const m of (st().dutyEndMins || [10, 5, 1])) {
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, d.end - m).getTime();
      if (at > now + 3000 && id < N_DUTY_BASE + 890) list.push({ id: id++, title: `⏰ Exam ends in ${m} min — Room ${d.room}`, body: `${d.time || ''} · ends ${m12(d.end)}`, schedule: { at: new Date(at), allowWhileIdle: true }, channelId: 'classes', smallIcon: 'ic_stat_notify' });
    }
    if (start < now || !st().invigNotify) continue;
    const eve = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1, 21, 0).getTime();
    const body = `${dutyDateLbl(d)} · ${d.time || ''} · ${d.ci ? 'Chief Invigilator' : 'Invigilator'}${d.with && d.with.length ? ' · with ' + d.with.join(', ') : ''}`;
    for (const [at, when] of [[eve, 'Tomorrow'], [start - 3600000, 'In 1 hour'], [start - 15 * 60000, 'In 15 minutes'], [start - 60000, 'Starts in 1 minute']]) {
      if (at > now + 3000 && id < N_DUTY_BASE + 890) list.push({ id: id++, title: `📝 Exam duty — Room ${d.room}`, body: `${when}: ${body}`, schedule: { at: new Date(at), allowWhileIdle: true }, channelId: 'classes', smallIcon: 'ic_stat_notify' });
    }
  }
  if (list.length) await safe(() => LN.schedule({ notifications: list }));
}
async function dutyCalAdd() {
  if (!isNative || !NT) return toast('Calendar works only in the Android app');
  const ds = myDuties().filter(d => d.date >= todayKey()); if (!ds.length) return toast('No upcoming duties');
  if (!(await confirmBox('Add duties to Calendar', `${ds.length} exam duties will be added with reminders (9 PM the evening before, 1 hour, 15 min and 1 min before). Previously added duty events are replaced.`, 'Add'))) return;
  if (S.invigCalIds.length) await safe(() => NT.removeCalendarEvents({ ids: S.invigCalIds }));
  const events = ds.map(d => { const day = pkey(d.date); const st0 = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, d.start || 540).getTime();
    return { title: `Exam duty · Room ${d.room}${d.ci ? ' (CI)' : ''}`, location: `Room ${d.room}`, description: `${d.ci ? 'Chief Invigilator' : 'Invigilator'} · ${d.time || ''}\nWith: ${(d.with || []).map(i => `${i} ${facInfo(i).name || ''} ${facInfo(i).phone || ''}`).join(', ')}\nCI: ${(d.ciList || []).map(i => `${i} ${facInfo(i).phone || ''}`).join(', ')}`, start: st0, durationMin: Math.max(30, (d.end || (d.start + 90)) - (d.start || 540)), reminders: [1, 15, 60, 180 + (d.start || 540)] }; });
  try { const r = await NT.addCalendarEvents({ events, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Dhaka' }); S.invigCalIds = r.ids || []; save(); renderDuty(); toast(`📅 ${S.invigCalIds.length} duties added`); }
  catch (e) { toast(e.message || 'Calendar error', 4000); }
}

// ---------------- Evidence photos (leave form / office notice) ----------------
// Photos live in one file on the phone (ott-photos.json in app storage) and go into every backup file,
// so restoring the backup on a new phone brings them back.
const PH_FILE = 'ott-photos.json', PH_WEB = 'ott_photos_v1';
let PH = null;
async function phLoad() {
  if (PH) return PH;
  try {
    if (isNative && FS) { const r = await FS.readFile({ path: PH_FILE, directory: 'DATA', encoding: 'utf8' }); PH = JSON.parse(r.data || '{}'); }
    else PH = JSON.parse(localStorage.getItem(PH_WEB) || '{}');
  } catch { PH = {}; }
  return PH;
}
async function phSave() {
  const txt = JSON.stringify(PH || {});
  if (isNative && FS) await FS.writeFile({ path: PH_FILE, data: txt, directory: 'DATA', encoding: 'utf8' });
  else { try { localStorage.setItem(PH_WEB, txt); } catch { toast('Browser storage full — photo not kept'); } }
}
const photosOf = k => (S.days[k] && S.days[k].photos) || [];
// shrink to max 1400 px JPEG (~100–250 KB) so backups stay small
function drawImage(file, m, white) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const sc = Math.min(1, m / Math.max(img.width, img.height)), c = document.createElement('canvas'), x = c.getContext('2d'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc); if (white) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); } x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read this image')); };
    img.src = url;
  });
}
const shrinkImage = async file => (await drawImage(file, 1400)).toDataURL('image/jpeg', 0.72);
function pickImage(camera) {
  return new Promise(res => {
    const fp = document.createElement('input'); fp.type = 'file'; fp.accept = 'image/*'; if (camera) fp.setAttribute('capture', 'environment');
    fp.style.display = 'none'; document.body.appendChild(fp);
    fp.onchange = () => { res(fp.files[0] || null); fp.remove(); }; fp.click();
  });
}
const phKindOf = k => { const t = dayType(k), r = S.days[k] || {}; return ['cl', 'ml', 'ol'].includes(t) ? 'Leave form' : (t !== 'work' && (r.present || r.in)) ? 'Office notice' : t === 'holiday' ? 'Holiday notice' : 'Photo'; };
async function addPhoto(k, camera, back, kind) {
  const f = await pickImage(camera); if (!f) return photosModal(k, back);
  let data; try { data = await shrinkImage(f); } catch (e) { toast(e.message); return photosModal(k, back); }
  await phLoad(); const id = uid(); PH[id] = data; await phSave();
  const r = dayRec(k); r.photos = [...(r.photos || []), { id, kind: kind || phKindOf(k), at: Date.now() }]; save();
  toast('📎 Photo saved'); photosModal(k, back);
}
async function photosModal(k, back) {
  await phLoad();
  const list = photosOf(k), kind0 = phKindOf(k), kind = kind0 !== 'Photo' ? kind0 : (list.length ? list[list.length - 1].kind : 'Evidence'), first = !S.meta.photoInfoSeen;
  openModal(`<h2>📎 ${list.length ? `${list.length} photo${list.length > 1 ? 's' : ''} uploaded` : 'Add a photo'}</h2><div class="muted small">${fmtDL(pkey(k))} · optional</div>
    ${first ? `<div class="banner" style="margin:10px 0;text-align:left"><b>Keep evidence (optional).</b> If you want to store your <b>leave form</b> or the <b>office notice</b> (for working on an off day), take a photo or pick one from the gallery.<br><span class="small">Android asks for <b>camera</b> / <b>photos</b> access only when you tap a button below. Photos stay on this phone and are saved inside your <b>backup file</b> — restore it on a new phone and they come back.</span></div>` : ''}
    ${list.length ? `<div class="phgrid">${list.map(p => `<button class="phthumb" data-ph="${p.id}"><img src="${PH[p.id] || ''}" alt=""><span>${esc(p.kind || 'Photo')} · ${new Date(p.at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</span></button>`).join('')}</div>` : '<div class="empty" style="padding:12px">No photo yet</div>'}
    <label class="lbl" style="margin-top:10px">What is in the new photo?</label><input id="phLabel" value="${esc(kind === 'Evidence' ? phKindOf(k) : kind)}">
    <div class="grid2" style="margin-top:10px"><button class="btn primary" id="phCam">📷 Take photo</button><button class="btn" id="phGal">🖼 From gallery</button></div>
    <button class="btn ghost block" id="phBack" style="margin-top:8px">${back ? '← Back' : 'Close'}</button>`);
  const seen = () => { if (!S.meta.photoInfoSeen) { S.meta.photoInfoSeen = true; save(); } };
  const lbl = () => ($('#phLabel') && $('#phLabel').value.trim()) || undefined;
  $('#phCam').onclick = () => { const l = lbl(); seen(); addPhoto(k, true, back, l); };
  $('#phGal').onclick = () => { const l = lbl(); seen(); addPhoto(k, false, back, l); };
  $('#phBack').onclick = () => { if (back) return back(); closeModal(); render(); };
  $$('#sheet [data-ph]').forEach(b => b.onclick = () => photoView(k, b.dataset.ph, back));
}
// ID card: front, back and any extra pages; portrait or landscape. Pictures live with the other photos (in backups too).
const idCard = () => S.meta.idCard || (S.meta.idCard = { orient: 'portrait', pages: [] });
const idPages = () => (S.meta && S.meta.idCard && S.meta.idCard.pages) || [];
const ID_SLOTS = ['Front', 'Back'];
// Today → ID card: only look at it. Changes are made in Settings; with no picture yet it goes straight to adding.
async function idCardShow() {
  await phLoad();
  const pics = [...idPages()].filter(p => PH[p.id]).sort((a, b) => idOrder(a) - idOrder(b));
  if (!pics.length) return idCardModal();
  openModal(`<div class="row between" style="align-items:center"><h2 style="margin:0">🪪 ID card</h2><button class="btn sm" id="idSet">⚙️ Settings</button></div>
    <div class="muted small">${ZHINT}</div>
    <div class="zoom fsbox" id="zbox">${pics.map(p => `<div class="idshow">${zoomPic(PH[p.id])}<div class="idlbl">${esc(p.label)}</div></div>`).join('')}</div>
    <button class="btn ghost block" id="idClose" style="margin-top:10px">Close</button>`);
  zoomer($('#zbox'));
  $('#idSet').onclick = () => { closeModal(); go('settings'); idCardModal(); };
  $('#idClose').onclick = () => closeModal();
}
const idOrder = p => { const i = ID_SLOTS.indexOf(p.label); return i < 0 ? ID_SLOTS.length : i; };
async function idDelete(label) {
  const c = idCard(), p = c.pages.find(x => x.label === label); if (!p) return idCardModal();
  if (!(await confirmBox('Delete picture?', `The ${esc(p.label)} picture will be removed.`, 'Delete', true))) return idCardModal();
  c.pages = c.pages.filter(x => x !== p); delete PH[p.id]; await phSave(); save(); toast('Deleted'); idCardModal();
}
// add / change / delete
async function idCardModal() {
  await phLoad();
  const c = idCard(), land = c.orient === 'landscape';
  const slots = [...ID_SLOTS.map(l => c.pages.find(p => p.label === l) || { label: l }), ...c.pages.filter(p => !ID_SLOTS.includes(p.label))];
  openModal(`<h2>🪪 ID card</h2><div class="muted small">Add, change or delete the pictures of your ID card. Tap a picture to view or share it.</div>
    <div class="chips" style="justify-content:flex-start;margin:10px 0 6px"><button class="chip sm ${!land ? 'on' : ''}" id="idPor">▯ Portrait</button><button class="chip sm ${land ? 'on' : ''}" id="idLan">▭ Landscape</button></div>
    <div class="idgrid ${land ? 'land' : ''}">${slots.map((p, i) => `<div class="idslot"><button class="idpic" data-i="${i}">${p.id && PH[p.id] ? `<img src="${PH[p.id]}" alt="">` : '<span class="idadd">＋<br><small>Add</small></span>'}</button><div class="idlbl">${esc(p.label)}</div>
      ${p.id ? `<div class="idacts"><button class="btn sm" data-idrep="${i}">🔄 Change</button><button class="btn sm bad" data-iddel="${i}" aria-label="Delete ${esc(p.label)}">🗑</button></div>` : `<div class="idacts"><button class="btn sm" data-idrep="${i}">＋ Add</button></div>`}</div>`).join('')}</div>
    <button class="btn block" id="idMore" style="margin-top:10px">＋ Add extra page</button>
    <button class="btn ghost block" id="idClose" style="margin-top:8px">Close</button>`);
  $('#idPor').onclick = () => { c.orient = 'portrait'; save(); idCardModal(); };
  $('#idLan').onclick = () => { c.orient = 'landscape'; save(); idCardModal(); };
  $('#idClose').onclick = () => { closeModal(); render(); };
  $('#idMore').onclick = () => { let n = 3; while (c.pages.some(p => p.label === `Page ${n}`)) n++; idAddPage(`Page ${n}`); };
  $$('#sheet [data-idrep]').forEach(b => b.onclick = () => idAddPage(slots[+b.dataset.idrep].label));
  $$('#sheet [data-iddel]').forEach(b => b.onclick = () => idDelete(slots[+b.dataset.iddel].label));
  $$('#sheet .idpic').forEach(b => b.onclick = () => { const p = slots[+b.dataset.i]; p.id && PH[p.id] ? idView(p.label) : idAddPage(p.label); });
}
function idSource() {
  return new Promise(res => { openModal(`<h2>Add picture</h2><div class="grid2" style="margin-top:10px"><button class="btn primary" id="isCam">📷 Take photo</button><button class="btn" id="isGal">🖼 From gallery</button></div><button class="btn ghost block" id="isNo" style="margin-top:8px">Cancel</button>`);
    $('#isCam').onclick = () => res(true); $('#isGal').onclick = () => res(false); $('#isNo').onclick = () => res(null); });
}
async function idAddPage(label) {
  const cam = await idSource(); if (cam == null) return idCardModal();
  const f = await pickImage(cam); if (!f) return idCardModal();
  let data; try { data = await shrinkImage(f); } catch (e) { toast(e.message); return idCardModal(); }
  await phLoad(); const c = idCard(), old = c.pages.find(p => p.label === label), id = uid(); PH[id] = data;
  if (old) { delete PH[old.id]; old.id = id; old.at = Date.now(); } else c.pages.push({ id, label, at: Date.now() });
  if (!c.pages.some(p => p !== (old || c.pages[c.pages.length - 1]))) { const im = new Image(); im.onload = () => { c.orient = im.width > im.height ? 'landscape' : 'portrait'; save(); idCardModal(); }; im.src = data; }
  await phSave(); save(); toast('🪪 Saved'); idCardModal();
}
function idView(label) {
  const c = idCard(), p = c.pages.find(x => x.label === label); if (!p) return idCardModal();
  openModal(`<h2>🪪 ${esc(p.label)}</h2><div class="muted small">Added ${new Date(p.at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} · ${ZHINT}</div>
    <div class="zoom fsbox zpic" id="zbox">${zoomPic(PH[p.id] || '')}</div>
    <div class="grid2" style="margin-top:10px"><button class="btn" id="ivRep">🔄 Replace</button><button class="btn" id="ivShare">📤 Share / save</button></div>
    <button class="btn bad block" id="ivDel" style="margin-top:8px">🗑 Delete</button>
    <button class="btn ghost block" id="ivBack" style="margin-top:8px">← Back</button>`);
  zoomer($('#zbox'));
  $('#ivBack').onclick = idCardModal;
  $('#ivRep').onclick = () => idAddPage(p.label);
  $('#ivShare').onclick = () => shareBinary(`ID-card-${p.label.replace(/\s+/g, '-')}.jpg`, (PH[p.id] || '').split(',')[1] || '', 'image/jpeg');
  $('#ivDel').onclick = () => idDelete(label);
}
function photoView(k, id, back) {
  const p = photosOf(k).find(x => x.id === id); if (!p) return photosModal(k, back);
  openModal(`<h2>${esc(p.kind || 'Photo')}</h2><div class="muted small">${fmtDL(pkey(k))} · added ${new Date(p.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })} · ${ZHINT}</div>
    <div class="zoom fsbox zpic" id="zbox">${zoomPic(PH[id] || '')}</div>
    <div class="grid2" style="margin-top:10px"><button class="btn" id="pvShare">📤 Share / save</button><button class="btn bad" id="pvDel">🗑 Delete</button></div>
    <button class="btn ghost block" id="pvBack" style="margin-top:8px">← Back</button>`);
  zoomer($('#zbox'));
  $('#pvBack').onclick = () => photosModal(k, back);
  $('#pvShare').onclick = () => shareBinary(`${(p.kind || 'Photo').replace(/\s+/g, '-')}-${k}.jpg`, (PH[id] || '').split(',')[1] || '', 'image/jpeg');
  $('#pvDel').onclick = async () => {
    if (!(await confirmBox('Delete photo?', 'This photo will be removed from the app (and from future backups).', 'Delete', true))) return photoView(k, id, back);
    const r = dayRec(k); r.photos = (r.photos || []).filter(x => x.id !== id); if (!r.photos.length) delete r.photos; save();
    delete PH[id]; await phSave(); toast('Deleted'); photosModal(k, back);
  };
}

// ---------------- Documents (certificates, letters, NID…) ----------------
// S.docs holds only names and groups; every picture / PDF is its own file in app storage (documents/), so a big PDF never slows the app.
// The files go into the backup file and into Google Drive too (Documents.java).
const DOC_DIR = 'documents', DOC_WEB = 'ott_doc_', DOC_FILE = /^[a-z0-9]+\.(jpg|pdf)$/, DOC_MAX = 20 * 1048576, DOC_ALL = 100 * 1048576, DOC_OTHERS = 'Others';
const docMime = f => f.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
const docKB = n => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const docSize = d => d.files.reduce((a, x) => a + (x.size || 0), 0);
const docGid = d => S.docs.groups.some(g => g.id === d.g) ? d.g : '';
const docsIn = gid => S.docs.items.filter(d => docGid(d) === gid);
const docGroups = () => [...S.docs.groups, ...(docsIn('').length ? [{ id: '', name: DOC_OTHERS }] : [])];
const docsAll = () => docGroups().flatMap(g => docsIn(g.id));
const docGName = gid => (S.docs.groups.find(g => g.id === gid) || { name: DOC_OTHERS }).name;
const blobB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
async function docWrite(f, b64) {
  if (!isNative || !FS) return localStorage.setItem(DOC_WEB + f, b64);
  const path = `${DOC_DIR}/${f}`, step = 4 * 1048576; // in parts, so a big PDF does not fill the memory
  await FS.writeFile({ path, data: b64.slice(0, step), directory: 'DATA', recursive: true });
  for (let i = step; i < b64.length; i += step) await FS.appendFile({ path, data: b64.slice(i, i + step), directory: 'DATA' });
}
async function docBlob(f) { // null = the file is not on this phone
  if (!isNative || !FS) { const t = localStorage.getItem(DOC_WEB + f); return t ? new Blob([Uint8Array.from(atob(t), c => c.charCodeAt(0))], { type: docMime(f) }) : null; }
  const b = await safe(async () => { const { uri } = await FS.getUri({ path: `${DOC_DIR}/${f}`, directory: 'DATA' }), r = await fetch(window.Capacitor.convertFileSrc(uri)); return r.ok ? r.blob() : null; });
  return b && b.size ? new Blob([b], { type: docMime(f) }) : null;
}
async function docErase(f) { if (isNative && FS) await safe(() => FS.deleteFile({ path: `${DOC_DIR}/${f}`, directory: 'DATA' })); else localStorage.removeItem(DOC_WEB + f); }
// remove files that no document uses any more (after a restore or "Delete all data")
async function docSweep() {
  const used = new Set(S.docs.items.flatMap(d => d.files.map(x => x.f)));
  const all = isNative && FS ? ((await safe(() => FS.readdir({ path: DOC_DIR, directory: 'DATA' }))) || { files: [] }).files.map(x => x.name) : Object.keys(localStorage).filter(k => k.startsWith(DOC_WEB)).map(k => k.slice(DOC_WEB.length));
  for (const f of all) if (!used.has(f)) await docErase(f);
}
async function docsForBackup() { const o = {}; for (const d of S.docs.items) for (const x of d.files) { const b = await docBlob(x.f); if (b) o[x.f] = await blobB64(b); } return Object.keys(o).length ? o : undefined; }

function docDriveLine() {
  if (!isNative) return '';
  const d = (backupInfoCache && backupInfoCache.drive) || {};
  return d.on ? `<div class="banner okb" style="margin:10px 0 0">☁️ Documents are saved in your Google Drive too, every day at ${m12(t2m(st().backupTime || '23:00'))}.</div>`
    : `<div class="banner" style="margin:10px 0 0">☁️ Google Drive is not connected, so these are only on this phone. <button class="linkbtn" id="dcDrive">Connect Google Drive</button></div>`;
}
// folded groups show only their name; the choice is remembered. "Others" has the key "-"
const docFold = () => st().docFold || (st().docFold = {});
function docsModal() {
  const gs = docGroups(), n = S.docs.items.length, fold = docFold(), shut = g => !!fold[g.id || '-'], anyOpen = gs.some(g => !shut(g));
  openModal(`<div class="row between"><h2 style="margin:0">📁 Documents</h2><button class="btn sm ghost" id="dcX" aria-label="Close">✕</button></div>
    <div class="muted small">Keep certificates, letters, NID and other papers here, as photos or PDF.</div>
    <div class="grid2" style="margin-top:10px"><button class="btn primary" id="dcAdd">＋ Add document</button><button class="btn" id="dcGrp">＋ New group</button></div>
    ${n > 1 ? `<button class="btn block" id="dcAll" style="margin-top:8px">👁 View all documents (${n})</button>` : ''}
    ${gs.length ? `<div class="row between" style="margin-top:12px"><b>Groups</b><button class="btn sm" id="dcFold">${anyOpen ? 'Hide all ▴' : 'Expand all ▾'}</button></div>` : ''}
    ${gs.map(g => { const ds = docsIn(g.id), nm = `<button class="dcname grow" data-gfold="${g.id}" aria-expanded="${!shut(g)}"><span class="muted">${shut(g) ? '▸' : '▾'}</span> <b>${esc(g.name)}</b> <span class="muted small">${ds.length}</span></button>`;
      if (shut(g)) return `<div class="dcgroup"><div class="dchead">${nm}</div></div>`;
      return `<div class="dcgroup"><div class="dchead">${nm}
        ${ds.length ? `<button class="btn sm" data-gview="${g.id}">👁 View all</button>` : ''}<button class="btn sm" data-gadd="${g.id}" aria-label="Add to ${esc(g.name)}">＋</button>${g.id ? `<button class="btn sm" data-gedit="${g.id}" aria-label="Change group ${esc(g.name)}">✎</button>` : ''}</div>
      ${ds.map(d => `<button class="dcrow" data-doc="${d.id}"><span class="dcico">${d.files.some(x => x.f.endsWith('.pdf')) ? '📄' : '🖼'}</span><span class="grow"><b>${esc(d.name)}</b><span class="muted small">${d.files.length > 1 ? d.files.length + ' files · ' : ''}${docKB(docSize(d))} · ${fmtD(new Date(d.at))} ${new Date(d.at).getFullYear()}</span></span><span class="muted">›</span></button>`).join('') || '<div class="muted small" style="padding:8px 2px">Nothing in this group yet</div>'}</div>`; }).join('') || '<div class="empty" style="padding:18px">No document yet</div>'}
    ${docDriveLine()}
    <button class="btn ghost block" id="dcClose" style="margin-top:10px">Close</button>`, () => { if (tab === 'settings' || tab === 'home') render(); });
  $('#dcX').onclick = $('#dcClose').onclick = closeModal;
  $('#dcAdd').onclick = () => docForm(null, '');
  $('#dcGrp').onclick = () => docGroupForm(null);
  if ($('#dcAll')) $('#dcAll').onclick = () => docView(docsAll(), 'All documents');
  if ($('#dcDrive')) $('#dcDrive').onclick = () => { closeModal(); driveConnect(); };
  const refold = map => { st().docFold = map; save(); const y = $('#sheet').scrollTop; docsModal(); $('#sheet').scrollTop = y; };
  if ($('#dcFold')) $('#dcFold').onclick = () => refold(anyOpen ? Object.fromEntries(gs.map(g => [g.id || '-', true])) : {});
  $$('#sheet [data-gfold]').forEach(b => b.onclick = () => { const k = b.dataset.gfold || '-'; refold({ ...fold, [k]: !fold[k] }); });
  $$('#sheet [data-gview]').forEach(b => b.onclick = () => docView(docsIn(b.dataset.gview), docGName(b.dataset.gview)));
  $$('#sheet [data-gadd]').forEach(b => b.onclick = () => docForm(null, b.dataset.gadd));
  $$('#sheet [data-gedit]').forEach(b => b.onclick = () => docGroupForm(b.dataset.gedit));
  $$('#sheet [data-doc]').forEach(b => b.onclick = () => { const d = S.docs.items.find(x => x.id === b.dataset.doc); docView([d], d.name, true); });
}
// the group with this name, made if it is new ("" or "Others" = no group)
function docGroupId(name) {
  name = name.trim().replace(/\s+/g, ' '); const lc = name.toLowerCase();
  if (!name || lc === DOC_OTHERS.toLowerCase()) return '';
  let g = S.docs.groups.find(x => x.name.toLowerCase() === lc);
  if (!g) S.docs.groups.push(g = { id: uid(), name });
  return g.id;
}
function docGroupForm(gid) {
  const g = gid ? S.docs.groups.find(x => x.id === gid) : null;
  openModal(`<h2>${g ? '✎ Change group' : '＋ New group'}</h2><label class="lbl">Group name</label><input id="dgName" maxlength="60" value="${esc(g ? g.name : '')}" placeholder="e.g. Certificates">
    <div class="grid2" style="margin-top:12px"><button class="btn" id="dgNo">Cancel</button><button class="btn primary" id="dgOk">Save</button></div>
    ${g ? '<button class="btn bad block" id="dgDel" style="margin-top:8px">🗑 Delete group</button>' : ''}`, docsModal);
  $('#dgNo').onclick = closeModal;
  $('#dgOk').onclick = () => {
    const v = $('#dgName').value.trim().replace(/\s+/g, ' '), lc = v.toLowerCase(); if (!v) return toast('Write a group name');
    if (lc === DOC_OTHERS.toLowerCase() || S.docs.groups.some(x => x !== g && x.name.toLowerCase() === lc)) return toast('There is already a group with this name');
    if (g) g.name = v; else docGroupId(v);
    save(); docsModal();
  };
  if (g) $('#dgDel').onclick = async () => {
    const n = docsIn(g.id).length;
    if (await confirmBox('Delete group?', `The group <b>${esc(g.name)}</b> is removed. ${n ? `Its ${n} document${n > 1 ? 's are' : ' is'} kept and moved to <b>${DOC_OTHERS}</b>.` : ''}`, 'Delete', true)) { S.docs.groups = S.docs.groups.filter(x => x !== g); S.docs.items.forEach(d => { if (d.g === g.id) d.g = ''; }); save(); toast('Group deleted'); }
    docsModal();
  };
}
function pickMany(accept, camera) {
  return new Promise(res => {
    const fp = document.createElement('input'); fp.type = 'file'; fp.accept = accept; if (camera) fp.setAttribute('capture', 'environment'); else fp.multiple = true;
    fp.style.display = 'none'; document.body.appendChild(fp);
    const end = () => { res([...fp.files]); fp.remove(); };
    fp.onchange = end; fp.oncancel = end; fp.click();
  });
}
// add (doc = null) or change a document: group, name, files
function docForm(doc, gid) {
  const v = { g: doc ? docGid(doc) : gid, ng: '', name: doc ? doc.name : '', files: doc ? doc.files.map(x => ({ ...x })) : [] };
  const collect = () => { v.name = $('#dfName').value; v.g = $('#dfGrp').value; v.ng = $('#dfNew').value; };
  const draw = () => {
    openModal(`<h2>${doc ? '✎ Change document' : '＋ Add document'}</h2>
      <label class="lbl">Group</label><select id="dfGrp"><option value="">${DOC_OTHERS} (no group)</option>${S.docs.groups.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}<option value="+">＋ New group…</option></select>
      <input id="dfNew" maxlength="60" class="${v.g === '+' ? '' : 'hidden'}" style="margin-top:6px" value="${esc(v.ng)}" placeholder="Name of the new group">
      <label class="lbl">Document name</label><input id="dfName" maxlength="100" value="${esc(v.name)}" placeholder="e.g. MSc certificate">
      <label class="lbl">Photo or PDF</label>
      ${v.files.map((x, i) => `<div class="dcfile"><span class="grow">${x.pdf || (x.f || '').endsWith('.pdf') ? '📄' : '🖼'} ${esc(x.label || `File ${i + 1}`)} <span class="muted small">${docKB(x.size)}</span></span><button class="btn sm" data-rm="${i}" aria-label="Remove file ${i + 1}">✕</button></div>`).join('')}
      <div class="grid3" style="margin-top:6px"><button class="btn sm" data-src="cam">📷 Camera</button><button class="btn sm" data-src="gal">🖼 Gallery</button><button class="btn sm" data-src="pdf">📄 PDF</button></div>
      <div class="muted small" style="margin-top:6px">More than one page? Add them all here; they stay together as one document.</div>
      <div class="grid2" style="margin-top:14px"><button class="btn" id="dfNo">Cancel</button><button class="btn primary" id="dfOk">Save</button></div>`, docsModal);
    $('#dfGrp').value = v.g;
    $('#dfGrp').onchange = e => { const nw = e.target.value === '+'; $('#dfNew').classList.toggle('hidden', !nw); if (nw) $('#dfNew').focus(); };
    $('#dfNo').onclick = closeModal;
    $$('#sheet [data-rm]').forEach(b => b.onclick = () => { collect(); v.files.splice(+b.dataset.rm, 1); draw(); });
    $$('#sheet [data-src]').forEach(b => b.onclick = async () => {
      const form = $('#dfOk'), src = b.dataset.src, list = await pickMany(src === 'pdf' ? 'application/pdf' : 'image/*', src === 'cam');
      if (!list.length || !form.isConnected) return;
      collect(); toast('Adding…');
      const add = [];
      for (const f of list) {
        try {
          if (src === 'pdf') {
            if (!(await f.slice(0, 1024).text()).includes('%PDF')) throw new Error(`${f.name} is not a PDF`);
            if (f.size > DOC_MAX) throw new Error(`${f.name} is ${docKB(f.size)}. One PDF can be up to ${docKB(DOC_MAX)}`);
            add.push({ pdf: true, blob: f, size: f.size, label: f.name });
          } else {
            const c = await drawImage(f, 2200, true), blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
            if (!blob) throw new Error('Could not read this image');
            add.push({ blob, size: blob.size, w: c.width, h: c.height });
          }
        } catch (e) { toast(e.message, 5000); }
      }
      if (!form.isConnected) return;
      collect(); v.files.push(...add);
      if (!v.name.trim() && add[0] && add[0].pdf) v.name = add[0].label.replace(/\.pdf$/i, '').slice(0, 100);
      draw();
    });
    $('#dfOk').onclick = async () => {
      collect(); const ok = $('#dfOk'), name = v.name.trim();
      if (!v.files.length) return toast('Add a photo or PDF first');
      if (!name) { $('#dfName').focus(); return toast('Write a name for the document'); }
      if (v.g === '+' && !v.ng.trim()) { $('#dfNew').focus(); return toast('Write a name for the new group'); }
      const others = S.docs.items.filter(d => d !== doc).reduce((a, d) => a + docSize(d), 0);
      if (others + docSize(v) > DOC_ALL) return toast(`Documents can be up to ${docKB(DOC_ALL)} in all. Delete some first.`, 5000);
      ok.disabled = true; ok.textContent = 'Saving…'; $$('#sheet [data-rm], #sheet [data-src]').forEach(b => { b.disabled = true; });
      const done = [], files = [];
      try {
        for (const x of v.files) {
          let f = x.f;
          if (!f) { f = uid() + uid() + (x.pdf ? '.pdf' : '.jpg'); done.push(f); await docWrite(f, await blobB64(x.blob)); }
          files.push({ f, size: x.size, ...(x.w ? { w: x.w, h: x.h } : {}), ...(x.label ? { label: x.label } : {}) });
        }
      } catch (e) { for (const f of done) await docErase(f); toast('Not saved. The phone may be out of space.', 5000); if (ok.isConnected) draw(); return; }
      const g = v.g === '+' ? docGroupId(v.ng) : v.g, gone = doc ? doc.files.filter(x => !files.some(y => y.f === x.f)) : [];
      if (doc) Object.assign(doc, { g, name, files }); else S.docs.items.push({ id: uid(), g, name, at: Date.now(), files });
      docFold()[g || '-'] = false; // open the group, to show where it went
      save(); for (const x of gone) await docErase(x.f);
      toast('📁 Saved'); if (ok.isConnected) docsModal();
    };
  };
  draw();
}
// Documents one after another in one scrolling view. one = a single document, with Share / Change / Delete and the next one of its group
function docView(docs, title, one, full) {
  const d0 = docs[0], sibs = one ? docsIn(docGid(d0)) : [], at = sibs.indexOf(d0), many = new Set(docs.map(docGid)).size > 1;
  const urls = [], pdfs = []; let io = null;
  const free = () => { if (io) io.disconnect(); urls.forEach(u => URL.revokeObjectURL(u)); pdfs.forEach(p => p.destroy()); };
  const leave = fn => { free(); fn(); };
  let lastG = null;
  openModal(`<div class="row between"><h2 class="grow" style="margin:0;overflow-wrap:anywhere">${esc(title)}</h2><button class="btn sm" id="dvOut" aria-label="Smaller">−</button><button class="btn sm" id="dvIn" aria-label="Bigger">＋</button><button class="btn sm ghost" id="dvX" aria-label="Close">✕</button></div>
    ${one ? `<div class="muted small">${esc(docGName(docGid(d0)))} · ${ZHINT}</div>` : `<div class="muted small">${docs.length} document${docs.length > 1 ? 's' : ''} · scroll down to see them all<br>${ZHINT}</div>`}
    <div id="dvBox" class="pdfview docview zoom fsbox">${docs.map((d, i) => { const g = docGid(d), gh = many && g !== lastG ? `<div class="dvgroup">📁 ${esc(docGName(g))}</div>` : ''; lastG = g;
      return `${gh}<section>${one ? '' : `<div class="dvname">${i + 1}. ${esc(d.name)}</div>`}${d.files.map(x => `<div class="dvfile" data-f="${x.f}"${x.w ? ` style="aspect-ratio:${x.w}/${x.h}"` : ''}><div class="muted small dvwait">Loading…</div></div>`).join('')}</section>`; }).join('')}</div>
    ${one && sibs.length > 1 ? `<div class="row between" style="margin-top:8px"><button class="btn sm" id="dvPrev" ${at ? '' : 'disabled'}>‹ Previous</button><span class="muted small">${at + 1} of ${sibs.length}</span><button class="btn sm" id="dvNext" ${at < sibs.length - 1 ? '' : 'disabled'}>Next ›</button></div>` : ''}
    ${one ? '<div class="grid3" style="margin-top:10px"><button class="btn sm" id="dvShare">📤 Share</button><button class="btn sm" id="dvEdit">✎ Change</button><button class="btn sm bad" id="dvDel">🗑 Delete</button></div>' : ''}
    <button class="btn ghost block" id="dvBack" style="margin-top:8px">← Back</button>`, () => leave(docsModal));
  const box = $('#dvBox');
  $('#dvX').onclick = $('#dvBack').onclick = closeModal;
  const to = (i, full) => leave(() => docView([sibs[i]], sibs[i].name, true, full));
  const zm = zoomer(box, sibs.length > 1 ? k => { if (sibs[at + k]) to(at + k, fullZm === zm); } : null);
  $('#dvIn').onclick = () => zm.set(zm.z + 0.5); $('#dvOut').onclick = () => zm.set(zm.z - 0.5);
  if (full) zm.full(true);
  if (one) {
    if ($('#dvPrev')) { $('#dvPrev').onclick = () => to(at - 1); $('#dvNext').onclick = () => to(at + 1); }
    $('#dvShare').onclick = () => docShare(d0);
    $('#dvEdit').onclick = () => leave(() => docForm(d0));
    $('#dvDel').onclick = async () => {
      free();
      if (!(await confirmBox('Delete document?', `<b>${esc(d0.name)}</b> will be removed from the app, and from the next backups.`, 'Delete', true))) return docView(docs, title, one);
      S.docs.items = S.docs.items.filter(x => x !== d0); save(); for (const x of d0.files) await docErase(x.f);
      toast('Deleted'); docsModal();
    };
  }
  const fail = (el, t) => { el.style.aspectRatio = ''; el.innerHTML = `<div class="muted small dvwait">${t}</div>`; };
  const LOST = 'This file is not on this phone. Restore your backup to get it back.';
  // pictures: loaded only near the screen, so many of them do not fill the memory
  io = new IntersectionObserver(es => es.forEach(async e => {
    const el = e.target; el._near = e.isIntersecting;
    if (!el._near) { if (el._u) { URL.revokeObjectURL(el._u); el._u = null; el.innerHTML = ''; } return; }
    if (el._u || el._busy) return; el._busy = true; const b = await docBlob(el.dataset.f); el._busy = false;
    if (!box.isConnected || !el._near) return;
    if (!b) return fail(el, LOST);
    el._u = URL.createObjectURL(b); urls.push(el._u); const im = new Image(); im.alt = ''; im.src = el._u; el.innerHTML = ''; el.appendChild(im);
  }), { root: box, rootMargin: '1000px 0px' });
  const els = $$('.dvfile', box); els.filter(e => !e.dataset.f.endsWith('.pdf')).forEach(e => io.observe(e));
  (async () => {
    for (const el of els.filter(e => e.dataset.f.endsWith('.pdf'))) {
      const b = await docBlob(el.dataset.f); if (!box.isConnected) return;
      if (!b) { fail(el, LOST); continue; }
      try {
        const pdf = await (await loadPdfJs()).getDocument({ data: new Uint8Array(await b.arrayBuffer()) }).promise;
        if (!box.isConnected) return pdf.destroy();
        pdfs.push(pdf); await pdfPages(pdf, el, zm); if (!box.isConnected) return;
      } catch (e) { if (!box.isConnected) return; fail(el, e && e.name === 'PasswordException' ? 'This PDF has a password. Open the document and tap Share to open it in another app.' : 'This PDF cannot be shown here. Open the document and tap Share to open it in another app.'); }
    }
  })();
}
async function docShare(d) {
  const base = d.name.replace(/[\\/:*?"<>|\n]+/g, ' ').trim().slice(0, 60) || 'Document', nm = (x, i) => `${base}${d.files.length > 1 ? '-' + (i + 1) : ''}${x.f.slice(x.f.lastIndexOf('.'))}`;
  if (isNative && FS && ShareP) {
    try {
      const files = []; for (let i = 0; i < d.files.length; i++) files.push((await FS.copy({ from: `${DOC_DIR}/${d.files[i].f}`, to: nm(d.files[i], i), directory: 'DATA', toDirectory: 'CACHE' })).uri);
      await ShareP.share({ title: d.name, files, dialogTitle: 'Save / send document' });
    } catch (e) { if (!/cancel/i.test(e.message || '')) toast('Share failed: ' + e.message); }
    return;
  }
  for (let i = 0; i < d.files.length; i++) { const b = await docBlob(d.files[i].f); if (b) await shareBinary(nm(d.files[i], i), await blobB64(b), b.type); }
}

// ---------------- Personal PDF (class routine / exam duties) ----------------
let pdfLibs = null;
async function loadPdfMaker() {
  if (pdfLibs) return pdfLibs;
  await loadScript('vendor/jspdf.umd.min.js', 'jspdf');
  if (!window.__autoTable) { await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'vendor/jspdf.plugin.autotable.min.js'; sc.onload = res; sc.onerror = () => rej(new Error('Could not load PDF table')); document.head.appendChild(sc); }); window.__autoTable = true; }
  await loadScript('vendor/qrcode.js', 'qrcode');
  return (pdfLibs = window.jspdf);
}
function pdfChooser(from) {
  const hasR = S.classes.length > 0, ds = myDuties(), hasD = ds.length > 0;
  if (!hasR && !hasD) return toast('Upload the class routine or invigilator list first');
  openModal(`<h2>📄 Download PDF</h2><p class="muted small">A clean PDF with only <b>your</b> part — to keep, print or share.</p>
    <div class="col" style="gap:8px;display:flex;flex-direction:column">
      <button class="btn ${from === 'classes' ? 'primary' : ''} block" data-pdf="r" ${hasR ? '' : 'disabled'}>📚 My class routine${hasR ? ` (${S.classes.length} classes)` : ' — not uploaded'}</button>
      <button class="btn ${from === 'duty' ? 'primary' : ''} block" data-pdf="d" ${hasD ? '' : 'disabled'}>📝 My exam duties${hasD ? ` (${ds.length})` : ' — none'}</button>
      <button class="btn block" data-pdf="rd" ${hasR && hasD ? '' : 'disabled'}>📚 + 📝 Both in one PDF</button>
      <button class="btn ghost block" id="pdfNo">Cancel</button></div>`);
  $('#pdfNo').onclick = closeModal;
  $$('#sheet [data-pdf]').forEach(b => b.onclick = () => { closeModal(); makePersonalPdf(b.dataset.pdf); });
}
const isLab = c => /lab/i.test(String(c.room || '')) || /lab|sessional/i.test(String(c.course || ''));
async function makePersonalPdf(which) {
  toast('Making PDF…');
  let J; try { J = await loadPdfMaker(); } catch (e) { return toast(e.message || 'PDF error'); }
  const who = `${st().name || ''}${st().initial ? ' (' + st().initial + ')' : ''}${st().empId ? ' · ID ' + st().empId : ''}`.trim();
  const nowD = new Date(), stamp = `Generated on ${fmtDL(nowD)} at ${ts12(nowD.getTime())}`;
  const APK = `https://github.com/${REPO}/releases/latest/download/FacultyDay.apk`;
  const q = window.qrcode(0, 'M'); q.addData(APK); q.make();
  const ALT = [244, 246, 250], LAB = [220, 252, 231], LABTXT = [21, 128, 61], CI = [254, 243, 199], BLUE = [37, 99, 235];
  const R0 = S.routine || {}, ds = myDuties();
  const routineBody = NL => { const order = [6, 0, 1, 2, 3, 4, 5], body = [], meta = [];
    order.forEach(d => S.classes.filter(c => +c.day === d).sort((a, b) => a.start - b.start).forEach((c, k) => { meta.push({ lab: isLab(c), first: k === 0 }); body.push([k ? '' : DOWL[d], `${m12(c.start)} – ${m12(c.end)}`, `${c.course || ''}${isLab(c) ? '  (Lab)' : ''}`, (c.section || '') + (c.program === 'ECSE' ? ' (ECSE)' : ''), c.room || '—', crFor(c).map(p => `${p.role} ${p.name || ''} ${p.phone || ''}`.trim()).join(NL)]); }));
    return { body, meta }; };
  const nm = i => { const f = facInfo(i); return `${i}${f.name ? ' ' + f.name : ''}${f.phone ? ' ' + f.phone : ''}`; };
  // draw everything at font size fs; returns the doc (caller checks it is one page)
  const build = (fs, compact) => {
    const NL = compact ? '  ·  ' : '\n';
    const land = which === 'r', doc = new J.jsPDF({ unit: 'pt', format: 'a4', orientation: land ? 'landscape' : 'portrait' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), FOOT = 84;
    const head = (title, sub) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(title, 36, 40); doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(90); doc.text(sub, 36, 56, { maxWidth: W - 72 }); doc.setTextColor(0); };
    const legend = (y, items) => { let x = 36; doc.setFontSize(8.5); items.forEach(([fill, label, txt]) => { doc.setFillColor(...fill); doc.setDrawColor(190); doc.rect(x, y - 7, 14, 9, 'FD'); doc.setTextColor(...(txt || [60, 60, 60])); doc.text(label, x + 18, y); x += 18 + doc.getTextWidth(label) + 16; }); doc.setTextColor(0); };
    const note = (y, t) => { doc.setFontSize(8); doc.setTextColor(180, 83, 9); doc.text(t, 36, y, { maxWidth: W - 72 }); doc.setTextColor(0); };
    const styles = { fontSize: fs, cellPadding: compact ? 1.2 : Math.max(2, fs * 0.38), valign: 'middle', lineColor: [225, 228, 235], lineWidth: 0.4 }, headStyles = { fillColor: BLUE, textColor: 255, fontStyle: 'bold' };
    if (which === 'r') {
      const { body, meta } = routineBody(NL);
      head(`Class Routine - ${who}`, [R0.semester, R0.effective ? 'Effective ' + R0.effective : '', `${S.classes.length} classes / week`, `${meta.filter(m => m.lab).length} lab`].filter(Boolean).join('  ·  '));
      legend(72, [[[255, 255, 255], 'Theory class'], [ALT, 'Theory class (alternate row)'], [LAB, 'Lab class', LABTXT]]);
      doc.autoTable({ startY: 82, margin: { left: 36, right: 36, bottom: FOOT + 8 }, head: [['Day', 'Time', 'Course', 'Section', 'Room', 'CR / ACR']], body, styles, headStyles,
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 78 }, 1: { cellWidth: 118 }, 2: { cellWidth: 110 }, 3: { cellWidth: 80 }, 4: { cellWidth: 70 } },
        didParseCell: h => { if (h.section !== 'body') return; const m = meta[h.row.index]; h.cell.styles.fillColor = m.lab ? LAB : (h.row.index % 2 ? ALT : [255, 255, 255]); if (m.lab && h.column.index >= 1 && h.column.index <= 4) { h.cell.styles.textColor = LABTXT; h.cell.styles.fontStyle = 'bold'; } if (m.first && h.row.index) { h.cell.styles.lineWidth = { top: 1.2, bottom: 0.4, left: 0.4, right: 0.4 }; h.cell.styles.lineColor = [150, 160, 180]; } } });
      note(doc.lastAutoTable.finalY + 14, 'Note: Taken from the officially shared routine PDF. Please recheck with the main shared file.');
    } else {
      head(`Exam Invigilation Duties - ${who}`, [S.invig && S.invig.file ? S.invig.file : '', `${ds.length} duties`, `${ds.filter(d => d.ci).length} as Chief Invigilator`].filter(Boolean).join('  ·  '));
      legend(72, [[[255, 255, 255], 'Invigilator'], [ALT, 'Invigilator (alternate row)'], [CI, 'Chief Invigilator', [146, 64, 14]], [[255, 255, 255], 'Grey text = completed', [150, 150, 150]]]);
      const body = ds.map(d => [dutyDateLbl(d), d.time || (d.start != null ? `${m12(d.start)} – ${m12(d.end || d.start + 90)}` : ''), d.room || '', d.ci ? 'Chief Invigilator' : 'Invigilator', d.shift || '', (d.with || []).map(nm).join(NL), d.ci ? '' : (d.ciList || []).map(nm).join(NL)]);
      doc.autoTable({ startY: 82, margin: { left: 36, right: 36, bottom: FOOT + 8 }, head: [['Date', 'Time', 'Room', 'Role', 'Shift', 'With', 'CI']], body, styles, headStyles,
        columnStyles: { 0: { cellWidth: 66, fontStyle: 'bold' }, 1: { cellWidth: 98 }, 2: { cellWidth: 36 }, 3: { cellWidth: 66 }, 4: { cellWidth: 32 } },
        didParseCell: h => { if (h.section !== 'body') return; const d = ds[h.row.index]; h.cell.styles.fillColor = d.ci ? CI : (h.row.index % 2 ? ALT : [255, 255, 255]); if (d.ci && h.column.index === 3) { h.cell.styles.textColor = [146, 64, 14]; h.cell.styles.fontStyle = 'bold'; } if (dutyState(d) === 'done') h.cell.styles.textColor = [150, 150, 150]; } });
      note(doc.lastAutoTable.finalY + 14, 'Note: Match with the main sheet - the officially shared invigilator list.');
    }
    // footer: made time, developer, QR to download the app (always on page 1)
    doc.setPage(1);
    const y0 = H - FOOT, mc = q.getModuleCount(), size = 60, cell = size / mc;
    doc.setDrawColor(210); doc.setLineWidth(0.6); doc.line(36, y0, W - 36, y0);
    doc.setTextColor(60); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(stamp, 36, y0 + 16);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...BLUE); doc.text('FacultyDay', 36, y0 + 33);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(60);
    doc.text('Developed by Shovon Mandal, Lecturer, Department of CSE', 36, y0 + 47);
    doc.text('Northern University of Business and Technology Khulna  ·  shovon-mandal.github.io', 36, y0 + 60);
    const qx = W - 36 - size, qy = y0 + 10; doc.setFillColor(0);
    for (let r = 0; r < mc; r++) for (let c = 0; c < mc; c++) if (q.isDark(r, c)) doc.rect(qx + c * cell, qy + r * cell, cell + 0.05, cell + 0.05, 'F');
    doc.setFontSize(7.5); doc.text('Scan to download', qx - 6, qy + 26, { align: 'right' }); doc.text('the FacultyDay app', qx - 6, qy + 36, { align: 'right' });
    doc.setTextColor(0);
    return doc;
  };
  // always ONE page: shrink the text until everything fits
  let doc = null;
  fit: for (const compact of [false, true]) for (let fs = compact ? 7 : 10; fs >= (compact ? 3 : 6); fs -= 0.5) { doc = build(fs, compact); if (doc.internal.getNumberOfPages() === 1) break fit; }
  while (doc.internal.getNumberOfPages() > 1) doc.deletePage(doc.internal.getNumberOfPages());
  const ini = (st().initial || 'my').replace(/[^A-Za-z0-9]/g, '');
  const base = which === 'r' ? `Class-Routine-${ini}` : `Exam-Duties-${ini}`;
  pdfViewer(doc.output('datauristring').split(',')[1], base, which === 'r' ? 'Class routine' : 'Exam duties');
}
// "Downloaded-17-Dec-2026-11-34-05-PM" — the moment Download is tapped
function dlStamp(d = new Date()) { const h = d.getHours(), h12 = h % 12 || 12; return `Downloaded-${pad(d.getDate())}-${MON[d.getMonth()]}-${d.getFullYear()}-${pad(h12)}-${pad(d.getMinutes())}-${pad(d.getSeconds())}-${h < 12 ? 'AM' : 'PM'}`; }
// after saving: where the file is + open it right away (some file managers are slow to show new files)
function savedBox(r, name, b64, mime, onClose) {
  const isPdf = mime === 'application/pdf';
  openModal(`<h2>✅ Saved</h2><div class="muted small">Your phone's <b>Download</b> folder → <b>FacultyDay</b> folder:</div>
    <div class="stat" style="margin-top:8px;text-align:left;word-break:break-all"><div style="font-size:14px"><b>${esc(r.where || 'Download/FacultyDay/' + name)}</b></div></div>
    <div class="muted small" style="margin-top:8px">Not in your file manager yet? Open it from here, or look in Files → Downloads.</div>
    <button class="btn primary block" id="svOpen" style="margin-top:12px">${isPdf ? '📄 Open PDF' : '📊 Open file'}</button>
    <div class="grid2" style="margin-top:8px"><button class="btn" id="svDl">📂 Downloads</button><button class="btn" id="svSh">📤 Share</button></div>
    <button class="btn block ghost" id="svX" style="margin-top:8px">Close</button>`, onClose);
  $('#svX').onclick = closeModal;
  $('#svSh').onclick = () => shareBinary(name, b64, mime);
  $('#svOpen').onclick = async () => { if (!r.uri || !NT.openFile) return shareBinary(name, b64, mime); try { await NT.openFile({ uri: r.uri, mime }); } catch { toast('No app to open it — use Share'); } };
  $('#svDl').onclick = async () => { try { await NT.openDownloads(); } catch { toast('Open your Files app → Download → FacultyDay'); } };
}
// show the PDF inside the app first; a big "Download now" saves it
// opts.zoom: − / ＋ buttons (long documents) · opts.webUrl: "Open on GitHub" button · opts.onClose: runs when the viewer is closed
async function pdfViewer(b64, base, title, opts = {}) {
  openModal(`<div class="row between" style="align-items:center"><h2 style="margin:0">📄 ${esc(title)}</h2><button class="btn sm ghost" id="pvX">✕</button></div>
    <button class="btn primary block dlnow" id="pvDl">⬇ Download now</button>
    ${opts.zoom ? `<div class="row between" style="margin-top:8px"><span class="muted small">Tap a line in the index to jump there<br>${ZHINT}</span><span class="row" style="gap:6px"><button class="btn sm" id="pvOut" aria-label="Smaller">−</button><button class="btn sm" id="pvIn" aria-label="Bigger">＋</button></span></div>` : ''}
    ${opts.zoom ? '' : `<div class="muted small" style="margin-top:8px">${ZHINT}</div>`}
    <div id="pvPages" class="pdfview zoom fsbox"><div class="muted small" style="padding:20px;text-align:center">Loading preview…</div></div>
    ${opts.webUrl ? '<button class="btn block ghost" id="pvWeb" style="margin-top:8px">🌐 Open on GitHub</button>' : ''}
    <div class="grid2" style="margin-top:10px"><button class="btn" id="pvSh">📤 Share</button><button class="btn" id="pvClose">Close</button></div>`, opts.onClose);
  $('#pvX').onclick = $('#pvClose').onclick = closeModal;
  const zm = zoomer($('#pvPages')); if (opts.zoom) { $('#pvIn').onclick = () => zm.set(zm.z + 0.5); $('#pvOut').onclick = () => zm.set(zm.z - 0.5); }
  const nameNow = () => `${base}-${dlStamp()}.pdf`;
  $('#pvDl').onclick = async () => {
    const name = nameNow();
    if (isNative && NT && NT.saveToDownloads) {
      try { const r = await NT.saveToDownloads({ name, data: b64, mime: 'application/pdf' }); savedBox(r, name, b64, 'application/pdf', opts.onClose); return; } catch (e) { /* old Android: use share */ }
    }
    shareBinary(name, b64, 'application/pdf');
  };
  $('#pvSh').onclick = () => shareBinary(nameNow(), b64, 'application/pdf');
  if (opts.webUrl) $('#pvWeb').onclick = () => openExternal(opts.webUrl);
  try {
    const pj = await loadPdfJs(), bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const pdf = await pj.getDocument({ data: u8 }).promise, box = zm.box; if (!box.isConnected) return;
    await pdfPages(pdf, box, zm);
  } catch (e) { const box = $('#pvPages'); if (box) box.innerHTML = `<div class="muted small" style="padding:16px">Preview not available — tap Download now.</div>`; }
}
// Pages keep their size from the start and are drawn only when near the screen, so a long PDF opens fast and links can jump to any page.
// zm: the zoomer of the scrolling element (box itself, or the one around it)
async function pdfPages(pdf, box, zm) {
  box.innerHTML = ''; const root = zm.box;
  const wraps = [], dpr = Math.min(2.5, window.devicePixelRatio || 2);
  const jump = i => { const w = wraps[i]; if (w) root.scrollTop += w.getBoundingClientRect().top - root.getBoundingClientRect().top - 6; };
  const goDest = async dest => { const d = typeof dest === 'string' ? await pdf.getDestination(dest) : dest; if (!d) return; jump(typeof d[0] === 'object' ? await pdf.getPageIndex(d[0]) : d[0]); };
  const draw = async w => {
    const z = w.clientWidth || 360; if (w._z === z) return; w._z = z;
    const vp = w._pg.getViewport({ scale: Math.min(Math.max(320, z) / w._vp.width * dpr, Math.sqrt(1e7 / (w._vp.width * w._vp.height))) }), cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
    await w._pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    if (w._z !== z) return;
    const old = w.querySelector('canvas'); if (old) old.remove(); w.prepend(cv);
  };
  const io = new IntersectionObserver(es => es.forEach(e => {
    const w = e.target; w._near = e.isIntersecting;
    if (w._near) draw(w).catch(() => { w._z = 0; }); else { w._z = 0; const c = w.querySelector('canvas'); if (c) c.remove(); }
  }), { root, rootMargin: '800px 0px' });
  zm.subs.push(() => wraps.filter(w => w._near).forEach(w => draw(w).catch(() => { w._z = 0; })));
  for (let n = 1; n <= pdf.numPages; n++) {
    const pg = await pdf.getPage(n), vp = pg.getViewport({ scale: 1 }), w = document.createElement('div');
    if (!box.isConnected) return io.disconnect();
    w.className = 'pvpage'; w.style.aspectRatio = `${vp.width} / ${vp.height}`; w._pg = pg; w._vp = vp; wraps.push(w); box.appendChild(w);
    for (const l of await pg.getAnnotations()) {
      if (l.subtype !== 'Link' || !(l.dest || l.url)) continue;
      const [x1, y1, x2, y2] = vp.convertToViewportRectangle(l.rect), a = document.createElement('a');
      a.style.cssText = `left:${Math.min(x1, x2) / vp.width * 100}%;top:${Math.min(y1, y2) / vp.height * 100}%;width:${Math.abs(x2 - x1) / vp.width * 100}%;height:${Math.abs(y2 - y1) / vp.height * 100}%`;
      a.href = l.url || '#'; a.onclick = e => { e.preventDefault(); if (l.dest) goDest(l.dest); else openExternal(l.url); };
      w.appendChild(a);
    }
    io.observe(w);
  }
}

// ---------------- User guide (PDF) ----------------
// The PDFs live in the repo (docs/), so the app always opens the newest one. A copy is kept for reading offline.
const GUIDES = { bn: { file: 'FacultyDay-User-Guide-Bangla.pdf', name: 'User guide (বাংলা)' }, en: { file: 'FacultyDay-User-Guide-English.pdf', name: 'User guide (English)' } };
async function fetchGuide(g, onProgress) {
  const url = `https://raw.githubusercontent.com/${REPO}/main/docs/${g.file}`, store = await safe(() => caches.open('user-guide'));
  try {
    const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error('HTTP ' + r.status);
    // read piece by piece so the % can be shown (a compressed answer has no usable total size)
    const total = r.headers.get('content-encoding') ? 0 : +r.headers.get('content-length') || 0, parts = []; let got = 0;
    for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress(got, total); }
    const blob = new Blob(parts, { type: 'application/pdf' });
    if (store) await safe(() => store.put(url, new Response(blob)));
    return blob;
  } catch (e) { const c = store && await store.match(url); if (!c) throw e; toast('No internet — showing the copy saved earlier'); return c.blob(); }
}
async function openGuide(lang, onClose) {
  const g = GUIDES[lang] || GUIDES.bn, webUrl = `https://github.com/${REPO}/blob/main/docs/${g.file}`;
  openModal(`<h2>📖 ${g.name}</h2><div id="guideLoad" style="padding:18px 0;text-align:center">
      <div id="guidePct" style="font-size:34px;font-weight:800;color:var(--primary);line-height:1.2">0%</div>
      <div class="bar" style="margin:10px 0"><i id="guideBar" style="width:0;transition:none"></i></div>
      <div class="muted small" id="guideTxt">Loading the guide, please wait…</div></div><button class="btn block" id="guideX">Close</button>`, onClose);
  $('#guideX').onclick = closeModal; const mark = $('#guideLoad');
  const mb = n => (n / 1048576).toFixed(1);
  const show = (got, total) => {
    if (!mark.isConnected) return;
    const p = total ? Math.min(100, Math.floor(got / total * 100)) : 0;
    $('#guidePct').textContent = total ? p + '%' : mb(got) + ' MB'; $('#guideBar').style.width = p + '%';
    $('#guideTxt').textContent = p === 100 ? 'Opening the guide…' : 'Loading the guide, please wait…' + (total ? ` ${mb(got)} of ${mb(total)} MB` : '');
  };
  try {
    const blob = await fetchGuide(g, show);
    const b64 = await new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result.split(',')[1]); f.onerror = rej; f.readAsDataURL(blob); });
    if (mark.isConnected) await pdfViewer(b64, g.file.replace('.pdf', ''), g.name, { zoom: true, webUrl, onClose });
  } catch (e) {
    if (!mark.isConnected) return;
    mark.className = 'muted small'; mark.innerHTML = `Could not open the guide. Check the internet and try again.<br><button class="btn sm" id="guideRe" style="margin-top:10px">↻ Try again</button> <button class="btn sm" id="guideWeb" style="margin-top:10px">🌐 Open on GitHub</button>`;
    $('#guideRe').onclick = () => openGuide(lang, onClose); $('#guideWeb').onclick = () => openExternal(webUrl);
  }
}
const GUIDE_BTNS = `<div class="grid2"><button class="btn primary" data-act="guide" data-lang="bn">📖 বাংলা</button><button class="btn" data-act="guide" data-lang="en">📖 English</button></div>`;
// from the ? Help tour
function guideMenu() {
  openModal(`<h2>📖 Full guide (PDF)</h2><p class="muted small" style="margin-top:0">Every job step by step, with pictures. You can also download or share it. It is always here and in <b>Settings → User guide</b>.</p>
    ${GUIDE_BTNS}<button class="btn block" id="gmClose" style="margin-top:10px">Close</button>`);
  $('#gmClose').onclick = closeModal;
}
async function shareBinary(name, b64, mime) {
  if (isNative && FS && ShareP) {
    try {
      const w = await FS.writeFile({ path: name, data: b64, directory: 'CACHE' });
      await ShareP.share({ title: name, files: [w.uri], dialogTitle: 'Save / send PDF' });
      return;
    } catch (e) { if (!/cancel/i.test(e.message || '')) toast('Share failed: ' + e.message); return; }
  }
  const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u8], { type: mime })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}

// ---------------- Backup ----------------
async function backupJSON() { const ph = await phLoad(), docs = await docsForBackup(); return JSON.stringify({ app: 'office-time-tracker', format: 1, exportedAt: new Date().toISOString(), data: S, photos: Object.keys(ph).length ? ph : undefined, docs }, null, 1); }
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
  const name = `FacultyDay-backup-${dkey(new Date())}.json`;
  S.meta.bkShared = Date.now(); S.meta.bkNagAt = 0; save(); scheduleBackupNudge();
  if (isNative && NT) {
    await mirrorToFile(); const r = await safe(() => NT.backupToDocuments()); if (r) toast('Saved to ' + r.where, 3500); configureBackup();
    if (r && r.uri && ShareP) { // the finished file itself is shared, so a big backup does not have to fit in memory
      try { await ShareP.share({ title: 'FacultyDay-backup.json', files: [r.uri], dialogTitle: 'Save / send file' }); } catch (e) { if (!/cancel/i.test(e.message || '')) toast('Share failed: ' + e.message); }
      return;
    }
  }
  await shareFile('FacultyDay-backup.json', await backupJSON());
}
async function configureBackup() {
  if (!isNative || !NT) return null;
  await mirrorToFile();
  const [h, m] = (st().backupTime || '23:00').split(':').map(Number);
  const r = await safe(() => NT.configureBackup({ enabled: !!st().autoBackup, hour: h || 0, minute: m || 0 }));
  showBackupInfo(r);
  return r;
}
let backupInfoCache = null;
function backupInfoHTML() {
  const r = backupInfoCache; if (!r) return '';
  const f = t => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
  return `${r.last ? `Last backup: <b>${f(r.last)}</b>` : 'No automatic backup yet'}${r.lastError ? ` · <span style="color:var(--bad)">last try failed: ${esc(r.lastError)}</span>` : ''}${r.enabled && r.next ? `<br>Next: ${f(r.next)}` : ''}`;
}
function showBackupInfo(r) {
  if (!r) return;
  backupInfoCache = r;
  if (r.drive && r.drive.on && r.drive.last > (S.meta.bkShared || 0)) { S.meta.bkShared = r.drive.last; S.meta.bkNagAt = 0; save(); scheduleBackupNudge(); }
  if ($('#bkInfo')) $('#bkInfo').innerHTML = backupInfoHTML();
  if ($('#drInfo')) $('#drInfo').innerHTML = driveInfoHTML();
}
async function autoBackup() { return configureBackup(); }

// ---- Google Drive backup: the user's own script at script.google.com writes into their own Drive (sending: DriveBackup.java) ----
const DRIVE_LOGIN_DIR = 'FacultyDay', DRIVE_DIR = 'FacultyDay backup', DRIVE_LINK = 'Link for a new phone.txt';
const driveScript = key => `// FacultyDay backup: keeps your FacultyDay data in the Google Drive folder "${DRIVE_DIR}".
// Do not share this script or its link: anyone who has them can read your backup.
const KEY = "${key}";

function sub(parent, name) {
  const it = parent.getFoldersByName(name);
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) return f; }
  return parent.createFolder(name);
}
function find(dir, name) {
  const it = dir.getFilesByName(name);
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) return f; }
  return null;
}
function write(dir, name, text) {            // always the same file, replaced
  const f = find(dir, name);
  if (f) f.setContent(text); else dir.createFile(name, text, "text/plain");
}
function answer(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  try {
    const b = JSON.parse(e.postData.contents);
    if (b.key !== KEY) return answer({ok: false, error: "Wrong key. Copy the script from FacultyDay again, or use the full link from the file in Drive."});
    const root = sub(DriveApp.getRootFolder(), "${DRIVE_DIR}"), photos = sub(root, "photos"), main = "FacultyDay-backup.json";
    if (b.action === "hello") {
      const f = find(root, main);
      return answer({ok: true, account: Session.getEffectiveUser().getEmail(), at: f ? f.getLastUpdated().getTime() : 0});
    }
    const props = PropertiesService.getScriptProperties();   // only the phone connected last may write
    if (b.action === "link") { write(root, "${DRIVE_LINK}", b.text); props.setProperty("phone", b.phone); return answer({ok: true}); }
    if (b.phone && b.phone !== props.getProperty("phone")) return answer({ok: false, error: "Another phone now uses this backup. To use this phone instead, disconnect and connect again."});
    if (b.action === "putData") { write(root, main, b.text); return answer({ok: true, length: b.text.length}); }
    if (b.action === "getData") {
      const f = find(root, main);
      return answer(f ? {ok: true, text: f.getBlob().getDataAsString("UTF-8")} : {ok: false, error: "No backup in this Drive yet"});
    }
    if (b.action === "putPhoto") {
      if (!find(photos, b.name)) photos.createFile(Utilities.newBlob(Utilities.base64Decode(b.data), b.mime, b.name));
      return answer({ok: true});
    }
    if (b.action === "getPhoto") {
      const f = find(photos, b.name);
      return answer(f ? {ok: true, mime: f.getMimeType(), data: Utilities.base64Encode(f.getBlob().getBytes())} : {ok: true, data: ""});
    }
    if (b.action === "photos" || b.action === "tidy") {
      const names = [], keep = new Set(b.keep || []), it = photos.getFiles();
      while (it.hasNext()) {
        const f = it.next();
        if (f.isTrashed()) continue;
        if (b.action === "tidy" && !keep.has(f.getName())) f.setTrashed(true); else names.push(f.getName());
      }
      return answer({ok: true, names: names});
    }
    return answer({ok: false, error: "Unknown request"});
  } catch (err) { return answer({ok: false, error: String(err)}); }
}
function test() { sub(DriveApp.getRootFolder(), "${DRIVE_DIR}"); }
`;
// https://script.google.com/macros/s/…/exec, with ?k=KEY when it comes from the link file in Drive
function driveLink(text) {
  const m = String(text || '').match(/https:\/\/script\.google\.com\/(?:a\/[^\s\/]+\/)?macros\/(?:a\/[^\s\/]+\/)?s\/[\w-]+\/exec(?:\?k=([\w-]+))?/);
  return m && { url: m[0].split('?')[0], key: m[1] || '' };
}
const driveErr = e => (e && e.message) || 'Google Drive did not answer';
const whenTxt = t => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
const DRIVE_MAX = [200, 500, 1024, 2048, 5120, 10240];
const driveMaxTxt = (mb = st().driveMaxMB || 500) => mb < 1024 ? mb + ' MB' : mb / 1024 + ' GB';
function driveInfoHTML() {
  const d = (backupInfoCache && backupInfoCache.drive) || {};
  if (!d.on) return `<div class="muted small" style="margin-bottom:8px">Saves to your own Google Drive every day at the backup time, even if the app is closed. The same file is replaced each time, and it never takes more than the limit below. Off until you connect it.</div>
    <button class="btn primary block" data-act="driveConnect">☁️ Connect Google Drive</button>`;
  return `<div class="banner ${d.lastError ? '' : 'okb'}" style="margin-bottom:8px">☁️ ${d.last ? `Saved in Drive: <b>${whenTxt(d.last)}</b> · ${d.bytes < 1048576 ? Math.ceil(d.bytes / 1024) + ' KB' : (d.bytes / 1048576).toFixed(1) + ' MB'}` : 'Connected, <b>nothing saved yet</b>'}${d.account ? `<br><span class="small">${esc(d.account)}</span>` : ''}
      ${d.lastError ? `<br><span style="color:var(--bad)">Last try failed: ${esc(d.lastError)}</span>` : ''}${d.google && /^Log in/.test(d.lastError || '') ? '<br><button class="btn sm primary" data-act="driveLoginAgain" style="margin-top:6px">Log in again</button>' : ''}${d.skipped ? `<br><span style="color:var(--bad)">${d.skipped} files left out (${driveMaxTxt()} limit)</span>` : ''}</div>
    <div class="grid2"><button class="btn primary" data-act="driveNow">☁️ Save now</button><button class="btn" data-act="driveRestore">⇧ Restore</button></div>
    <div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">${d.google ? '' : '<button class="btn sm" data-act="driveConnect">Change to Google login</button>'}<button class="btn sm" data-act="driveOff">Disconnect Drive</button></div>`;
}
const refreshDrive = async () => showBackupInfo(await safe(() => NT.backupInfo()));
function driveKey() { // the key in the script that was copied; kept until the link is pasted, also if the app is closed in between
  let k = localStorage.getItem('fd_drive_key');
  if (!k) { k = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('fd_drive_key', k); }
  return k;
}
function driveScriptConnect(newPhone, onCancel) {
  if (!isNative || !NT) return toast('Works only in the Android app');
  openModal(`<h2>☁️ ${newPhone ? 'Restore from Google Drive' : 'Connect Google Drive'}</h2>
    ${newPhone ? `<p class="muted small">For a phone that gets its data from a Drive backup made by FacultyDay before.</p>
    <ol class="small" style="padding-left:20px;line-height:1.6"><li>Tap <b>Choose the link file</b>. In the list that opens tap <b>☰ → Drive</b>.</li><li>Open the folder <b>${DRIVE_DIR}</b> and tap <b>${DRIVE_LINK}</b>.</li><li>Tap <b>Connect</b>.</li></ol>
    <button class="btn primary block" id="drFile">📄 Choose the link file</button>`
    : `<p class="muted small">Once only, about 5 minutes, easiest on a computer. Use the Google account where the backup should be. <b>Had a Drive backup before?</b> <a href="#" id="drOld">Use its link instead</a>.</p>
    <ol class="small" style="padding-left:20px;line-height:1.6"><li>Tap <b>Send script</b> and send it to yourself (email). It holds a secret key, so do not send it to anyone else.</li>
      <li>On the computer open <b>script.google.com</b> → <b>New project</b>. Delete what is there, paste the script, <b>Ctrl+S</b>.</li>
      <li><b>Deploy → New deployment → ⚙ → Web app</b>. Execute as: <b>Me</b>. Who has access: <b>Anyone</b>. Then <b>Deploy</b>.</li>
      <li><b>Authorize access</b> → your account. If a warning comes: <b>Advanced → Go to … (unsafe) → Allow</b>. It is your own script.</li>
      <li>Copy the <b>Web app URL</b> (ends in /exec), send it to your phone and paste it here.</li></ol>
    <div class="grid2"><button class="btn" id="drSend">📤 Send script</button><button class="btn" id="drCopy">📋 Copy script</button></div>`}
    <label class="lbl">${newPhone ? 'Or paste the link from that file' : 'Web app URL'}</label><input id="drUrl" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec">
    <div class="small" id="drMsg" style="margin-top:8px;color:var(--bad)"></div>
    <div class="grid2" style="margin-top:12px"><button class="btn" id="drX">Cancel</button><button class="btn primary" id="drGo">Connect</button></div>`);
  $('#drX').onclick = () => { closeModal(); if (onCancel) onCancel(); };
  if ($('#drFile')) $('#drFile').onclick = async () => {
    const f = await pickFile('text/plain,*/*'); if (!f || !$('#drUrl')) return;
    const l = f.size < 10000 && driveLink(await f.text());
    if (l && l.key) { $('#drUrl').value = `${l.url}?k=${l.key}`; $('#drMsg').textContent = ''; } else $('#drMsg').textContent = `That is not the link file. Choose "${DRIVE_LINK}".`;
  };
  if ($('#drOld')) $('#drOld').onclick = e => { e.preventDefault(); driveScriptConnect(true); };
  if ($('#drSend')) $('#drSend').onclick = () => shareFile('FacultyDay-drive-script.txt', driveScript(driveKey()), 'text/plain');
  if ($('#drCopy')) $('#drCopy').onclick = async () => toast(await copyText(driveScript(driveKey())) ? 'Script copied' : 'Could not copy. Use Send script.');
  $('#drGo').onclick = async () => {
    const l = driveLink($('#drUrl').value), msg = $('#drMsg'), go = $('#drGo');
    if (!l) return msg.textContent = 'The link should look like https://script.google.com/macros/s/…/exec';
    if (newPhone && !l.key) return msg.textContent = `Copy the whole link from the file "${DRIVE_LINK}". It has ?k= in it.`;
    const c = { url: l.url, key: l.key || driveKey() };
    go.disabled = true; go.textContent = 'Checking…'; msg.textContent = '';
    try {
      const h = await NT.driveCall({ ...c, body: { action: 'hello' } });
      if (!msg.isConnected) return;
      if (h.at) return driveFound(c, h);
      if (newPhone) throw new Error('No backup in this Drive yet');
      await driveUse(c, h);
    } catch (e) { if (msg.isConnected) { msg.textContent = driveErr(e); go.disabled = false; go.textContent = 'Connect'; } else toast(driveErr(e), 4000); }
  };
}
// The usual way: log in with Google and choose the account. The script stays for those who use it already.
function driveConnect(newPhone, onCancel) {
  if (!isNative || !NT) return toast('Works only in the Android app');
  openModal(`<h2>☁️ ${newPhone ? 'Restore from Google Drive' : 'Connect Google Drive'}</h2>
    <p class="muted">Log in with Google and choose the account ${newPhone ? 'that has your backup' : 'where the backup should be'}.</p>
    <p class="muted small">🔒 FacultyDay can see only the files it makes itself, in the folder <b>${DRIVE_LOGIN_DIR}</b>. It cannot see anything else in your Drive.</p>
    <div class="small" id="drMsg" style="margin:8px 0;color:var(--bad)"></div>
    <button class="btn primary block" id="drLogin">Continue with Google</button>
    <button class="btn block" id="drX" style="margin-top:8px">Cancel</button>
    <p class="muted small" style="margin-bottom:0"><a href="#" id="drScript">${newPhone ? 'My backup was made with a script' : 'Use my own script instead'}</a></p>`);
  $('#drX').onclick = () => { closeModal(); if (onCancel) onCancel(); };
  $('#drScript').onclick = e => { e.preventDefault(); driveScriptConnect(newPhone, onCancel); };
  $('#drLogin').onclick = async () => {
    const msg = $('#drMsg'), go = $('#drLogin'); go.disabled = true; go.textContent = 'Please wait…'; msg.textContent = '';
    try {
      const { account } = await NT.driveLogin({}), c = { url: 'google:' + account, key: '' };
      const h = await NT.driveCall({ ...c, body: { action: 'hello' } });
      if (!msg.isConnected) return;
      if (h.at) return driveFound(c, h);
      if (newPhone) throw new Error(`No FacultyDay backup in ${account}. Choose another account, or tap the last line if it was made with a script.`);
      await driveUse(c, h);
    } catch (e) { if (msg.isConnected) { msg.textContent = driveErr(e); go.disabled = false; go.textContent = 'Continue with Google'; } else toast(driveErr(e), 4000); }
  };
}
async function driveLoginAgain() {
  try { await NT.driveLogin({ account: backupInfoCache.drive.account }); } catch (e) { return toast(driveErr(e), 4000); }
  return driveNow();
}
// The Drive already holds a backup: never replace it without asking
function driveFound(c, h) {
  openModal(`<h2>☁️ This Drive already has a backup</h2><p class="muted">Saved <b>${whenTxt(h.at)}</b>${h.account ? ` in ${esc(h.account)}` : ''}.</p>
    <button class="btn primary block" id="dfGet">⇧ Restore it to this phone</button><div class="muted small" style="margin:4px 0 12px">The data now on this phone is replaced.</div>
    <button class="btn block" id="dfKeep">Keep this phone's data</button><div class="muted small" style="margin:4px 0 12px">The backup in Drive is replaced with what is on this phone.</div>
    <button class="btn block" id="dfX">Cancel</button>`);
  $('#dfX').onclick = closeModal;
  $('#dfGet').onclick = async () => { if (await driveRestore(c)) await driveUse(c, h); };
  $('#dfKeep').onclick = () => driveUse(c, h);
}
async function driveUse(c, h) {
  const phone = uid() + uid();
  try { await NT.driveCall({ ...c, body: { action: 'link', phone, text: `FacultyDay: to get your data on a new phone, choose this file in FacultyDay (My backup is in Google Drive), or copy the whole link below and paste it there.\nDo not share it: anyone who has it can read your backup.\n\n${c.url}?k=${c.key}\n` } }); }
  catch (e) { closeModal(); return toast('Not connected: ' + driveErr(e), 5000); }
  const old = (backupInfoCache && backupInfoCache.drive) || {};
  await NT.driveConnect({ ...c, phone, account: h.account || '' });
  if (await driveNow()) {
    localStorage.removeItem('fd_drive_key');
    if (old.on && !old.google && c.url.startsWith('google:')) openModal(`<h2>✓ Now with Google login</h2><p class="muted">Your backup is in the Drive folder <b>${DRIVE_LOGIN_DIR}</b>. The old folder <b>${DRIVE_DIR}</b> is no longer used; you can delete it in Google Drive.</p><button class="btn primary block" id="dsOk">OK</button>`), $('#dsOk').onclick = closeModal;
  } else if (old.on) { // the first backup did not work: the connection from before goes on
    await safe(() => NT.driveRevert()); await refreshDrive(); toast('Not changed. Your Drive backup goes on as before.', 5000);
  }
}
function driveWait(title) {
  openModal(`<h2>☁️ ${title}</h2><p class="muted" id="dwTxt">Please wait…</p>`);
  const el = $('#dwTxt');
  return { say: t => { el.textContent = t; }, end: () => { if (el.isConnected) closeModal(); } };
}
async function driveNow() {
  const w = driveWait('Saving to Google Drive');
  let ok = false;
  const lis = await safe(() => NT.addListener('driveProgress', p => w.say(p.total && p.done < p.total ? `File ${p.done + 1} of ${p.total}` : 'Saving the data…')));
  try { await mirrorToFile(); await NT.driveBackup(); ok = true; toast('Saved in Google Drive ✓', 3000); }
  catch (e) { toast('Not saved in Drive: ' + driveErr(e), 5000); }
  if (lis && lis.remove) lis.remove();
  w.end(); await refreshDrive();
  return ok;
}
// c: a Drive that is not connected yet; without it, the connected one
async function driveRestore(c) {
  const w = driveWait('Getting your backup'), ask = body => NT.driveCall({ ...c, body });
  let obj;
  try {
    obj = JSON.parse((await ask({ action: 'getData' })).text);
    const files = Object.entries(obj.photoFiles || {}), photos = {}; let n = 0;
    for (const [id, name] of files) { w.say(`Photo ${++n} of ${files.length}`); const p = await ask({ action: 'getPhoto', name }); if (p.data) photos[id] = `data:${p.mime};base64,${p.data}`; }
    if (files.length) obj.photos = photos;
    const docs = obj.docFiles || []; n = 0; obj.docs = {};
    for (const name of docs) { w.say(`Document ${++n} of ${docs.length}`); const p = await ask({ action: 'getPhoto', name }); if (p.data) obj.docs[name] = p.data; }
  } catch (e) { w.end(); toast('Not restored: ' + driveErr(e), 5000); return false; }
  w.end();
  return applyBackup(obj);
}
async function driveOff() {
  if (!(await confirmBox('Disconnect Google Drive?', 'The daily Drive backup stops. The backup already in your Drive stays there.', 'Disconnect'))) return;
  await safe(() => NT.driveDisconnect()); await refreshDrive(); toast('Google Drive disconnected');
}
async function restore() {
  const f = await pickFile('application/json,.json,*/*'); if (!f) return;
  let obj; try { obj = JSON.parse(await f.text()); } catch { return toast('Invalid backup file'); }
  return applyBackup(obj);
}
async function applyBackup(obj) {
  const data = obj && obj.data ? obj.data : obj;
  if (!data || !data.settings) return toast('This is not an FacultyDay backup');
  const nDays = Object.keys(data.days || {}).length, nDocs = data.docs && data.docs.items ? data.docs.items.length : 0;
  if (!(await confirmBox('Restore backup?', `${nDays} days, ${(data.classes || []).length} classes${nDocs ? `, ${nDocs} document${nDocs > 1 ? 's' : ''}` : ''}. Current data will be replaced.`, 'Restore', true))) return;
  if (data.docs) { // the files first: if they do not fit, nothing on the phone has changed yet
    const fs = Object.entries(obj.docs || {}).filter(([f]) => DOC_FILE.test(f));
    try { for (const [f, b64] of fs) await docWrite(f, b64); } catch (e) { await docSweep(); toast('Not restored. The phone may be out of space.', 5000); return; }
  } else data.docs = S.docs; // a backup from before Documents existed: keep the documents on this phone
  S = normalize(data); save(); await docSweep();
  if (obj && obj.photos && typeof obj.photos === 'object') { PH = obj.photos; await phSave(); }
  applyTheme(); go('home'); scheduleAll(); toast(`Restored ✓${obj && obj.photos ? ` · ${Object.keys(obj.photos).length} photos` : ''}`);
  return true;
}

// ---------------- Notifications ----------------
const N_CLASS_BASE = 1000, N_PUNCH_ONGOING = 50, N_PUNCH_DONE = 51, N_PUNCH_OUT = 90, N_PUNCH_REMIND = 60, PUNCH_IN_AFTER = 30, MAX_OUT = 5; // N_PUNCH_OUT: 90-94 after office / duty ends, 95-99 at a set time (52 was used by v1.1.89)
async function notifReady() {
  if (!isNative || !LN) return false;
  const p = await safe(() => LN.checkPermissions());
  if (p && p.display === 'granted') return true;
  if (p && p.display === 'denied') return false;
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
  punchNotifSoon();
  await cancelRange(N_CLASS_BASE, N_CLASS_BASE + 5000);
  if ((!st().notifyClass && st().classEndOn === false) || st().classesOn === false || !S.classes.length) return;
  const now = Date.now(); const list = []; let id = N_CLASS_BASE;
  for (let i = 0; i < 14; i++) {
    const d = addDays(new Date(), i), k = dkey(d);
    if (dayType(k) !== 'work') continue;
    for (const c of classesOn(d)) {
      for (const m of (st().notifyClass ? st().notifyMins : [])) {
        const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, c.start - m).getTime();
        if (at <= now + 5000) continue;
        const cr = crFor(c).map(p => `${p.role} ${p.phone}`).join(' · ');
        list.push({ id: id++, title: `🏫 Room ${c.room} · Sec ${c.section}`, body: `${m12(c.start)} · ${c.course} — starts in ${m} min${cr ? '\n' + cr : ''}`, schedule: { at: new Date(at), allowWhileIdle: true }, channelId: 'classes', smallIcon: 'ic_stat_notify' });
      }
      if (st().classEndOn !== false && c.end) for (const m of (st().classEndMins || [3])) {
        const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, c.end - m).getTime();
        if (at <= now + 5000 || id >= N_CLASS_BASE + 4990) continue;
        list.push({ id: id++, title: `⏰ Class ends in ${m} min — Room ${c.room}`, body: `Sec ${c.section} · ${c.course} · ends ${m12(c.end)}`, schedule: { at: new Date(at), allowWhileIdle: true }, channelId: 'classes', smallIcon: 'ic_stat_notify' });
      }
    }
  }
  if (list.length) await safe(() => LN.schedule({ notifications: list }));
}
// first class / exam duty / timed reminder of a day. A reminder before office start is a private one, so it does not count.
function firstTaskOf(d, officeStart) {
  const p = dayPlan(d);
  return [...p.classes.map(c => ({ m: c.start, t: `Your class (Room ${c.room} · Sec ${c.section})` })),
    ...p.duties.filter(x => (x.start || 540) < 1440).map(x => ({ m: x.start || 540, t: `Your exam duty (Room ${x.room})` })),
    ...p.rems.filter(x => x.time && t2m(x.time) >= (officeStart || 0)).map(x => ({ m: t2m(x.time), t: `"${x.title}"` }))].sort((a, b) => a.m - b.m)[0] || null;
}
// when the work of a day ends: office time, last class or last exam duty, whichever is later. An off day has no office time, but a duty counts.
function workEndOf(d) {
  const p = dayPlan(d), l = [...p.classes.map(c => ({ m: c.end, t: 'last class' })), ...p.duties.filter(x => (x.start || 540) < 1440).map(x => ({ m: x.end && x.end < 1440 ? x.end : (x.start || 540) + 90, t: 'exam duty' }))];
  if ((p.type === 'work' || recOf(p.k).present) && p.sch[1]) l.push({ m: t2m(p.sch[1]), t: 'office time' });
  return l.filter(x => x.m).sort((a, b) => b.m - a.m)[0] || null;
}
// the punch reminders depend on classes, duties and reminders: set it again shortly after any of them changes
function punchNotifSoon() { clearTimeout(punchNotifSoon._t); punchNotifSoon._t = setTimeout(schedulePunchNotifications, 800); }
async function schedulePunchNotifications() {
  if (!(await notifReady())) return;
  if (st().notifyPunch && st().invigOn && S.invig) await safe(loadInvigParser);
  await safe(() => LN.cancel({ notifications: [{ id: N_PUNCH_ONGOING }, { id: N_PUNCH_DONE }, { id: 52 }, ...Array.from({ length: MAX_OUT * 2 }, (_, i) => ({ id: N_PUNCH_OUT + i }))] }));
  await cancelRange(N_PUNCH_REMIND, N_PUNCH_REMIND + 30);
  if (S.active) {
    const k = dkey(new Date(S.active.in));
    if (!(isNative && NT && st().timerNotif !== false)) await safe(() => LN.schedule({ notifications: [{ id: N_PUNCH_ONGOING, title: '⏱ Office timer running', body: `Punched in at ${ts12(S.active.in)} — keeps counting even if the app is closed`, ongoing: true, autoCancel: false, channelId: 'timer', smallIcon: 'ic_stat_notify', actionTypeId: 'fdPunchOut' }] }));
    const left = needTodayMin().need - workedMin(k);
    if (st().notifyPunch && left > 0) await safe(() => LN.schedule({ notifications: [{ id: N_PUNCH_DONE, title: '🎉 Today\'s need complete', body: `${hm(needTodayMin().need)} done (${{ today: 'Today', week: 'Week', seg: segLabel(), month: payLabel() }[effKind(st().hintKind || 'seg')]} average). Don't forget to punch out.`, schedule: { at: new Date(Date.now() + left * 60000), allowWhileIdle: true }, channelId: 'timer', smallIcon: 'ic_stat_notify', actionTypeId: 'fdPunchOut' }] }));
  }
  if (!st().notifyPunch) return;
  const list = [];
  if (S.active) { // still punched in after the office time or the last class / duty of the day, whichever ends later
    const d = new Date(S.active.in), end = workEndOf(d);
    const at = m => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m).getTime(), ok = t => t > Date.now() && t > S.active.in;
    const n = { channelId: 'classes', smallIcon: 'ic_stat_notify' };
    if (end && S.active.in < at(end.m)) (st().outMins || []).slice(0, MAX_OUT).forEach((m, i) => { if (ok(at(end.m + m))) list.push({ ...n, id: N_PUNCH_OUT + i, title: '⏰ Forgot to punch out?', body: `Your ${end.t} ended at ${m12(end.m)} and you have not punched out. To set the time by hand, use ✎ Edit on Today.`, schedule: { at: new Date(at(end.m + m)), allowWhileIdle: true }, actionTypeId: 'fdPunchOut' }); });
    (st().outLate || []).slice(0, MAX_OUT).forEach((t, i) => { if (ok(at(t2m(t)))) list.push({ ...n, id: N_PUNCH_OUT + MAX_OUT + i, title: '🌙 You have not punched out', body: `Punched in at ${ts12(S.active.in)}, still no punch out. Forgot? You can set the time by hand in Edit.`, schedule: { at: new Date(at(t2m(t))), allowWhileIdle: true }, actionTypeId: 'fdPunchOut', extra: { late: 1 } }); });
  }
  for (let i = 0; i < 7; i++) {
    const d = addDays(new Date(), i), k = dkey(d), sch = st().schedule[d.getDay()];
    if (i === 0 && (S.active || recOf(k).in)) continue;
    const work = dayType(k) === 'work', officeM = work && sch && sch[0] ? t2m(sch[0]) : null;
    const task = work || recOf(k).present ? firstTaskOf(d, officeM) : null;
    // "Forgot to punch in?" comes twice: 30 min after the day starts (office time or first task), then 30 min later, or 30 min after the later of the two if that is further away
    const starts = [officeM == null ? null : { m: officeM, t: 'Your office time' }, task].filter(Boolean).sort((a, b) => a.m - b.m);
    if (starts.length) {
      const first = starts[0], last = starts[starts.length - 1];
      [[first, first.m + PUNCH_IN_AFTER], [last, Math.max(first.m + 2 * PUNCH_IN_AFTER, last.m + PUNCH_IN_AFTER)]].forEach(([x, m], j) => {
        const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m).getTime();
        if (t > Date.now()) list.push({ id: N_PUNCH_REMIND + 10 * (j + 1) + i, title: '⏰ Forgot to punch in?', body: `${x.t} started at ${m12(x.m)} and you have not punched in today. Tap ▶ Punch In below.`, schedule: { at: new Date(t), allowWhileIdle: true }, channelId: 'classes', smallIcon: 'ic_stat_notify', actionTypeId: 'fdPunchIn' });
      });
    }
    if (officeM == null) continue;
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, officeM).getTime();
    if (at > Date.now()) list.push({ id: N_PUNCH_REMIND + i, title: '🕘 Office time', body: `Office today ${m12(t2m(sch[0]))} – ${m12(t2m(sch[1]))}. Don't forget to punch in.`, schedule: { at: new Date(at), allowWhileIdle: true }, channelId: 'timer', smallIcon: 'ic_stat_notify', actionTypeId: 'fdPunchIn' });
  }
  if (list.length) await safe(() => LN.schedule({ notifications: list }));
}
// ---- Month-end summary: next morning (9 AM) after the pay period ends ----
const N_MONTH_BASE = 8500;
const monthWord = () => st().payMode === 'days' ? 'Pay period' : 'Month';
function monthSummaryText(P) {
  const q = summarize(P.start, P.end), bal = q.credit - q.target, lv = q.counts.cl + q.counts.ml + q.counts.ol;
  return { q, bal, l1: `${anyCounted() ? 'Counted' : 'In office'} ${hm(q.credit)} of ${hm(q.target)} required · ${bal >= 0 ? 'Surplus +' : 'Deficit −'}${hm(Math.abs(bal))}`,
    l2: `${q.counts.work} working days${lv ? ` · ${lv} day${lv === 1 ? '' : 's'} leave` : ''} · tap for the report or PDF` };
}
async function scheduleMonthSummary() {
  if (!isNative || !LN) return;
  const perm = await safe(() => LN.checkPermissions()); if (!perm || perm.display !== 'granted') return;
  await cancelRange(N_MONTH_BASE, N_MONTH_BASE + 5);
  if (st().monthSummary === false) return;
  const cur = cycleOf(new Date()), prev = cycleOf(addDays(cur.start, -1)), list = [];
  [[prev, cur.start], [cur, addDays(cur.end, 1)]].forEach(([P, day], i) => {
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0);
    if (at.getTime() <= Date.now() + 3000) return;
    const t = monthSummaryText(P); if (!t.q.target && !t.q.credit) return;
    list.push({ id: N_MONTH_BASE + i, title: `📊 ${monthWord()} summary · ${rangeLabel(P)}`, body: `${t.l1}\n${t.l2}`, largeBody: `${t.l1}\n${t.l2}`, summaryText: `${monthWord()} summary`, schedule: { at, allowWhileIdle: true }, channelId: 'timer', smallIcon: 'ic_stat_notify', extra: { month: dkey(P.start) } });
  });
  if (list.length) await safe(() => LN.schedule({ notifications: list }));
}
// ---- Weekly summary: the morning after the week ends (9 AM) ----
const N_WEEK_BASE = 8510;
async function scheduleWeekSummary() {
  if (!isNative || !LN) return;
  const perm = await safe(() => LN.checkPermissions()); if (!perm || perm.display !== 'granted') return;
  await cancelRange(N_WEEK_BASE, N_WEEK_BASE + 5);
  if (st().weekSummary === false) return;
  const cur = weekOf(new Date()), prev = weekOf(addDays(cur.start, -1)), list = [];
  [[prev, cur.start], [cur, addDays(cur.end, 1)]].forEach(([P, day], i) => {
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0);
    if (at.getTime() <= Date.now() + 3000) return;
    const t = monthSummaryText(P); if (!t.q.target && !t.q.credit) return;
    list.push({ id: N_WEEK_BASE + i, title: `🗓 Week summary · ${rangeLabel(P)}`, body: `${t.l1}\n${t.l2}`, largeBody: `${t.l1}\n${t.l2}`, summaryText: 'Week summary', schedule: { at, allowWhileIdle: true }, channelId: 'timer', smallIcon: 'ic_stat_notify', extra: { week: dkey(P.start) } });
  });
  if (list.length) await safe(() => LN.schedule({ notifications: list }));
}

// ---- Backup reminder: every 30 days, save the backup outside the phone (Drive / WhatsApp) ----
const N_BKUP = 8520, DAY_MS = 86400000;
const bkDaysAgo = () => S.meta.bkShared ? Math.floor((Date.now() - S.meta.bkShared) / DAY_MS) : null;
async function scheduleBackupNudge() {
  if (!isNative || !LN) return;
  const perm = await safe(() => LN.checkPermissions()); if (!perm || perm.display !== 'granted') return;
  await safe(() => LN.cancel({ notifications: [{ id: N_BKUP }] }));
  if (st().bkRemind === false) return;
  if (!S.meta.bkFrom) { S.meta.bkFrom = Date.now(); save(); }
  const now = Date.now(), base = (S.meta.bkShared || S.meta.bkFrom) + 30 * DAY_MS;
  let due;
  if (S.meta.bkNagAt && S.meta.bkNagAt > now && S.meta.bkNagAt >= base) due = S.meta.bkNagAt;   // already planned
  else { const from = Math.max(base, S.meta.bkNagAt ? S.meta.bkNagAt + 7 * DAY_MS : 0, now + 60000); const d = new Date(from); due = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 20, 0).getTime(); if (due < from) due += DAY_MS; }
  S.meta.bkNagAt = due; save();
  const ago = bkDaysAgo();
  await safe(() => LN.schedule({ notifications: [{ id: N_BKUP, title: '💾 Save your FacultyDay backup', body: ago == null ? 'Your data is only on this phone. Save a backup to Drive or WhatsApp so you never lose it.' : `Last saved outside the phone ${ago} days ago. Save a fresh backup to Drive or WhatsApp.`, schedule: { at: new Date(due), allowWhileIdle: true }, channelId: 'timer', smallIcon: 'ic_stat_notify', actionTypeId: 'fdBackup', extra: { backup: 1 } }] }));
}

// ---- Exam duty swap: give my duty to someone, optionally take one of theirs ----
const swapTag = d => d.swapNote ? ` · <span class="swaptag">🔄 ${esc(d.swapNote)}</span>` : '';
function dutySwap(id) {
  const d = S.invig.duties.find(x => x.id === id); if (!d) return;
  const me = st().initial, facs = (window.Parser ? window.Parser.allFaculty({ duties: S.invig.duties }) : []).filter(f => f !== me);
  let who = '', pick = '';
  const draw = () => {
    const theirs = who ? S.invig.duties.filter(x => x.fac === who && x.date >= todayKey() && x.id !== d.id).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start) : [];
    openModal(`<h2>🔄 Swap this duty</h2>
      <div class="cls" style="margin:8px 0;border-left-color:${slotColor(d)}"><div class="room"><b>${esc(d.room)}</b><span>Room</span></div><div class="info"><div class="l1">${slotTag(d)}${dutyDateLbl(d)} · ${esc(d.time || d.shiftDisplay || '')}</div><div class="l2">${d.ci ? 'Chief Invigilator' : 'Invigilator'}</div></div></div>
      <label class="lbl">Who takes this duty? (initial)</label>
      <input id="swWho" list="swFacs" value="${esc(who)}" placeholder="e.g. NS" style="text-transform:uppercase"><datalist id="swFacs">${facs.map(f => `<option value="${esc(f)}">${esc(facInfo(f).name || '')}</option>`).join('')}</datalist>
      ${who ? `<label class="lbl" style="margin-top:12px">Do you take one of ${esc(who)}'s duties instead?</label>
        <label class="li" style="cursor:pointer"><input type="radio" class="swr" name="swPick" value="" ${!pick ? 'checked' : ''}><div class="grow"><b>No — only give mine</b></div></label>
        ${theirs.map(o => `<label class="li" style="cursor:pointer"><input type="radio" class="swr" name="swPick" value="${o.id}" ${pick === o.id ? 'checked' : ''}><div class="grow"><b>${slotTag(o)}${dutyDateLbl(o)} · ${esc(o.time || o.shiftDisplay || '')}</b><span>Room ${esc(o.room)}${o.ci ? ' · Chief Invigilator' : ''}</span></div></label>`).join('') || `<div class="muted small">No upcoming duty of ${esc(who)} in the list.</div>`}` : ''}
      <div class="grid2" style="margin-top:14px"><button class="btn" id="swNo">Cancel</button><button class="btn primary" id="swOk" ${who ? '' : 'disabled'}>✓ Save swap</button></div>
      <div class="muted small" style="margin-top:8px">Reminders follow the swap. If you upload a new invigilator list, swaps are reset to that list.</div>`);
    $('#swWho').onchange = e => { who = e.target.value.trim().toUpperCase(); pick = ''; draw(); };
    $$('#sheet input[name=swPick]').forEach(r => r.onchange = () => { pick = r.value; });
    $('#swNo').onclick = closeModal;
    $('#swOk').onclick = () => {
      if (!who || who === me) return toast('Type the other teacher\'s initial');
      d.origFac = d.origFac || d.fac; d.fac = who; d.swapNote = `Given to ${who}`; d.swapWith = pick || '';
      const o = pick && S.invig.duties.find(x => x.id === pick);
      if (o) { o.origFac = o.origFac || o.fac; o.fac = me; o.swapNote = `Taken from ${o.origFac}`; o.swapWith = d.id; }
      save(); closeModal(); scheduleDutyNotifications(); renderDuty(); toast(o ? `Swapped with ${who} ✓` : `Given to ${who} ✓`);
    };
  };
  draw();
}
function dutyUnswap(id) {
  const d = S.invig.duties.find(x => x.id === id); if (!d) return;
  [d, S.invig.duties.find(x => x.id === d.swapWith)].forEach(x => { if (!x || !x.origFac) return; x.fac = x.origFac; x.origFac = ''; x.swapNote = ''; x.swapWith = ''; });
  save(); scheduleDutyNotifications(); renderDuty(); toast('Swap undone');
}
const givenAway = () => ((S.invig && S.invig.duties) || []).filter(x => x.origFac && x.origFac === st().initial && x.fac !== st().initial);
function monthSummaryOpen(startKey, kind = 'cycle') {
  const P = kind === 'week' ? weekOf(pkey(startKey)) : cycleOf(pkey(startKey)), t = monthSummaryText(P);
  rep = { kind, start: P.start, end: P.end }; histAnchor = new Date(P.start);
  closeModal(); go('history');
  openModal(`<h2>${kind === 'week' ? '🗓 Week' : '📊 ' + monthWord()} summary</h2><div class="muted small">${rangeLabel(P)}</div>
    <div class="stats" style="margin-top:10px">
      <div class="stat"><div class="v">${hm(t.q.credit)}</div><div class="k">${anyCounted() ? 'Counted' : 'In office'}</div></div>
      <div class="stat"><div class="v">${hm(t.q.target)}</div><div class="k">Required</div></div>
      <div class="stat"><div class="v ${t.bal >= 0 ? 'plus' : 'minus'}">${t.bal >= 0 ? '+' : '−'}${hm(Math.abs(t.bal))}</div><div class="k">${t.bal >= 0 ? 'Surplus' : P.end >= new Date(new Date().setHours(0, 0, 0, 0)) ? 'Still needed' : 'Deficit'}</div></div>
      <div class="stat"><div class="v">${t.q.counts.work}</div><div class="k">Working days</div></div>
    </div>
    <div class="grid2" style="margin-top:14px"><button class="btn" id="msNo">Close</button><button class="btn primary" id="msPdf">📄 Make PDF</button></div>`);
  $('#msNo').onclick = closeModal;
  $('#msPdf').onclick = () => { closeModal(); punchPdf({ start: P.start, end: P.end }); };
}
// buttons on notifications: Punch In / Punch Out (the app opens and punches)
function onNotifAction(a) {
  const n = a && a.notification; if (!n) return;
  const id = +n.id, act = a.actionId, ex = n.extra || {};
  if (id === 40 && S.meta.update) return doUpdate();
  if (act === 'punchIn' || act === 'punchOut') {
    const tk = todayKey(), isIn = act === 'punchIn';
    if (isIn ? (S.active || recOf(tk).in) : !S.active) { closeModal(); homeView = 'today'; if (tab !== 'home') go('home'); else renderHome(); return toast(isIn ? 'Already punched in today ✓' : 'Not punched in now'); }
    return setTimeout(() => handleDeep('facultyday://punch'), 300);
  }
  if (ex.late) return setTimeout(() => { closeModal(); homeView = 'today'; if (tab !== 'home') go('home'); else renderHome(); if (S.active) latePunchBox(); else toast('Already punched out ✓'); }, 300);
  if (ex.month) return setTimeout(() => monthSummaryOpen(ex.month), 300);
  if (ex.week) return setTimeout(() => monthSummaryOpen(ex.week, 'week'), 300);
  if (act === 'backup' || ex.backup) return setTimeout(() => { closeModal(); go('settings'); backupNow(); }, 300);
}
async function setupChannels() {
  if (!isNative || !LN) return;
  await safe(() => LN.registerActionTypes({ types: [{ id: 'fdPunchIn', actions: [{ id: 'punchIn', title: '▶ Punch In' }] }, { id: 'fdPunchOut', actions: [{ id: 'punchOut', title: '■ Punch Out' }] }, { id: 'fdBackup', actions: [{ id: 'backup', title: '📤 Save backup now' }] }] }));
  await safe(() => LN.createChannel({ id: 'classes', name: 'Class reminders', importance: 5, vibration: true, visibility: 1 }));
  await safe(() => LN.createChannel({ id: 'timer', name: 'Office timer', importance: 3, vibration: false, visibility: 1 }));
}
async function scheduleAll() { await scheduleClassNotifications(); await schedulePunchNotifications(); await scheduleReminderNotifications(); await scheduleDutyNotifications(); await scheduleNightSummary(); await scheduleMonthSummary(); await scheduleWeekSummary(); await scheduleBackupNudge(); }

// ---------------- "Upload routine" placeholder with blurred background ----------------
function needRoutine(part) {
  const hasRoutine = S.routine && S.routine.classes && S.routine.classes.length;
  const noInitial = part === 'classes' && hasRoutine && !st().initial;
  const title = noInitial ? 'Select yourself to see your classes' : part === 'crs' ? 'To see CR / ACR numbers, please upload the CR / ACR list' : part === 'faculty' ? 'To see the teacher list, please upload it' : 'To get your class routine, please upload the routine PDF';
  const btn = noInitial ? '<button class="btn sm primary" data-act="goSettings">Choose teacher (Settings)</button>' : `<button class="btn sm primary" data-act="uploadPdf"${part !== 'classes' ? ` data-part="${part}"` : ''}>📄 Upload ${part === 'crs' ? 'CR / ACR list' : part === 'faculty' ? 'teacher list' : 'routine PDF'}</button>`;
  const fake = [1, 2, 3].map(i => `<div class="cls" style="margin-bottom:6px"><div class="room"><b>${200 + i * 3}</b><span>Room</span></div><div class="info"><div class="l1">Sec ${i}A · ${8 + i}:30 AM</div><div class="l2">CSE 21${i}0 · ${8 + i}:30–${9 + i}:30</div></div></div>`).join('');
  return `<div class="needbox"><div class="needghost">${fake}</div><div class="needover"><div style="font-size:26px">📄</div><b>${title}</b>
    <span class="small muted">${noInitial ? 'Settings → Profile → Select teacher from routine' : (tab !== 'classes' ? UPLOAD_NOTE + ' ' : '') + 'Works offline — the PDF is read on your phone.'}</span>${btn}
    ${part === 'classes' && !noInitial ? `${st().invigOn && !(S.invig && S.invig.duties && S.invig.duties.length) ? `<span class="small muted" style="margin-top:6px">Also upload the <b>exam invigilator list</b> (PDF or Excel) to get your exam duties.</span><button class="btn sm primary" data-act="dutyUpload">📝 Upload invigilator list</button>` : ''}
      <span class="small muted" style="margin-top:6px">No PDF? You can type your weekly classes yourself.</span><button class="btn sm" data-act="addClassManual">✏️ Add classes manually</button>` : ''}</div></div>`;
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch { }
  try { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch { return false; }
}
async function shareApp() {
  const ok = await copyText(SHARE_MSG);
  toast(ok ? 'Message copied ✓ — paste it anywhere' : 'Opening share…');
  if (isNative && ShareP) { await safe(() => ShareP.share({ title: 'FacultyDay', text: SHARE_MSG, dialogTitle: 'Share app' })); }
  else if (navigator.share) { try { await navigator.share({ text: SHARE_MSG }); } catch { } }
}

// ---------------- Permissions checklist ----------------
async function permState() {
  const r = { notif: false, exact: true, battery: true, calendar: false, contacts: false, maker: '' };
  if (!isNative) return r;
  const n = await safe(() => LN.checkPermissions()); r.notif = !!(n && n.display === 'granted');
  const e = await safe(() => LN.checkExactNotificationSetting()); r.exact = !e || e.exact_alarm === 'granted';
  const p = await safe(() => NT.permStatus()); if (p) { r.battery = p.battery; r.calendar = p.calendar; r.contacts = p.contacts; r.maker = (p.manufacturer || '').toLowerCase(); }
  return r;
}
const PERMS = [
  ['notif', '🔔 Notifications', 'Needed', 'Class reminders, reminders, punch alerts and "new version" message.'],
  ['exact', '⏰ Alarms & reminders (exact time)', 'Needed', 'Lets class reminders arrive exactly 5 / 2 min before, not late.'],
  ['battery', '🔋 Battery: Unrestricted', 'Recommended', 'Stops Android from killing reminders in the background. The punch timer itself does not need it — it is saved, not running.'],
  ['calendar', '📅 Calendar', 'Optional', 'Only to add your classes to the phone calendar.'],
  ['contacts', '👥 Contacts', 'Optional', 'Only to save teachers / CR-ACR into the NUBTK contact group.'],
];
async function permissionsScreen(first) {
  const s = await permState();
  const allNeeded = s.notif && s.exact;
  const miui = /xiaomi|redmi|poco|oppo|realme|vivo|oneplus|huawei|honor|infinix|tecno|itel/.test(s.maker);
  const hasClasses = S.classes.length > 0;
  openModal(`${first ? `<div class="welcomebox">
      <div>📴 <b>This app works offline on your phone.</b> Internet is only needed to check for updates (and for the Drive backup, if you turn it on).</div>
      <div>🔒 <b>All your data is stored on your phone</b> — no login, nothing is uploaded unless you connect your own Google Drive for backup.</div>
      <div style="margin-top:6px"><b>To get all features:</b></div>
      <div>• ${hasClasses ? '✓ Class routine is loaded.' : 'Upload your <b>class routine PDF</b> to get classes, reminders and CR/ACR numbers.'}</div>
      ${hasClasses ? '' : '<button class="btn sm primary" data-act="welcomeRoutine">📄 Upload routine PDF</button>'}
      <div>• Used another app before (like <b>Work Log</b>)? Import its backup / database to get all your previous data.</div>
      <button class="btn sm" data-act="welcomeImport">📥 Import previous data</button>
    </div>` : ''}
    <h2>${first ? '👋 Allow a few permissions' : 'App permissions'}</h2>
    <p class="muted small">${isNative ? 'Tap each one that is not ✓. You can change these later in Settings → Permissions.' : 'Permissions are only used in the Android app.'}</p>
    ${PERMS.map(([k, t, lvl, why]) => `<div class="li"><div class="grow"><b>${t} <span class="pill ${lvl === 'Needed' ? 'cl' : lvl === 'Recommended' ? 'holiday' : ''}" style="padding:2px 7px;font-size:10px">${lvl}</span></b><span>${why}</span></div>
      ${s[k] ? '<span class="pill ok">✓</span>' : `<button class="btn sm primary" data-perm="${k}">Allow</button>`}</div>`).join('')}
    ${miui ? `<div class="banner" style="margin-top:10px">Your phone (${esc(s.maker)}) may also need <b>Autostart</b> ON for this app so reminders work after restart. <button class="btn sm" data-perm="appsettings" style="margin-top:6px">Open app settings</button></div>` : ''}
    <p class="muted small">Not needed: location, camera, storage, background "always on". No internet is needed except for update checks, opening the user guide and the Google Drive backup (if you connect it).</p>
    <button class="btn ${allNeeded ? 'primary' : ''} block" id="permDone" style="margin-top:8px">${allNeeded ? 'Done' : 'Later'}</button>`);
  $$('#sheet [data-perm]').forEach(b => b.onclick = async () => {
    const k = b.dataset.perm;
    if (k === 'notif') { const r = await safe(() => LN.requestPermissions()); if (!r || r.display !== 'granted') await safe(() => NT.openAppSettings()); }
    if (k === 'exact') await safe(() => LN.changeExactNotificationSetting());
    if (k === 'battery') await safe(() => NT.requestBattery());
    if (k === 'calendar') { await safe(() => NT.requestCalendarPerm()); }
    if (k === 'contacts') { await safe(() => NT.requestContactsPerm()); }
    if (k === 'appsettings') await safe(() => NT.openAppSettings());
    setTimeout(() => permissionsScreen(first), 600);
  });
  $('#permDone').onclick = () => { S.meta.permsShown = true; save(); closeModal(); scheduleAll(); };
}

// ---------------- What's new (shown once after an update) ----------------
const CHANGELOG = [
  { id: 97, ver: '1.1.93', date: '2 Jan 2027', items: [
    '🔍 Zoom with two fingers, and full screen, for every document, PDF, ID card and leave photo. Tap it to open it in full screen; Back returns to the page before, at the normal size.',
    '👉 Looking at one document: swipe, or keep scrolling past its end, to go to the next one of the group.',
    '📁 Documents: tap the name of a group to hide or show what is in it. Hide all / Expand all does it for every group at once, and the app remembers your choice.'] },
  { id: 96, ver: '1.1.92', date: '27 Dec 2026', items: [
    '☁️ Deleted the FacultyDay folder in Google Drive? The next backup now makes it again and sends everything again: data, photos and documents. Before, it stopped until you connected again.'] },
  { id: 95, ver: '1.1.91', date: '27 Dec 2026', items: [
    '⏰ "Forgot to punch in?" now comes twice if you have not punched in: 30 minutes after your office time or first class / duty / reminder starts, then once more.',
    '⏰ "Forgot to punch out?" now comes 30 minutes after your office time or your last class / exam duty ends, whichever is later.',
    '🌙 Still not punched out at 10 PM? A notification tells you. You can punch out, cancel, or set the time by hand.',
    '✎ Edit: you can now type the punch-out time while the timer is running.',
    '🕙 Change these times or add more in Settings → Notifications, under Punch reminders.'] },
  { id: 94, ver: '1.1.90', date: '27 Dec 2026', items: [
    '📁 New: Documents. Keep certificates, letters, NID and other papers as photos or PDF, in groups with your own names. Without a group they go to Others. Open it on Today, beside your name, or in Settings.',
    '👁 See one document, a whole group, or all documents one after another in one view.',
    '☁️ Documents are saved in every backup, and in your Google Drive if it is connected.',
    '📏 New: choose how much space the Google Drive backup may take, from 200 MB to 10 GB (500 MB if you do not change it): Settings → Backup & restore → Google Drive limit.'] },
  { id: 93, ver: '1.1.89', date: '27 Dec 2026', items: [
    '⏰ "Did you punch in?" comes 30 minutes after the first class, exam duty or reminder of the day starts, if you have not punched in. If you have, nothing comes.',
    '⏰ "Forgot to punch out?" comes 15 minutes after your office time ends, if you are still punched in. Both have a button to punch right away. Turn them off in Settings → Notifications → Punch reminders.'] },
  { id: 92, ver: '1.1.88', date: '27 Dec 2026', items: [
    '☁️ Google Drive backup is now easy to connect: tap Connect Google Drive, log in with Google and choose the account. No computer and no script. FacultyDay can see only its own files in your Drive.',
    '🔁 Connected with the script already? It keeps working. To change, tap "Change to Google login" in Settings → Backup & restore.'] },
  { id: 91, ver: '1.1.87', date: '27 Dec 2026', items: [
    '📖 The full guide (PDF) is now one tap away in Help: tap ? on any tab, then Full guide (PDF). It is still at the top of Settings too.',
    '👋 New users see a short guide in Bangla or English the first time they open the app.'] },
  { id: 90, ver: '1.1.86', date: '27 Dec 2026', items: [
    '☁️ Google Drive backup now takes at most 500 MB (it was 1 GB). If you already connected, you do not need to do anything.'] },
  { id: 89, ver: '1.1.85', date: '26 Dec 2026', items: [
    '☁️ New: automatic backup to your own Google Drive. Every day at the backup time, even if the app is closed; the same file is replaced and it never takes more than 1 GB. It is off until you connect it: Settings → Backup & restore → Connect Google Drive.',
    '📱 New phone? On the first page tap "My backup is in Google Drive" to get everything back, photos too.'] },
  { id: 88, ver: '1.1.84', date: '26 Dec 2026', items: [
    '🔍 Settings: new search box, right under User guide. Type a word such as backup, leave or reminder, then tap a result to go straight to that setting. Bangla words work too.'] },
  { id: 87, ver: '1.1.83', date: '26 Dec 2026', items: [
    '📝 Exam duty: easier to read duty cards. The date is on the left, then the shift and time, the room in large type, who you have duty with, and the Chief Invigilator with their room. Phone numbers are shown too.',
    '📞 New "Call CI" button on every duty card. The colours, Swap, Edit and everything else are as before.'] },
  { id: 86, ver: '1.1.82', date: '26 Dec 2026', items: [
    '👩‍🏫 Classes and Exam Duty: two new buttons at the very top, Teacher list and CR / ACR list. Tap one to go straight to that list.'] },
  { id: 85, ver: '1.1.81', date: '26 Dec 2026', items: [
    '👤 Tap the name of the CI or any teacher (Exam duty, Today, Classes → Teachers) to open their profile from the teacher list, and call them from there.',
    '⭐ Exam duty: the CI line now also shows the room where the CI has duty.',
    '👥 If a new routine or invigilator file has no teacher list, or only a few names, the teacher list you already have is kept.'] },
  { id: 84, ver: '1.1.80', date: '26 Dec 2026', items: [
    '⏭ Timer ring: the next class / duty / task now shows inside the ring while the timer is running too (e.g. Duty · Room 202, Today · 4:00 PM).',
    '⏱ Notification bar: after Punch In it always shows when you punched in and how long it has been, also when folded and when a class or duty is running. The current and next task are below it.'] },
  { id: 83, ver: '1.1.79', date: '26 Dec 2026', items: [
    '📖 User guide is now at the very top of Settings, and shows how much is loaded (%) while it opens.'] },
  { id: 82, ver: '1.1.78', date: '26 Dec 2026', items: [
    '📖 User guide: read the full guide with pictures inside the app, in Bangla or English — Settings → User guide, or ? → All tabs. Tap a line in the index to jump to that page, and "Index" to come back. You can download or share the PDF.'] },
  { id: 81, ver: '1.1.77', date: '26 Dec 2026', items: [
    '⏭ Timer ring: Next now shows only what it is and when (e.g. Duty · Room 202, Today · 4:00 PM). The countdown there, which looked stuck, is removed; the Next box below still counts down.'] },
  { id: 80, ver: '1.1.76', date: '26 Dec 2026', items: [
    '⏱ Timer ring: the seconds should keep moving by themselves, without scrolling or touching the screen.'] },
  { id: 79, ver: '1.1.75', date: '26 Dec 2026', items: [
    '⏭ The small "Next" class / duty / task is back inside the timer ring. It shows when the timer is not running (before punch in, after punch out and on off days).'] },
  { id: 78, ver: '1.1.74', date: '25 Dec 2026', items: [
    '🪪 ID card: on Today it now only shows your card. To add, change or delete pictures tap ⚙️ Settings there (or Settings → Profile). No picture yet? It opens the add page directly.'] },
  { id: 77, ver: '1.1.73', date: '25 Dec 2026', items: [
    '📱 Widget: on a holiday, leave or weekend it shows the day (e.g. 🔐 Holiday) instead of Punch In. Tap it to open the app.'] },
  { id: 76, ver: '1.1.72', date: '22 Dec 2026', items: [
    '🔔 Notification bar: two short lines — "▶ Duty ends in 19:58" (ticking) and "Next duty 304 · tomorrow 10:30 AM" (or next class / next task), so the next one is never cut off.'] },
  { id: 75, ver: '1.1.72', date: '22 Dec 2026', items: [
    '⏱ Every countdown now ticks with seconds — Now / Next boxes (e.g. 19m 58s left, starts in 1h 02m 06s) and Next up / Upcoming ("In 12m 04s").'] },
  { id: 74, ver: '1.1.72', date: '22 Dec 2026', items: [
    '🕘 All times show AM / PM — also in time boxes (office time, reminders, classes, exam duty) and "added / last check" times, even if the phone uses 24-hour time.'] },
  { id: 73, ver: '1.1.71', date: '22 Dec 2026', items: [
    '🔔 Notification bar: one short line under the punch timer — "Duty ends in 19:58" counting down every second, then "Next class 302 · 1:00 PM". The punch timer part looks as before.'] },
  { id: 72, ver: '1.1.70', date: '22 Dec 2026', items: [
    '🔄 Auto update is now off for new installs. Turn it on in Settings → App update; your choice (on or off) is kept in every later version. You can always tap "Check for update" to update by hand.',
    '🔔 "Show Now / Next even when not punched in" is a new option and starts off.'] },
  { id: 71, ver: '1.1.69', date: '22 Dec 2026', items: [
    '🔔 Notification bar: current task end time and next task start time now show in the punch timer, also when the notification is folded. New option (off by default): show them even when not punched in.',
    '📲 New Settings → Notification bar & Now / Next: choose what the notification bar shows — current task, next task, need today, and new (off by default) "Need done at" and "Balance till today".',
    '× Today: hide the Now or Next box with its ×; turn it back on in the same Settings card.'] },
  { id: 70, ver: '1.1.68', date: '22 Dec 2026', items: [
    '⏱ Today: the Now / Next boxes moved below the Punch button.'] },
  { id: 69, ver: '1.1.67', date: '22 Dec 2026', items: [
    '⏱ Today: two lines under the circle — "Now" shows how long the running class / exam duty has left, "Next" shows how long until the next one starts (e.g. starts in 47 min · 1:00 PM).',
    '🔔 Notification bar: the punch timer also shows when the running class / exam duty ends and when the next one starts.',
    '🪪 ID card: keep pictures of your ID card — front, back and extra pages, portrait or landscape. Tap "🪪 ID card" next to your name on Today or in Settings → Profile to add, view, replace or share.'] },
  { id: 68, ver: '1.1.66', date: '20 Dec 2026', items: [
    '⏰ New: a notification before things end — exam duty 10, 5 and 1 min before it ends, class 3 min before it ends. Change the minutes, add more or turn them off in Settings → Notifications → Before it ends.'] },
  { id: 67, ver: '1.1.65', date: '20 Dec 2026', items: [
    '📝 My duties: "With" lists everyone in your room again, even if one of them is the CI, and the ⭐ CI row is always shown — also when you are the CI yourself.'] },
  { id: 66, ver: '1.1.64', date: '20 Dec 2026', items: [
    '📝 Exam duty → By date / Search: every teacher who has duty in a room is listed again, even if they are also the CI — and the ⭐ CI of the block is still shown in every room.',
    '📞 New "Need help" button at the top of Exam duty takes you straight to the Head and coordinators\' numbers at the bottom.'] },
  { id: 65, ver: '1.1.63', date: '20 Dec 2026', items: [
    '📞 Need help? Call: shows "Coordinator" (not "Exam coordinator") — the first two coordinators in the teacher list.'] },
  { id: 64, ver: '1.1.62', date: '20 Dec 2026', items: [
    '📞 Need help? Call: the Head and the coordinators are now taken from the uploaded teacher list automatically (by their designation). You can still change them with ✎ Edit.'] },
  { id: 63, ver: '1.1.61', date: '20 Dec 2026', items: [
    '📞 Exam duty: at the very bottom, "Need help? Call" shows the Head and the 2 coordinators with a Call button. Tap ✎ Edit to add or change names and numbers.'] },
  { id: 62, ver: '1.1.60', date: '20 Dec 2026', items: [
    '📝 Exam duty → By date and Search: every room box shows its CI inside the same box (⭐ CI | name), just like My duties.',
    '⭐ New CI tab in Exam duty: pick a day (‹ dropdown ›) and see who is Chief Invigilator in each time block, with room and 📞.'] },
  { id: 61, ver: '1.1.59', date: '20 Dec 2026', items: [
    '📝 Exam duty → By date: every room lists all its teachers again, so the Chief Invigilator\'s own room shows them too, with a small CI mark. The CI of each time block is shown once, right under the block\'s time, with the room they sit in, instead of in every room.',
    '📝 My duties: a CI duty shows the room as usual with a small ⭐ CI tag.'] },
  { id: 60, ver: '1.1.58', date: '19 Dec 2026', items: [
    '🔐 Holidays have the 🔐 emoji (office closed) on the calendar, Today and the day list.'] },
  { id: 59, ver: '1.1.57', date: '19 Dec 2026', items: [
    '🎨 Holidays now have their own teal colour (calendar, tags, buttons) instead of yellow/orange, so they no longer look like short-hour days.'] },
  { id: 58, ver: '1.1.56', date: '19 Dec 2026', items: [
    '🙂 Emojis: holidays have no emoji now. Casual Leave = 😄, Medical Leave = 🩺, Other Leave = 🌴, Weekend stays 😊 — the same on Today, the calendar and the day list.'] },
  { id: 57, ver: '1.1.55', date: '19 Dec 2026', items: [
    '🐞 Exam duty → By date: when the Chief Invigilator is also listed as an invigilator of that room, the CI tag no longer shows twice.'] },
  { id: 56, ver: '1.1.54', date: '19 Dec 2026', items: [
    '⭐ Exam duty: "CI" and the teacher\'s name are now in one tag, in a calm navy colour instead of pink/red.',
    '⚙️ Settings: Features (Classes / Exam duty on or off) is now near the top, right under Profile, and shows whether each is on.'] },
  { id: 55, ver: '1.1.53', date: '19 Dec 2026', items: [
    '⚖️ Balance till today: "Compare all periods" is now one small table — Today, Week, 10 days and Month always shown, one line each (Done · Ahead / behind · Left). The period shown on top is highlighted; tap any row to show it on top. No more buttons to tick.'] },
  { id: 54, ver: '1.1.52', date: '19 Dec 2026', items: [
    '🐞 Show all periods: no more empty list. If only the period shown on top was ticked, the other periods are ticked for you.',
    '🧪 Full app check: fixed small problems on every screen —',
    '📊 Report: the boxes that repeated the progress bar are gone for the running range, "Still to do" shows only days left and the average, and the date range is not repeated in the header.',
    '⚖️ Balance till today: the date range shows once (in the bar), not also in the header.',
    '📅 Today: "Your target" sits on its own line (no stray dot), and the average box just says which average today uses.',
    '📋 Day by day: Weekend / Leave tags stay on one line.',
    '📝 Exam duty: the Chief Invigilator is not repeated under "With", "R1/R2" is not written twice, and "Next duty" stays on one line.',
    '🎓 Classes: only one upload button on empty CR/ACR and Teachers cards, and the "upload the latest file" note shows once.',
    '📅 Holiday list: "2 saved" shows once when the card is folded.',
    '🗓 Month summary: a month that is still running says "Still needed", not "Deficit".'] },
  { id: 53, ver: '1.1.51', date: '19 Dec 2026', items: [
    '🧹 Balance till today: no repeated numbers — the three boxes and the "To finish…" line said the same as the progress bar, and Show all periods no longer repeats the period shown on top. The Need today box now only picks the average (its numbers were repeated below).'] },
  { id: 52, ver: '1.1.49', date: '19 Dec 2026', items: [
    '⚖️ "Hours" is now "Balance till today", with the same ⚡ Highest (auto) button as Need today — it opens on whichever needs more (10 days block or month). Tap any other period to choose yourself.'] },
  { id: 51, ver: '1.1.48', date: '19 Dec 2026', items: [
    '📝 Exam duty: the Chief Invigilator line no longer sits in a big pink box — just the ⭐ CI tag and the pink name.'] },
  { id: 50, ver: '1.1.47', date: '19 Dec 2026', items: [
    '📄 Settings → Leave form: the NUBTK form stays the default, and anyone can upload their own Word (.docx) form with {NAME}, {DATES}, {TOTAL}… fields — the app fills it in.'] },
  { id: 49, ver: '1.1.46', date: '19 Dec 2026', items: [
    '＋ Calendar → tap a leave day → "Add another day": add more leave days (e.g. 23 Dec with 22 Dec) right there.'] },
  { id: 48, ver: '1.1.45', date: '19 Dec 2026', items: [
    '🏖 Calendar → tap a day → CL / ML / Other: punch in/out is hidden (optional), and you get a "To" date to take leave for several days at once.'] },
  { id: 47, ver: '1.1.44', date: '19 Dec 2026', items: [
    '🛠 Day by day: the ⓘ button now shows the details for leave and holidays too (leave reason, holiday name and your note).',
    '🎉 Calendar: holidays and leave get their own emoji — 🎉 Holiday, 😎 CL, 🤒 ML, 🌴 Other.'] },
  { id: 46, ver: '1.1.43', date: '19 Dec 2026', items: [
    '📅 Tap a leave day in the calendar → Edit → "Move this leave to another date".',
    '💾 Save button in every place you type: each Settings card and Today\'s note.',
    '✏️ "Edited" tag on days and leave you changed by hand (Day by day and Leave Management).'] },
  { id: 45, ver: '1.1.42', date: '19 Dec 2026', items: [
    '✏️ Leave Management: every leave has an Edit button — change the type, dates or note.',
    '🏖 Adding leave on a day that already has a punch now asks you, instead of skipping it.'] },
  { id: 44, ver: '1.1.41', date: '19 Dec 2026', items: [
    '📝 Day by day: a day\'s note is hidden behind an ⓘ button — tap it to read the note. Saves space.'] },
  { id: 43, ver: '1.1.40', date: '19 Dec 2026', items: [
    '🏖 The leave screen is now called "Leave Management".'] },
  { id: 42, ver: '1.1.39', date: '19 Dec 2026', items: [
    '📄 Leave form: every font and size checked against the office Word file — dotted lines, filled-in text and signature boxes now match too, and everything fits on one A4 page.'] },
  { id: 41, ver: '1.1.38', date: '19 Dec 2026', items: [
    '🏖 Leave list: ↑ Oldest first / ↓ Newest first button to change the order.',
    '📄 Leave form PDF & Word now use the same fonts and sizes as the office form (Word: Palatino Linotype title, Sylfaen labels, Times New Roman table and notes).'] },
  { id: 40, ver: '1.1.37', date: '19 Dec 2026', items: [
    '📅 Every date box shows day / month / year (e.g. 19/12/2026).',
    '👤 Settings → Profile: pick your Designation and Department from a list (or type your own). They show on Today under your name and on the leave form.',
    '📄 Leave form: separate days are joined with "and" (e.g. 19.12.2026 and 23.12.2026), and Total day(s) counts them all (Two (02), Three (03) …).'] },
  { id: 39, ver: '1.1.36', date: '19 Dec 2026', items: [
    '📋 Day by day: ↑ Oldest first / ↓ Newest first button to change the order.',
    '📅 Day by day: the date and the weekday are on two lines, matching In / Out.'] },
  { id: 38, ver: '1.1.35', date: '19 Dec 2026', items: [
    '📅 Leave form: "＋ Add another day" for dates that are not in a row (e.g. 19 and 23 Dec). Days in a row still use From – To. Total days are counted for all of them.'] },
  { id: 37, ver: '1.1.34', date: '19 Dec 2026', items: [
    '⬜ Leave form: download a blank form (PDF or Word) to fill in by hand.',
    '🖨 The leave form is now black and white, ready to print.'] },
  { id: 36, ver: '1.1.33', date: '19 Dec 2026', items: [
    '📄 Official NUBTK leave application form (A4), filled in for you: name, ID, designation, dept., dates, total days, type of leave and reason. Make it as PDF or Word. Open it from Days → 🏖 Leave (📄 on each leave), or from Today on a leave day.',
    '👤 Settings → Profile: Designation and Department.'] },
  { id: 35, ver: '1.1.32', date: '19 Dec 2026', items: [
    '🪪 Employee ID: add it in Settings → Profile. It shows on Today under your name and on PDFs.',
    '🔄 Exam duty swap: on My duties tap 🔄 Swap, type who takes it and, if you take one of their duties, pick it. Reminders follow the swap; Undo any time.',
    '🗓 Week summary: the morning after each week ends you get hours in office, required and surplus / deficit (Settings → Notifications).',
    '💾 Backup reminder: every 30 days a notification asks you to save the backup to Drive or WhatsApp, with a Save button. Settings → Backup shows when you last did it.'] },
  { id: 34, ver: '1.1.31', date: '19 Dec 2026', items: [
    '🎯 "Your time" is now "Your target" — the office hours you gave in Settings → Schedule. Tap (i) to see how it differs from the office rule (6h per working day).',
    '⭐ Chief Invigilator (CI) is highlighted in its own colour on every exam duty.',
    '📅 Report: Period, blocks and the selected dates are in one group — hide or show all with one tap, or each part on its own.'] },
  { id: 33, ver: '1.1.30', date: '19 Dec 2026', items: [
    '⚙️ Settings are in groups (Most used, Phone & backup, Look & help, More), each with a short line of what is inside. Tap ↕ Reorder to move them or star the ones you use most.',
    '📝 Exam Duty → By date: pick the day from a dropdown (with ‹ › arrows). Each time slot (R1, R2 …) has its own colour and name, also in My duties.',
    '📊 Report: the period buttons are grouped (Period · 10-day blocks).',
    '🏖 Leave for many days at once: Days → Leave or Settings → Leave per year. Pick a range or paste lines like "CL 10 Jan 2027 Family program". Weekends and holidays are skipped.'] },
  { id: 32, ver: '1.1.29', date: '18 Dec 2026', items: [
    '📄 After Download a box shows exactly where the file was saved, with Open PDF, Downloads and Share buttons. Files are now fully finished before the phone lists them.'] },
  { id: 31, ver: '1.1.28', date: '18 Dec 2026', items: [
    '🏫 "Worked" is now "In office" everywhere: Day by day, Report, PDF and Excel/CSV.'] },
  { id: 30, ver: '1.1.27', date: '18 Dec 2026', items: [
    '▶ Punch In / ■ Punch Out right from the notification: "Office time" and "Forgot to punch in?" have a Punch In button, "Today\'s need complete" has Punch Out.',
    '📊 Month-end summary: the morning after the month (pay period) ends you get worked, required and surplus / deficit. Tap it for the report or a PDF. Turn it off in Settings → Notifications.'] },
  { id: 29, ver: '1.1.26', date: '18 Dec 2026', items: [
    '↶ Undo: right after Punch In / Punch Out a bar with "Undo" shows for 6 seconds.',
    '⏰ "Forgot to punch in?" reminder 30 minutes after your office time starts, if you have not punched in.',
    '👋 First-time setup in 3 short steps: name & initial → office rule (hours, weekend) → leave quota, leave year and your usual office time.'] },
  { id: 28, ver: '1.1.16', date: '18 Dec 2026', items: [
    '⬇ Download punch data (Days → Report or Day by day): today, this week, 10 days block, this month, the report range or any dates — as a one-page PDF or Excel/CSV, with a Surplus / Deficit column (+ more than required, − less).',
    '🕐 Downloads and reports show only the first punch in and the last punch out of each day. Extra punch outs are shown only on that same day (Today).',
    '🗓 Every PDF says "Generated on <date> at <time>" at the bottom.',
    '📋 Days → Day by day shows the same as the PDF: In / Out time, worked and surplus (+) / deficit (−), with a total. "Required: 6h per working day" is written once on top.',
    '⚡ The timer now uses whichever average needs more today (10 days block or month) — it switches by itself. You can still pick one under Details.',
    '⏭ After punch out the timer ring shows your next class or duty.',
    '✕ Each average box under the timer can be hidden; the other one moves to the middle. "Show … average" brings them back.',
    '🎯 Two boxes under the timer: average hours you need per working day for the 10 days block and for this month, with surplus / deficit so far.',
    '🕘 "By your office hours" card is cleaner: three boxes on top, the per-day list in a table with a small bar for each day.',
    '📊 Punch-data PDF / CSV now has a summary: required per day, working days in the range and till today, required till today, worked till today, surplus / deficit, still needed and per-day need.',
    '🕘 Your own office time (Settings → Schedule) is shown only for information — e.g. "Your time 11:00 AM – 7:00 PM". Every calculation uses the office rule of 6h per working day and the average of the chosen period.'] },
  { id: 27, ver: '1.1.15', date: '18 Dec 2026', items: [
    '📎 Leave evidence: write what the photo is (default "Leave form"); after upload it shows "1 photo uploaded" — Details opens the rest.',
    '🧹 Cleaner screens: Days has one Report (the extra "This month" card is gone — same numbers are in Report → Monthly); report extra numbers are under "More numbers".',
    '⚠️ The "match with the official file" warnings are one line — tap "Why?" for the full text.',
    '🕘 Settings → Schedule shows the full office times.'] },
  { id: 26, ver: '1.1.14', date: '18 Dec 2026', items: [
    '🏖 Choosing a leave on Today now asks for a note and offers to keep a photo of the leave form (optional) — saved in the app and in your backup file.'] },
  { id: 25, ver: '1.1.12', date: '18 Dec 2026', items: [
    '✨ Calmer Today page — nothing removed: done and left are inside the timer ring; status, note and punch time are small buttons under Punch.',
    '📋 "Next up" shows your next class/duty; tap Today or Upcoming for the full lists.',
    '⚖️ "Hours" = Balance + Progress in one card with one Today / Week / 10 days / Month switch; "Show all periods" opens every bar.',
    '🔝 "Next day →" moved to the top bar; Help is a small ? button.',
    '⭕ Bigger, nicer timer ring with a colour glow and "% of today" on top.'] },
  { id: 24, ver: '1.1.11', date: '17 Dec 2026', items: [
    '🆕 What\'s new now shows exactly what changed since the version you had — if you skipped versions, you see all of them together.'] },
  { id: 23, ver: '1.1.0 – 1.1.10', date: '17 Dec 2026', items: [
    '👀 PDF opens as a preview first; big "Download now" saves it to Download/FacultyDay with the date and time in the name (e.g. …-Downloaded-17-Dec-2026-11-34-05-PM.pdf).',
    '📴 Settings → App (works offline, data only on this phone) is always shown, never folded.',
    '📎 Optional photo of your leave form or the office notice (off-day work): take it with the camera or pick from the gallery. Saved on the phone and inside your backup file.',
    '⚖️ Balance: "Needed per day" now follows the chosen period (e.g. 5h 34m per day for the 10 days block, or per day this month).',
    '🛠 Fixed: Download PDF said "Could not load vendor/jspdf" in the app.',
    '🔄 "Check for update" is always open at the top of Settings, with version, last check and Auto update.',
    '📄 Download PDF (A4, always one page): class routine (landscape, labs marked) from Classes; exam duties (portrait) from Exam Duty — legend, made time, developer and a QR to get the app.',
    '⚖️ Balance before you finish today no longer counts today\'s full 6h as "behind" — today counts as you work, fully after punch out.',
    '🔄 Auto update (Settings → App, on by default): new versions download and install by themselves.',
    '👁 A folded card still shows its most important line under the title.',
    '🔢 New version numbers: after this, versions go 1.1.0, 1.1.1 … 1.1.99, then 1.2.0.',
    '✅ Exam duties and today\'s classes show "Completed" once their time is over; "Next duty" moves to the next one.',
    '✎ Editing punch in/out time asks to confirm before saving.',
    '▸ Folded cards say "Tap to expand" / "Hide".',
    '🔘 After you punch out, the big button goes away; a small "↻ Punch Out" button sits beside the In/Out time.',
    '📌 "Today is Working / Leave…" now sits right under the Punch button.',
    '👆 The summary line under Punch now says "Details" and "Tap to see how it is counted", so it is clear it opens.'
  ]},
  { id: 22, date: '17 Dec 2026', items: [
    '🏠 Simpler Today: Punch button right under the timer, day status as a dropdown, the period summary is one line — tap to open.',
    '📊 Progress bars show where you should be by today and the average needed per day.',
    '📆 Days and Report are now one tab: calendar first, then report and day by day; "By your office hours" at the bottom.',
    '🗂 Tap any card title to fold or open it (remembered). Settings start folded.',
    '🔤 Text size: Extra small / Small / Normal / Large (Settings).',
    '🆕 The update card now sits at the very top.'] },
  { id: 21, date: '17 Dec 2026', items: [
    '👋 New users: the app starts empty and asks your name, then your initial.',
    '📄 Classes asks for the officially shared routine PDF and the invigilator list together.'] },
  { id: 20, date: '15 Dec 2026', items: [
    '🧮 One shared calculation for "still needed" and "per day" — Today, Balance, Report and Next day now always show the same numbers and the same days count.',
    '🏖 On weekend, holiday or leave days the box shows how much is left for the period instead of 00:00:00.',
    '📅 After punch out the box shows what is left for the period.',
    '🗓 Next day and the 9 PM summary show tomorrow\'s need by your average, not a fixed 6h.',
    '✏️ Clear notes when no working day is left, when the amount is more than a day can hold, and when leave is over the limit. No duplicate chip when there are no blocks.'] },
  { id: 19, date: '14 Dec 2026', items: [
    '📲 New default animation: the page grows up out of the tab you tap. Change or turn off in Settings → Animations.',
    '✨ Animations: choose Slide, Card swap, Fade, Zoom, Flip, Rise or Bounce, and the speed. Swipe left/right to change tab, cards appear while scrolling, and a new opening animation. All in Settings → Animations.'] },
  { id: 18, date: '14 Dec 2026', items: [
    '🆕 New users: days before you started using the app are no longer counted as missing hours.',
    '⚠️ Forgot to punch out yesterday? The app now asks for that day\'s punch-out time instead of counting all night.',
    '🏖 Leave year now starts on 26 December. Over-used leave shows "over by 1".',
    '🎨 Small fixes: Help button no longer breaks the header, Report period buttons wrap.'] },
  { id: 17, date: '14 Dec 2026', items: [
    '🧮 Calculation fixes: counted weekend/leave days are no longer treated as days you still have to work; "about X per day" now matches everywhere; behind times round correctly; average per day ignores today until you punch out.'] },
  { id: 16, date: '14 Dec 2026', items: [
    '❓ New tutorial: tap the glowing ? Help button at the top-right on any tab — it shows step by step how that tab works. Turn it off in Settings.'] },
  { id: 15, date: '14 Dec 2026', items: [
    '⏱ After Punch In, the timer runs in the notification bar (with a Punch out button).',
    '📱 Home-screen widget: timer + Punch In/Out. Settings → Widget & shortcuts → Add widget.',
    '👆 Long-press the app icon: Punch, Add note, Tomorrow.'] },
  { id: 14, date: '14 Dec 2026', items: [
    '📝 Note: tap "Add note" right under the Punch button and write — it saves by itself.'] },
  { id: 13, date: '14 Dec 2026', items: [
    '📅 Settings → Pay period: monthly (26 → 25, default), every 15 / 10 days, weekly, daily or your own.',
    '✏️ The "Added manually" / "Edited" tag can be hidden in Settings.',
    '🧩 Blocks inside the pay period: 10 days (default), 15-day, weekly, every N days, or your own start dates.'] },
  { id: 12, date: '14 Dec 2026', items: [
    '✏️ Classes, duties, teachers and CR/ACR you add or change by hand now show a small "Added manually" / "Edited" tag.'] },
  { id: 11, date: '14 Dec 2026', items: [
    '✏️ No PDF? Add your weekly classes and exam duties manually (Classes → Add classes manually, Exam Duty → Add duty manually).'] },
  { id: 10, date: '14 Dec 2026', items: [
    '🔔 Exam duties and reminders again get their own notification the day before — the 9 PM summary still comes too.'] },
  { id: 9, date: '14 Dec 2026', items: [
    '🏖 Leave per year: CL 15, ML 10 (change in Settings). Leave year starts 26 Dec.',
    'Today shows remaining leave on the buttons (rem 12) and how many leaves you took this month.',
    '📝 New "Other Leave" — write what it is, e.g. Adjustment.'] },
  { id: 8, date: '13 Dec 2026', items: [
    '⏱ Timer now runs to what you need today by the average you choose (Today / Week / 10 days / Month) at 6h/day for the days left.',
    'Today shows hours left for Today, Week, 10 days and Month, plus your own office time.'] },
  { id: 7, date: '13 Dec 2026', items: [
    'Today page counts everything with the office 6h/day average only — simple and easy.',
    '📊 Report → "Your office time vs worked" shows each day (e.g. your time 5h · worked 7h).'] },
  { id: 6, date: '13 Dec 2026', items: [
    '🕐 After punch out only the last time is shown — earlier ones are under "Earlier punch outs".',
    'Today card in simple words: how much is enough today (office counts 6h/day) and your own office hours.',
    '📊 Report shows working days left and the average you need per day.'] },
  { id: 5, date: '13 Dec 2026', items: [
    '✅ Today also tells you when you are ahead (+time) and how much is enough today — choose 10 days (default) or Month right there.',
    '⚖️ Balance card now has Today / Week / 10 days / Month.',
    '🎯 Two targets: "My target" from your own office time (e.g. Sat 4h) for today\'s timer, and the office 6h average for balance.',
    '⚠️ Today warns you when your target is not enough to keep the 6h average (turn off in Settings).',
    '🧮 Fixed hour calculation: the daily target comes from your office hours (36h/week ÷ 6 = 6h). Office start/end time no longer changes it.',
    '📅 By default only working days count (10 days with 2 weekends = 48h). In Settings → Job settings you can separately turn on Weekend, Leave and Holiday to count them as 6h each.',
    '⏱ Minutes are counted like Work Log (no rounding up), so totals match exactly.',
    '⚖️ "Balance till today" on Today with Week / 10 days / Month — shows how much you are behind/ahead and your average per day vs the 6h needed.',
    '👥 Teachers list inside Exam Duty, shared with Classes.',
    '🆕 This "What\'s new" message after every update.',
  ] },
];
// After an update: everything newer than what you had (all skipped versions together).
// The What's new button shows that same gap again (from the version you updated from), with older notes on request.
function showWhatsNew(force, all) {
  const LOG = [...CHANGELOG].sort((a, b) => b.id - a.id), latest = LOG[0].id;
  const seen = S.meta.seenChangelog || 0;
  if (!force && seen >= latest) return false;
  if (!force) { S.meta.whatsNewFrom = seen; }
  const from = force ? (S.meta.whatsNewFrom != null && S.meta.whatsNewFrom < latest ? S.meta.whatsNewFrom : LOG[1] ? LOG[1].id : 0) : seen;
  const list = all ? LOG : LOG.filter(c => c.id > from);
  const older = LOG.length - list.length;
  openModal(`<h2>🆕 What's new in FacultyDay</h2>
    <div class="muted small">${all ? 'All changes' : list.length > 1 ? `${list.length} updates since your last version` : 'In this update'}</div>
    ${list.map(c => `<div class="daytitle">${esc(c.date)}${c.ver ? ` · v${esc(c.ver)}` : ''}</div><ul style="margin:4px 0 10px;padding-left:18px;line-height:1.5">${c.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`).join('')}
    ${older ? `<button class="btn ghost block" id="wnAll">Show older changes (${older})</button>` : ''}
    <button class="btn primary block" id="wnOk" style="margin-top:6px">Got it</button>`);
  $('#wnOk').onclick = closeModal;
  if ($('#wnAll')) $('#wnAll').onclick = () => showWhatsNew(true, true);
  S.meta.seenChangelog = latest; save();
  return true;
}

// ---------------- Help ("i" buttons) ----------------
const HELP = {
  punch: ['Punch In / Out', 'Tap <b>Punch In</b> when you reach the office and <b>Punch Out</b> when you leave. Time is counted from punch in to punch out — closing or killing the app does not stop it.<br><br>One in/out per day. After punch out the big button becomes a small <b>↻ Punch Out</b> beside the time. Tapping it asks first and replaces the out time; the history (1st, 2nd… last) is kept and the <b>last</b> one counts.<br><br><b>✎ Edit</b> changes the in/out time (asks for confirmation). <b>🎯</b> changes today\'s target only.'],
  status: ['Day status', 'Choose what today is: Working, Casual Leave, Medical Leave, Holiday or Weekend, then tap <b>Submit</b>.<br><br>On leave / holiday / weekend no punch is needed and the day has no target. If you still go to the office, tap <b>Present / office today anyway</b> to punch.<br><br>If <b>Count all days</b> is on, these days are counted as a full day (e.g. 6h).'],
  progress: ['Progress', 'Shows how many hours are done vs required for today, this week, the current 10-day block (26–05, 06–15, 16–25) and this month (26 → 25).<br><br><b>Done</b> = hours so far · <b>Ahead / behind</b> = compared with what was needed up to today · <b>Left</b> = still needed to finish the period. The highlighted row is the one shown above; tap any row to show it.'],
  todayClasses: ['Today\'s tasks', 'Everything for today in one place: your classes (room, section, time, course — running class is green, finished ones are faded), exam duties and reminders.<br><br>📞 CR / ACR calls that section\'s class representative. Tomorrow and later things are in <b>Upcoming</b>.'],
  reminders: ['Reminders', 'Add things like a meeting, class test or presentation with date & time. You get a notification <b>1 day before</b> and <b>5 minutes before</b>. Tap ✓ to mark done, tap the title to edit.'],
  note: ['Note', 'An optional note for today (saved automatically). Shown in Days and Report.'],
  holidays: ['Holiday list', 'Add holidays once (e.g. from the academic calendar). Those days automatically become holidays: no punch needed, no class reminders.<br><br>Add one date or a range (Semester break), or paste many lines at once like <i>16 Dec 2026 Govt holiday</i>.'],
  dayByDay: ['Day by day', 'Every day of the selected period with punch in–out time, leave/holiday and hours. Tap a row to edit that day. <b>CSV</b> exports the table (opens in Excel/Sheets).'],
  invig: ['Exam duty (invigilation)', 'Turn on to get a <b>Duty</b> tab. Upload the invigilator list (Excel or PDF) — and the faculty list if it is separate. You see your duties (date, time, room, Chief Invigilator, who is with you), can search by date, room or teacher, see the CI list and the room each CI is in, tap any teacher\'s name to see their profile and call, add your duties to the calendar and get reminders at 9 PM the evening before, and 1 hour, 15 minutes and 1 minute before.'],
  twin: ['Average you need per day', 'Left box: your <b>10 days block</b> (or this week). Right box: <b>this month</b>.<br><br>The big number is how many hours you need <b>on average on each remaining working day</b> (today counts while you have not finished it) so that the period ends at exactly 6h × working days. Example: 15h left and 5 working days left → 3h a day.<br><br>"Surplus" / "deficit" so far = what you worked up to now minus what was needed up to now. When a period is already complete, the box shows ✓ and the extra hours.'],
  myTarget: ['Your target', 'Your target is the office hours <b>you</b> gave for each weekday in Settings → Schedule (e.g. 11:00 AM – 7:00 PM = 8h).<br><br>It is only for your information. The office counts <b>6h per working day</b> — Left, Hours, Balance and Surplus / Deficit always use that rule and the average of the chosen period, not your target.'],
  myHours: ['Your target', 'Shows how your time in office compares with <b>your target</b> — the office hours you gave for each weekday (Settings → Schedule, e.g. Sat 2:30 – 6:30 PM = 4h).<br><br>It is only for your information. The real office balance, Hours, Left and Surplus / Deficit always use the office rule of 6h per working day and the average of the chosen period.'],
  balToday: ['Balance till today', 'Compares what you have done with what was needed <b>up to today</b> (today\'s full target included) for this week, 10-day block or month.<br><b>Behind</b> = still owed so far, <b>Extra</b> = ahead. Below it: how much is still needed to finish the whole period and about how much per remaining working day.'],
  balance: ['Balance', '<b>Extra / Still needed in this range</b> = in office − required for the whole selected range.<br>For the current range, <b>Balance as of (date)</b> compares only the days up to that date.'],
  periods: ['Report period', '<b>Weekly</b> = current week (starts the day after your weekend). <b>Monthly</b> = 26 → 25. <b>26–05 / 06–15 / 16–25</b> = 10-day blocks. <b>Manual</b> = choose any dates. ‹ › moves to the previous / next period.'],
  countAll: ['Count off-days', 'By default only working days count: weekend, leave and holiday have no target and add no hours.<br>Turn on Weekend, Leave or Holiday separately to count that kind of day as a full working day (e.g. 6h) in both done and required hours.'],
  routine: ['My weekly routine', 'Your classes for each weekday. Tap ✎ Edit to change or delete a class, or <b>＋ Add class</b> to add one by hand.'],
  classButtons: ['Classes buttons', '<b>📄 Upload PDF</b> — new or updated routine / teacher list / CR-ACR list. Only the parts inside the PDF are updated; the latest upload is used.<br><b>＋ Add class</b> — add a class manually.<br><b>📅 Add all to Calendar</b> — puts every class into your phone calendar as a weekly event with reminders.<br><b>👥 Save my CR/ACR</b> — saves your sections\' CR/ACR to Contacts in the NUBTK group.'],
  crs: ['CR / ACR', 'Class representatives of your sections (or all sections). 📞 call, ＋👤 save to Contacts, ✎ edit name/phone. Upload a new CR/ACR list PDF to replace the whole list.'],
  teachers: ['Teachers', 'Faculty list with phone numbers. Search, tap a name to see the profile, 📞 call, ＋👤 save to Contacts (as "Name (Initial) NUBTK"), ✎ edit. Upload a new teacher list PDF to replace it; a routine or invigilator file without a full teacher list keeps this one.'],
  profile: ['Profile', 'Your name and routine initial. Choose yourself from the teacher list and your classes load from the routine automatically.'],
  documents: ['Documents', 'Keep certificates, letters, NID and other important papers as photos or PDF.<br><br>Make a <b>group</b> and give it a name, then add documents with their own names. A document without a group goes to <b>Others</b>. Tap the name of a group to hide or show its documents; <b>Hide all / Expand all</b> does it for every group.<br><br>Tap a document to see it alone, <b>View all</b> beside a group to see that whole group, or <b>View all documents</b> to see everything one after another.<br><br><b>Zoom</b> with two fingers. <b>Tap</b> the page for full screen; there, a double tap zooms too. <b>Back</b> returns to the page before. Swipe, or scroll past the end, for the next document.<br><br>Documents are inside every backup file, and in your Google Drive if you connect it. One PDF can be up to 20 MB, all documents together up to 100 MB.'],
  job: ['Job settings', 'Office hours per week (36h → 6h per working day), weekend days, the month cycle (26 → 25) and which day the week starts. With "Weeks stay inside the month" on, a week is cut at the month start/end, so a short first week (e.g. Fri 26 → Mon) is counted on its own.'],
  schedule: ['Schedule & target', '<b>My target</b> = your office start → end for that weekday (e.g. Sat 4h, Thu 8h). Today\'s timer and Left/Extra use it.<br><b>Office average</b> = weekly office hours ÷ working days (36h ÷ 6 = 6h). Balance for the week, 10 days and month uses this average. If your day\'s target is not enough to keep the average, Today warns you (can be turned off).'],
  notifications: ['Notifications', 'Class reminders before each class, punch-in reminder at office time and two more if you have not punched in (from 30 minutes after office time or your first task), punch-out reminders after office time or your last class / duty ends and at 10 PM (you can change and add times), and an alert when today\'s target is complete. Tap <b>Permissions</b> to allow exact alarms and battery Unrestricted so reminders arrive on time.'],
  classNotif: ['Class reminders', 'Notification before each class showing Room → Section → Time → Course. Set the minutes (default 5 and 2). Skipped on leave and holidays.'],
  backup: ['Backup & restore', '<b>Backup now</b> saves all your data to a file — keep it in Drive/WhatsApp. After reinstalling, <b>Restore</b> that file to get everything back.<br><br><b>Daily auto-backup</b> runs every day at the set time (default 11:00 PM), even when the app is closed, and updates one file: <b>Documents/FacultyDay/FacultyDay-backup.json</b>. It is the same file every day (always the newest data). To restore, pick that file in Restore.<br><br><b>Google Drive auto-backup</b> (optional) sends the same data to your own Google Drive at that time. Log in with Google once and choose the account; FacultyDay sees only its own files there. It keeps one file, replaced each time, plus your photos and documents, never more than the limit you choose (500 MB if you do not change it). If there is no internet it waits until there is.'],
  worklog: ['Import from another app', 'Bring in data from any other time-tracking app: its database (.db, e.g. worklog.db), CSV, Excel (.xlsx) or JSON export.<br><br>Columns (start, end, date, hours, note) are detected automatically and you can change them. Leave / holiday / weekend notes become day statuses. Choose the date range — days that already exist are updated.'],
  app: ['App', 'Shows the version. When a new version is released, the app tells you on opening — tap Download and install it over the old one; data is kept.'],
};
const ib = k => `<button class="info-i" data-act="help" data-k="${k}" aria-label="Help">i</button>`;
function showHelp(k) {
  const h = HELP[k]; if (!h) return;
  openModal(`<h2>ⓘ ${h[0]}</h2><p style="line-height:1.55">${h[1]}</p><button class="btn primary block" style="margin-top:12px" id="hlpOk">Got it</button>`);
  $('#hlpOk').onclick = closeModal;
}

document.addEventListener('change', e => {
  const el = e.target; if (!el.matches || !el.matches('input[data-blk]')) return;
  const v = parseInt(el.value, 10), b = (st().segBlocks || [])[+el.dataset.blk]; if (!b || !(v >= 1 && v <= 31)) return toast('Type a day 1–31');
  b[el.dataset.f] = v; save(); tick._n = null; renderSettings(); toast('Block saved');
});
document.addEventListener('change', e => {
  const el = e.target; if (!el.matches || !el.matches('input[data-ps]')) return;
  const f = el.dataset.ps;
  if (f === 'payAnchor') { if (!el.value) return; st().payAnchor = el.value; } else { const v = parseInt(el.value, 10); if (!(v >= 1)) return; st()[f] = v; }
  save(); tick._n = null; renderSettings(); scheduleAll(); toast('Saved');
});
document.addEventListener('change', e => {
  const el = e.target; if (!el.matches || !el.matches('input[data-lv]')) return;
  const f = el.dataset.lv;
  if (f === 'leaveStart') { if (!el.value) return; st().leaveStart = el.value.slice(5); } else st()[f] = Math.max(0, parseInt(el.value, 10) || 0);
  save(); toast('Leave settings saved'); const y = scrollY; if (tab === 'settings') renderSettings(); window.scrollTo(0, y);
});
document.addEventListener('change', e => {
  const el = e.target; if (!el.matches || !el.matches('input[data-cnt]')) return;
  st()[el.dataset.cnt] = el.checked; if (el.dataset.cnt === 'autoUpdate') S.meta.autoUpdChosen = true; save(); render(); scheduleAll(); syncNative();
});
// initials / sections: always CAPITAL letters while typing
document.addEventListener('input', e => {
  const el = e.target;
  if (!el.matches || !el.matches('input[data-upper]')) return;
  const up = el.value.toUpperCase();
  if (up !== el.value) { const p = el.selectionStart; el.value = up; try { el.setSelectionRange(p, p); } catch { } }
}, true);

// ---------------- Global actions ----------------
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act;
  switch (a) {
    case 'tutorials': return tutorialMenu();
    case 'guide': return openGuide(el.dataset.lang);
    case 'dutySwap': return dutySwap(el.dataset.id);
    case 'dutyUnswap': return dutyUnswap(el.dataset.id);
    case 'repFold': { const F = st().repFold || (st().repFold = {}); F[el.dataset.k] = !F[el.dataset.k]; save(); return renderReport(); }
    case 'setReorder': { setReorder = !setReorder; const y = scrollY; renderSettings(); return window.scrollTo(0, y); }
    case 'setReset': { delete st().setLayout; save(); const y = scrollY; renderSettings(); return window.scrollTo(0, y); }
    case 'setMv': case 'setStar': { const c0 = el.closest('.card'), t0 = c0 ? c0.getBoundingClientRect().top : 0; a === 'setMv' ? setMove(el.dataset.k, +el.dataset.d) : setStar(el.dataset.k); renderSettings();
      const c1 = $(`#view > .card[data-sk="${el.dataset.k}"]`); if (c1) window.scrollBy(0, c1.getBoundingClientRect().top - t0); return; }
    case 'fontSize': { st().fontSize = el.dataset.v; save(); applyTheme(); const y = scrollY; renderSettings(); return window.scrollTo(0, y); }
    case 'animStyle': { st().animStyle = el.dataset.v; save(); applyTheme(); const y = scrollY; renderSettings(); window.scrollTo(0, y); return animEnter('r'); }
    case 'animSpeed': { st().animSpeed = el.dataset.v; save(); applyTheme(); const y = scrollY; renderSettings(); window.scrollTo(0, y); return animEnter('r'); }
    case 'splashTry': return splash();
    case 'pinWidget': { if (!isNative || !NT) return toast('Works in the Android app'); const r = await safe(() => NT.pinWidget()); return toast(r && r.ok ? 'Choose where to place the widget' : 'Long-press home screen → Widgets → FacultyDay', 3500); }
    case 'pinShortcut': { if (!isNative || !NT) return toast('Works in the Android app'); const r = await safe(() => NT.pinShortcut({ id: 'punch', label: 'Punch' })); return toast(r && r.ok ? 'Shortcut added' : 'Long-press the app icon to see shortcuts', 3500); }
    case 'noteEdit': noteOpen = true; return renderHome();
    case 'punch': return punch();
    case 'setStatus': return setStatus(el.dataset.s);
    case 'perms': return permissionsScreen(false);
    case 'dutyUpload': return uploadDuty('duty');
    case 'togHint': { st().hintOpen = !st().hintOpen; save(); tick._p = 0; return tick(true); }
    case 'twinHide': { st().twinHide = { ...(st().twinHide || {}), [el.dataset.v]: true }; save(); const tw = $('#twin'); if (tw) tw.innerHTML = twinHTML(); return; }
    case 'twinShow': { st().twinHide = {}; save(); const tw = $('#twin'); if (tw) tw.innerHTML = twinHTML(); return; }
    case 'hintKind': { st().hintKind = el.dataset.v; save(); tick._p = 0; tick._n = null; return tick(true); }
    case 'balKind': { st().balKind = el.dataset.v; save(); const b = $('#balCard'); if (b) b.innerHTML = balanceCardInner(); tick._p = 0; return tick(true); }
    case 'whatsNew': return showWhatsNew(true);
    case 'upToggle': upOpen = !upOpen; return renderHome();
    case 'homeOpen': homeOpen[el.dataset.v] = !homeOpen[el.dataset.v]; return renderHome();
    case 'allProg': st().allProg = !st().allProg; save(); { const b = $('#balCard'); if (b) b.innerHTML = balanceCardInner(); } tick._p = 0; return tick(true);
    case 'homeView': setTimeout(() => animEnter(el.dataset.v === 'next' ? 'r' : 'l'), 0); homeView = el.dataset.v; window.scrollTo(0, 0); return renderHome();
    case 'toggleEdit': editMode[el.dataset.k] = !editMode[el.dataset.k]; return render();
    case 'editDuty': return dutyForm(el.dataset.id);
    case 'addDuty': return dutyForm(null);
    case 'dutyFac': return uploadDuty('fac');
    case 'dutyView': if (dutyView !== el.dataset.v) dutyQuery = ''; dutyView = el.dataset.v; return renderDuty();
    case 'dutyOf': dutyView = 'search'; dutyQuery = el.dataset.i; return renderDuty();
    case 'dutyDate': if (!el.dataset.d) return; dutyDate = el.dataset.d; return renderDuty();
    case 'dutyCal': return dutyCalAdd();
    case 'pdfMine': return el.dataset.from === 'duty' ? (myDuties().length ? makePersonalPdf('d') : toast('No duties for you in this list')) : (S.classes.length ? makePersonalPdf('r') : toast('Upload the class routine first'));
    case 'dutyCalRemove': { await safe(() => NT.removeCalendarEvents({ ids: S.invigCalIds })); S.invigCalIds = []; save(); renderDuty(); return toast('Removed'); }
    case 'shareApp': return shareApp();
    case 'openSite': return openExternal('https://shovon-mandal.github.io/');
    case 'goSettings': closeModal(); return go('settings');
    case 'welcomeRoutine': closeModal(); go('classes'); return uploadPdf();
    case 'welcomeImport': closeModal(); go('settings'); return importOther();
    case 'useSchTotal': { st().weeklyHours = +(weekTotalMin() / 60).toFixed(2); save(); renderSettings(); return toast(`Weekly office hours = ${hm(weekTotalMin())}`); }
    case 'help': e.stopPropagation(); return showHelp(el.dataset.k);
    case 'present': { dayRec(todayKey()).present = true; save(); renderHome(); return toast('Marked present — you can punch in'); }
    case 'notPresent': { delete dayRec(todayKey()).present; save(); return renderHome(); }
    case 'holidays': return holidayManager();
    case 'leaves': return leaveManager();
    case 'dayNote': { const k = el.dataset.k, rs = reasonOf(k), nn = (S.days[k] || {}).note || '', ty = dayType(k), n = [rs ? `${TYPE_LABEL[ty] && ty !== 'work' ? TYPE_LABEL[ty] + ': ' : 'Reason: '}${rs}` : '', nn ? `Note: ${nn}` : ''].filter(Boolean).join('\n'); const dt = pkey(k); openModal(`<h2>ⓘ Details</h2><div class="muted small">${DOWL[dt.getDay()]}, ${fmtD(dt)} ${dt.getFullYear()}</div><div style="white-space:pre-wrap;margin:12px 0">${esc(n)}</div><button class="btn block" id="dnClose">Close</button>`); $('#dnClose').onclick = closeModal; return; }
    case 'cardSave': { const ae = document.activeElement; if (ae && ae.blur) ae.blur(); const c = el.closest('.card'); if (c) c.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select').forEach(i => { if (i.dataset.sv0 !== undefined && i.dataset.sv0 !== i.value) i.dispatchEvent(new Event('change', { bubbles: true })); i.dataset.sv0 = i.value; }); save(); return toast('Saved ✓'); }
    case 'lfTplUp': {
      const fl = await pickFile('.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document'); if (!fl) return;
      if (/\.doc$/i.test(fl.name)) return toast('This is an old .doc file. Open it in Word → Save As → Word Document (.docx), then upload.', 6000);
      if (fl.size > 1500000) return toast('File is too big (max 1.5 MB). Make the pictures smaller and try again.', 5000);
      const b64 = await new Promise(res => { const rd = new FileReader(); rd.onload = () => res(String(rd.result).split(',')[1]); rd.readAsDataURL(fl); });
      if (!LFmod) LFmod = await import('./leave-form.js');
      let keys; try { keys = await LFmod.tplScan(b64); } catch (e) { return toast((e.message || 'Could not read the file') + ' — use a .docx file', 5000); }
      if (!keys.length) return toast('No fields found. Type {NAME}, {DATES} etc. in your form (see "How to make your own form"), save, and upload again.', 7000);
      S.meta.lfTpl = { name: fl.name, b64, at: Date.now(), keys }; save(); render(); return toast(`✓ Your form is saved · ${keys.length} field${keys.length === 1 ? '' : 's'} found: ${keys.join(', ')}`, 6000);
    }
    case 'lfTplReset': { if (!(await confirmBox('Back to the NUBTK form?', 'Your uploaded form is removed from the app.', 'Yes'))) return render(); delete S.meta.lfTpl; save(); render(); return toast('Using the NUBTK form again'); }
    case 'lfTplSample': {
      if (!LFmod) LFmod = await import('./leave-form.js');
      const hd = await lfHeaderDataUrl(), d = { year: '{YEAR}', name: '{NAME}', id: '{ID}', designation: '{DESIGNATION}', dept: '{DEPT}', dates: '{DATES}', total: '{TOTAL}', type: '', reason: '{REASON}', appDate: '{DATE}', boxText: { cl: '{CL}', ml: '{ML}', ol: '{OTHER}' } };
      const b64 = LFmod.leaveFormDocx(d, hd ? hd.split(',')[1] : ''), name = 'Leave-Form-Template.docx', mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      if (isNative && NT && NT.saveToDownloads) { try { const r = await NT.saveToDownloads({ name, data: b64, mime }); return savedBox(r, name, b64, mime); } catch { } }
      return shareBinary(name, b64, mime);
    }
    case 'dbdSort': { st().dbdDesc = !st().dbdDesc; save(); return renderReport(); }
    case 'leaveForm': { const k = el.dataset.k || todayKey(), r = leaveRuns().find(x => x.keys.includes(k)); return leaveFormModal(r ? { t: r.t, from: r.from, to: r.to, note: r.note, keys: r.keys } : { t: dayType(k), from: k, to: k, note: (S.days[k] || {}).reason || '' }); }
    case 'pickReason': { homePick.reason = el.dataset.v; return renderHome(); }
    case 'pickStatus': { const rs = $('#stReason'); if (rs) homePick.reason = rs.value; homePick.s = el.dataset.s; return renderHome(); }
    case 'evToggle': { const rs = $('#stReason'); if (rs) homePick.reason = rs.value; evOpen = !evOpen; return renderHome(); }
    case 'evPhoto': { const rs = $('#stReason'); if (rs) homePick.reason = rs.value; const lb = $('#evLabel'); if (lb) homePick.evLabel = lb.value; S.meta.photoInfoSeen = true; evOpen = false;
      return addPhoto(todayKey(), !!el.dataset.cam, () => { closeModal(); renderHome(); }, (homePick.evLabel || '').trim() || (homePick.s === 'ml' ? 'Leave form / doctor paper' : 'Leave form')); }
    case 'submitStatus': {
      const rs = $('#stReason'); if (rs) homePick.reason = rs.value;
      const k = todayKey(), r = dayRec(k);
      const auto = autoType(todayKey());
      r.status = homePick.s === auto ? 'auto' : homePick.s;
      r.reason = ['cl', 'ml', 'ol', 'holiday'].includes(homePick.s) ? (homePick.reason || '').trim() : '';
      save(); homePick = null; renderHome(); scheduleAll();
      return toast(`Today marked as ${TYPE_LABEL[dayType(k)]}`);
    }
    case 'editDay': return editDay(el.dataset.k);
    case 'photos': return photosModal(el.dataset.k);
    case 'histPrev': histAnchor = addDays(cycleOf(histAnchor).start, -1); return renderHistory();
    case 'histNext': histAnchor = addDays(cycleOf(histAnchor).end, 1); return renderHistory();
    case 'repKind': rep = { kind: el.dataset.k, ...periodContaining(el.dataset.k, rep.start && rep.kind !== 'custom' ? rep.start : new Date()) }; return renderReport();
    case 'repSeg': { const base = rep.start || new Date(); rep = { kind: 'seg', ...segOf(cycleOf(base).start, +el.dataset.i) }; return renderReport(); }
    case 'repCustom': rep = { kind: 'custom', start: rep.start || new Date(), end: rep.end || new Date() }; return renderReport();
    case 'repPrev': rep = { kind: rep.kind, ...periodContaining(rep.kind, addDays(rep.start, -1)) }; return renderReport();
    case 'repNext': rep = { kind: rep.kind, ...periodContaining(rep.kind, addDays(rep.end, 1)) }; return renderReport();
    case 'exportCsv': return exportCsv();
    case 'punchDl': return punchDlModal();
    case 'uploadPdf': return uploadPdf(el.dataset.part || null);
    case 'addClass': return classForm(null);
    case 'payPreset': { const v = el.dataset.v, S0 = st();
      if (v === 'pm') { S0.payMode = 'month'; S0.cycleStart = 26; S0.cycleEnd = 25; }
      else if (v === 'pmc') S0.payMode = 'month';
      else { S0.payMode = 'days'; S0.payDays = v === 'p1' ? 1 : 7; const t = new Date(); S0.payAnchor = dkey(addDays(t, -((t.getDay() - weekStartDay() + 7) % 7))); }
      save(); tick._n = null; renderSettings(); scheduleAll(); return toast('Pay period: ' + rangeLabel(cycleOf(new Date()))); }
    case 'segPreset': { const v = el.dataset.v, S0 = st();
      if (v === 'def') S0.segMode = 'default'; else if (v === 'none') S0.segMode = 'none'; else if (v === 'sd') { if (!(S0.segBlocks || []).length) S0.segBlocks = segsOf(cycleOf(new Date())).map(x => ({ s: x.start.getDate(), e: x.end.getDate() })); S0.segMode = 'custom'; }
      else if (v === 's15') { S0.segMode = 'days'; S0.segStarts = [((S0.cycleStart - 1 + 15) % 30) + 1]; }
      else { S0.segMode = 'every'; S0.segEvery = 7; }
      save(); tick._n = null; renderSettings(); return; }
    case 'blkAdd': { const B = st().segBlocks = st().segBlocks || []; const last = B[B.length - 1]; const ns = last ? (+last.e % 31) + 1 : st().cycleStart; B.push({ s: ns, e: st().cycleEnd }); save(); tick._n = null; return renderSettings(); }
    case 'blkDel': { const B = st().segBlocks || []; B.splice(+el.dataset.i, 1); if (!B.length) st().segMode = 'none'; save(); tick._n = null; return renderSettings(); }
    case 'segAdd': { const d = +($('#segAddDay') || {}).value; if (!(d >= 1 && d <= 31)) return toast('Type a day 1–31'); st().segStarts = [...new Set([...(st().segStarts || []), d])]; save(); tick._n = null; return renderSettings(); }
    case 'segDel': { st().segStarts = (st().segStarts || []).filter(x => +x !== +el.dataset.v); save(); tick._n = null; return renderSettings(); }
    case 'addClassManual': { editMode.classes = true; if (tab !== 'classes') go('classes'); else render(); return classForm(null); }
    case 'addDutyManual': { if (!S.invig) S.invig = { duties: [], meta: {}, faculty: {}, file: 'Added manually', at: Date.now() }; editMode.duty = true; save(); await renderDuty(); return dutyForm(null); }
    case 'editClass': return classForm(S.classes.find(c => c.id === el.dataset.id));
    case 'calAdd': return calAdd();
    case 'calRemove': return calRemove();
    case 'dial': return dial(el.dataset.num);
    case 'teacher': return teacherProfile(el.dataset.i, el.dataset.id);
    case 'goList': return goList(el.dataset.k);
    case 'examContacts': return examContactsModal();
    case 'idCard': return idCardShow();
    case 'idCardEdit': return idCardModal();
    case 'docs': return docsModal();
    case 'tnHide': { st()[el.dataset.k] = false; save(); taskNowTick(true); return toast('Hidden — turn it on again in Settings → Notification bar & Now / Next', 3500); }
    case 'needHelp': { const h = $('#helpCard'); if (h) { h.classList.remove('closed'); h.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return; }
    case 'saveCRs': return saveContacts(myCRs().map(contactForCR), 'CR/ACR');
    case 'selMode': { const k = el.dataset.kind; selMode[k] = !selMode[k]; selected[k].clear(); return renderClasses(); }
    case 'selAll': { const k = el.dataset.kind; const ids = k === 'cr' ? visible.cr : visible.fac; if (selected[k].size === ids.length) selected[k].clear(); else ids.forEach(i => selected[k].add(i)); return renderClasses(); }
    case 'saveShown': case 'saveSel': {
      const k = el.dataset.kind, R = S.routine || {};
      const ids = a === 'saveSel' ? [...selected[k]] : (k === 'cr' ? visible.cr : visible.fac);
      const list = k === 'cr' ? (R.crs || []).filter(c => ids.includes(c.id)).map(contactForCR) : (R.faculty || []).filter(f => ids.includes(f.id)).map(contactForFac);
      await saveContacts(list, k === 'cr' ? 'CR/ACR' : 'teacher');
      if (a === 'saveSel') { selMode[k] = false; selected[k].clear(); renderClasses(); }
      return;
    }
    case 'saveAllFac': return saveContacts(((S.routine && S.routine.faculty) || []).map(contactForFac), 'teacher');
    case 'saveOne': {
      if (el.dataset.kind === 'fac') { const f = S.routine.faculty.find(x => x.id === el.dataset.key); return saveContacts([contactForFac(f)], 'teacher'); }
      const c = S.routine.crs.find(x => x.id === el.dataset.key); return saveContacts([contactForCR(c)], c.role);
    }
    case 'editPerson': return personForm(el.dataset.kind, el.dataset.key);
    case 'addPerson': return personForm(el.dataset.kind, null);
    case 'crMode': crAll = el.dataset.v === '1'; return renderClasses();
    case 'toggleWeekend': { const d = +el.dataset.d, w = st().weekend; st().weekend = w.includes(d) ? w.filter(x => x !== d) : [...w, d].sort(); save(); renderSettings(); return scheduleAll(); }
    case 'copySch': {
      const wd = weekStartDay(), src = st().schedule[wd] || [];
      if (!(await confirmBox(`Copy ${DOWL[wd]} to all days?`, `Every day's office time will become <b>${src[0] ? m12(t2m(src[0])) : '?'} – ${src[1] ? m12(t2m(src[1])) : '?'}</b> and all custom hours will be reset. This cannot be undone.`, 'Yes, copy', true))) return;
      st().dayTargets = {}; for (let d = 0; d < 7; d++) st().schedule[d] = [...src]; save(); renderSettings(); schedulePunchNotifications(); return toast('Copied to all days');
    }
    case 'testNotif': {
      if (!(await notifReady())) return toast('Please allow notifications');
      await safe(() => LN.schedule({ notifications: [{ id: 9999, title: '🏫 Room 205 · Sec 4B', body: '10:30 AM · CSE 2217 — starts in 5 min', schedule: { at: new Date(Date.now() + 3000) }, channelId: 'classes', smallIcon: 'ic_stat_notify' }] }));
      return toast('Test notification in 3 seconds');
    }
    case 'exactAlarm': { if (!isNative) return; const r = await safe(() => LN.checkExactNotificationSetting()); if (r && r.exact_alarm === 'granted') return toast('Exact alarm already allowed ✓'); await safe(() => LN.changeExactNotificationSetting()); return; }
    case 'backup': return backupNow();
    case 'restore': return restore();
    case 'driveConnect': return driveConnect();
    case 'driveLoginAgain': return driveLoginAgain();
    case 'driveNow': return driveNow();
    case 'driveRestore': return driveRestore();
    case 'driveOff': return driveOff();
    case 'resetAll': if (await confirmBox('Delete everything?', `All punches, leaves, classes and settings will be deleted. Take a backup first.${backupInfoCache && backupInfoCache.drive && backupInfoCache.drive.on ? ' Google Drive is disconnected too, so the backup in your Drive stays as it is.' : ''}`, 'Delete', true)) { if (isNative && NT) { await safe(() => NT.driveDisconnect()); refreshDrive(); } localStorage.removeItem(KEY); S = normalize(null); save(); docSweep(); go('home'); } return;
    case 'checkUpdate': return checkUpdate();
    case 'doUpdate': return doUpdate();
    case 'hideUpd': { if (autoInstT) { clearTimeout(autoInstT); autoInstT = null; } if (S.meta.update) sessionStorage.setItem('updHidden', String(S.meta.update.code)); const b = $('#updBar'); if (b) b.remove(); return; }
    case 'importOther': return importOther();
    case 'addRem': return reminderForm(null);
    case 'togProg': { const p = el.dataset.p; st().progressShow[p] = !st().progressShow[p]; save(); return renderHome(); }
    case 'setTarget': {
      const k = todayKey(), r = recOf(k), def = weekdayTarget(new Date().getDay());
      openModal(`<h2>Today's target</h2><p class="muted small">Default ${hm(def)}. Change it for today only.</p>
        <label class="lbl">Target (h:mm)</label><input ${DUR_ATTR} id="tgH" value="${hmc(r.target != null ? r.target : def)}">
        <div class="chips" style="margin-top:8px">${['4:00', '4:30', '5:00', '6:00', '7:00', '8:00'].map(h => `<button class="chip" data-h="${h}">${h}</button>`).join('')}</div>
        <div class="grid2" style="margin-top:14px"><button class="btn" id="tgReset">Default</button><button class="btn primary" id="tgOk">Save</button></div>`);
      $$('#sheet [data-h]').forEach(b => b.onclick = () => { $('#tgH').value = b.dataset.h; });
      $('#tgReset').onclick = () => { delete dayRec(k).target; save(); closeModal(); renderHome(); schedulePunchNotifications(); };
      $('#tgOk').onclick = () => { const m0 = parseDur($('#tgH').value); if (m0 == null) return toast('Write like 6:30'); const v = m0 / 60; if (Math.round(v * 60) === def) delete dayRec(k).target; else dayRec(k).target = Math.round(v * 60); save(); closeModal(); renderHome(); schedulePunchNotifications(); toast(`Today's target ${hm(v * 60)}`); };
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

// ---------------- First start: short guide, then where the full PDF guide is, then the setup ----------------
// Only on a new install. S.meta.firstGuide stays on until the setup opens, so closing the app half-way does not lose the setup.
const FIRST_GUIDE = {
  bn: { skip: 'Skip', next: 'পরের পাতা →', back: '← আগের পাতা', restore: 'আগের ফোনের backup আছে', page: (i, n) => `${i} / ${n}`.replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]),
    slides: [
      ['👋', 'FacultyDay-তে স্বাগতম', ['অফিসের সময়, ক্লাস, exam duty আর ছুটির হিসাব এক জায়গায়।', 'কোনো login লাগে না, internet ছাড়াও চলে।', 'কীভাবে চালাবেন, ৫টা ছোট পাতায় দেখে নিন।']],
      ['⏱', 'Today: Punch In আর Punch Out', ['অফিসে এসে <b>Punch In</b> চাপুন, যাওয়ার সময় <b>Punch Out</b>।', 'গোল ঘড়িতে দেখবেন কত সময় হলো আর কত বাকি।', 'ছুটিতে থাকলে <b>Working ▾</b> চেপে Leave বা Holiday দিন।']],
      ['📚', 'Classes আর Exam Duty', ['<b>Classes</b>-এ routine PDF upload করলে আপনার ক্লাস নিজে থেকে আসবে।', '<b>Exam Duty</b>-তে invigilator list upload করলে আপনার duty আসবে।', 'ক্লাস আর duty-র আগে phone-এ reminder আসবে।']],
      ['📆', 'Days: আগের দিন, ছুটি আর report', ['Punch দিতে ভুলে গেলে <b>Days</b>-এ সেই দিন চেপে সময় ঠিক করুন।', 'CL / ML কত বাকি দেখুন, leave form বানান।', 'সপ্তাহ বা মাসের report দেখুন আর download করুন।']],
      ['⚙️', 'Settings আর ? Help', ['<b>Settings → Backup & restore</b> থেকে backup রাখুন।', 'কোথাও আটকে গেলে উপরের হলুদ <b>?</b> চাপুন, কোথায় চাপতে হবে দেখিয়ে দেবে।']],
    ],
    fullTitle: 'পুরো গাইড (PDF)', full: 'সব কাজ ছবিসহ এক এক করে দেখানো আছে। এখন পড়তে চাইলে ভাষা বেছে নিন।', later: '<b>এখন না পড়লেও চলবে।</b> পরে যখন ইচ্ছা <b>Settings → User guide</b> থেকে, বা উপরের <b>?</b> (Help) চেপে গাইডটা দেখে নিতে পারবেন।', net: 'প্রথমবার খুলতে internet লাগবে।', go: 'অ্যাপ শুরু করুন →', again: '← ছোট গাইডটা আবার দেখুন' },
  en: { skip: 'Skip', next: 'Next →', back: '← Back', restore: 'I have a backup from my old phone', page: (i, n) => `${i} / ${n}`,
    slides: [
      ['👋', 'Welcome to FacultyDay', ['Office time, classes, exam duties and leave in one place.', 'No login, and it works without internet.', 'See how to use it in 5 short pages.']],
      ['⏱', 'Today: Punch In and Punch Out', ['Tap <b>Punch In</b> when you reach office and <b>Punch Out</b> when you leave.', 'The ring shows how much time is done and how much is left.', 'On leave? Tap <b>Working ▾</b> and choose Leave or Holiday.']],
      ['📚', 'Classes and Exam Duty', ['Upload the routine PDF in <b>Classes</b> and your classes come by themselves.', 'Upload the invigilator list in <b>Exam Duty</b> to get your duties.', 'Your phone reminds you before each class and duty.']],
      ['📆', 'Days: past days, leave and reports', ['Forgot to punch? Tap that day in <b>Days</b> and correct the time.', 'See how much CL / ML is left, and make a leave form.', 'See and download the report of a week or month.']],
      ['⚙️', 'Settings and ? Help', ['Keep a backup from <b>Settings → Backup & restore</b>.', 'Stuck? Tap the yellow <b>?</b> at the top and it shows you where to tap.']],
    ],
    fullTitle: 'Full guide (PDF)', full: 'Every job step by step, with pictures. To read it now, choose a language.', later: '<b>You do not have to read it now.</b> You can open the guide any time from <b>Settings → User guide</b>, or by tapping <b>?</b> (Help) at the top.', net: 'It needs internet the first time.', go: 'Start the app →', again: '← See the short guide again' },
};
function firstGuide() {
  let i = 0, lang = 'bn';
  const setup = () => { modalOnClose = null; delete S.meta.firstGuide; save(); onboarding(); };
  const langBtns = () => `<div class="fglang">${[['bn', 'বাংলা'], ['en', 'English']].map(([k, t]) => `<button class="chip ${k === lang ? 'on' : ''}" data-fl="${k}">${t}</button>`).join('')}</div>`;
  const wire = redraw => $$('#sheet [data-fl]').forEach(b => b.onclick = () => { lang = b.dataset.fl; redraw(); });
  const short = () => {
    const T = FIRST_GUIDE[lang], n = T.slides.length, [icon, title, lines] = T.slides[i];
    openModal(`<div class="row between" style="align-items:center">${langBtns()}<button class="btn sm" id="fgSkip">${T.skip}</button></div>
      <div class="fgicon">${icon}</div><h2 class="fgtitle">${title}</h2>
      <ul class="fglines">${lines.map(l => `<li>${l}</li>`).join('')}</ul>
      <div class="obdots" style="justify-content:center;margin:0 0 12px">${T.slides.map((_, k) => `<span class="${k === i ? 'on' : k < i ? 'done' : ''}"></span>`).join('')}<b>${T.page(i + 1, n)}</b></div>
      ${i ? `<div class="grid2"><button class="btn" id="fgBack">${T.back}</button><button class="btn primary" id="fgNext">${T.next}</button></div>`
        : `<button class="btn primary block" id="fgNext">${T.next}</button><button class="btn block" id="fgRestore" style="margin-top:8px">⇧ ${T.restore}</button>`}`, full);
    wire(short); $('#fgSkip').onclick = full;
    $('#fgNext').onclick = () => { if (i < n - 1) { i++; short(); } else full(); };
    if ($('#fgBack')) $('#fgBack').onclick = () => { i--; short(); };
    if ($('#fgRestore')) $('#fgRestore').onclick = setup; // both restore buttons are on the first setup page
  };
  const full = () => {
    const T = FIRST_GUIDE[lang];
    openModal(`<div class="row between" style="align-items:center">${langBtns()}</div>
      <div class="fgicon">📖</div><h2 class="fgtitle">${T.fullTitle}</h2><p class="muted" style="margin:0 0 10px;text-align:center">${T.full}</p>
      <div class="grid2"><button class="btn" data-fgpdf="bn">📖 বাংলা</button><button class="btn" data-fgpdf="en">📖 English</button></div>
      <div class="muted small" style="margin-top:6px;text-align:center">${T.net}</div>
      <div class="welcomebox" style="margin:14px 0"><div>💡 ${T.later}</div></div>
      <button class="btn primary block" id="fgGo">${T.go}</button><button class="btn block ghost" id="fgAgain" style="margin-top:8px">${T.again}</button>`, setup);
    wire(full); $$('#sheet [data-fgpdf]').forEach(b => b.onclick = () => openGuide(b.dataset.fgpdf, full));
    $('#fgGo').onclick = setup; $('#fgAgain').onclick = () => { i = 0; short(); };
  };
  short();
}

// ---------------- Onboarding ----------------
function onboarding() {
  const ob = { step: 1, name: '', ini: '', wk: new Set([1]), w: 36, cl: 15, ml: 10, ls: '12-26', os: '08:30', oe: '14:30' };
  const dots = () => `<div class="obdots">${[1, 2, 3].map(n => `<span class="${n === ob.step ? 'on' : n < ob.step ? 'done' : ''}"></span>`).join('')}<b>Step ${ob.step} of 3</b></div>`;
  const draw = () => {
    if (ob.step === 1) openModal(`<h2>👋 Welcome to FacultyDay</h2>${dots()}
      <div class="welcomebox" style="margin:6px 0 4px"><div>📴 <b>Works fully offline, only on this phone.</b></div><div>🔒 No login. All your data stays on this phone — nothing is uploaded unless you connect your own Google Drive for backup. Internet is only used for that and to check for app updates.</div></div>
      <label class="lbl">Your name</label><input id="obName" placeholder="e.g. Shovon Mandal" autocomplete="name" value="${esc(ob.name)}">
      <label class="lbl">Your initial</label><input id="obIni" data-upper autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="e.g. SM" maxlength="6" value="${esc(ob.ini)}">
      <div class="muted small" style="margin-top:4px">The same as in the class routine and the invigilator list — used to find your classes and exam duties.</div>
      <button class="btn primary block" id="obNext" style="margin-top:16px">Next →</button>
      <button class="btn block" id="obRestore" style="margin-top:8px">⇧ I have a backup file — restore it</button>
      ${isNative ? '<button class="btn block" id="obDrive" style="margin-top:8px">☁️ My backup is in Google Drive</button>' : ''}`);
    if (ob.step === 2) openModal(`<h2>🏢 Office rule</h2>${dots()}
      <div class="muted small">This is what the office counts. All your hours, balance and surplus / deficit use it.</div>
      <label class="lbl">Office hours per week</label><input type="number" id="obW" value="${ob.w}" inputmode="decimal">
      <label class="lbl">Weekend 😊 <span class="muted small">(no office — tap to choose)</span></label>
      <div class="chips" id="obWk">${[6, 0, 1, 2, 3, 4, 5].map(d => `<button class="chip ${ob.wk.has(d) ? 'on weekend' : ''}" data-d="${d}">${DOW[d]}</button>`).join('')}</div>
      <div class="stat" style="margin-top:10px;text-align:left"><div class="k">That means</div><div style="font-size:15px;margin-top:2px"><b id="obPer"></b> per working day</div></div>
      <div class="grid2" style="margin-top:16px"><button class="btn" id="obBack">← Back</button><button class="btn primary" id="obNext">Next →</button></div>`);
    if (ob.step === 3) openModal(`<h2>🏖 Leave & your time</h2>${dots()}
      <div class="grid2"><div><label class="lbl">Casual leave / year</label><input type="number" id="obCL" value="${ob.cl}"></div><div><label class="lbl">Medical leave / year</label><input type="number" id="obML" value="${ob.ml}"></div></div>
      <label class="lbl">Leave year starts on</label><input type="date" id="obLS" value="${new Date().getFullYear()}-${ob.ls}">
      <div class="muted small" style="margin-top:4px">Leave left is counted from this date every year; unused leave does not carry over.</div>
      <label class="lbl" style="margin-top:12px">Your usual office time <span class="muted small">(optional · info only)</span></label>
      <div class="grid2"><input type="time" id="obOS" value="${ob.os}"><input type="time" id="obOE" value="${ob.oe}"></div>
      <div class="muted small" style="margin-top:4px">Used for reminders ("Office time", "Forgot to punch in?"). You can set each weekday later in Settings → Schedule.</div>
      <div class="grid2" style="margin-top:16px"><button class="btn" id="obBack">← Back</button><button class="btn primary" id="obGo">✓ Start</button></div>`);
    const per = () => { const n = 7 - ob.wk.size, w = parseFloat(($('#obW') || {}).value) || ob.w; const e = $('#obPer'); if (e) e.textContent = n ? hm(w * 60 / n) : '—'; };
    if ($('#obWk')) { $$('#obWk .chip').forEach(b => b.onclick = () => { const d = +b.dataset.d; ob.wk.has(d) ? ob.wk.delete(d) : ob.wk.add(d); b.classList.toggle('on'); b.classList.toggle('weekend'); per(); }); $('#obW').oninput = per; per(); }
    const keep = () => {
      if ($('#obName')) { ob.name = $('#obName').value.trim(); ob.ini = $('#obIni').value.trim().toUpperCase(); }
      if ($('#obW')) ob.w = parseFloat($('#obW').value) || 36;
      if ($('#obCL')) { ob.cl = +$('#obCL').value || 0; ob.ml = +$('#obML').value || 0; const v = $('#obLS').value; if (v) ob.ls = v.slice(5); ob.os = $('#obOS').value || ob.os; ob.oe = $('#obOE').value || ob.oe; }
    };
    if ($('#obBack')) $('#obBack').onclick = () => { keep(); ob.step--; draw(); };
    if ($('#obNext')) $('#obNext').onclick = () => {
      keep();
      if (ob.step === 1) { if (!ob.name) { toast('Please write your name'); return $('#obName').focus(); } if (!ob.ini) { toast('Please write your initial (e.g. SM)'); return $('#obIni').focus(); } }
      if (ob.step === 2 && ob.wk.size >= 7) return toast('Keep at least one working day');
      ob.step++; draw();
    };
    if ($('#obRestore')) $('#obRestore').onclick = () => { closeModal(); restore(); };
    if ($('#obDrive')) $('#obDrive').onclick = () => { closeModal(); driveConnect(true, onboarding); };
    if ($('#obGo')) $('#obGo').onclick = () => {
      keep();
      st().name = ob.name; st().initial = ob.ini; if (st().initial) reapplyInitial();
      st().weeklyHours = ob.w; st().weekend = [...ob.wk].sort();
      st().leaveCL = ob.cl; st().leaveML = ob.ml; st().leaveStart = ob.ls;
      for (let d = 0; d < 7; d++) st().schedule[d] = [ob.os, ob.oe];
      save(); closeModal(); render();
      toast('All set ✓ Next: upload your class routine in Classes', 3500);
      if (isNative) permissionsScreen(true); else scheduleAll();
    };
    setTimeout(() => { const n = $('#obName'); if (n && !n.value) n.focus(); }, 300);
  };
  draw();
}

// ---------------- Boot ----------------
async function boot() {
  try { if (localStorage.getItem(KEY)) splash(); } catch { }
  await restoreFromMirror();
  const newInstall = !localStorage.getItem(KEY), firstRun = newInstall || !!S.meta.firstGuide;
  applyTheme(); render();
  if (firstRun) { if (newInstall) S.meta.seenChangelog = CHANGELOG[CHANGELOG.length - 1].id; S.meta.firstGuide = true; save(); firstGuide(); }
  else setTimeout(() => { if ($('#modal').classList.contains('hidden')) showWhatsNew(); }, 900);
  if (isNative) {
    autoCheckUpdate(true).then(() => promptUpdateWhenFree()).catch(() => { });
    await setupChannels();
    if (!firstRun && !S.meta.permsShown) { const ps = await permState(); if (!(ps.notif && ps.exact && ps.battery)) setTimeout(() => { if ($('#modal').classList.contains('hidden')) permissionsScreen(true); }, 1500); else { S.meta.permsShown = true; save(); } }
    if (firstRun) { /* permissions asked after onboarding */ } else scheduleAll();
    autoBackup(false); syncNative();
    if (AppP) {
      AppP.addListener('appStateChange', async s => {
        if (!s.isActive) { scheduleMonthSummary(); scheduleWeekSummary(); return; }
        render(); scheduleAll(); autoBackup(false); autoCheckUpdate(false); syncNative();
        if (waitingInstallPerm && NT) { const c = await safe(() => NT.canInstall()); if (c && c.allowed) { waitingInstallPerm = false; doUpdate(); } }
      });
      if (LN) LN.addListener('localNotificationActionPerformed', onNotifAction);
      AppP.addListener('appUrlOpen', e => handleDeep(e && e.url));
      safe(() => AppP.getLaunchUrl()).then(r => { if (r && r.url) setTimeout(() => handleDeep(r.url), 700); });
      AppP.addListener('backButton', () => {
        if ($('#tourOv')) return endTour();
        if (exitFull()) return;
        if (!$('#modal').classList.contains('hidden')) return closeModal();
        if (tab === 'settings' && setQ) return setClear();
        if (tab !== 'home') return go('home');
        AppP.minimizeApp();
      });
    }
  }
}
// ---------------- Tutorial: step-by-step guided tours ----------------
const parentOf = sel => () => { const e = $(sel); return e ? e.parentElement : null; };
const TOURS = [
  { id: 'home', icon: '⏱', title: 'Today', steps: [
    { sel: '#punchBtn', text: 'Tap <b>Punch In</b> when you reach office. Tap again to <b>Punch Out</b> when you leave.' },
    { sel: '.ring-wrap', text: 'The timer shows how long you have been in office today. It keeps running even if the app is closed — also in the notification bar.' },
    { sel: '#dlLeftBox', text: 'Inside the ring: the big number is time <b>done</b> today; <b>left</b> = how much more you need, <b>extra</b> = more than needed. The line below says when you will be complete.' },
    { sel: '#needHint', text: 'One line shows what is left for the period. Tap it to open and choose <b>Today, Week, 10 days or Month</b> — office counts 6h per working day; the timer follows the average you choose.' },
    { sel: '#stSel', text: 'On leave or holiday? Tap <b>🏢 Working ▾</b> and choose <b>Casual / Medical / Other Leave or Holiday</b>, then <b>Submit</b>. The number shows how many leaves are left this year.' },
    { sel: '.todaycard', text: '<b>Next up</b> shows your next class, duty or reminder. Tap <b>Today</b> for all of today (CR/ACR call buttons too) and <b>Upcoming</b> for the next 2 weeks.' },
    { sel: '#balCard', text: '<b>Hours</b>: choose Today / Week / 10 days / Month once — you see the progress bar, done vs needed so far, your average and what you need per day. <b>Show all periods</b> opens every bar together.' },
    { sel: () => $('[data-act=noteEdit]') || $('#note'), text: 'Tap <b>📝 Note</b> to write something about the day. <b>✎ In</b> next to it edits your punch times.' },
    { sel: '#tbExtra [data-act=homeView]', text: 'Tap <b>Next day</b> to see tomorrow: office time, classes and duties. You also get one summary at 9 PM.' }] },
  { id: 'history', icon: '📆', title: 'Days & Report', steps: [
    { sel: '.cal', text: 'Your month at a glance. Each day shows the hours worked, leave, holiday or weekend.' },
    { sel: () => $('.cal .d:not(.out)'), text: 'Tap any day to <b>edit</b> punch times, mark leave/holiday or write a note.' },
    { sel: parentOf('[data-act=histPrev]'), text: 'Go to the <b>previous or next month</b> here.' },
    { sel: '[data-act=holidays]', text: 'Add the <b>holiday list</b> from the academic calendar — those days need no punch.' },
    { sel: parentOf('[data-act=repKind]'), text: 'Choose <b>week, month, a block or your own range</b> to see hours in office and balance.' },
    { sel: () => $('.stat'), text: 'Hours in office, hours needed and your balance (+ ahead / − behind) for that range.' },
    { sel: '[data-act=exportCsv]', text: 'Export the report as a <b>CSV</b> file (opens in Excel).' }] },
  { id: 'classes', icon: '📚', title: 'Classes', steps: [
    { sel: '.listjump', text: 'Go straight to the <b>Teacher list</b> or the <b>CR / ACR list</b>. The same two buttons are in Exam Duty.' },
    { sel: '[data-act=uploadPdf]', text: 'Upload the <b>official routine PDF</b>. Your classes come automatically and you get alerts 5 & 2 min before each class.' },
    { sel: '[data-act=toggleEdit][data-k=classes]', text: 'Found a mistake or no PDF? Tap <b>Edit manually</b> to add, change or delete classes, teachers and CR/ACR.' },
    { sel: '[data-act=calAdd]', text: 'Add all your classes to the phone <b>Calendar</b>.' },
    { sel: '[data-act=saveCRs]', text: 'Save your <b>CR/ACR</b> numbers to Contacts in one tap.' },
    { sel: '[data-act=addPerson]', text: 'Add a teacher or CR/ACR yourself with <b>＋ Add</b>.' }] },
  { id: 'duty', icon: '📝', title: 'Exam Duty', steps: [
    { sel: () => $('[data-act=dutyUpload]'), text: 'Upload the <b>official invigilator list</b> (PDF or Excel). Your duties are found by your initial.' },
    { sel: parentOf('[data-act=dutyView]'), text: 'See <b>My duties</b>, duties <b>By date</b>, <b>Search</b>, the CI list and teachers.' },
    { sel: () => $('[data-act=toggleEdit][data-k=duty]') || $('[data-act=addDutyManual]'), text: 'Add or fix a duty yourself with <b>Edit manually</b>.' },
    { sel: '[data-act=dutyCal]', text: 'Add your duties to Calendar. Reminders come at 9 PM the day before, 1 hour, 15 min and 1 min before.' }] },
  { id: 'reminders', icon: '🔔', title: 'Remind', steps: [
    { sel: '[data-act=addRem]', text: 'Add a <b>reminder</b> with a note. You get a notification 1 day before and 5 min before.' },
    { sel: () => $('[data-act=editRem]'), text: 'Tap a reminder to change it, or mark it <b>done</b>.' }] },
  { id: 'settings', icon: '⚙️', title: 'Settings', steps: [
    { sel: '[data-act=pinWidget]', text: 'Add the <b>Punch widget</b> to your home screen. Long-press the app icon for Punch / Add note / Tomorrow.' },
    { sel: '[data-act=backup]', text: '<b>Backup</b> saves all your data to a file. A daily auto-backup also runs at 11 PM.' },
    { sel: '[data-act=importOther]', text: 'Bring old data from another app (Work Log etc.) with <b>Import</b>.' },
    { sel: '[data-lv=leaveCL]', text: 'Set how many <b>CL / ML</b> you get per year.' },
    { sel: parentOf('[data-act=payPreset]'), text: 'Set your <b>pay period</b> and <b>blocks</b> (default 26 → 25, blocks 26–05, 06–15, 16–25).' }] },
];
function tutorialMenu() {
  openModal(`<h2>❓ How to use FacultyDay</h2><p class="muted small" style="margin-top:0">Pick a topic — the app shows you where to tap, step by step.</p>
    <div class="list">${TOURS.filter(t => t.id !== 'duty' || st().invigOn).map(t => `<button class="li" data-tour="${t.id}" style="width:100%;text-align:left;background:none;border:0;color:inherit;font:inherit;cursor:pointer"><div class="avatar">${t.icon}</div><div class="grow"><b>${t.title}</b><div class="muted small">${t.steps.length} steps</div></div><span class="muted">›</span></button>`).join('')}</div>
    <div class="muted small" style="margin:12px 0 6px">Full guide with pictures (PDF)</div>${GUIDE_BTNS}
    <button class="btn block" id="tmClose" style="margin-top:10px">Close</button>`);
  $('#tmClose').onclick = closeModal;
  $$('#sheet [data-tour]').forEach(b => b.onclick = () => { const t = TOURS.find(x => x.id === b.dataset.tour); closeModal(); if (tab !== t.id) { if (t.id === 'home') homeView = 'today'; go(t.id); } setTimeout(() => runTour(t), 300); });
}
function runTour(t) {
  let i = 0; endTour();
  const ov = document.createElement('div'); ov.id = 'tourOv'; ov.innerHTML = '<div class="tour-hole"></div><div class="tour-finger">👆</div><div class="tour-tip"></div>';
  document.body.appendChild(ov);
  const hole = ov.querySelector('.tour-hole'), tip = ov.querySelector('.tour-tip'), fing = ov.querySelector('.tour-finger');
  const show = async () => {
    const s = t.steps[i];
    let el = typeof s.sel === 'function' ? s.sel() : $(s.sel);
    if (el && el.closest) { const fc = el.closest('.card.cz.closed'); if (fc) fc.classList.remove('closed'); }   // open a folded card for the tour
    if (el && el.closest && el.closest('#needHint') && !st().hintOpen) { st().hintOpen = true; tick._p = 0; tick(true); el = typeof s.sel === 'function' ? s.sel() : $(s.sel); }
    if (el && el.offsetParent === null) el = null;
    if (el) { el.scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 300)); }
    const vw = innerWidth, vh = innerHeight;
    tip.innerHTML = `<div class="tour-head small muted"><span>${t.icon} ${t.title} · ${i + 1}/${t.steps.length}</span><button data-tb="guide">📖 Full guide (PDF)</button></div><div>${s.text}</div>${el ? '' : '<div class="muted small" style="margin-top:6px">(This part shows after you upload or add something.)</div>'}
      <div class="row" style="gap:8px;margin-top:12px"><button class="btn sm" data-tb="skip">Close</button><button class="btn sm" data-tb="all">All tabs</button><span class="grow"></span>${i ? '<button class="btn sm" data-tb="back">Back</button>' : ''}<button class="btn sm primary" data-tb="next">${i === t.steps.length - 1 ? 'Done' : 'Next'}</button></div>`;
    if (el) {
      const r = el.getBoundingClientRect(), p = 6;
      Object.assign(hole.style, { display: 'block', left: (r.left - p) + 'px', top: (r.top - p) + 'px', width: (r.width + 2 * p) + 'px', height: (r.height + 2 * p) + 'px' });
      Object.assign(fing.style, { display: 'block', left: (r.left + r.width / 2 - 14) + 'px', top: Math.min(vh - 60, r.bottom - 6) + 'px' });
      tip.style.top = ''; tip.style.bottom = '';
      if (r.bottom + 200 < vh) tip.style.top = Math.min(vh - 180, r.bottom + 46) + 'px'; else tip.style.bottom = Math.max(10, vh - r.top + 14) + 'px';
    } else {
      Object.assign(hole.style, { display: 'block', left: vw / 2 + 'px', top: vh / 2 + 'px', width: '0px', height: '0px' }); fing.style.display = 'none';
      tip.style.bottom = ''; tip.style.top = (vh / 2 - 90) + 'px';
    }
  };
  ov.onclick = e => { const b = e.target.closest('[data-tb]'); if (!b) return; const a = b.dataset.tb;
    if (a === 'skip') return endTour(); if (a === 'all') { endTour(); return tutorialMenu(); } if (a === 'guide') { endTour(); return guideMenu(); } if (a === 'back') { i = Math.max(0, i - 1); return show(); }
    if (i >= t.steps.length - 1) { endTour(); return toast('✅ Tutorial done'); } i++; show(); };
  show();
}
function endTour() { const o = $('#tourOv'); if (o) o.remove(); }
document.addEventListener('click', e => {
  if (!(e.target.closest && e.target.closest('#helpBtn'))) return;
  if (!S.meta.helpSeen) { S.meta.helpSeen = true; save(); $('#helpBtn').classList.remove('pulse'); }
  if (tab === 'home' && homeView === 'next') homeView = 'today', renderHome();
  if (tab === 'settings' && setQ) setClear();
  const t = TOURS.find(x => x.id === tab); t ? runTour(t) : tutorialMenu();
});
function updHelpBtn() { const b = $('#helpBtn'); if (!b) return; b.classList.toggle('hidden', st().showHelp === false); b.classList.toggle('pulse', !S.meta.helpSeen); }
boot();

// expose for debugging / tests
window.OTT = { get S() { return S; }, permissionsScreen, summarize, cycleOf, weekOf, segOf, segsOf, dailyMin, normalize, needTodayMin, targetMin, workedMin, creditMin, leaveYearOf, leaveInfo, daysInfo, hm, dkey, setState: d => { S = normalize(d); save(); render(); } };
