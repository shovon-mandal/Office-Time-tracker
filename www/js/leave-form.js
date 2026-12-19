// NUBTK "Leave Application Form" — A4, filled from the app, as PDF (jsPDF) or Word (.docx).
// Layout follows the official printed form (header, fields, types of leave, signatures,
// leave balance position table and the notes).

export const NOTES = [
  [['Leave is not a matter of right, it is rather a privilege. '], ['In fact, leave is earned by duty only i.e. one has to accrue leave against his/her duty rendered to NUBTK.', 'bu'], [' When exigencies of university services are so required, discretion to refuse or revoke leave of any description is reserved to the authorities empowered to grant it.']],
  [['An employee who has served the University for at least 01 (one) year will be entitled to enjoy 10 (ten) days casual leave with pay in a calendar year but not more than 03 (three) days at a time. If taken more than 03 (three) days leave, then additional leave will be counted as leave without pay. Additional leave, in no case, will be adjusted with any other leave.']],
  [['The request for leave must reach the Registrar Office at least 03 (three) days ahead of the scheduled leave. '], ['Leave will start after being duly approved by the authority.', 'bu']],
  [['Casual leave or for that matter, any leave can not be taken keeping a closed holiday or optional holiday in between. If such holiday falls between 02 (two) days of any leave, it should also be counted as leave of that category.']],
  [['An employee is entitled to enjoy '], ['10 (ten) days Medical Leave in a calendar year', 'b'], ['. '], ['Medical leave application to be supported with medical certificate from a recognized medical practitioner/hospital.', 'u']],
  [['A regular employee, who has served the university '], ['for 3 (three) years', 'b'], [' and after confirmation of service can enjoy earned leave of 11 days per year. '], ['Earned leave', 'b'], [' shall be accumulated for the following year.']],
  [['To '], ['amend', 'b'], [' or '], ['cancel', 'b'], [' a leave application, a fresh application in prescribed form and clearly marked as '], ['“Amended Application”', 'b'], [' is to be submitted.']],
];
const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
export const daysWords = n => `${n <= 20 ? WORDS[n] : n < 30 ? 'Twenty-' + WORDS[n - 20].toLowerCase() : n === 30 ? 'Thirty' : String(n)} (${String(n).padStart(2, '0')})`;

