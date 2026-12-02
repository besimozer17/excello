// Excello PDF: indir (tablo → gerçek .pdf dosyası, yazdırma penceresi olmadan) ve aç (PDF'deki tablo → satır / sütun)
// - Yazma: her sayfa tuvale çizilir (renk, kenarlık, birleşik hücre, kaydırılmış metin, görsel, grafik), JPEG olarak PDF'e konur.
//   Türkçe harf / yazı tipi sorunu olmaz, kütüphane gerekmez. Her sayfada başlık satırı yinelenir, sayfa numarası yazılır,
//   geniş tablo otomatik yatay sayfaya geçer ve genişliğe sığdırılır. Tablonun kendisi PDF'e ek dosya (excello.json) olarak da
//   konur: Excello'da geri açılınca formüller, biçimler, birden çok sayfa birebir gelir.
// - Okuma: Excello'nun PDF'i → ekteki tablo. Başka PDF → pdf.js (vendor/pdfjs, Apache-2.0, yalnız metin konumları okunur)
//   ile satırlar (aynı yükseklikteki yazılar) ve sütunlar (bütün satırlarda boş kalan dikey aralıklar) bulunur; sayılar,
//   tarihler, para biçimleri CSV açılışındaki gibi tanınır. Taranmış (resim) PDF'te yazı yoktur: açıklamalı uyarı verilir.
(function (G) {
'use strict';
const FONT = '-apple-system, "Segoe UI", system-ui, Roboto, Arial, sans-serif';
const PAGE = { w: 794, h: 1123 };        // A4, 96 dpi piksel
const MARGIN = 38, FOOT = 20, DEF_W = 88, DEF_H = 26, SCALE = 2;
const enc = new TextEncoder();

// ======================= YAZMA =======================
// opts: { sheets: 'active' | 'all', rows?: [sayfa satırları, sırayla] (yalnız etkin sayfa: modern görünümdeki süzülmüş / sıralı liste), orient?: 'auto' | 'portrait' | 'landscape' }
async function write(wb, opts) {
  opts = opts || {};
  const list = opts.sheets === 'all' ? wb.sheets.map((_, i) => i) : [wb.active];
  const jobs = [];
  for (const si of list) { const L = layout(wb, si, si === wb.active ? opts.rows : null, opts.orient); if (L) jobs.push(L); }
  if (!jobs.length) throw new Error('Sayfada yazdırılacak bir şey yok (boş tablo)');
  const total = jobs.reduce((n, L) => n + L.pages.length, 0); let no = 0;
  const pages = [];
  for (const L of jobs) {
    const imgs = await loadImages(wb, L);
    for (const pg of L.pages) { no++; pages.push(await drawPage(wb, L, pg, imgs, no, total)); await new Promise(r => setTimeout(r, 0)); }
  }
  let attach = null;
  try { attach = await deflate(enc.encode(JSON.stringify(wb.toJSON()))); } catch (e) { console.warn('PDF eki yazılamadı', e); }
  return buildPDF(pages, wb.name || 'Excello', attach);
}

// sayfa düzeni: görünen sütunlar / satırlar, ölçek, yön, sayfalara bölme, yinelenen başlık satırları, grafikler
function layout(wb, si, onlyRows, orient) {
  const s = wb.sheets[si], X = G.XF;
  const g = wb.usedRange(si); let hasCell = false;
  for (const c of s.cells.values()) if (c && (c.v != null && c.v !== '' || c.f != null)) { hasCell = true; break; }
  const images = (s.images || []).filter(im => im && im.data);
  const charts = s.charts || [];
  if (!hasCell && !images.length && !charts.length) return null;
  if (!hasCell) { g.r2 = 0; g.c2 = 0; }
  // görseller tablonun dışında kalmasın
  for (const im of images) {
    g.c2 = Math.max(g.c2, im.col); let y = 0, r = im.row; const h = im.h > 0 ? im.h : DEF_H;
    while (y < h && r < im.row + 400) { y += s.rowH[r] || DEF_H; r++; } g.r2 = Math.max(g.r2, r - 1);
    let x = 0, c = im.col; const w = im.w > 0 ? im.w : DEF_W; while (x < w && c < im.col + 60) { x += s.colW[c] || DEF_W; c++; } g.c2 = Math.max(g.c2, c - 1);
  }
  const cols = []; for (let c = g.c1; c <= g.c2; c++) if (!s.hiddenC.has(c)) cols.push(c);
  let rows;
  if (onlyRows && onlyRows.length) rows = onlyRows.slice();
  else { rows = []; for (let r = g.r1; r <= g.r2; r++) if (!wb.isRowHidden(si, r)) rows.push(r); }
  if (!cols.length || !rows.length) return null;
  const cw = c => s.colW[c] || DEF_W, rh = r => s.rowH[r] || DEF_H;
  const W = cols.reduce((t, c) => t + cw(c), 0);
  const land = orient === 'landscape' || (orient !== 'portrait' && W > PAGE.w - MARGIN * 2 + 4);
  const pw = land ? PAGE.h : PAGE.w, ph = land ? PAGE.w : PAGE.h;
  const k = Math.min(1, (pw - MARGIN * 2) / W);
  const avail = (ph - MARGIN * 2 - FOOT) / k;
  // her sayfada yinelenecek başlık: dondurulmuş satırlar, yoksa ilk satır başlık gibiyse (en az iki metin hücresi, sayı yok)
  let rep = [];
  if (s.freezeR > 0) rep = rows.filter(r => r < s.freezeR);
  else {
    const r0 = rows[0]; let txt = 0, num = 0;
    for (const c of cols) { const v = wb.value(si, r0, c); if (typeof v === 'number') num++; else if (v != null && v !== '') txt++; }
    if (txt >= 2 && !num && rows.length > 2) rep = [r0];
  }
  const repH = rep.reduce((t, r) => t + rh(r), 0); if (repH > avail / 3) rep = [];
  const pages = []; let cur = [], h = 0;
  for (const r of rows) {
    const hh = Math.min(rh(r), avail - (rep.length ? repH : 0));
    if (cur.length > (pages.length ? rep.length : 0) && h + hh > avail) {
      pages.push({ rows: cur }); cur = rep.filter(x => x !== r).slice(); h = cur.reduce((t, x) => t + rh(x), 0);
    }
    cur.push(r); h += hh;
  }
  if (cur.length) pages.push({ rows: cur, h });
  // grafikler tablonun altına (sığmazsa yeni sayfaya)
  let y = 0;
  for (const ch of charts) {
    const w0 = ch.w || 480, h0 = ch.h || 300, kk = Math.min(1, (pw - MARGIN * 2) / k / w0, (avail - 10) / h0); const w = w0 * kk, hh = h0 * kk;
    let pg = pages[pages.length - 1]; if (pg.h == null) pg.h = (pg.rows || []).reduce((t, r) => t + rh(r), 0);
    y = pg.h + 16; if (y + hh > avail) { pg = { rows: [], h: 0 }; pages.push(pg); y = 0; }
    (pg.charts || (pg.charts = [])).push({ ch, x: 0, y, w, h: hh }); pg.h = y + hh;
  }
  return { si, s, cols, rows, rep, k, pw, ph, cw, rh, X, images, pages };
}

async function loadImages(wb, L) {
  const out = new Map();
  await Promise.all(L.images.map(im => new Promise(res => { const img = new Image(); img.onload = () => { out.set(im, img); res(); }; img.onerror = () => res(); img.src = im.data; })));
  return out;
}

function wrapLines(ctx, txt, maxW) {
  const out = [];
  for (const para of String(txt).split('\n')) {
    const words = para.split(' '); let line = '';
    for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = wd; } else line = t; }
    out.push(line);
  }
  return out;
}

