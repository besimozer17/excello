// Excello xlsx testleri için sayfa içi yardımcılar (Playwright ile index.html'e eklenir).
// Kitap, kullanıcının hücreye yazdığı metinlerden kurulur (uygulamadaki giriş yolu: "=" -> XF.toStore + XF.parse, diğerleri XIO.parseInput).
(function () {
  const X = window.XF, M = window.XM, IO = window.XIO;
  const enc = v => v == null ? ['empty', null] : X.isErr(v) ? ['err', v.code] : typeof v === 'number' ? ['num', v] : typeof v === 'boolean' ? ['bool', v] : ['str', String(v)];
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

  function build(spec) {
    const wb = new M.Workbook(); wb.sheets = []; wb.name = spec.name || 'test';
    const errors = [];
    for (const sh of spec.sheets) {
      const s = new M.Sheet(sh.name); wb.sheets.push(s); const si = wb.sheets.length - 1;
      for (const [a, text] of Object.entries(sh.cells || {})) {
        const p = X.parseAddr(a);
        if (typeof text === 'string' && text.startsWith('=')) {
          try { const f = X.toStore(text.slice(1)); X.parse(f); s.cells.set(M.key(p.r, p.c), { v: null, f, s: null }); }
          catch (e) { errors.push(sh.name + '!' + a + ': ' + text + ' -> ' + e.message); }
        } else {
          const pi = IO.parseInput(String(text)); s.cells.set(M.key(p.r, p.c), { v: pi.v, f: null, s: pi.nf ? { nf: pi.nf } : null });
        }
      }
      if (sh.cf) s.cf = sh.cf.map(r => Object.assign({}, r, r.formula ? { formula: X.toStore(r.formula) } : {}));
      if (sh.dv) s.dv = sh.dv.map(d => Object.assign({}, d));
      for (const [a, st] of Object.entries(sh.styles || {})) { const p = X.parseAddr(a); const k = M.key(p.r, p.c); const c = s.cells.get(k) || { v: null, f: null, s: null }; c.s = Object.assign({}, c.s || {}, st); s.cells.set(k, c); }
    }
    wb.active = spec.active || 0; wb.recalc();
    window.__wb = wb;
    return { errors, dump: dump(wb) };
  }
  function dump(wb) {
    const out = { sheets: wb.sheets.map(s => s.name), cells: [] };
    wb.sheets.forEach((s, si) => {
      const keys = new Set(s.cells.keys()); if (s._spill && s._spillVer === wb.ver) for (const k of s._spill.keys()) keys.add(k);
      for (const k of keys) {
        const r = M.kr(k), c = M.kc(k); const cell = s.cells.get(k);
        const o = { sheet: s.name, addr: X.addr(r, c), r, c, v: enc(wb.value(si, r, c)), text: wb.display(si, r, c) };
        if (cell && cell.f != null) { o.f = cell.f; o.disp = X.toDisplay(cell.f); const xf = X.excelFormula(cell.f); o.file = xf.f; o.arr = xf.arr; o.sp = cell._sp || null; }
        if (cell && cell.s) o.s = cell.s;
        if (!cell) o.spill = true;
        out.cells.push(o);
      }
    });
    return out;
  }
  async function save(fmt) { const r = await IO.save(window.__wb, fmt || 'xlsx'); const u8 = new Uint8Array(await r.blob.arrayBuffer()); return { b64: b64(u8), name: r.name, mime: r.mime, valueOnly: r.valueOnly || null }; }
  async function open(data, name) {
    const u8 = unb64(data); const file = new File([u8], name);
    try { const wb = await IO.open(file); window.__wb = wb; return { ok: true, dump: dump(wb) }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }
  async function openText(text, name) {
    const file = new File([new TextEncoder().encode(text)], name);
    try { const wb = await IO.open(file); window.__wb = wb; return { ok: true, dump: dump(wb) }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }
  async function openBytes(arr, name) {
    const file = new File([new Uint8Array(arr)], name);
    try { const wb = await IO.open(file); window.__wb = wb; return { ok: true, dump: dump(wb) }; }
    catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }
  // ---- komutla eklenen nesneler (grafik / görsel / lookup / link) ----
  // küçük ama gerçek bir görsel (tuvalden): pickImage geri çağrısının döndüreceği biçimde
  function testImage(ext, w, h) {
    const cv = document.createElement('canvas'); cv.width = w || 64; cv.height = h || 40; const g = cv.getContext('2d');
    g.fillStyle = '#2563eb'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#f59e0b'; g.beginPath(); g.arc(cv.width / 2, cv.height / 2, Math.min(cv.width, cv.height) / 3, 0, 7); g.fill();
    return { data: cv.toDataURL(ext === 'jpeg' ? 'image/jpeg' : 'image/png'), ext: ext === 'jpeg' ? 'jpeg' : 'png', w: cv.width, h: cv.height, name: 'test.' + (ext === 'jpeg' ? 'jpg' : 'png') };
  }
  async function cmd(line, o) {
    o = o || {};
    const opts = { confirm: async () => true, pickImage: async () => [testImage(o.img || 'png', o.iw, o.ih)] };
    if (o.active) opts.active = o.active; if (o.si != null) opts.si = o.si;
    const r = await window.XCMD.run(window.__wb, line, opts);
    return { ok: !!r.ok, error: r.error || null, messages: r.messages || [], steps: (r.steps || []).map(s => ({ kind: s.kind, anchor: s.anchor || null, range: s.range || null, sheet: s.sheet || null, xy: !!s.xy })) };
  }
  function objs() {
    const wb = window.__wb;
    return wb.sheets.map((s, si) => ({
      name: s.name,
      charts: (s.charts || []).map(c => { const d = window.XC.extract(wb, si, c); let cx = 0, cc = 0; while (cc < 500) { const w = s.hiddenC.has(cc) ? 0 : (s.colW[cc] || 88); if (cx + w > c.x) break; cx += w; cc++; } let cy = 0, cr = 0; while (cr < 100000) { const h = s.hiddenR.has(cr) ? 0 : (s.rowH[cr] || 26); if (cy + h > c.y) break; cy += h; cr++; }
        return { cell: X.addr(cr, cc), id: c.id, type: c.type, title: c.title || '', x: c.x, y: c.y, w: c.w, h: c.h, series: (c.series || []).map(q => ({ name: q.name, color: q.color || null, x: q.x || null, y: q.y })), labels: d.labels, values: d.series.map(q => q.values), xs: d.series.map(q => q.xs || null), xy: !!d.xy }; }),
      images: (s.images || []).map(m => ({ stretch: !!m.stretch, row: m.row, col: m.col, w: m.w || null, h: m.h || null, alt: m.alt || null, ext: m.ext, len: (m.data || '').length, head: (m.data || '').slice(0, 22) })),
      dv: (s.dv || []).map(d => ({ type: d.type, src: d.src || null, range: d.range }))
    }));
  }
  function setCell(sheet, a, text) { const wb = window.__wb, si = wb.sheetIndex(sheet), p = X.parseAddr(a); const pi = IO.parseInput(String(text)); wb.patchCell(si, p.r, p.c, { v: pi.v, f: null }); wb.recalc(); return enc(wb.value(si, p.r, p.c)); }
  window.XT = { build, dump, save, open, openText, openBytes, enc, cmd, objs, setCell, testImage };
})();