// ---------------- PDF ----------------
const BLUE_FILL = [217, 217, 217], BLUE_LINE = [0, 0, 0], GREY_FILL = [191, 191, 191];
function titleBox(doc, text, cx, y, w, h, fill, font = 'times', size = 14, spacing = 0.6) {
  doc.setFillColor(80, 80, 80); doc.rect(cx - w / 2 + 1.2, y + 1.2, w, h, 'F');               // shadow
  doc.setFillColor(...fill); doc.setDrawColor(...BLUE_LINE); doc.setLineWidth(0.5); doc.rect(cx - w / 2, y, w, h, 'FD');
  doc.setFont(font, 'bold'); doc.setFontSize(size); doc.setTextColor(0);
  const tw = doc.getTextWidth(text) + spacing * (text.length - 1);
  doc.text(text, cx - tw / 2, y + h / 2 + size * 0.13, { charSpace: spacing });
}
function dotted(doc, x1, x2, y, f = ['helvetica', 'bold', 11]) {
  doc.setFont(f[0], f[1]); doc.setFontSize(f[2]); doc.setTextColor(60);
  const dw = doc.getTextWidth('.'), n = Math.max(0, Math.floor((x2 - x1) / dw));
  doc.text('.'.repeat(n), x1, y); doc.setTextColor(0);
}
function field(doc, label, x, y, lineTo, value) {
  doc.setFont('times', 'bold'); doc.setFontSize(12); doc.setTextColor(0);
  doc.text(label, x, y); const x1 = x + doc.getTextWidth(label) + 0.8;
  dotted(doc, x1, lineTo, y + 0.6);
  if (value) { doc.setFont('times', 'normal'); doc.setFontSize(12); doc.setTextColor(0, 0, 0); doc.text(String(value), x1 + 3, y - 1, { maxWidth: lineTo - x1 - 3 }); doc.setTextColor(0); }
}
function checkbox(doc, x, y, on) {
  doc.setFillColor(70, 70, 70); doc.rect(x + 0.6, y - 3.1, 3.3, 3.3, 'F');
  doc.setFillColor(255, 255, 255); doc.setDrawColor(0); doc.setLineWidth(0.35); doc.rect(x, y - 3.7, 3.3, 3.3, 'FD');
  if (on) { doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.7); doc.line(x + 0.5, y - 2.1, x + 1.4, y - 0.9); doc.line(x + 1.4, y - 0.9, x + 3.9, y - 4.6); doc.setLineWidth(0.2); doc.setDrawColor(0); }
}
// paragraph with bold / underlined parts
function rich(doc, segs, x, y, w, size, lh) {
  const words = []; segs.forEach(([t, st = '']) => t.split(/(\s+)/).forEach(p => { if (p) words.push({ t: p, b: st.includes('b'), u: st.includes('u') }); }));
  let cx = x, cy = y;
  const font = wd => { doc.setFont('times', wd.b ? 'bold' : 'normal'); doc.setFontSize(size); };
  // justify each full line
  let line = [];
  const flush = (last) => {
    while (line.length && /^\s+$/.test(line[line.length - 1].t)) line.pop();
    const widths = line.map(wd => { font(wd); return doc.getTextWidth(wd.t); }), total = widths.reduce((a, b) => a + b, 0);
    const gaps = line.filter(wd => /^\s+$/.test(wd.t)).length, extra = !last && gaps ? (w - total) / gaps : 0;
    let px = x; line.forEach((wd, i) => { font(wd); const ww = widths[i] + (/^\s+$/.test(wd.t) ? extra : 0); if (!/^\s+$/.test(wd.t)) doc.text(wd.t, px, cy); if (wd.u) { doc.setLineWidth(0.2); doc.line(px, cy + 0.6, px + ww, cy + 0.6); } px += ww; });
    line = []; cy += lh;
  };
  words.forEach(wd => { font(wd); const ww = doc.getTextWidth(wd.t); const cur = line.reduce((a, l) => { font(l); return a + doc.getTextWidth(l.t); }, 0);
    if (cur + ww > w && !/^\s+$/.test(wd.t)) flush(false); if (!line.length && /^\s+$/.test(wd.t)) return; line.push(wd); });
  if (line.length) flush(true);
  return cy;
}
export function leaveFormPDF(J, d, logoDataUrl) {
  const doc = new J.jsPDF({ unit: 'mm', format: 'a4' }), L = 20, R = 192;
  if (logoDataUrl) doc.addImage(logoDataUrl, 'JPEG', 22, 12, 166, 166 * 223 / 1682);
  titleBox(doc, `LEAVE APPLICATION FORM-${d.year}`, 105, 40, 116, 10, BLUE_FILL, 'times', 16, 0.35);
  field(doc, 'Name:', L, 64, 122, d.name); field(doc, 'ID:NUBTK', 124, 64, R, d.id);
  field(doc, 'Designation:', L, 73, 122, d.designation); field(doc, 'Dept.', 124, 73, R, d.dept);
  field(doc, 'Date Applied for:', L, 82, 122, d.dates); field(doc, 'Total day(s):', 124, 82, R, d.total);
  // types of leave
  doc.setFillColor(70, 70, 70); doc.rect(L + 1, 90, 36, 7.5, 'F'); doc.setFillColor(...GREY_FILL); doc.setDrawColor(...BLUE_LINE); doc.setLineWidth(0.5); doc.rect(L, 89, 36, 7.5, 'FD');
  doc.setFont('times', 'bold'); doc.setFontSize(12); doc.text('Types of Leave', L + 18, 94, { align: 'center' });
  const ty = 106; doc.setFont('times', 'bold'); doc.setFontSize(13);
  checkbox(doc, L + 2, ty, d.type === 'cl'); doc.text('Casual leave', L + 7.5, ty);
  checkbox(doc, 84, ty, d.type === 'ml'); doc.text('Medical leave', 89.5, ty);
  checkbox(doc, 140, ty, d.type === 'ol'); doc.text('Others', 145.5, ty);
  checkbox(doc, L + 2, 116, false); doc.setFont('times', 'normal'); doc.setFontSize(13); doc.text('Reason:', L + 7.5, 116);
  dotted(doc, L + 23, R - 10, 116.6, ['times', 'normal', 13]);
  if (d.reason) { doc.setFont('times', 'normal'); doc.setFontSize(13); doc.setTextColor(0, 0, 0); doc.text(d.reason, L + 26, 115, { maxWidth: R - L - 40 }); doc.setTextColor(0); }
  // signatures
  doc.setFont('times', 'normal'); doc.setFontSize(11);
  doc.text('Recommended by:', 70, 129); doc.text('Department', 70, 135); doc.text('Recommended by HRD:', 112, 129); doc.text('Approved by:', 160, 129);
  doc.setLineWidth(0.3); doc.line(68, 150, 104, 150); doc.line(112, 150, 148, 150); doc.line(156, 150, 192, 150);
  doc.line(L, 154, 58, 154); doc.setFont('times', 'normal'); doc.setFontSize(11); doc.text('Signature of Applicant', L + 1, 159); doc.text(`Date: ${d.appDate || ''}`, L + 1, 165);
  // leave balance position
  titleBox(doc, 'LEAVE BALANCE POSITION', 105, 169, 96, 8, BLUE_FILL, 'times', 13, 0.5);
  doc.setFont('times', 'normal'); doc.setFontSize(11); doc.text('[This part is for office use and should be filled up before leave is granted]', 105, 184.5, { align: 'center' });
  const B = d.balance || {}, v = (k, c) => (B[k] && B[k][c] != null ? String(B[k][c]) : '');
  doc.autoTable({ startY: 187.5, margin: { left: L }, tableWidth: 118, theme: 'grid',
    head: [['Title', 'Casual Leave', 'Medical Leave', 'Earned Leave']],
    body: [['Total Leave for current Year', v('total', 'cl'), v('total', 'ml'), ''], ['Leave already availed', v('availed', 'cl'), v('availed', 'ml'), ''], ['Balance', v('bal', 'cl'), v('bal', 'ml'), ''], ['Leave applied for', v('applied', 'cl'), v('applied', 'ml'), ''], ['Net Balance', v('net', 'cl'), v('net', 'ml'), '']],
    styles: { font: 'times', fontSize: 10, cellPadding: 0.9, lineColor: [0, 0, 0], lineWidth: 0.25, textColor: 0, halign: 'center' },
    headStyles: { fillColor: BLUE_FILL, textColor: 0, fontStyle: 'bold', fontSize: 8, halign: 'center' },
    columnStyles: { 0: { cellWidth: 46, halign: 'left', fontStyle: 'bold' } },
    didParseCell: h => { if (h.section === 'body' && h.row.index === 4) h.cell.styles.fillColor = BLUE_FILL; } });
  doc.setFont('times', 'bold'); doc.setFontSize(10); doc.text('Authourized Signature', 165, 206.5, { align: 'center' }); doc.setFont('times', 'normal'); doc.text('Human Resources Department', 165, 211.5, { align: 'center' });
  // notes
  let y = doc.lastAutoTable.finalY + 4.5; doc.setFont('times', 'normal'); doc.setFontSize(11); doc.text('Note:', L, y); y += 4.6;
  NOTES.forEach((segs, i) => { doc.setFont('times', i === 2 ? 'bold' : 'normal'); doc.setFontSize(9); doc.text(String(i + 1).padStart(2, '0') + '.', L + 6, y); y = rich(doc, segs.map(([t, st]) => [t.replace(/[“”]/g, '"'), st]), L + 13, y, R - L - 13, 9, 3.45) + 0.9; });
  return doc.output('datauristring').split(',')[1];
}

