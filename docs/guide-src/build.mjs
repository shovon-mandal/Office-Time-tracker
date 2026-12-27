// Builds the two user-guide PDFs in docs/ from bn.html and en.html.   Run: npm install && npx playwright install chromium && npm run build   (or CHROMIUM=/path/to/chrome npm run build)
//
// Shorthand used in the .html files:
//   {1}                      red number, the same as on the picture
//   {p:ID}                   page number of the page with that id
//   {qr}                     QR code of the APK link      {apk} the link itself      {ver} app version of the guide
//   <shot img="NAME" cap="…">  picture img/NAME.jpg, cropped as listed in CROP
//   <page id="ID" title="…">…</page>   one A4 page (the build stops if the text does not fit)
//   <toc title="…" ids="a,b">          index lines for those pages
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath, pathToFileURL } from 'url';
const require = createRequire(import.meta.url), qrcode = require('qrcode-generator'), { chromium } = require('playwright');
const DIR = path.dirname(fileURLToPath(import.meta.url));

const VER = '1.1.91'; // app version the guide describes: change it with every guide update
const APK = 'https://github.com/shovon-mandal/Office-Time-tracker/releases/latest/download/FacultyDay.apk';
const LANGS = {
  bn: { out: 'FacultyDay-User-Guide-Bangla.pdf', index: 'সূচিপত্র', dl: 'FacultyDay APK download', num: n => String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]) },
  en: { out: 'FacultyDay-User-Guide-English.pdf', index: 'Index', dl: 'FacultyDay APK download', num: String },
};
// part of the picture to show: [top, bottom], 0 – 1 of its height. Not listed = whole picture.
const CROP = {
  'first-guide': [.37, 1], 'first-guide-full': [.355, 1], 'help-guide': [.43, .8],
  'settings-update': [0, .655], 'settings-search': [0, .435], 'setup-1': [.392, 1], 'setup-2': [.392, 1], 'setup-3': [.392, 1], permissions: [.324, 1], ring: [.203, .868], balance: [.504, .906],
  undo: [.662, 1], 'punch-again': [.662, 1], forgot: [.662, 1], 'edit-day': [.238, 1], 'holiday-today': [.242, .52], 'leave-today': [.06, .795], 'leave-mgmt': [.077, 1],
  'leave-form': [.077, 1], 'leave-preview': [.166, 1], holidays: [.077, 1], 'next-day': [0, .832], 'download-data': [.309, 1], 'routine-empty': [0, .906], routine: [0, .906],
  'add-class': [.392, 1], people: [.09, .91], 'class-buttons': [.058, .5], 'duty-empty': [0, .665], 'my-duties': [0, .925], 'teacher-profile': [.54, 1], 'duty-by-date': [0, .906], swap: [.592, 1],
  reminders: [0, .546], 'new-reminder': [.456, 1], notifications: [.078, .903], widget: [.088, .478], 'id-today': [0, .355], 'id-add': [.304, 1], 'id-view': [0, .666], 'id-edit': [.304, 1],
  'docs-today': [0, .355], 'docs-add': [.455, 1], 'docs-list': [.09, 1], 'docs-one': [.07, 1],
  backup: [.078, .905], 'drive-login': [.5, 1], 'drive-on': [.07, .7], 'drive-login-new': [.5, 1], 'drive-found': [.53, 1], 'job-settings': [.078, .904], schedule: [.078, .904], dark: [0, .827], guide: [0, .238],
};
const RATIO = 1688 / 780; // all pictures are 780 × 1688

const attr = (s, k) => (s.match(new RegExp(`\\b${k}="([^"]*)"`)) || [])[1];
const qr = () => { const q = qrcode(0, 'M'); q.addData(APK); q.make(); return `<span class="qr">${q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</span>`; };
const fontCss = ['inter', 'noto-sans-bengali'].flatMap(f => [400, 600, 700, 800].map(w => pathToFileURL(require.resolve(`@fontsource/${f}/${w}.css`)).href)).map(u => `<link rel="stylesheet" href="${u}">`).join('');