async function drawPage(wb, L, pg, imgs, no, total) {
  const { si, s, cols, k, pw, ph, cw, rh } = L, X = G.XF;
  const cv = document.createElement('canvas'); cv.width = Math.round(pw * SCALE); cv.height = Math.round(ph * SCALE);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.scale(SCALE, SCALE);
  // alt bilgi
  ctx.font = `9px ${FONT}`; ctx.fillStyle = '#6b7280'; ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left'; ctx.fillText(((wb.name || 'Excello') + ' · ' + s.name).slice(0, 120), MARGIN, ph - MARGIN / 2 - 2);
  ctx.textAlign = 'right'; ctx.fillText('Sayfa ' + no + ' / ' + total, pw - MARGIN, ph - MARGIN / 2 - 2);
  ctx.save(); ctx.translate(MARGIN, MARGIN); ctx.scale(k, k);
  const availH = (ph - MARGIN * 2 - FOOT) / k, availW = (pw - MARGIN * 2) / k;
  ctx.beginPath(); ctx.rect(0, 0, availW, availH); ctx.clip();
  const rows = pg.rows || [];
  const xs = new Map(); let x = 0; for (const c of cols) { xs.set(c, x); x += cw(c); }
  const ys = new Map(); let y = 0; for (const r of rows) { ys.set(r, y); y += rh(r); }
  const rowSet = new Set(rows);
  // birleşik hücreler: sayfadaki ilk satırından çizilir
  const mOf = new Map(); for (const m of s.merges || []) for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) mOf.set(r * 100000 + c, m);
  const rects = [];   // { r, c, x, y, w, h, m }
  const done = new Set();
  for (const r of rows) for (const c of cols) {
    const m = mOf.get(r * 100000 + c);
    if (m) {
      if (done.has(m)) continue;
      // birleşimin bu sayfada görünen ilk satırı / sütunu
      const pr = rows.filter(rr => rr >= m.r1 && rr <= m.r2), pc = cols.filter(cc => cc >= m.c1 && cc <= m.c2);
      if (!pr.length || !pc.length) continue; done.add(m);
      rects.push({ r: m.r1, c: m.c1, x: xs.get(pc[0]), y: ys.get(pr[0]), w: pc.reduce((t, cc) => t + cw(cc), 0), h: pr.reduce((t, rr) => t + rh(rr), 0), m });
    } else rects.push({ r, c, x: xs.get(c), y: ys.get(r), w: cw(c), h: rh(r) });
  }
  const info = q => { const cell = wb.cell(si, q.r, q.c); const cf = (wb.cfStyle && wb.cfStyle(si, q.r, q.c)) || {}; const st = Object.assign({}, cell && cell.s, cf); return { cell, cf, st, v: wb.value(si, q.r, q.c), t: wb.display(si, q.r, q.c) }; };
  // 1) zeminler
  for (const q of rects) { q.i = info(q); const bg = q.i.cf.bg || q.i.st.bg; if (bg) { ctx.fillStyle = bg; ctx.fillRect(q.x, q.y, q.w, q.h); } }
  // 2) ızgara çizgileri (çok açık gri; sayfada ızgara kapalıysa yok)
  if (s.grid !== false && rows.length) {
    ctx.strokeStyle = '#d4d4d8'; ctx.lineWidth = 0.6 / k;
    for (const q of rects) ctx.strokeRect(q.x, q.y, q.w, q.h);
  }
  // 3) veri çubukları + metin
  const filled = (r, c) => { if (!rowSet.has(r)) return false; const t = wb.display(si, r, c); return t !== '' && t != null || mOf.has(r * 100000 + c); };
  for (const q of rects) {
    const { st, cf, v, t } = q.i; if (cf.bar != null) { const bw = Math.max(0, (q.w - 4) * cf.bar); ctx.fillStyle = (cf.barColor || '#16a34a') + '66'; ctx.fillRect(q.x + 2, q.y + 3, bw, q.h - 6); }
    if (t == null || t === '') continue;
    const fs = (st.fs || 11) * 96 / 72;
    ctx.font = `${st.i ? 'italic ' : ''}${st.b || cf.b ? '700 ' : ''}${fs.toFixed(1)}px ${FONT}`;
    let color = cf.fc || (X.formatColor && X.formatColor(v, st.nf)) || st.fc || (X.isErr && X.isErr(v) ? '#dc2626' : '#111');
    ctx.fillStyle = color; ctx.textBaseline = 'middle';
    const isNum = typeof v === 'number';
    const ha = st.ha === 'center' || st.ha === 'right' || st.ha === 'left' ? st.ha : (isNum ? 'right' : (typeof v === 'boolean' || (X.isErr && X.isErr(v))) ? 'center' : 'left');
    const pad = 4, lh = fs * 1.25;
    ctx.save();
    if (st.wrap) {
      ctx.beginPath(); ctx.rect(q.x, q.y, q.w, q.h); ctx.clip();
      const lines = wrapLines(ctx, t, q.w - pad * 2), th = lines.length * lh;
      let ty = st.va === 'top' ? q.y + 2 + lh / 2 : st.va === 'middle' || st.va === 'center' ? q.y + (q.h - th) / 2 + lh / 2 : q.y + q.h - th - 2 + lh / 2;
      ctx.textAlign = ha;
      for (const ln of lines) { ctx.fillText(ln, ha === 'left' ? q.x + pad : ha === 'center' ? q.x + q.w / 2 : q.x + q.w - pad, ty); ty += lh; }
    } else {
      const txt = String(t).replace(/\n/g, ' ');
      // sola dayalı metin sağdaki boş hücrelere taşabilir (Excel gibi); sayı / ortalı metin hücresinde kalır
      let cx1 = q.x + q.w;
      if (ha === 'left' && !isNum && !q.m) { const tw = ctx.measureText(txt).width + pad * 2; let i = cols.indexOf(q.c) + 1; while (cx1 - q.x < tw && i < cols.length && !filled(q.r, cols[i])) { cx1 += cw(cols[i]); i++; } }
      ctx.beginPath(); ctx.rect(q.x, q.y, cx1 - q.x, q.h); ctx.clip();
      const ty = st.va === 'top' ? q.y + 2 + lh / 2 : st.va === 'middle' || st.va === 'center' ? q.y + q.h / 2 : q.y + q.h - Math.max(lh / 2, 6) - 1;
      ctx.textAlign = ha; const tx = ha === 'left' ? q.x + pad : ha === 'center' ? q.x + q.w / 2 : q.x + q.w - pad;
      ctx.fillText(txt, tx, ty);
      if (st.u) { const tw = ctx.measureText(txt).width, ux = ha === 'left' ? tx : ha === 'center' ? tx - tw / 2 : tx - tw; ctx.fillRect(ux, ty + fs * 0.45, tw, Math.max(0.8, fs / 14)); }
    }
    ctx.restore();
  }
  // 4) hücre kenarlıkları
  for (const q of rects) {
    const bd = q.i.st.bd; if (!bd) continue;
    for (const [n, x1, y1, x2, y2] of [['t', q.x, q.y, q.x + q.w, q.y], ['b', q.x, q.y + q.h, q.x + q.w, q.y + q.h], ['l', q.x, q.y, q.x, q.y + q.h], ['r', q.x + q.w, q.y, q.x + q.w, q.y + q.h]]) {
      const b = bd[n]; if (!b) continue;
      ctx.beginPath(); ctx.strokeStyle = b.c || '#000'; ctx.lineWidth = b.s === 'thick' ? 2.5 : b.s === 'medium' ? 1.8 : b.s === 'double' ? 2.2 : 1;
      ctx.setLineDash(b.s === 'dashed' ? [4, 3] : b.s === 'dotted' ? [1, 2] : []); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  // 5) görseller: bağlı olduğu satır bu sayfadaysa
  const IO = G.XIO;
  for (const im of L.images) {
    if (!rowSet.has(im.row) || xs.get(im.col) == null) continue; const img = imgs.get(im); if (!img) continue;
    const nat = { w: img.naturalWidth, h: img.naturalHeight };
    const b = IO.imageBox ? IO.imageBox(s, im, nat) : { x: 0, y: 0, w: im.w || DEF_W, h: im.h || DEF_H };
    // imageBox sayfa başından piksel verir; bağlı hücrenin sayfa konumuna taşı
    const px = (map, n, def, hid) => { let t = 0; for (let i = 0; i < n; i++) t += hid.has(i) ? 0 : (map[i] || def); return t; };
    const ox = px(s.colW, im.col, DEF_W, s.hiddenC), oy = px(s.rowH, im.row, DEF_H, s.hiddenR);
    try { ctx.drawImage(img, xs.get(im.col) + (b.x - ox), ys.get(im.row) + (b.y - oy), b.w, b.h); } catch (e) { }
  }
  // 6) grafikler
  for (const it of pg.charts || []) {
    try {
      const src = G.XC.toPNG(it.ch, G.XC.extract(wb, si, it.ch), it.ch.w || 480, it.ch.h || 300);
      const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
      ctx.drawImage(img, it.x, it.y, it.w, it.h);
    } catch (e) { console.warn('grafik PDF\'e çizilemedi', e); }
  }
  ctx.restore();
  const url = cv.toDataURL('image/jpeg', 0.9);
  const bin = atob(url.slice(url.indexOf(',') + 1)); const jpg = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) jpg[i] = bin.charCodeAt(i);
  return { wPt: pw * 0.75, hPt: ph * 0.75, iw: cv.width, ih: cv.height, jpg };
}

