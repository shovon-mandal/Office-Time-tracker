// copies pdf.js into www/vendor (run before cap sync)
import fs from 'fs';
fs.mkdirSync('www/vendor', { recursive: true });
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs'])
  fs.copyFileSync(`node_modules/pdfjs-dist/legacy/build/${f}`, `www/vendor/${f}`);
console.log('vendored pdf.js');
fs.copyFileSync('node_modules/@capacitor/core/dist/capacitor.js', 'www/vendor/capacitor.js');
for (const f of ['sql-wasm.js', 'sql-wasm.wasm']) fs.copyFileSync(`node_modules/sql.js/dist/${f}`, `www/vendor/${f}`);
fs.copyFileSync('node_modules/xlsx/dist/xlsx.full.min.js', 'www/vendor/xlsx.full.min.js');
fs.copyFileSync('node_modules/jspdf/dist/jspdf.umd.min.js', 'www/vendor/jspdf.umd.min.js');
fs.copyFileSync('node_modules/jspdf-autotable/dist/jspdf.plugin.autotable.min.js', 'www/vendor/jspdf.plugin.autotable.min.js');
fs.copyFileSync('node_modules/qrcode-generator/qrcode.js', 'www/vendor/qrcode.js');
console.log('vendored jspdf + qrcode');