function render(lang) {
  const L = LANGS[lang], src = fs.readFileSync(path.join(DIR, lang + '.html'), 'utf8');
  const pages = [...src.matchAll(/<page ([^>]*)>([\s\S]*?)<\/page>/g)].map(m => ({ id: attr(m[1], 'id'), title: attr(m[1], 'title'), body: m[2] }));
  const at = id => { const i = pages.findIndex(p => p.id === id); if (i < 0) throw new Error(`${lang}: no page with id "${id}"`); return i; };
  const shots = [];
  const fill = s => s
    .replace(/<shot ((?:"[^"]*"|[^">])*)>/g, (_, a) => {
      const img = attr(a, 'img'), [t, b] = CROP[img] || [0, 1]; shots.push(img);
      if (!fs.existsSync(path.join(DIR, 'img', img + '.jpg'))) throw new Error(`no picture img/${img}.jpg`);
      return `<figure><div class="shot" style="aspect-ratio:1/${(b - t) * RATIO}"><img src="img/${img}.jpg" style="top:${-t / (b - t) * 100}%"></div><figcaption>${attr(a, 'cap') || ''}</figcaption></figure>`;
    })
    .replace(/<toc ([^>]*)>/g, (_, a) => `<div><h3>${attr(a, 'title')}</h3>${attr(a, 'ids').split(',').map(id => `<a href="#${id}"><span>${pages[at(id)].title}</span><i></i><b>${L.num(at(id) + 1)}</b></a>`).join('')}</div>`)
    .replace(/\{p:([\w-]+)\}/g, (_, id) => L.num(at(id) + 1))
    .replace(/\{(\d)\}/g, '<span class="n">$1</span>').replace(/\{qr\}/g, qr).replace(/\{apk\}/g, APK).replace(/\{ver\}/g, VER);
  const html = pages.map((p, i) => {
    const back = p.id === 'index' ? '' : `<a class="toindex" href="#index">☰ ${L.index}</a>`;
    if (p.id === 'cover') return `<div class="page cover" id="cover"><div style="float:right">${back}</div>${fill(p.body)}</div>`;
    return `<div class="page" id="${p.id}"><div class="head"><h1>${p.title}</h1>${back}</div>${fill(p.body)}
      <div class="foot"><a href="${p.id === 'index' ? '#cover' : '#index'}">${p.id === 'index' ? '↑ FacultyDay' : '← ' + L.index}</a><a href="${APK}">${L.dl}</a><span>${L.num(i + 1)}</span></div></div>`;
  }).join('\n');
  return { ids: pages.map(p => p.id), shots, html: `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>FacultyDay User Guide${lang === 'bn' ? ' (Bangla)' : ''}</title>${fontCss}<link rel="stylesheet" href="style.css"></head><body>${html}</body></html>` };
}

const made = Object.fromEntries(Object.keys(LANGS).map(l => [l, render(l)]));
for (const k of ['ids', 'shots']) if (made.bn[k].join() !== made.en[k].join()) throw new Error(`bn.html and en.html do not match (${k}):\n${made.bn[k]}\n${made.en[k]}`);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
try {
  for (const [lang, m] of Object.entries(made)) {
    const tmp = path.join(DIR, `.${lang}.tmp.html`); fs.writeFileSync(tmp, m.html);
    try {
      const pg = await browser.newPage(); await pg.goto(pathToFileURL(tmp).href, { waitUntil: 'networkidle' }); await pg.evaluate(() => document.fonts.ready);
      const over = await pg.evaluate(() => [...document.querySelectorAll('.page')].filter(p => {
        const f = p.querySelector('.foot'), limit = f ? f.getBoundingClientRect().top : p.getBoundingClientRect().bottom;
        return [...p.children].some(c => c !== f && c.getBoundingClientRect().bottom > limit);
      }).map(p => p.id));
      if (over.length) throw new Error(`${lang}: text does not fit on page: ${over.join(', ')}`);
      const out = path.join(DIR, '..', LANGS[lang].out);
      await pg.pdf({ path: out, preferCSSPageSize: true, printBackground: true, outline: true, tagged: true });
      console.log(LANGS[lang].out, m.ids.length, 'pages', (fs.statSync(out).size / 1e6).toFixed(1) + ' MB');
    } finally { fs.unlinkSync(tmp); }
  }
} finally { await browser.close(); }