// ---------------- Word (.docx) ----------------
const X = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const run = (t, o = {}) => `<w:r><w:rPr><w:rFonts w:ascii="${o.f || 'Sylfaen'}" w:hAnsi="${o.f || 'Sylfaen'}" w:cs="${o.f || 'Sylfaen'}"/>${o.b ? '<w:b/>' : ''}${o.u ? '<w:u w:val="single"/>' : ''}${o.c ? `<w:color w:val="${o.c}"/>` : ''}<w:sz w:val="${o.sz || 22}"/>${o.sp ? `<w:spacing w:val="${o.sp}"/>` : ''}</w:rPr><w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
const para = (runs, o = {}) => `<w:p><w:pPr>${o.jc ? `<w:jc w:val="${o.jc}"/>` : ''}<w:spacing w:before="${o.before || 0}" w:after="${o.after || 0}" w:line="${o.line || 240}" w:lineRule="auto"/>${o.ind ? `<w:ind w:left="${o.ind}" w:hanging="${o.hang || 0}"/>` : ''}${o.tabs ? `<w:tabs>${o.tabs}</w:tabs>` : ''}</w:pPr>${runs}</w:p>`;
const tabDots = pos => `<w:tab w:val="left" w:leader="dot" w:pos="${pos}"/>`;
const cellXml = (w, inner, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ''}${o.nob ? '<w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders>' : ''}<w:vAlign w:val="${o.va || 'center'}"/></w:tcPr>${inner}</w:tc>`;
function boxTitle(text, w, fill, font, sz, sp) {
  return `<w:tbl><w:tblPr><w:tblW w:w="${w}" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders><w:top w:val="single" w:sz="12" w:color="000000"/><w:left w:val="single" w:sz="12" w:color="000000"/><w:bottom w:val="thickThinMediumGap" w:sz="24" w:color="404040"/><w:right w:val="thickThinMediumGap" w:sz="24" w:color="404040"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="${w}"/></w:tblGrid><w:tr>${cellXml(w, para(run(text, { f: font, b: 1, sz, sp }), { jc: 'center', before: 40, after: 40 }), { fill })}</w:tr></w:tbl>`;
}
const DOTTAB = '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:b/><w:sz w:val="22"/></w:rPr><w:tab/></w:r>';
function fieldsRow(l1, v1, l2, v2) {
  const val = v => run(v ? '  ' + v + '  ' : '', { f: 'Times New Roman', sz: 24, c: '000000' });
  return para(`${run(l1, { b: 1, sz: 24 })}${val(v1)}${DOTTAB}${run(l2, { b: 1, sz: 24 })}${val(v2)}${DOTTAB}`, { before: 130, after: 0, tabs: tabDots(5900) + tabDots(9800) });
}
export function leaveFormDocx(d, logoB64) {
  const box = on => run(on ? '☑' : '☐', { f: 'Segoe UI Symbol', sz: 26, b: 1, c: on ? '000000' : '000000' });
  const B = d.balance || {}, v = (k, c) => (B[k] && B[k][c] != null ? String(B[k][c]) : '');
  const tblRow = (cells, o = {}) => `<w:tr>${cells.map((c, i) => cellXml([2650, 1450, 1450, 1450][i], para(run(c, { f: 'Times New Roman', sz: o.head ? 16 : 20, b: o.head || i === 0 }), { jc: i ? 'center' : 'left' }), { fill: o.fill })).join('')}</w:tr>`;
  const bal = `<w:tbl><w:tblPr><w:tblW w:w="7000" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="6"/><w:left w:val="single" w:sz="6"/><w:bottom w:val="single" w:sz="6"/><w:right w:val="single" w:sz="6"/><w:insideH w:val="single" w:sz="6"/><w:insideV w:val="single" w:sz="6"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="2650"/><w:gridCol w:w="1450"/><w:gridCol w:w="1450"/><w:gridCol w:w="1450"/></w:tblGrid>
    ${tblRow(['Title', 'Casual Leave', 'Medical Leave', 'Earned Leave'], { head: 1, fill: 'D9D9D9' })}
    ${tblRow(['Total Leave for current Year', v('total', 'cl'), v('total', 'ml'), ''])}${tblRow(['Leave already availed', v('availed', 'cl'), v('availed', 'ml'), ''])}
    ${tblRow(['Balance', v('bal', 'cl'), v('bal', 'ml'), ''])}${tblRow(['Leave applied for', v('applied', 'cl'), v('applied', 'ml'), ''])}${tblRow(['Net Balance', v('net', 'cl'), v('net', 'ml'), ''], { fill: 'D9D9D9' })}</w:tbl>`;
  const outer = `<w:tbl><w:tblPr><w:tblW w:w="9900" w:type="dxa"/><w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="7200"/><w:gridCol w:w="2700"/></w:tblGrid><w:tr>
    ${cellXml(7200, bal + para(''), { nob: 1 })}${cellXml(2700, para(run('Authourized Signature', { f: 'Times New Roman', b: 1, sz: 20 }), { jc: 'center' }) + para(run('Human Resources Department', { f: 'Times New Roman', sz: 20 }), { jc: 'center' }), { nob: 1 })}</w:tr></w:tbl>`;
  const sigCell = (w, top, lines) => cellXml(w, top.map(t => para(run(t, { sz: 22 }), { after: 40 })).join('') + para('', { before: 380 }) + para(run(lines, { sz: 20 })), { nob: 1, va: 'top' });
  const sig = `<w:tbl><w:tblPr><w:tblW w:w="9900" w:type="dxa"/><w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="2500"/><w:gridCol w:w="2300"/><w:gridCol w:w="2900"/><w:gridCol w:w="2200"/></w:tblGrid><w:tr>
    ${cellXml(2500, para('', { before: 650 }) + para(run('____________________', { sz: 20 })) + para(run('Signature of Applicant', { f: 'Times New Roman', sz: 22 })) + para(run(`Date: ${d.appDate || ''}`, { f: 'Times New Roman', sz: 22 })), { nob: 1, va: 'top' })}
    ${sigCell(2300, ['Recommended by:', 'Department'], '_________________')}${sigCell(2900, ['Recommended by HRD:', ''], '_________________')}${sigCell(2200, ['Approved by:', ''], '________________')}</w:tr></w:tbl>`;
  const notes = NOTES.map((segs, i) => para(run(String(i + 1).padStart(2, '0') + '.', { f: 'Times New Roman', sz: 18, b: i === 2 }) + '<w:r><w:tab/></w:r>' + segs.map(([t, s = '']) => run(t, { f: 'Times New Roman', sz: 18, b: s.includes('b'), u: s.includes('u') })).join(''), { jc: 'both', ind: 900, hang: 400, after: 20 })).join('');
  const body = `${logoB64 ? para(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="5940000" cy="787500"/><wp:docPr id="1" name="Logo"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="logo.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5940000" cy="787500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, { jc: 'center', after: 200 }) : ''}
    ${boxTitle(`LEAVE APPLICATION FORM-${d.year}`, 7000, 'D9D9D9', 'Palatino Linotype', 32, 20)}
    ${para('', { after: 120 })}
    ${fieldsRow('Name:', d.name, 'ID:NUBTK', d.id)}${fieldsRow('Designation:', d.designation, 'Dept.', d.dept)}${fieldsRow('Date Applied for:', d.dates, 'Total day(s):', d.total)}
    ${para('', { after: 100 })}
    <w:tbl><w:tblPr><w:tblW w:w="2000" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="12" w:color="000000"/><w:left w:val="single" w:sz="12" w:color="000000"/><w:bottom w:val="thickThinMediumGap" w:sz="24" w:color="404040"/><w:right w:val="thickThinMediumGap" w:sz="24" w:color="404040"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${cellXml(2000, para(run('Types of Leave', { f: 'Times New Roman', b: 1, sz: 24 }), { jc: 'center', before: 30, after: 30 }), { fill: 'BFBFBF' })}</w:tr></w:tbl>
    ${para(`${(d.boxText ? run(d.boxText.cl, { f: 'Times New Roman', sz: 24, b: 1 }) : box(d.type === 'cl'))}${run(' Casual leave', { b: 1, sz: 26 })}<w:r><w:tab/></w:r>${(d.boxText ? run(d.boxText.ml, { f: 'Times New Roman', sz: 24, b: 1 }) : box(d.type === 'ml'))}${run(' Medical leave', { b: 1, sz: 26 })}<w:r><w:tab/></w:r>${(d.boxText ? run(d.boxText.ol, { f: 'Times New Roman', sz: 24, b: 1 }) : box(d.type === 'ol'))}${run(' Others', { b: 1, sz: 26 })}`, { before: 240, tabs: '<w:tab w:val="left" w:pos="3700"/><w:tab w:val="left" w:pos="6900"/>' })}
    ${para(`${box(false)}${run(' Reason: ', { sz: 26 })}${run(d.reason ? '  ' + d.reason + '  ' : '', { f: 'Times New Roman', sz: 26, c: '000000' })}<w:r><w:rPr><w:rFonts w:ascii="Sylfaen" w:hAnsi="Sylfaen" w:cs="Sylfaen"/><w:sz w:val="26"/></w:rPr><w:tab/></w:r>`, { before: 200, tabs: tabDots(8800) })}
    ${para('', { after: 120 })}${sig}${para('', { after: 120 })}
    ${boxTitle('LEAVE BALANCE POSITION', 5000, 'D9D9D9', 'Times New Roman', 26, 20)}
    ${para(run('[This part is for office use and should be filled up before leave is granted]', { sz: 22 }), { jc: 'center', before: 120, after: 60 })}
    ${outer}
    ${para(run('Note:', { sz: 22 }), { before: 60, after: 60 })}${notes}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="700" w:right="1000" w:bottom="600" w:left="1000" w:header="300" w:footer="300" w:gutter="0"/></w:sectPr>`;
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}</w:body></w:document>`;
  const enc = s => new TextEncoder().encode(s);
  const files = [
    ['[Content_Types].xml', enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')],
    ['_rels/.rels', enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')],
    ['word/_rels/document.xml.rels', enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${logoB64 ? '<Relationship Id="rLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.jpg"/>' : ''}</Relationships>`)],
    ['word/document.xml', enc(docXml)],
  ];
  if (logoB64) { const bin = atob(logoB64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); files.push(['word/media/logo.jpg', u]); }
  return zipStore(files);
}
// minimal ZIP writer (stored, no compression) → base64
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zipStore(files) {
  const parts = [], central = []; let off = 0;
  const u16 = v => [v & 255, (v >>> 8) & 255], u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  files.forEach(([name, data]) => {
    const nb = new TextEncoder().encode(name), crc = crc32(data);
    const head = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0)];
    parts.push(new Uint8Array(head), nb, data);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nb);
    off += head.length + nb.length + data.length;
  });
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(off), ...u16(0)]);
  const all = [...parts, ...central, end], total = all.reduce((a, c) => a + c.length, 0), out = new Uint8Array(total); let p = 0; all.forEach(c => { out.set(c, p); p += c.length; });
  let s = ''; for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---------------- Custom Word template (.docx with {PLACEHOLDERS}) ----------------