async function deflate(u8) {
  if (typeof CompressionStream === 'undefined') return { data: u8, raw: u8.length, flate: false };
  const cs = new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'));
  return { data: new Uint8Array(await new Response(cs).arrayBuffer()), raw: u8.length, flate: true };
}
async function inflate(u8) {
  const ds = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(ds).arrayBuffer());
}

// PDF metin dizesi (Türkçe harfler için UTF-16BE onaltılık)
const pdfStr = t => { let h = 'FEFF'; for (const ch of String(t)) { const cp = ch.codePointAt(0); if (cp > 0xffff) { const v = cp - 0x10000; h += (0xd800 + (v >> 10)).toString(16).padStart(4, '0') + (0xdc00 + (v & 0x3ff)).toString(16).padStart(4, '0'); } else h += cp.toString(16).padStart(4, '0'); } return '<' + h.toUpperCase() + '>'; };

function buildPDF(pages, title, attach) {
  const parts = [], offs = []; let len = 0;
  const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const objs = [];   // her nesne: () => yazar
  const nObj = () => objs.push(null);
  const catalog = nObj(), pagesId = nObj(), info = nObj();
  const kids = [];
  const pageObjs = pages.map(p => { const img = nObj(), cnt = nObj(), page = nObj(); kids.push(page); return { p, img, cnt, page }; });
  let ef = 0, fs = 0; if (attach) { ef = nObj(); fs = nObj(); }
  const body = {};
  body[catalog] = `<< /Type /Catalog /Pages ${pagesId} 0 R` + (attach ? ` /Names << /EmbeddedFiles << /Names [${pdfStr('excello.json')} ${fs} 0 R] >> >> /PageMode /UseNone` : '') + ' >>';
  body[pagesId] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map(k => k + ' 0 R').join(' ')}] >>`;
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  body[info] = `<< /Title ${pdfStr(title)} /Producer ${pdfStr('Excello')} /Creator ${pdfStr('Excello')} /CreationDate (D:${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}) >>`;
  for (const o of pageObjs) {
    const { p } = o; const c = `q ${p.wPt.toFixed(2)} 0 0 ${p.hPt.toFixed(2)} 0 0 cm /Im0 Do Q`;
    body[o.img] = [`<< /Type /XObject /Subtype /Image /Width ${p.iw} /Height ${p.ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`, p.jpg, '\nendstream'];
    body[o.cnt] = [`<< /Length ${c.length} >>\nstream\n${c}\nendstream`];
    body[o.page] = `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${p.wPt.toFixed(2)} ${p.hPt.toFixed(2)}] /Resources << /XObject << /Im0 ${o.img} 0 R >> >> /Contents ${o.cnt} 0 R >>`;
  }
  if (attach) {
    body[ef] = [`<< /Type /EmbeddedFile /Subtype /application#2Fjson /ExcelloData true${attach.flate ? ' /Filter /FlateDecode' : ''} /Length ${attach.data.length} /Params << /Size ${attach.raw} >> >>\nstream\n`, attach.data, '\nendstream'];
    body[fs] = `<< /Type /Filespec /F ${pdfStr('excello.json')} /UF ${pdfStr('excello.json')} /EF << /F ${ef} 0 R >> /Desc ${pdfStr('Excello tablosu: Excello ile açınca düzenlenebilir')} >>`;
  }
  push('%PDF-1.7\n'); push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));   // ikili dosya işareti
  for (let i = 1; i <= objs.length; i++) {
    offs[i] = len; push(`${i} 0 obj\n`);
    const b = body[i]; if (Array.isArray(b)) b.forEach(push); else push(b);
    push('\nendobj\n');
  }
  const xref = len;
  let x = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  push(x + `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ======================= OKUMA =======================
const latin1 = u8 => { let s = ''; const n = 0x8000; for (let i = 0; i < u8.length; i += n) s += String.fromCharCode.apply(null, u8.subarray(i, i + n)); return s; };

// Excello'nun yazdığı PDF: ekteki excello.json → çalışma kitabının kendisi
async function readEmbedded(u8) {
  const s = latin1(u8); const i = s.lastIndexOf('/ExcelloData true'); if (i < 0) return null;
  const st = s.lastIndexOf('<<', i), en = s.indexOf('stream', i); if (st < 0 || en < 0) return null;
  const dict = s.slice(st, en); const m = /\/Length (\d+)/.exec(dict); if (!m) return null;
  let p = en + 6; if (s[p] === '\r') p++; if (s[p] === '\n') p++;
  let data = u8.subarray(p, p + +m[1]);
  if (/\/FlateDecode/.test(dict)) data = await inflate(data);
  const wb = G.XM.Workbook.fromJSON(JSON.parse(new TextDecoder().decode(data)));
  return wb;
}

async function needPdfJs() {
  if (G.pdfjsLib) return G.pdfjsLib;
  const IO = G.XIO;
  // işçi (worker) ana iş parçacığında: exe'de sayfa file:// ile açılır, orada Worker kurulamaz
  await IO.loadScript('vendor/pdfjs/pdf.worker.min.js');
  await IO.loadScript('vendor/pdfjs/pdf.min.js');
  const lib = G.pdfjsLib; if (!lib) throw new Error('PDF okuyucu yüklenemedi');
  lib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
  return lib;
}

async function read(buf) {
  const u8 = new Uint8Array(buf);
  if (latin1(u8.subarray(0, 1024)).indexOf('%PDF') < 0) throw new Error('Bu bir PDF dosyası değil');
  try { const wb = await readEmbedded(u8); if (wb) return wb; } catch (e) { console.warn('Excello eki okunamadı, sayfadaki yazılar okunuyor', e); }
  const lib = await needPdfJs();
  let doc;
  try { doc = await lib.getDocument({ data: u8.slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, enableXfa: false, stopAtErrors: false }).promise; }
  catch (e) { if (e && e.name === 'PasswordException') throw new Error('PDF parolalı: parolasız bir kopyasını açın'); throw new Error('PDF okunamadı (' + (e && e.message || e) + ')'); }
  const toks = [];
  const nPages = Math.min(doc.numPages, 500);
  for (let p = 1; p <= nPages; p++) {
    const page = await doc.getPage(p); const vp = page.getViewport({ scale: 1 }); const tc = await page.getTextContent();
    for (const it of tc.items) {
      const str = it.str; if (!str || !str.trim()) continue;
      const t = it.transform; const [vx, vy] = vp.convertToViewportPoint(t[4], t[5]);
      const fh = Math.hypot(t[2], t[3]) || it.height || 10; const w = Math.abs(it.width) || str.length * fh * 0.5;
      // bir yazı parçasında 2+ boşluk = sütun aralığı: parçalara böl, konumu harf sayısıyla paylaştır
      const cw = w / str.length; let re = /\S+(?: \S+)*/g, m;
      while ((m = re.exec(str))) toks.push({ p, x0: vx + m.index * cw, x1: vx + (m.index + m[0].length) * cw, y: vy, h: fh, s: m[0], ph: vp.height });
    }
    page.cleanup && page.cleanup();
  }
  try { doc.destroy(); } catch (e) { }
  if (!toks.length) throw new Error('Bu PDF\'te okunabilir yazı yok (taranmış belge ya da resim olabilir). Yazı tanıma (OCR) yapılamıyor; asıl Excel / Word dosyasını açmayı deneyin.');
  // satırlar: aynı sayfada, taban çizgisi yakın olan yazılar
  toks.sort((a, b) => a.p - b.p || a.y - b.y || a.x0 - b.x0);
  const lines = [];
  for (const t of toks) {
    const L = lines[lines.length - 1];
    if (L && L.p === t.p && Math.abs(t.y - L.y) <= Math.max(2, 0.45 * Math.min(L.h, t.h))) { L.t.push(t); L.h = Math.max(L.h, t.h); }
    else lines.push({ p: t.p, y: t.y, h: t.h, ph: t.ph, t: [t] });
  }
  // satır içinde yakın parçalar tek hücre (kelime arası), uzak olanlar ayrı hücre
  for (const L of lines) {
    L.t.sort((a, b) => a.x0 - b.x0); const ch = [];
    for (const t of L.t) {
      const c = ch[ch.length - 1]; const gap = c ? t.x0 - c.x1 : Infinity;
      if (c && gap < 0.65 * Math.max(c.h, t.h)) { c.s += (gap > 0.12 * t.h ? ' ' : '') + t.s; c.x1 = Math.max(c.x1, t.x1); }
      else ch.push({ x0: t.x0, x1: t.x1, s: t.s, h: t.h });
    }
    L.c = ch;
  }
  // sayfa numarası / üst-alt bilgi satırlarını at
  const pageNo = /^(sayfa|page|s\.)?\s*\d{1,4}\s*((\/|of|-|\/)\s*\d{1,4})?$/i;
  const body = lines.filter(L => !(L.c.length === 1 && pageNo.test(L.c[0].s.trim()) && (L.y < L.ph * 0.09 || L.y > L.ph * 0.9)));
  // sütunlar: birden çok hücreli satırların yatay kapladığı yerler; hiçbir (ya da çok az) satırın girmediği dikey aralık = sütun sınırı
  const multi = body.filter(L => L.c.length >= 2);
  let colsX = [];
  if (multi.length) {
    let lo = Infinity, hi = -Infinity; for (const L of multi) for (const c of L.c) { lo = Math.min(lo, c.x0); hi = Math.max(hi, c.x1); }
    lo = Math.floor(lo); const n = Math.max(1, Math.ceil(hi) - lo + 1); const cnt = new Uint16Array(n);
    for (const L of multi) { const seen = new Uint8Array(n); for (const c of L.c) for (let b = Math.max(0, Math.floor(c.x0) - lo); b <= Math.min(n - 1, Math.ceil(c.x1) - lo - 1); b++) if (!seen[b]) { seen[b] = 1; cnt[b]++; } }
    const thr = Math.floor(multi.length * 0.03);
    let st = -1;
    for (let b = 0; b <= n; b++) { const on = b < n && cnt[b] > thr; if (on && st < 0) st = b; if (!on && st >= 0) { colsX.push({ x0: st + lo, x1: b + lo }); st = -1; } }
    // çok dar aralıkla ayrılmış komşu sütunlar (harf aralığı) birleşir
    const merged = []; for (const c of colsX) { const p = merged[merged.length - 1]; if (p && c.x0 - p.x1 < 2.5) p.x1 = c.x1; else merged.push({ ...c }); } colsX = merged;
  }
  if (!colsX.length) colsX = [{ x0: -Infinity, x1: Infinity }];
  const colOf = c => {
    let best = 0, bo = -Infinity;
    colsX.forEach((k, i) => { const o = Math.min(c.x1, k.x1) - Math.max(c.x0, k.x0); const d = o > 0 ? o : -Math.min(Math.abs(c.x0 - k.x1), Math.abs(k.x0 - c.x1)); if (d > bo) { bo = d; best = i; } });
    return best;
  };
  let rows = body.map(L => { const r = new Array(colsX.length).fill(''); for (const c of L.c) { const i = colOf(c); r[i] = r[i] ? r[i] + ' ' + c.s : c.s; } return r; });
  // sonraki sayfalarda yinelenen başlık satırı bir kez kalsın
  const key = r => r.join('\u0001');
  const hdr = rows.find(r => r.filter(Boolean).length >= 2);
  if (hdr) { const hk = key(hdr); let seen = false; rows = rows.filter(r => { if (key(r) !== hk) return true; if (seen) return false; seen = true; return true; }); }
  // tamamen boş sütunları at
  const used = colsX.map((_, i) => rows.some(r => r[i]));
  rows = rows.map(r => r.filter((_, i) => used[i]));
  // değerler: sayı / tarih / para / yüzde CSV açılışıyla aynı kurallarla tanınır (= ile başlayan yazı formül sayılmaz)
  const IO = G.XIO, M = G.XM;
  const dec = IO.sniffDecimal ? IO.sniffDecimal(rows, '\t') : ',';
  const wb = new M.Workbook(); const s = wb.sheets[0]; s.name = 'PDF';
  const widths = [];
  rows.forEach((row, r) => row.forEach((t, c) => {
    if (!t) return; t = t.trim();
    const p = t[0] === '=' || !IO.textCellValue ? { v: t } : IO.textCellValue(t, dec);
    if (p.v == null && p.f == null) return;
    s.cells.set(M.key(r, c), { v: p.v == null ? null : p.v, f: p.f || null, s: p.nf ? { nf: p.nf } : null });
    widths[c] = Math.max(widths[c] || 0, Math.min(60, t.length));
  }));
  // başlık satırı kalın, sütun genişlikleri yazıya göre
  const hi = hdr ? rows.indexOf(rows.find(r => r.filter(Boolean).length >= 2)) : -1;
  if (hi >= 0) { rows[hi].forEach((t, c) => { const cell = s.cells.get(M.key(hi, c)); if (cell) cell.s = Object.assign({}, cell.s, { b: 1 }); }); if (hi === 0) s.freezeR = 1; }
  widths.forEach((n, c) => { if (n) s.colW[c] = Math.round(Math.max(48, Math.min(420, n * 7.4 + 16))); });
  return wb;
}

G.XPDF = { write, read, buildPDF };
})(window);