const b64ToU8 = b => { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
async function inflateRaw(u) {
  const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(u); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}
// read every file of a .zip (stored or deflated)
export async function unzip(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength); let e = u.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a Word (.docx) file');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = [];
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
    const lnl = dv.getUint16(lo + 26, true), lxl = dv.getUint16(lo + 28, true), data = u.subarray(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + csize);
    out.push([name, method === 8 ? await inflateRaw(data) : method === 0 ? data.slice() : (() => { throw new Error('Unsupported zip'); })()]);
    p += 46 + nl + xl + cl;
  }
  return out;
}
export const TPL_KEYS = ['NAME', 'ID', 'DESIGNATION', 'DEPT', 'DATES', 'TOTAL', 'DAYS', 'TYPE', 'REASON', 'DATE', 'YEAR', 'CL', 'ML', 'OTHER'];
const isPart = n => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n);
const XE = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// replace {KEY} even when Word split it over several runs: the paragraph's text is joined into its first run
function fillXml(xml, vals) {
  return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, para => {
    const ts = [...para.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]; if (!ts.length) return para;
    const text = ts.map(m => m[1]).join('');
    if (!/\{\s*[A-Za-z]+\s*\}/.test(text)) return para;
    const un = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const nt = XE(un(text).replace(/\{\s*([A-Za-z]+)\s*\}/g, (m, k) => { k = k.toUpperCase(); return k in vals ? vals[k] : m; }));
    let i = 0; return para.replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g, () => i++ === 0 ? `<w:t xml:space="preserve">${nt}</w:t>` : '<w:t></w:t>');
  });
}
export async function tplScan(b64) {
  const files = await unzip(b64ToU8(b64)), found = new Set();
  if (!files.some(([n]) => n === 'word/document.xml')) throw new Error('Not a Word (.docx) file');
  files.filter(([n]) => isPart(n)).forEach(([, d]) => { const x = new TextDecoder().decode(d).replace(/<[^>]+>/g, ''); for (const m of x.matchAll(/\{\s*([A-Za-z]+)\s*\}/g)) if (TPL_KEYS.includes(m[1].toUpperCase())) found.add(m[1].toUpperCase()); });
  return [...found];
}
export async function fillTemplate(b64, d) {
  const on = t => d.type === t ? '☑' : '☐';
  const vals = { NAME: d.name, ID: d.id, DESIGNATION: d.designation, DEPT: d.dept, DATES: d.dates, TOTAL: d.total, DAYS: d.days == null ? '' : String(d.days), TYPE: d.typeName || '', REASON: d.reason, DATE: d.appDate, YEAR: d.year, CL: d.type === '' ? '☐' : on('cl'), ML: d.type === '' ? '☐' : on('ml'), OTHER: d.type === '' ? '☐' : on('ol') };
  const files = (await unzip(b64ToU8(b64))).map(([n, data]) => isPart(n) ? [n, new TextEncoder().encode(fillXml(new TextDecoder().decode(data), vals))] : [n, data]);
  return zipStore(files);
}
