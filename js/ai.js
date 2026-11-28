// Excello yapay zekâ asistanı (G.XAI) — klasik ve modern görünümün ikisinde de sağ panelde "Asistan" sekmesi.
// ui.js, formula.js, model.js, cmd.js, io.js, panel.js'ten SONRA; app.js / modern.js'ten ÖNCE yüklenir.
// Bağlantı (otomatik seçim):
//   1) Yerel köprü: Excello.exe sayfayı ?ai=PORT.BELIRTEC ile açar; köprü bu bilgisayardaki Claude Code'u (claude -p) çağırır → kullanıcının Claude hesabı.
//   2) API anahtarı (yedek: iPad / web): anahtar yalnız bu cihazda (localStorage), yalnız api.anthropic.com'a gider.
// Model yalnız JSON eylem planı döndürür; plan önce kitabın kopyasında çalışır, klasik ızgaralı ön izleme + onaydan sonra
// gerçek kitapta TEK geri-al adımı olarak uygulanır. Sınıflar `xai-` önekli; stiller bu dosyadan eklenir.
(function (G) {
'use strict';
const U = G.UI, X = G.XF;
const XP = () => G.XP, XC = () => G.XCMD, XIO = () => G.XIO;
const { h, icon } = U;

// ================= saklama =================
const LS = {
  get(k, d) { try { const v = localStorage.getItem('excello.ai.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('excello.ai.' + k, JSON.stringify(v)); } catch (e) { } },
  del(k) { try { localStorage.removeItem('excello.ai.' + k); } catch (e) { } }
};
const SS = {
  get(k) { try { return sessionStorage.getItem('excello.ai.' + k); } catch (e) { return null; } },
  set(k, v) { try { sessionStorage.setItem('excello.ai.' + k, v); } catch (e) { } }
};

// ================= köprü bilgisi (URL → sessionStorage; görünüm geçişinde kaybolmasın) =================
(function captureBridge() {
  try {
    const u = new URL(location.href);
    let v = u.searchParams.get('ai'), inHash = false;
    if (!v) { const m = /(?:^#|&)ai=(\d+\.[0-9a-f]+)/i.exec(location.hash || ''); if (m) { v = m[1]; inHash = true; } }
    if (v && /^\d{2,5}\.[0-9a-f]{16,128}$/i.test(v)) {
      SS.set('bridge', v);
      if (inHash) u.hash = ''; else u.searchParams.delete('ai');
      history.replaceState(history.state, '', u.href);
    }
  } catch (e) { }
})();
function bridge() {
  const v = SS.get('bridge'); if (!v) return null;
  const i = v.indexOf('.'); const port = +v.slice(0, i), token = v.slice(i + 1);
  if (!port || !token) return null;
  return { port, token, base: 'http://127.0.0.1:' + port };
}

// nabız: başlatıcı, nabız ~3 dk kesilince kendini kapatır (arka plan sekmesinde zamanlayıcı dakikada bire düşse de yeter)
(function heartbeat() {
  const b = bridge(); if (!b) return;
  const beat = () => { fetch(b.base + '/nabiz', { method: 'POST', headers: { 'X-Excello-Token': b.token }, cache: 'no-store' }).catch(() => { }); };
  beat(); setInterval(beat, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) beat(); });
  addEventListener('focus', beat);
  addEventListener('pageshow', e => { if (e.persisted) beat(); });
  addEventListener('pagehide', () => { try { navigator.sendBeacon(b.base + '/nabiz?kapan=1&t=' + b.token, new Blob([''], { type: 'text/plain' })); } catch (e) { } });
})();

// ================= modeller =================
const API_URL = 'https://api.anthropic.com/v1/messages';
const API_MODELS = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5 — önerilen (varsayılan)' },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2 — en yetenekli, en pahalı' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5 — daha hızlı, daha ucuz' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5 — en hızlı, en ucuz' }
];
const FALLBACK_OK = new Set(['claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5']);
const CLI_MODELS = [
  { id: '', name: 'Claude Code varsayılanı' },
  { id: 'opus', name: 'Opus (en güncel)' },
  { id: 'fable', name: 'Fable (en yetenekli)' },
  { id: 'sonnet', name: 'Sonnet (daha hızlı)' },
  { id: 'haiku', name: 'Haiku (en hızlı)' }
];
const getKey = () => LS.get('key', '') || '';
const apiModel = () => { const m = LS.get('apiModel', ''); return API_MODELS.some(x => x.id === m) ? m : API_MODELS[0].id; };
const cliModel = () => { const m = LS.get('cliModel', ''); return CLI_MODELS.some(x => x.id === m) ? m : ''; };

// ================= hatalar =================
function aiErr(code, message, extra) { const e = new Error(message); e.code = code; e.ai = true; if (extra) Object.assign(e, extra); return e; }
const MSG = {
  none: 'Bağlı değil: Excello masaüstü uygulamasıyla (Excello.exe) açılmadı ve API anahtarı girilmedi. Ne yapmalı: bilgisayarda Excello.exe ile açın (Claude hesabınız kullanılır) ya da ⚙ Ayarlar\'dan API anahtarı girin.',
  bridgeDown: 'Bağlı değil: Excello başlatıcısı yanıt vermiyor (kapanmış olabilir). Ne yapmalı: bu pencereyi kapatıp Excello.exe ile yeniden açın.',
  offline: 'İnternet bağlantısı yok: asistan Claude\'a ulaşmak için internet ister. Bağlanınca yeniden deneyin.',
  cancelled: 'Durduruldu.',
  timeout: 'Zaman aşımı: Claude zamanında yanıt vermedi. İsteği kısaltıp ya da görsel sayısını azaltıp yeniden deneyin.'
};

// ================= bağlantı durumu =================
let stCache = null, stAt = 0;
async function fetchT(url, opts, ms) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, Object.assign({}, opts, { signal: c.signal, cache: 'no-store' })); } finally { clearTimeout(t); }
}
async function status(force) {
  if (!force && stCache && Date.now() - stAt < 15000) return stCache;
  const b = bridge(); let bi = null;
  if (b) {
    try { const r = await fetchT(b.base + '/durum', { headers: { 'X-Excello-Token': b.token } }, 6000); bi = await r.json(); }
    catch (e) { bi = { down: true }; }
  }
  const key = getKey(); let st;
  if (bi && bi.ok && bi.cli && bi.loggedIn) st = { mode: 'bridge', ok: true, detail: 'Claude hesabınızla bağlı (Claude Code ' + (bi.version || '') + (bi.plan ? ' · ' + bi.plan : '') + ')' };
  else if (key) {
    const off = navigator.onLine === false;
    const bp = !b ? '' : bi && bi.down ? ' · köprü yanıt vermiyor' : bi && bi.message ? ' · Claude Code: ' + (bi.code === 'login' ? 'giriş yok' : 'kurulu değil') : '';
    st = { mode: 'key', ok: !off, detail: 'API anahtarıyla bağlı (' + apiModel() + ')' + bp + (off ? ' · İnternet yok' : '') };
  } else if (!b) st = { mode: 'none', ok: false, detail: MSG.none };
  else if (bi.down) st = { mode: 'none', ok: false, detail: MSG.bridgeDown };
  else st = { mode: 'none', ok: false, detail: 'Bağlı değil: ' + (bi.message || 'Claude Code kullanılamıyor.') + ' Ya da ⚙ Ayarlar\'dan API anahtarı girin.' };
  stCache = st; stAt = Date.now();
  return st;
}

// ================= taşıyıcılar =================
// req: {system, text, images:[{media_type, data}], signal}
let customTransport = null;
function setTransport(fn) { customTransport = typeof fn === 'function' ? fn : null; stCache = null; }
async function transport(req) {
  if (customTransport) return await customTransport(req);
  const st = await status();
  if (st.mode === 'bridge') return bridgeCall(req);
  if (st.mode === 'key') return apiCall(req);
  throw aiErr('none', st.detail);
}
let running = null;   // {ctrl, mode}
async function bridgeCall(req) {
  const b = bridge(); if (!b) throw aiErr('none', MSG.none);
  const content = req.images.map(im => ({ type: 'image', source: { type: 'base64', media_type: im.media_type, data: im.data } }));
  content.push({ type: 'text', text: req.system + '\n\n' + req.text });
  let r;
  try {
    r = await fetch(b.base + '/ai', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Excello-Token': b.token }, body: JSON.stringify({ content, model: cliModel() }), signal: req.signal, cache: 'no-store' });
  } catch (e) {
    if (req.signal && req.signal.aborted) throw aiErr(req.signal.reason === 'timeout' ? 'timeout' : 'cancelled', req.signal.reason === 'timeout' ? MSG.timeout : MSG.cancelled);
    stCache = null; throw aiErr('bridge_down', MSG.bridgeDown);
  }
  let j = null; try { j = await r.json(); } catch (e) { j = null; }
  if (!j) throw aiErr('error', 'Köprüden okunamayan yanıt geldi (HTTP ' + r.status + ').');
  if (!j.ok) { if (j.code === 'login' || j.code === 'not_installed') stCache = null; throw aiErr(j.code || 'error', j.message || 'Bilinmeyen hata'); }
  return { text: String(j.text || ''), model: j.model || '', via: 'bridge' };
}
async function apiCall(req) {
  const key = getKey(); if (!key) throw aiErr('none', MSG.none);
  if (navigator.onLine === false) throw aiErr('offline', MSG.offline);
  const model = apiModel();
  const content = req.images.map(im => ({ type: 'image', source: { type: 'base64', media_type: im.media_type, data: im.data } }));
  content.push({ type: 'text', text: req.text });
  const body = { model, max_tokens: 16000, system: req.system, messages: [{ role: 'user', content }], output_config: { format: { type: 'json_schema', schema: PLAN_SCHEMA } } };
  const headers = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' };
  if (FALLBACK_OK.has(model)) { body.fallbacks = 'default'; headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'; }
  const post = async () => {
    try { return await fetch(API_URL, { method: 'POST', headers, body: JSON.stringify(body), signal: req.signal }); }
    catch (e) {
      if (req.signal && req.signal.aborted) throw aiErr(req.signal.reason === 'timeout' ? 'timeout' : 'cancelled', req.signal.reason === 'timeout' ? MSG.timeout : MSG.cancelled);
      throw aiErr(navigator.onLine === false ? 'offline' : 'network', navigator.onLine === false ? MSG.offline : 'api.anthropic.com\'a ulaşılamadı: internet bağlantısını denetleyin.');
    }
  };
  const errText = async res => { try { const j = await res.json(); return (j && j.error && j.error.message) || ''; } catch (e) { return ''; } };
  let res = await post();
  if (res.status === 400) {
    const m = await errText(res.clone());
    // şema / beta özelliği reddedilirse sade istekle bir kez daha (JSON yine istemle zorlanır, sonra ayıklanır)
    if (/output_config|schema|format|fallback|beta/i.test(m)) { delete body.output_config; delete body.fallbacks; delete headers['anthropic-beta']; res = await post(); }
  }
  if (!res.ok) {
    const m = await errText(res);
    const s = res.status;
    if (s === 401) throw aiErr('auth', 'API anahtarı geçersiz (401): ⚙ Ayarlar\'dan doğru anahtarı girin.');
    if (s === 403) throw aiErr('forbidden', 'Bu API anahtarının bu modele ya da işleme izni yok (403)' + (m ? ': ' + m : '.'));
    if (s === 429) throw aiErr('quota', 'Kota / hız sınırı doldu (429): biraz bekleyip yeniden deneyin' + (m ? ' (' + m + ')' : '.'));
    if (s === 413) throw aiErr('too_large', 'İstek çok büyük (413): görsel sayısını azaltın.');
    if (s === 529 || s >= 500) throw aiErr('overloaded', 'Anthropic hizmeti şu an yoğun ya da erişilemiyor (' + s + '): biraz sonra yeniden deneyin.');
    throw aiErr('bad_request', 'İstek reddedildi (' + s + ')' + (m ? ': ' + m : '.'));
  }
  const j = await res.json();
  if (j.stop_reason === 'refusal') throw aiErr('refusal', 'Claude bu isteği güvenlik nedeniyle yanıtlamadı. İsteği farklı anlatmayı deneyin.');
  const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  if (j.stop_reason === 'max_tokens') throw aiErr('too_long', 'Yanıt çok uzun olduğu için yarıda kesildi: isteği bölün (ör. önce ilk 40 satır).');
  return { text, model: j.model || model, via: 'key' };
}

// ================= eylem şeması =================
const CELL = { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'null' }] };
const KINDS = ['tarih', 'para', 'yüzde', 'sayı', 'metin'];
const TYPES = ['set_cells', 'set_formula', 'def', 'run', 'style', 'add_sheet', 'rename_sheet'];
const PLAN_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['say', 'actions', 'questions'],
  properties: {
    say: { type: 'string' },
    questions: { type: 'array', items: { type: 'string' } },
    actions: {
      type: 'array', items: {
        type: 'object', additionalProperties: false, required: ['type'],
        properties: {
          type: { type: 'string', enum: TYPES },
          sheet: { type: 'string' }, start: { type: 'string' }, sheet_name: { type: 'string' },
          headers: { type: 'array', items: { type: 'string' } },
          rows: { type: 'array', items: { type: 'array', items: CELL } },
          formats: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['column', 'kind'], properties: { column: { type: 'string' }, kind: { type: 'string', enum: KINDS } } } },
          cell: { type: 'string' }, formula: { type: 'string' }, code: { type: 'string' }, command: { type: 'string' }, choose_term: { type: 'string' },
          range: { type: 'string' }, bg: { type: 'string' }, fc: { type: 'string' }, bold: { type: 'boolean' }, italic: { type: 'boolean' },
          name: { type: 'string' }, new_name: { type: 'string' }
        }
      }
    }
  }
};

// ================= sistem istemi (komut başvurusu XCMD.CARDS'tan üretilir; kartlar değişince kendiliğinden güncel) =================
function reference() {
  const C = (XC() && XC().CARDS) || [];
  const flat = s => String(s || '').replace(/\n/g, ' ⏎ ');
  const lines = [];
  C.filter(c => c.kind === 'def').forEach(c => lines.push(`- ${c.title}: ${c.desc} Örnek: ${flat(c.example)}`));
  C.filter(c => c.kind === 'command').forEach(c => lines.push(`- ${c.title}: ${c.desc} Örnek: ${flat(c.example)}`));
  const fx = C.filter(c => c.kind === 'formula').map(c => c.title).join(', ');
  return lines.join('\n') + (fx ? '\nExcel formülleri (Türkçe / İngilizce ad, ikisi de olur): ' + fx : '');
}
let sysCache = null;
function systemPrompt() {
  if (sysCache) return sysCache;
  sysCache = [
    'Sen Excello adlı Excel benzeri tablo uygulamasının yerleşik asistanısın. Kullanıcının isteğini (ve eklediği görselleri) inceleyip tabloyu değiştirecek bir EYLEM PLANI üretirsin. Plan uygulanmadan önce kullanıcıya ön izlemeyle gösterilir.',
    '',
    'ÇIKTI: YALNIZ tek bir JSON nesnesi. Kod bloğu (```), açıklama, ön ya da son metin YOK.',
    '{"say": "...", "actions": [ ... ], "questions": [ ... ]}',
    '- say: kullanıcıya kısa Türkçe açıklama (1–3 cümle): ne yapılacak; görselde okunamayan yer varsa hangisi.',
    '- actions: sırayla uygulanır. Değişiklik gerekmiyorsa [].',
    '- questions: istek gerçekten belirsizse kısa Türkçe sorular (o zaman actions boş kalabilir). Yoksa [].',
    '',
    'EYLEMLER (alan adları tam böyle):',
    '1) {"type":"set_cells","sheet":"Sayfa1","start":"A1","headers":["Ürün","Adet","Fiyat"],"rows":[["Kalem",3,12.5]],"formats":[{"column":"Fiyat","kind":"para"}]}',
    '   start: hücre adresi ("A1": headers o satıra, rows altına) | "append": sayfadaki tablonun altına (headers verilirse sütunlar başlık adına göre eşlenir) | "new_sheet": yeni sayfa açılır (adı "sheet_name"), A1\'e başlık, altına satırlar.',
    '   Hücre değeri: sayı JSON sayısıdır (1.250,50 → 1250.5; %20 → 0.2 ve formats "yüzde"); tarih "GG.AA.YYYY" metni; metin olduğu gibi; boş ya da okunamayan hücre null; formül "=" ile başlayan metin.',
    '   formats.kind: "tarih" | "para" (₺) | "yüzde" | "sayı" | "metin"; column = başlık adı ya da sütun harfi.',
    '2) {"type":"set_formula","sheet":"Sayfa1","cell":"G2","formula":"=TOPLA(F2:F9)"}  (Türkçe adlarda ; ayraç, İngilizce adlarda , ayraç)',
    '3) {"type":"def","code":"def KDV(Tutar): return Tutar * 0.20"}  fonksiyonu ekler ya da aynı adlıyı günceller (çalıştırmaz). Her def ayrı eylem. Çok satırlıda girinti 4 boşluk, satır sonu \\n.',
    '4) {"type":"run","command":"KDV() all"}  komut dilinde bir komut çalıştırır (sheet verilirse o sayfada). choose içeren komutta aranacak değeri "choose_term" ile ver (vermezsen kullanıcıya arama kutusu açılır).',
    '5) {"type":"style","sheet":"Sayfa1","range":"A1:F1","bg":"#DCFCE7","fc":"#14532D","bold":true}  (range: "A1:F1", "B:B", "3:3")',
    '6) {"type":"add_sheet","name":"Rapor"}',
    '7) {"type":"rename_sheet","sheet":"Sayfa2","new_name":"Ürünler"}',
    '"sheet" verilmezse etkin sayfa; "new_sheet" ya da add_sheet\'ten sonraki eylemler o yeni sayfada çalışır. Sayfa silme eylemi YOKTUR. Satır silme / taşıma yalnız komutla (del / move) ve yalnız kullanıcı açıkça isterse.',
    '',
    'KURALLAR:',
    '- Uydurma veri YOK: yalnız görselde, tabloda ya da istekte olanı yaz. Görselde okunamayan hücreyi null bırak ve say\'de belirt.',
    '- Görseldeki tabloyu dökerken başlıkları ve sütun sırasını koru; para birimini ve tarih biçimini koru (para sütununa formats "para", tarih sütununa "tarih").',
    '- Var olan dolu hücrelerin üzerine yazma (kullanıcı istemedikçe). Sayfa boşsa A1\'den başla; doluysa ve yeni tablo isteniyorsa "new_sheet".',
    '- Hesaplanan sütun için önce def yaz, sonra run ile çalıştır (örn. def KDV(...) → "KDV() all"); uygulama bunu gerçek Excel formülüne çevirir.',
    '- Sütun adlarını tablodaki başlıklarla birebir yaz (boşluk yerine _). Komut ve def yazımı aşağıdaki başvuruya uymalı.',
    '- Takip isteklerinde ("şimdi onları kırmızı yap") önceki konuşmadaki satırları / sütunları kullan.',
    '',
    'KOMUT DİLİ BAŞVURUSU:',
    '- Satır numaraları ekrandaki numaralardır; başlık 1. satırdaysa veri 2. satırdan başlar.',
    '- Sütun: başlık adı (boşluk yerine _) ya da harf (A, B…). Metin ve tarih tırnaklı ("Bitti", "2026-11-28"), sayı tırnaksız (Adet > 50).',
    '- `Ad()` (ya da `Ad() all`) def\'i etkin sayfadaki bütün satırlarda çalıştırır; hedef sütun (fonksiyon adı) yoksa sağa açılır. `new Ad()` sonucu yeni sayfaya aktarır.',
    '- Renkler: red, green, blue, yellow, orange, purple, pink, gray, none.',
    reference()
  ].join('\n');
  return sysCache;
}

// ================= bağlam (kısa ve sınırlı) =================
const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
function today() { const d = new Date(); const p = n => String(n).padStart(2, '0'); const g = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'][d.getDay()]; return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} (${g})`; }
function cellText(wb, si, r, c) {
  const cell = wb.cell(si, r, c); if (!cell) return '';
  let t = ''; try { const v = wb.value(si, r, c); t = v == null || v === '' ? '' : wb.display(si, r, c); } catch (e) { t = ''; }
  if (cell.f != null && r <= 3) t = '=' + clip(X.toDisplay(cell.f), 40) + (t ? ' → ' + t : '');
  return clip(t, 60);
}
function sheetDesc(wb, si, maxRows, full) {
  const sh = wb.sheets[si]; const d = wb.dims(si);
  if (!d.rows) return `"${sh.name}": boş`;
  let T = null; try { T = XC().table(wb, si); } catch (e) { T = null; }
  const out = [];
  if (T && T.cols.length) {
    const hdr = T.hr >= 0 ? `başlık ${T.hr + 1}. satır` : 'başlık satırı yok';
    out.push(`"${sh.name}" (${d.rows} satır × ${d.cols} sütun): tablo ${hdr}; sütunlar: ` + T.cols.map(c => c.letter + '=' + (c.header || '?')).join(', ') +
      (T.rows.length ? `; veri satırları ${T.rows[0] + 1}–${T.rows[T.rows.length - 1] + 1} (${T.rows.length} satır)` : '; veri yok') +
      (T.summary.size ? `; özet satırı: ${[...T.summary.keys()].map(r => r + 1).join(', ')}` : ''));
  } else out.push(`"${sh.name}" (${d.rows} satır × ${d.cols} sütun)`);
  const nC = Math.min(d.cols, 26), nR = Math.min(d.rows, maxRows);
  if (nR) {
    out.push((full ? `İlk ${nR} satır` : `İlk ${nR} satır`) + ' (satır no | ' + Array.from({ length: nC }, (_, c) => X.colName(c)).join(' | ') + '):');
    for (let r = 0; r < nR; r++) {
      const cells = []; for (let c = 0; c < nC; c++) cells.push(cellText(wb, si, r, c));
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      out.push((r + 1) + ' | ' + cells.join(' | '));
    }
    if (d.rows > nR) out.push(`… ${d.rows - nR} satır daha`);
  }
  return out.join('\n');
}
function buildContext(host, history) {
  const wb = host.wb(); const si = host.si();
  const L = [];
  L.push('BUGÜN: ' + today() + ' · Yerel ayar: Türkçe (tarih GG.AA.YYYY, ondalık virgül; JSON\'da sayılar noktalı yazılır)');
  L.push('SAYFALAR: ' + wb.sheets.map((s, i) => { const d = wb.dims(i); return `"${s.name}"` + (i === si ? ' (etkin)' : '') + (d.rows ? ` ${d.rows}×${d.cols}` : ' boş'); }).join(' · '));
  L.push('', 'ETKİN SAYFA ' + sheetDesc(wb, si, 30, true));
  // seçim
  try {
    const rg = (host.ranges && host.ranges()) || [];
    const a = host.activeCell ? host.activeCell() : null;
    if (rg.length) {
      const g = rg[0]; const d = wb.dims(si);
      const r2 = Math.min(g.r2, Math.max(0, d.rows - 1)), c2 = Math.min(g.c2, Math.max(0, d.cols - 1));
      const ref = X.addr(g.r1, g.c1) + ':' + X.addr(r2, c2);
      const vals = []; for (let r = g.r1; r <= Math.min(r2, g.r1 + 9); r++) { const row = []; for (let c = g.c1; c <= Math.min(c2, g.c1 + 9); c++) row.push(cellText(wb, si, r, c)); vals.push(row.join(' | ')); }
      L.push('', 'SEÇİLİ ARALIK: ' + (rg.length > 1 ? rg.length + ' parça, ilki ' : '') + ref + (g.col ? ' (tam sütun)' : '') + '\n' + vals.join('\n'));
    } else if (a && a.r != null) L.push('', 'ETKİN HÜCRE: ' + X.addr(a.r, a.c));
  } catch (e) { }
  const others = wb.sheets.map((s, i) => i).filter(i => i !== si && wb.dims(i).rows);
  if (others.length) { L.push('', 'DİĞER SAYFALAR:'); others.slice(0, 8).forEach(i => L.push(sheetDesc(wb, i, 4, false))); }
  const code = String(wb.code || '').trim();
  L.push('', 'MEVCUT FONKSİYONLAR (def):', code ? clipLines(code, 60) : '(yok)');
  const hs = (history || []).slice(-8);
  if (hs.length) { L.push('', 'ÖNCEKİ KONUŞMA (kısa):'); hs.forEach(m => L.push(m)); }
  return L.join('\n');
}
function clipLines(s, n) { const a = s.split('\n'); return a.length > n ? a.slice(0, n).join('\n') + `\n… ${a.length - n} satır daha` : s; }

// ================= yanıt ayıklama + doğrulama =================
function extractJSON(text) {
  let t = String(text || '').trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t); if (fence && fence[1].includes('{')) t = fence[1];
  const s = t.indexOf('{'); if (s < 0) throw new Error('yanıtta JSON nesnesi yok');
  let depth = 0, inStr = false, escp = false, end = -1;
  for (let i = s; i < t.length; i++) {
    const ch = t[i];
    if (inStr) { if (escp) escp = false; else if (ch === '\\') escp = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end < 0) throw new Error('JSON yarım kalmış (kapanış parantezi yok)');
  const body = t.slice(s, end + 1);
  try { return JSON.parse(body); }
  catch (e) {
    // sık görülen küçük bozukluk: sondaki virgül
    try { return JSON.parse(body.replace(/,\s*([}\]])/g, '$1')); } catch (e2) { throw new Error('JSON sözdizimi hatalı (' + e.message + ')'); }
  }
}
function normalizePlan(o) {
  if (o && typeof o === 'object' && !Array.isArray(o) && o.plan && typeof o.plan === 'object' && !o.actions) o = o.plan;
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('yanıt bir JSON nesnesi değil');
  const errs = [];
  const say = typeof o.say === 'string' ? o.say : (o.say == null ? '' : String(o.say));
  let actions = o.actions == null ? [] : o.actions;
  if (!Array.isArray(actions)) { errs.push('"actions" bir dizi olmalı'); actions = []; }
  const str = v => typeof v === 'string' && v.trim() !== '';
  actions = actions.map((a, i) => {
    const n = (i + 1) + '. eylem';
    if (!a || typeof a !== 'object') { errs.push(n + ' nesne değil'); return null; }
    a = Object.assign({}, a);
    if (!TYPES.includes(a.type)) { errs.push(`${n}: bilinmeyen tür «${a.type}»`); return null; }
    if (a.sheet != null && typeof a.sheet !== 'string') a.sheet = String(a.sheet);
    if (a.sheet === '') delete a.sheet;
    switch (a.type) {
      case 'set_cells':
        if (!Array.isArray(a.rows)) { if (Array.isArray(a.headers)) a.rows = []; else { errs.push(n + ' (set_cells): "rows" dizisi yok'); return null; } }
        if (a.rows.some(r => !Array.isArray(r))) { errs.push(n + ' (set_cells): her satır bir dizi olmalı'); return null; }
        if (a.headers != null && !Array.isArray(a.headers)) { errs.push(n + ' (set_cells): "headers" dizi olmalı'); return null; }
        if (a.formats && !Array.isArray(a.formats) && typeof a.formats === 'object') a.formats = Object.keys(a.formats).map(k => ({ column: k, kind: a.formats[k] }));
        if (a.start != null && typeof a.start !== 'string') a.start = String(a.start);
        break;
      case 'set_formula': if (!str(a.cell) || !str(a.formula)) { errs.push(n + ' (set_formula): "cell" ve "formula" gerekli'); return null; } break;
      case 'def': if (!str(a.code)) { errs.push(n + ' (def): "code" gerekli'); return null; } break;
      case 'run': if (!str(a.command)) { errs.push(n + ' (run): "command" gerekli'); return null; } break;
      case 'style': if (!str(a.range)) { errs.push(n + ' (style): "range" gerekli'); return null; } break;
      case 'add_sheet': if (!str(a.name)) { errs.push(n + ' (add_sheet): "name" gerekli'); return null; } break;
      case 'rename_sheet': if (!str(a.sheet) || !str(a.new_name)) { errs.push(n + ' (rename_sheet): "sheet" ve "new_name" gerekli'); return null; } break;
    }
    return a;
  }).filter(Boolean);
  const questions = Array.isArray(o.questions) ? o.questions.filter(q => typeof q === 'string' && q.trim()).map(q => q.trim()) : [];
  if (errs.length) { const e = new Error(errs.join('; ')); e.partial = { say, actions, questions }; throw e; }
  return { say, actions, questions };
}
function parsePlan(text) {
  try { return normalizePlan(extractJSON(text)); }
  catch (e) { return { error: e.message || String(e) }; }
}

// ================= yardımcılar: görseller =================
const MAX_IMAGES = 6, MAX_SIDE = 1600;
const readAsDataURL = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
const loadImg = src => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('görsel açılamadı')); im.src = src; });
async function prepImage(file) {
  const type = String(file.type || '').toLowerCase(), name = file.name || 'görsel';
  if (type === 'application/pdf' || /\.pdf$/i.test(name)) throw aiErr('pdf', '«' + name + '»: PDF desteklenmiyor. Sayfanın ekran görüntüsünü (PNG / JPEG) ekleyin.');
  if (!/^image\//.test(type)) throw aiErr('type', '«' + name + '»: yalnız görsel eklenebilir (PNG, JPEG, WebP, GIF).');
  const url = URL.createObjectURL(file);
  try {
    const im = await loadImg(url);
    const w = im.naturalWidth, hh = im.naturalHeight;
    const keep = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(type) && Math.max(w, hh) <= MAX_SIDE && file.size <= 1.5e6;
    let dataUrl, outW = w, outH = hh;
    if (keep) dataUrl = await readAsDataURL(file);
    else {
      const k = Math.min(1, MAX_SIDE / Math.max(w, hh)); outW = Math.max(1, Math.round(w * k)); outH = Math.max(1, Math.round(hh * k));
      const cv = document.createElement('canvas'); cv.width = outW; cv.height = outH;
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, outW, outH); g.drawImage(im, 0, 0, outW, outH);
      dataUrl = cv.toDataURL('image/jpeg', 0.88);
    }
    const m = /^data:([^;]+);base64,/.exec(dataUrl);
    const size = Math.round((dataUrl.length - (m ? m[0].length : 0)) * 0.75);
    return { name, type: m ? m[1] : 'image/jpeg', dataUrl, size, w: outW, h: outH, orig: { w, h: hh, size: file.size }, resized: !keep };
  } catch (e) { if (e.ai) throw e; throw aiErr('type', '«' + name + '»: görsel okunamadı (' + (e.message || e) + ').'); }
  finally { URL.revokeObjectURL(url); }
}
function toApiImage(im) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(im.dataUrl || '');
  if (!m) throw aiErr('type', '«' + (im.name || 'görsel') + '»: görsel verisi bozuk.');
  let mt = (im.type || m[1]).toLowerCase(); if (mt === 'image/jpg') mt = 'image/jpeg';
  return { media_type: mt, data: m[2] };
}
const fmtSize = n => n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';

// ================= ask =================
async function ask(o) {
  o = o || {};
  const host = o.host || defaultHost(); if (!host) throw aiErr('nohost', 'Tablo hazır değil.');
  const text = String(o.text || '').trim();
  const images = (o.images || []).slice(0, MAX_IMAGES);
  if (!text && !images.length) throw aiErr('empty', 'Bir istek yazın ya da görsel ekleyin.');
  const apiImages = images.map(toApiImage);
  const sys = systemPrompt();
  const imgNote = images.length ? `\nEKLİ GÖRSELLER: ${images.length} (${images.map(i => i.name).join(', ')})` : '';
  const base = buildContext(host, o.history || hist()) + '\n\nİSTEK:\n' + (text || '(yalnız görsel gönderildi: görseldeki tabloyu tabloya dök)') + imgNote;
  const req = { system: sys, text: base, images: apiImages, signal: o.signal, kind: 'ask' };
  const r1 = await transport(req);
  let plan = parsePlan(r1.text), raw = r1.text, repaired = false;
  if (plan.error) {
    // bozuk JSON: bir kez "düzelt" turu (görseller yeniden gönderilmez)
    repaired = true;
    const fix = { system: sys, images: [], signal: o.signal, kind: 'repair',
      text: base + '\n\nÖNCEKİ YANITIN GEÇERSİZDİ: ' + plan.error + '.\nYanıtın şuydu:\n' + String(r1.text || '').slice(0, 12000) + '\n\nAynı planı şemaya uygun, YALNIZ geçerli tek bir JSON nesnesi olarak yeniden yaz.' };
    const r2 = await transport(fix);
    raw = r2.text; plan = parsePlan(r2.text);
    if (plan.error) throw aiErr('bad_json', 'Asistanın yanıtı okunamadı (düzeltme turundan sonra da: ' + plan.error + '). İsteği daha kısa ya da açık yazıp yeniden deneyin.', { raw });
  }
  // plan kopyada denenir; eylem hatası varsa bir kez düzeltme istenir
  if (o.check !== false && plan.actions.length && !repaired) {
    let errs = [];
    try { const copy = XP().cloneBook(host.wb()); const rr = await execPlan(copy, plan, { si: host.si(), choose: async () => null, dry: true }); errs = rr.errors; } catch (e) { errs = ['Plan denenemedi: ' + (e.message || e)]; }
    if (errs.length) {
      repaired = true;
      const fix = { system: sys, images: [], signal: o.signal, kind: 'fix',
        text: base + '\n\nÖNCEKİ PLANIN:\n' + JSON.stringify(plan).slice(0, 12000) + '\n\nBu planı tabloda denedim, şu hatalar çıktı:\n- ' + errs.join('\n- ') + '\n\nHataları düzeltip planın TAMAMINI yalnız geçerli JSON olarak yeniden yaz.' };
      try { const r3 = await transport(fix); const p3 = parsePlan(r3.text); if (!p3.error) { plan = p3; raw = r3.text; } } catch (e) { if (e.code === 'cancelled') throw e; }
    }
  }
  return { say: plan.say, actions: plan.actions, questions: plan.questions, raw, repaired, via: r1.via || '' };
}

// ================= plan uygulama =================
const TL = '#,##0.00 ₺';
function nfFor(kind, v, tt) {
  if (kind === 'para') return TL;
  if (kind === 'yüzde' || kind === 'yuzde') return (typeof v === 'number' && Math.round(v * 100) !== v * 100) ? '0.00%' : '0%';
  if (kind === 'tarih') return 'dd.mm.yyyy';
  return null;
}
function filledCell(c) { return !!c && (c.f != null || (c.v != null && c.v !== '')); }
// tek hücre yazar; döner: {changed, overwrote, err}
function writeValue(wb, si, r, c, val, kind) {
  if (val === undefined || val === null || val === '') return {};
  const old = wb.cell(si, r, c); let patch, nf = null;
  if (typeof val === 'number') { if (!isFinite(val)) return {}; patch = { v: val, f: null }; nf = nfFor(kind, val); if (kind === 'tarih') nf = 'dd.mm.yyyy'; }
  else if (typeof val === 'boolean') patch = { v: val, f: null };
  else {
    const s = String(val);
    if (s[0] === '=' && s.length > 1 && kind !== 'metin') {
      try { const f = X.toStore(s.slice(1)); X.parse(f); patch = { f, v: null }; }
      catch (e) { return { err: X.addr(r, c) + ' formülü hatalı (' + s + '): ' + (e.message || e) }; }
    } else if (kind === 'metin') patch = { v: s, f: null };
    else {
      const pi = XIO() ? XIO().parseInput(s) : { v: s };
      patch = { v: pi.v, f: null }; nf = pi.nf || null;
      if (typeof pi.v === 'number' && !nf) nf = nfFor(kind, pi.v);
      if (kind === 'para' && typeof pi.v === 'number') nf = TL;
    }
  }
  const same = old && (old.f || null) === (patch.f || null) && (patch.f != null || old.v === patch.v);
  const overwrote = filledCell(old) && !same;
  wb.patchCell(si, r, c, patch);
  if (nf) { const st = old && old.s; if (!(st && st.nf && X.isDateFormat(st.nf) === X.isDateFormat(nf))) wb.setStyle(si, r, c, { nf }); }
  return { changed: !same, overwrote };
}
function parseRange(wb, si, ref) {
  const t = String(ref || '').replace(/\$/g, '').trim().toUpperCase();
  const d = wb.dims(si); const lastR = Math.max(0, d.rows - 1), lastC = Math.max(0, d.cols - 1);
  let m;
  if ((m = /^([A-Z]{1,3})(\d+)?(?::([A-Z]{1,3})(\d+)?)?$/.exec(t))) {
    const c1 = X.colIndex(m[1]), c2 = m[3] ? X.colIndex(m[3]) : c1;
    const r1 = m[2] ? +m[2] - 1 : 0, r2 = m[4] ? +m[4] - 1 : (m[2] && !m[3] ? +m[2] - 1 : (m[2] ? lastR : lastR));
    if (!m[2] && m[4]) return null;
    return { r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: Math.min(c1, c2), c2: Math.max(c1, c2) };
  }
  if ((m = /^(\d+)(?::(\d+))?$/.exec(t))) { const r1 = +m[1] - 1, r2 = m[2] ? +m[2] - 1 : r1; return { r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: 0, c2: lastC }; }
  return null;
}
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
function colorOf(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim(); if (HEX.test(s)) return s;
  const C = (XC() && XC().COLORS) || {}; const k = s.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o');
  return C[k] || C[s.toLowerCase()] || undefined;
}
function uniqueSheetName(wb, name) {
  let base = String(name || 'Yeni tablo').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Yeni tablo', n = base, i = 2;
  while (wb.sheetIndex(n) >= 0) n = base.slice(0, 27) + ' ' + (i++);
  return n;
}
function splitDefs(code) {
  const lines = String(code).replace(/\r/g, '').split('\n'); const out = []; let cur = null;
  for (const l of lines) { if (/^def\s/.test(l)) { if (cur) out.push(cur); cur = [l]; } else if (cur) cur.push(l); else if (l.trim() && !/^\s*#/.test(l)) { cur = [l]; } }
  if (cur) out.push(cur);
  return out.map(a => a.join('\n').replace(/\s+$/, '')).filter(s => /^\s*def\s/.test(s));
}
function isDanger(cmd) {
  try { const P = XC().parse(cmd); return P.steps.filter(s => s.del || s.move).map(s => s.del ? 'del' : 'move'); } catch (e) { return []; }
}

// wb üzerinde planı sırayla uygular. ctx: {si, choose, dry}
async function execPlan(wb, plan, ctx) {
  const R = { summary: [], short: [], formulas: 0, renames: [], errors: [], dangers: [], overwritten: 0, cells: 0, defs: [], cmds: [], styles: 0, sheets: [], activate: null, lists: [], cancelled: false };
  let cur = ctx.si != null ? ctx.si : wb.active;
  const sheetOf = (a, create) => {
    if (a.sheet) { const i = wb.sheetIndex(a.sheet); if (i >= 0) return i; if (!create) throw new Error(`«${a.sheet}» adlı sayfa yok`); wb.addSheet(uniqueSheetName(wb, a.sheet)); R.sheets.push(wb.sheets[wb.active].name); return wb.active; }
    return Math.min(cur, wb.sheets.length - 1);
  };
  for (let i = 0; i < plan.actions.length; i++) {
    const a = plan.actions[i]; const no = (i + 1) + '. adım';
    // her adım kendi işleminde (run hariç: XCMD.run kendi işlemini açar); hata verirse o adım geri alınır
    const txd = a.type !== 'run' && a.type !== 'def';
    if (txd) wb.begin();
    try {
      if (a.type === 'set_cells') {
        let si, r0, c0, colMap = null, writeHdr = true;
        const rows = a.rows || [], hdrs = Array.isArray(a.headers) ? a.headers.map(x => x == null ? '' : String(x)) : null;
        const start = String(a.start || '').trim();
        if (/^new_sheet$/i.test(start)) {
          const nm = uniqueSheetName(wb, a.sheet_name || a.sheet || 'Yeni tablo');
          wb.addSheet(nm); si = wb.sheetIndex(nm); R.sheets.push(nm); cur = si; R.activate = nm; r0 = 0; c0 = 0;
        } else {
          si = sheetOf(a, true);
          if (/^append$/i.test(start) || !start) {
            const T = XC().table(wb, si);
            if (!T.cols.length) { r0 = 0; c0 = 0; }   // boş sayfa: A1'den
            else {
              writeHdr = false; c0 = T.c0; r0 = T.dataLast + 1;
              if (T.last > T.dataLast && rows.length) shiftSummary(wb, si, T, rows.length);
              if (hdrs) {
                colMap = hdrs.map((hd, j) => {
                  if (!hd) return T.c0 + j;
                  const rc = XC().resolveColumn(wb, si, hd);
                  if (rc) return rc.index;
                  // eşleşmeyen başlık: sağa yeni sütun
                  const nc = Math.max(T.c1, ...[].concat(colMap || [])) + 1; T.c1 = nc;
                  if (T.hr >= 0) writeValue(wb, si, T.hr, nc, hd, 'metin');
                  return nc;
                });
              }
            }
          } else {
            const p = X.parseAddr(start); if (!p) throw new Error(`başlangıç adresi geçersiz: «${start}»`);
            r0 = p.r; c0 = p.c;
          }
        }
        if (!colMap) colMap = null;
        const fmt = new Map();
        (a.formats || []).forEach(f => { if (!f || !f.column) return; const k = String(f.kind || '').toLocaleLowerCase('tr-TR'); fmt.set(String(f.column).toLocaleLowerCase('tr-TR'), k); });
        const kindOf = j => {
          if (!fmt.size) return null;
          const hd = hdrs && hdrs[j] != null ? String(hdrs[j]).toLocaleLowerCase('tr-TR') : null;
          const col = colMap ? colMap[j] : c0 + j; const letter = X.colName(col).toLocaleLowerCase('tr-TR');
          return (hd && fmt.get(hd)) || fmt.get(letter) || null;
        };
        const colAt = j => colMap ? (colMap[j] != null ? colMap[j] : (Math.max(...colMap) + 1 + (j - colMap.length))) : c0 + j;
        wb.begin();
        try {
          let rr = r0;
          if (hdrs && writeHdr) {
            hdrs.forEach((hd, j) => { const w = writeValue(wb, si, rr, colAt(j), hd, 'metin'); if (w.overwrote) R.overwritten++; if (w.changed) R.cells++; if (hd) wb.setStyle(si, rr, colAt(j), { b: true, bg: '#e8f0fe' }); });
            rr++;
          }
          rows.forEach(row => { row.forEach((v, j) => { const w = writeValue(wb, si, rr, colAt(j), v, kindOf(j)); if (w.err) R.errors.push(no + ': ' + w.err); if (w.overwrote) R.overwritten++; if (w.changed) R.cells++; }); rr++; });
          // yeni sayfada sütun genişlikleri
          if (R.sheets.includes(wb.sheets[si].name)) {
            const sh = wb.sheets[si]; const nC = Math.max(hdrs ? hdrs.length : 0, ...rows.map(r => r.length));
            for (let j = 0; j < nC; j++) { let mx = hdrs && hdrs[j] ? String(hdrs[j]).length : 4; rows.forEach(r => { const v = r[j]; if (v != null) mx = Math.max(mx, String(v).length); }); sh.colW[colAt(j)] = Math.max(64, Math.min(260, Math.round(mx * 8 + 22))); }
            if (hdrs && writeHdr && r0 === 0) sh.freezeR = 1;
          }
        } finally { wb.end(); }
        R.summary.push(`${rows.length} satır yazıldı (${wb.sheets[si].name})`);
      } else if (a.type === 'set_formula') {
        const si = sheetOf(a, false); const p = X.parseAddr(String(a.cell)); if (!p) throw new Error(`hücre adresi geçersiz: «${a.cell}»`);
        let fs = String(a.formula).trim(); if (fs[0] !== '=') fs = '=' + fs;
        let f; try { f = X.toStore(fs.slice(1)); X.parse(f); } catch (e) { throw new Error(`formül hatalı (${fs}): ${e.message || e}`); }
        const old = wb.cell(si, p.r, p.c);
        wb.begin(); try { if (filledCell(old) && old.f !== f) R.overwritten++; wb.patchCell(si, p.r, p.c, { f, v: null }); } finally { wb.end(); }
        R.formulas++; R.summary.push(`${X.addr(p.r, p.c)} hücresine formül: ${X.toDisplay(f)}`);
      } else if (a.type === 'def') {
        const parts = splitDefs(a.code);
        if (!parts.length) throw new Error('def bulunamadı (kod "def Ad(...):" ile başlamalı)');
        for (const d of parts) {
          const P = XC().parseDefs(d);
          if (P.errors && P.errors.length) throw new Error('fonksiyon hatalı: ' + P.errors.map(e => (e.line ? 'satır ' + e.line + ': ' : '') + e.msg).join('; '));
          const name = Object.keys(P.defs)[0] || (/def\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(d) || [])[1];
          const existed = !!Object.keys(XC().parseDefs(wb.code || '').defs).some(k => XC().norm(k) === XC().norm(name));
          wb.code = XP().upsertDef(wb.code || '', d); wb.dirty = true;
          R.defs.push({ name, code: d, updated: existed });
          R.summary.push(`def ${name} ${existed ? 'güncellendi' : 'eklendi'}`);
        }
      } else if (a.type === 'run') {
        const si = sheetOf(a, false); const cmd = String(a.command).trim();
        const dg = isDanger(cmd); if (dg.length) R.dangers.push({ cmd, kinds: dg });
        const opts = { si };
        if (a.choose_term != null && String(a.choose_term).trim() !== '') opts.chooseTerm = String(a.choose_term);
        else if (ctx.choose) opts.choose = ctx.choose;
        const res = await XC().run(wb, cmd, opts);
        if (!res.ok) {
          if (res.cancelled) { if (ctx.dry) continue; R.cancelled = true; R.errors.push(no + ` («${cmd}»): iptal edildi`); break; }
          throw new Error(`«${cmd}» çalışmadı: ${res.error}`);
        }
        if (res.activate) R.activate = res.activate;
        if (res.list) R.lists.push(res.list);
        R.cmds.push({ cmd, msg: (res.messages || []).join(' ') });
        R.summary.push(`${cmd} çalıştırıldı` + (res.messages && res.messages.length ? ': ' + clip(res.messages.join(' '), 140) : ''));
      } else if (a.type === 'style') {
        const si = sheetOf(a, false); const g = parseRange(wb, si, a.range); if (!g) throw new Error(`aralık geçersiz: «${a.range}»`);
        const p = {}; const bg = colorOf(a.bg), fc = colorOf(a.fc);
        if (bg === undefined || fc === undefined) throw new Error('renk tanınmadı (#RRGGBB ya da red, green… yazın)');
        if (a.bg != null) p.bg = bg && bg.toLowerCase() !== '#ffffff' ? bg : null;
        if (a.fc != null) p.fc = fc;
        if (a.bold != null) p.b = !!a.bold; if (a.italic != null) p.i = !!a.italic;
        if (!Object.keys(p).length) throw new Error('biçim yok (bg, fc, bold ya da italic verin)');
        const n = (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1); if (n > 50000) throw new Error('aralık çok büyük');
        wb.begin(); try { for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) wb.setStyle(si, r, c, p); } finally { wb.end(); }
        R.styles++; R.summary.push(`${String(a.range).toUpperCase()} biçimlendi`);
      } else if (a.type === 'add_sheet') {
        const nm = uniqueSheetName(wb, a.name); wb.addSheet(nm); cur = wb.sheetIndex(nm); R.sheets.push(nm); R.activate = nm;
        R.summary.push(`«${nm}» sayfası açıldı`);
      } else if (a.type === 'rename_sheet') {
        const si = wb.sheetIndex(a.sheet); if (si < 0) throw new Error(`«${a.sheet}» adlı sayfa yok`);
        const nn = String(a.new_name).trim(); if (wb.sheetIndex(nn) >= 0 && wb.sheetIndex(nn) !== si) throw new Error(`«${nn}» adlı sayfa zaten var`);
        const old = wb.sheets[si].name; wb.renameSheet(si, nn);
        if (R.activate === old) R.activate = nn;
        R.summary.push(`«${old}» sayfasının adı «${nn}» oldu`); R.renames.push(`«${old}» → «${nn}»`);
      }
      if (txd) wb.end();
    } catch (e) {
      if (txd || wb.tx) rollbackTx(wb);
      R.errors.push(no + ' (' + a.type + '): ' + (e.message || e));
    }
  }
  // kısa özet (sohbet ve ön izleme için): "12 hücre dolduruldu · def KDV eklendi · new KDV() wot A çalıştırıldı"
  R.sheets.forEach(n => R.short.push(`«${n}» sayfası açıldı`));
  if (R.cells) R.short.push(`${R.cells} hücre dolduruldu`);
  if (R.formulas) R.short.push(`${R.formulas} formül yazıldı`);
  R.defs.forEach(d => R.short.push(`def ${d.name} ${d.updated ? 'güncellendi' : 'eklendi'}`));
  R.cmds.forEach(c => R.short.push(`${c.cmd} çalıştırıldı`));
  if (R.styles) R.short.push(`${R.styles} aralık biçimlendi`);
  R.renames.forEach(x => R.short.push('sayfa adı ' + x));
  if (R.activate != null) { const ai = wb.sheetIndex(R.activate); if (ai >= 0) wb.active = ai; else R.activate = null; }
  else wb.active = Math.min(ctx.si != null ? ctx.si : wb.active, wb.sheets.length - 1);
  return R;
}
function rollbackTx(wb) {
  const t = wb.tx; wb.tx = null;
  if (t && (t.cells.size || t.sheets.size || t.list)) wb._swap(t);
  try { wb.recalc(); wb.emit(); } catch (e) { }
}
// özet satırlarını (TOPLA vb.) n satır aşağı kaydırır, aralıklarını genişletir
function shiftSummary(wb, si, T, n) {
  const sh = wb.sheets[si]; const from = T.dataLast + 1, to = T.last;
  const moved = [];
  for (let r = to; r >= from; r--) for (let c = T.c0; c <= T.c1; c++) { const cell = wb.cell(si, r, c); if (cell) moved.push({ r, c, cell: { v: cell.v, f: cell.f, s: cell.s } }); }
  wb.begin();
  try {
    moved.forEach(m => wb.setCell(si, m.r, m.c, null));
    const endRow = T.dataLast + 1;   // 1 tabanlı son veri satırı
    moved.forEach(m => {
      let f = m.cell.f;
      if (f) f = f.replace(/(\$?[A-Z]{1,3}\$?)(\d+):(\$?[A-Z]{1,3}\$?)(\d+)/g, (all, a1, r1, a2, r2) => +r2 === endRow ? `${a1}${r1}:${a2}${+r2 + n}` : all);
      wb.setCell(si, m.r + n, m.c, { v: f ? null : m.cell.v, f, s: m.cell.s });
    });
  } finally { wb.end(); }
  void sh;
}

// ---------- tek geri-al adımı ----------
let sheetIds = new WeakMap(), sheetSeq = 0;
const sid = s => { if (!sheetIds.has(s)) sheetIds.set(s, ++sheetSeq); return sheetIds.get(s); };
function patchSwap(wb) {
  if (wb._xaiSwap) return;
  const orig = wb._swap;
  wb._swap = function (t) {
    const inv = orig.call(this, t);
    if (t && t.xaiCode !== undefined) { inv.xaiCode = this.code || ''; this.code = t.xaiCode; this.dirty = true; try { XP().panels.forEach(p => p.refresh()); } catch (e) { } }
    return inv;
  };
  Object.defineProperty(wb, '_xaiSwap', { value: true, enumerable: false });
}
function mergeUndo(wb, beforeSet, code0) {
  const added = wb.undoS.filter(t => !beforeSet.has(t));
  const codeChanged = (wb.code || '') !== (code0 || '');
  if (!added.length && !codeChanged) return null;
  const m = { cells: new Map(), sheets: new Map(), list: null, depth: 0, xai: true };
  for (const t of added) {
    if (t.list && !m.list) m.list = t.list;
    for (const ch of t.cells.values()) { if (m.sheets.has(ch.sheet)) continue; const k = sid(ch.sheet) + ':' + ch.k; if (!m.cells.has(k)) m.cells.set(k, ch); }
    for (const [sh, snap] of t.sheets) if (!m.sheets.has(sh)) m.sheets.set(sh, snap);
  }
  if (codeChanged) m.xaiCode = code0 || '';
  wb.undoS = wb.undoS.filter(t => beforeSet.has(t));
  wb.undoS.push(m); wb.redoS = [];
  patchSwap(wb);
  return m;
}

function defaultHost() { try { const p = XP() && XP().panels && XP().panels[0]; return p ? p.host : null; } catch (e) { return null; } }
function refreshAll(host) {
  try { host.refresh(); } catch (e) { console.error(e); }
  try { XP().panels.forEach(p => p.refresh()); } catch (e) { }
  try { if (host.save) host.save(); } catch (e) { }
}

// ön izleme penceresi: XP.confirmPreview + tehlike uyarısı, def listesi, hata listesi
async function showPreview(host, wb, copy, R) {
  const note = R.short.length ? 'Asistanın planı: ' + R.short.join(' · ') + '.' : '';
  const p = XP().confirmPreview({ title: 'Asistanın önerisi: onaylıyor musunuz?', before: wb, after: copy, note });
  const dlg = U.topDialog();
  if (dlg) {
    dlg.el.classList.add('xai-prevdlg');
    const box = dlg.body.querySelector('.xp-prev') || dlg.body;
    const extra = h('div', { class: 'xai-prev-extra' });
    const warn = [];
    R.dangers.forEach(d => warn.push((d.kinds.includes('del') ? 'Satır SİLİNECEK: ' : 'Satır TAŞINACAK (kaynaktan silinir): ') + d.cmd));
    if (R.overwritten) warn.push(`${R.overwritten} dolu hücrenin üzerine yazılacak.`);
    if (warn.length) extra.append(h('div', { class: 'xai-danger', role: 'alert' }, h('b', { text: '⚠ Dikkat' }), ...warn.map(w => h('div', { text: w }))));
    if (R.errors.length) extra.append(h('div', { class: 'xai-perr' }, h('b', { text: 'Uygulanamayan adımlar (atlanacak):' }), ...R.errors.map(e => h('div', { text: e }))));
    if (R.defs.length) extra.append(h('div', { class: 'xai-pdefs' }, h('b', { text: 'Fonksiyonlar (def):' }), ...R.defs.map(d => h('pre', { class: 'xai-code', text: d.code }))));
    if (extra.childNodes.length) box.insertBefore(extra, box.children[1] || null);
    // klasikte Enter = Onayla, Esc = Vazgeç (modern kendisi yakalıyor)
    if (host.view !== 'modern') {
      const onKey = e => {
        if (U.topDialog() !== dlg) return;
        if (e.key === 'Enter' && !e.shiftKey && !/^(TEXTAREA|INPUT|SELECT)$/.test((e.target && e.target.tagName) || '')) { e.preventDefault(); e.stopPropagation(); const b = dlg.foot && dlg.foot.querySelector('.btn.primary'); if (b) b.click(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dlg.close(false); }
      };
      document.addEventListener('keydown', onKey, true);
      p.then(() => document.removeEventListener('keydown', onKey, true), () => document.removeEventListener('keydown', onKey, true));
    }
  }
  return p;
}

// plan → ön izleme → onay → gerçek kitapta tek geri-al adımı
async function apply(plan, host) {
  host = host || defaultHost(); if (!host) return { ok: false, error: 'Tablo hazır değil' };
  if (!plan || !Array.isArray(plan.actions) || !plan.actions.length) return { ok: true, applied: [], nothing: true };
  const wb = host.wb(); const si = host.si();
  const copy = XP().cloneBook(wb);
  const answers = [];
  const choose = async bilgi => { const a = await XP().chooseBox(bilgi, host); answers.push(a); return a; };
  let R1;
  try { R1 = await execPlan(copy, plan, { si, choose }); } catch (e) { return { ok: false, error: 'Ön izleme hazırlanamadı: ' + (e.message || e) }; }
  if (R1.cancelled) return { ok: false, cancelled: true, error: 'İptal edildi' };
  const d = XP().diffBooks(wb, copy); const codeChanged = (copy.code || '') !== (wb.code || '');
  if (!d.total && !codeChanged) {
    if (R1.lists.length) { R1.lists.forEach(l => { try { XP().listView(l, host); } catch (e) { } }); return { ok: true, applied: R1.short, details: R1.summary, errors: R1.errors, nothing: true }; }
    return { ok: !R1.errors.length, applied: [], errors: R1.errors, nothing: true, error: R1.errors.length ? R1.errors.join('\n') : '' };
  }
  const ok = await showPreview(host, wb, copy, R1);
  if (!ok) return { ok: false, cancelled: true, rejected: true };
  const w2 = host.wb(); if (w2 !== wb) return { ok: false, error: 'Çalışma değişti; plan uygulanmadı' };
  const before = new Set(wb.undoS); const code0 = wb.code || '';
  let i = 0;
  const R2 = await execPlan(wb, plan, { si, choose: async () => (i < answers.length ? answers[i++] : null) });
  const tx = mergeUndo(wb, before, code0);
  if ((wb.code || '') !== code0) { wb.dirty = true; try { wb.emit(); } catch (e) { } }
  if (R2.activate) { try { host.activate(R2.activate); } catch (e) { } }
  refreshAll(host);
  R2.lists.forEach(l => { try { XP().listView(l, host); } catch (e) { } });
  const entry = { wb, tx, host };
  return { ok: true, applied: R2.short, details: R2.summary, errors: R2.errors, counts: { cells: R2.cells, defs: R2.defs.map(x => x.name), cmds: R2.cmds.map(x => x.cmd), styles: R2.styles, sheets: R2.sheets }, undo: tx ? () => undoEntry(entry) : null, _entry: entry };
}
async function undoEntry(entry) {
  const host = entry.host; const wb = host.wb();
  if (wb !== entry.wb) { U.toast('Bu değişiklik başka bir çalışmaya ait; geri alınamaz', 'warn'); return false; }
  const idx = wb.undoS.indexOf(entry.tx);
  if (idx < 0) { U.toast('Bu değişiklik zaten geri alınmış', 'warn'); return false; }
  const later = wb.undoS.length - 1 - idx;
  if (later > 0 && !(await U.confirm(`Asistanın değişikliğinden sonra ${later} düzenleme daha yapılmış; onlar da geri alınacak. Devam edilsin mi?`, 'Geri al', 'Geri al'))) return false;
  for (let k = 0; k <= later; k++) wb.undo();
  if (wb.active >= wb.sheets.length) wb.active = wb.sheets.length - 1;
  refreshAll(host);
  return true;
}

// ================= sohbet durumu =================
const S = { msgs: [], images: [], busy: false, ctrl: null, t0: 0, timer: 0, ui: null, lastReq: null, timeoutMs: 200000 };
function hist() {
  return S.msgs.filter(m => m.role === 'user' || m.role === 'assistant').slice(-8).map(m => {
    if (m.role === 'user') return 'Kullanıcı: ' + clip(m.text || '(görsel)', 300) + (m.images && m.images.length ? ` [${m.images.length} görsel]` : '');
    const st = m.state === 'applied' ? ' [uygulandı: ' + clip((m.applied || []).join('; '), 300) + ']' : m.state === 'rejected' ? ' [kullanıcı vazgeçti]' : m.state === 'undone' ? ' [geri alındı]' : '';
    return 'Asistan: ' + clip(m.say || '', 300) + (m.questions && m.questions.length ? ' Sorular: ' + clip(m.questions.join(' '), 200) : '') + st;
  });
}

// ================= stiller =================
const CSS = `
.xai-root{display:flex;flex-direction:column;height:100%;min-height:0;gap:8px;position:relative}
.xai-status{display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--line,#e4e4e7);border-radius:10px;background:var(--surface-2,#f4f4f5);font-size:12.5px;line-height:1.35}
.xai-dot{width:9px;height:9px;border-radius:50%;flex:0 0 9px;background:#a1a1aa}
.xai-dot.ok{background:#16a34a}.xai-dot.warn{background:#d97706}.xai-dot.bad{background:#dc2626}
.xai-stxt{flex:1;min-width:0}
.xai-ib{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;border:1px solid transparent;background:none;color:var(--muted,#71717a);cursor:pointer;flex:0 0 auto}
.xai-ib:hover{border-color:var(--line,#e4e4e7);color:var(--text,#18181b)}
.xai-ib .i{width:17px;height:17px}
.xai-privacy{font-size:11.5px;color:var(--muted,#71717a);margin:-2px 2px 0}
.xai-set{display:none;border:1px solid var(--line,#e4e4e7);border-radius:10px;padding:10px;background:var(--surface,#fff);font-size:13px}
.xai-set.on{display:block}
.xai-set h4{margin:0 0 6px;font-size:13px}
.xai-set label{display:block;font-size:12px;color:var(--muted,#71717a);margin:8px 0 3px}
.xai-set select,.xai-set input{width:100%;box-sizing:border-box;height:32px;border:1px solid var(--line,#e4e4e7);border-radius:8px;padding:0 8px;background:var(--surface,#fff);color:var(--text,#18181b);font:inherit}
.xai-keyrow{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap}
.xai-keyrow input{flex:1 1 160px;width:auto}
.xai-note{font-size:11.5px;color:var(--muted,#71717a);margin-top:6px;line-height:1.4}
.xai-saved{font-size:12px;margin-top:4px}
.xai-log{flex:1;min-height:120px;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:2px}
.xai-empty{color:var(--muted,#71717a);font-size:13px;line-height:1.45}
.xai-empty p{margin:2px 0 8px}
.xai-chips{display:flex;flex-direction:column;gap:6px}
.xai-chip{text-align:left;border:1px dashed var(--line-2,#d4d4d8);background:var(--surface,#fff);color:var(--text,#18181b);border-radius:10px;padding:7px 10px;font:inherit;font-size:12.5px;cursor:pointer;line-height:1.35}
.xai-chip:hover{border-color:var(--accent,#16a34a);border-style:solid}
.xai-msg{max-width:94%;border-radius:12px;padding:8px 11px;font-size:13px;line-height:1.45;white-space:pre-wrap;word-break:break-word}
.xai-msg.u{align-self:flex-end;background:var(--accent,#16a34a);color:#fff;border-bottom-right-radius:4px}
html.dark .xai-msg.u{color:#04210f}
.xai-msg.a{align-self:flex-start;background:var(--surface-2,#f4f4f5);color:var(--text,#18181b);border:1px solid var(--line,#e4e4e7);border-bottom-left-radius:4px;white-space:normal}
.xai-msg.a .xai-say{white-space:pre-wrap}
.xai-msg .xai-mthumbs{display:flex;gap:4px;flex-wrap:wrap;margin-top:6px}
.xai-msg .xai-mthumbs img{width:54px;height:54px;object-fit:cover;border-radius:6px;border:1px solid rgba(255,255,255,.5)}
.xai-acts{margin:6px 0 0;padding:0;list-style:none;font-size:12.5px}
.xai-acts li{padding:2px 0 2px 16px;position:relative}
.xai-acts li:before{content:'•';position:absolute;left:4px;color:var(--accent,#16a34a)}
.xai-acts li.d{color:#b91c1c;font-weight:600}
html.dark .xai-acts li.d{color:#fca5a5}
.xai-acts code,.xai-msg code{font-family:ui-monospace,Consolas,monospace;font-size:12px}
.xai-qs{margin-top:6px;padding:7px 9px;border-radius:8px;background:var(--surface,#fff);border:1px solid var(--line,#e4e4e7)}
.xai-qs b{display:block;font-size:12px;margin-bottom:3px}
.xai-qrow{display:flex;gap:6px;margin-top:6px}
.xai-qrow input{flex:1;min-width:0;height:30px;border:1px solid var(--line,#e4e4e7);border-radius:8px;padding:0 8px;background:var(--surface,#fff);color:var(--text,#18181b);font:inherit}
.xai-mfoot{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:7px}
.xai-tag{font-size:11.5px;font-weight:600;padding:2px 7px;border-radius:999px;border:1px solid var(--line,#e4e4e7);background:var(--surface,#fff)}
.xai-tag.ok{color:#15803d;border-color:#bbf7d0;background:#f0fdf4}
.xai-tag.no{color:#71717a}
.xai-tag.err{color:#b91c1c;border-color:#fecaca;background:#fef2f2}
html.dark .xai-tag.ok{background:#14532d;color:#bbf7d0;border-color:#166534}
html.dark .xai-tag.err{background:#450a0a;color:#fecaca;border-color:#7f1d1d}
.xai-errbox{border:1px solid #fecaca;background:#fef2f2;color:#7f1d1d;border-radius:10px;padding:8px 10px;font-size:13px;line-height:1.4;align-self:stretch;white-space:pre-wrap}
html.dark .xai-errbox{background:#2a1010;border-color:#7f1d1d;color:#fecaca}
.xai-errbox .xai-mfoot{margin-top:6px}
.xai-run{display:none;align-items:center;gap:8px;font-size:12.5px;color:var(--muted,#71717a);padding:2px 4px}
.xai-run.on{display:flex}
.xai-spin{width:14px;height:14px;border-radius:50%;border:2px solid var(--line-2,#d4d4d8);border-top-color:var(--accent,#16a34a);animation:xai-r .8s linear infinite}
@keyframes xai-r{to{transform:rotate(360deg)}}
.xai-compose{border:1px solid var(--line,#e4e4e7);border-radius:12px;background:var(--surface,#fff);padding:6px;display:flex;flex-direction:column;gap:6px}
.xai-compose:focus-within{border-color:var(--accent,#16a34a)}
.xai-thumbs{display:flex;gap:6px;flex-wrap:wrap}
.xai-thumbs:empty{display:none}
.xai-thumb{position:relative;width:64px}
.xai-thumb img{width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--line,#e4e4e7);display:block}
.xai-thumb small{display:block;font-size:10.5px;color:var(--muted,#71717a);text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.xai-thumb button{position:absolute;top:-6px;right:-6px;width:20px;height:20px;border-radius:50%;border:1px solid var(--line,#e4e4e7);background:var(--surface,#fff);color:var(--text,#18181b);cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
.xai-thumb button .i{width:12px;height:12px}
.xai-input{width:100%;box-sizing:border-box;border:0;outline:0;resize:none;background:transparent;color:var(--text,#18181b);font:inherit;font-size:13.5px;line-height:1.4;min-height:44px;max-height:180px;padding:4px 6px}
.xai-crow{display:flex;align-items:center;gap:4px}
.xai-crow .sp{flex:1}
.xai-hint{font-size:11px;color:var(--muted,#71717a)}
.xai-drop{position:absolute;inset:0;border:2px dashed var(--accent,#16a34a);border-radius:12px;background:color-mix(in srgb,var(--accent,#16a34a) 10%,transparent);display:none;align-items:center;justify-content:center;font-weight:700;color:var(--accent,#16a34a);z-index:5;pointer-events:none}
.xai-root.dragging .xai-drop{display:flex}
.xai-gdrop{position:fixed;inset:0;z-index:9000;display:none;align-items:center;justify-content:center;background:rgba(22,163,74,.10);border:3px dashed #16a34a;font-size:18px;font-weight:700;color:#15803d;pointer-events:none}
.xai-gdrop.on{display:flex}
.xai-prev-extra{display:flex;flex-direction:column;gap:6px;margin:6px 0}
.xai-danger{border:1px solid #fca5a5;background:#fef2f2;color:#991b1b;border-radius:8px;padding:7px 10px;font-size:13px}
html.dark .xai-danger{background:#2a1010;border-color:#7f1d1d;color:#fecaca}
.xai-perr{border:1px solid #fcd34d;background:#fffbeb;color:#78350f;border-radius:8px;padding:7px 10px;font-size:12.5px}
html.dark .xai-perr{background:#2b1d05;border-color:#713f12;color:#fde68a}
.xai-pdefs b,.xai-danger b,.xai-perr b{display:block;margin-bottom:2px}
.xai-code{margin:3px 0 0;padding:6px 8px;border-radius:6px;background:var(--surface-2,#f4f4f5);border:1px solid var(--line,#e4e4e7);font-family:ui-monospace,Consolas,monospace;font-size:12px;white-space:pre-wrap;max-height:140px;overflow:auto}
.xai-topbtn .i{width:16px;height:16px}
.xp-tabs:has(.xp-tab:nth-child(4)) .xp-tab:not(.on) .xp-tab-t{display:none}
@media (max-width:700px){.m-aibtn span{display:none}}
`;
function injectCss() { if (document.getElementById('xai-css')) return; const st = document.createElement('style'); st.id = 'xai-css'; st.textContent = CSS; document.head.append(st); }
injectCss();

// ================= sekme arayüzü =================
const EXAMPLES = [
  'Bu resimdeki ürünleri tabloya dök ve %20 KDV hesaplayan fonksiyonu yazıp çalıştır',
  'Durumu Bitti olanları Arsiv sayfasına taşı',
  "Adet 50'den büyük satırları yeşile boya",
  'Seçili sütunların toplamını hesaplayan fonksiyon yaz'
];
function renderTab(el, host, panel) {
  el.innerHTML = '';
  const dot = h('span', { class: 'xai-dot' }), stxt = h('span', { class: 'xai-stxt', text: 'Bağlantı denetleniyor…' });
  const setBox = h('div', { class: 'xai-set' });
  const gear = h('button', { class: 'xai-ib xai-gear', title: 'Asistan ayarları (bağlantı, model, API anahtarı)', 'aria-label': 'Asistan ayarları', html: '<span style="font-size:17px;line-height:1">⚙</span>', onclick: () => { setBox.classList.toggle('on'); if (setBox.classList.contains('on')) renderSettings(); } });
  const reload = h('button', { class: 'xai-ib', title: 'Bağlantıyı yeniden denetle', 'aria-label': 'Bağlantıyı yeniden denetle', html: icon('redo'), onclick: () => refreshStatus(true) });
  const stEl = h('div', { class: 'xai-status' }, dot, stxt, reload, gear);
  const privacy = h('div', { class: 'xai-privacy', text: 'Gizlilik: tablo içeriği yalnız kendi Claude hesabınıza / Anthropic API\'sine gider; başka hiçbir yere gönderilmez.' });
  const log = h('div', { class: 'xai-log', 'aria-live': 'polite' });
  const run = h('div', { class: 'xai-run' }, h('span', { class: 'xai-spin' }), h('span', { class: 'xai-rtxt', text: '' }), h('span', { class: 'sp', style: { flex: '1' } }),
    h('button', { class: 'xp-btn sm xai-stop', onclick: () => cancel() }, h('span', { html: icon('x') }), 'Durdur'));
  const thumbs = h('div', { class: 'xai-thumbs' });
  const ta = h('textarea', { class: 'xai-input', rows: '2', placeholder: 'Ne yapılsın? Örn. "Bu faturadaki ürünleri tabloya dök" (Enter gönderir, Shift+Enter yeni satır)', 'aria-label': 'Asistana istek' });
  const fileIn = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' }, class: 'xai-file' });
  const camIn = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: { display: 'none' }, class: 'xai-cam' });
  const btnImg = h('button', { class: 'xai-ib xai-addimg', title: 'Görsel ekle (sürükle-bırak ya da Ctrl+V de olur)', 'aria-label': 'Görsel ekle', html: icon('image'), onclick: () => fileIn.click() });
  const coarse = matchMedia('(pointer: coarse)').matches;
  const btnCam = coarse ? h('button', { class: 'xai-ib xai-camb', title: 'Kamerayla çek', 'aria-label': 'Kamerayla çek', html: icon('eye'), onclick: () => camIn.click() }) : null;
  const send = h('button', { class: 'xp-btn primary sm xai-send', onclick: () => submit() }, h('span', { html: icon('check') }), 'Gönder');
  const compose = h('div', { class: 'xai-compose' }, thumbs, ta, h('div', { class: 'xai-crow' }, btnImg, btnCam, h('span', { class: 'xai-hint', text: 'Görsel: bırak · yapıştır · seç' }), h('span', { class: 'sp' }), send), fileIn, camIn);
  const root = h('div', { class: 'xai-root' }, stEl, privacy, setBox, log, run, compose, h('div', { class: 'xai-drop', text: 'Görseli buraya bırakın' }));
  el.append(root);
  S.ui = { el, root, host, panel, dot, stxt, setBox, log, run, thumbs, ta, send, fileIn, camIn };

  fileIn.onchange = () => { addFiles([...fileIn.files]); fileIn.value = ''; };
  camIn.onchange = () => { addFiles([...camIn.files]); camIn.value = ''; };
  ta.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
  });
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(180, ta.scrollHeight) + 'px'; });
  // sekmeye sürükle-bırak
  let dc = 0;
  root.addEventListener('dragenter', e => { if (hasFiles(e)) { dc++; root.classList.add('dragging'); e.preventDefault(); } });
  root.addEventListener('dragleave', () => { dc = Math.max(0, dc - 1); if (!dc) root.classList.remove('dragging'); });
  root.addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  root.addEventListener('drop', e => { dc = 0; root.classList.remove('dragging'); if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); addFiles([...e.dataTransfer.files]); });

  function renderSettings() {
    setBox.innerHTML = '';
    const key = getKey();
    const keyIn = h('input', { type: 'password', class: 'xai-key', placeholder: key ? 'Kayıtlı (değiştirmek için yenisini yazın)' : 'sk-ant-…', autocomplete: 'off', spellcheck: 'false' });
    const show = h('button', { class: 'xp-btn sm', title: 'Göster / gizle', onclick: () => { keyIn.type = keyIn.type === 'password' ? 'text' : 'password'; } }, 'Göster');
    const save = h('button', { class: 'xp-btn sm primary xai-keysave', onclick: () => { const v = keyIn.value.trim(); if (!v) { U.toast('Anahtarı yazın', 'warn'); return; } if (!/^sk-ant-/.test(v)) { U.toast('Anthropic API anahtarı «sk-ant-» ile başlar', 'warn'); return; } LS.set('key', v); keyIn.value = ''; stCache = null; U.toast('✓ API anahtarı bu cihaza kaydedildi'); renderSettings(); refreshStatus(true); } }, 'Kaydet');
    const del = h('button', { class: 'xp-btn sm xai-keydel', disabled: !key, onclick: () => { LS.del('key'); stCache = null; U.toast('API anahtarı silindi'); renderSettings(); refreshStatus(true); } }, 'Sil');
    const cliSel = h('select', { class: 'xai-climodel' }, ...CLI_MODELS.map(m => h('option', { value: m.id, text: m.name, selected: m.id === cliModel() })));
    cliSel.onchange = () => { LS.set('cliModel', cliSel.value); U.toast('✓ Model: ' + (cliSel.selectedOptions[0] || {}).text); };
    const apiSel = h('select', { class: 'xai-apimodel' }, ...API_MODELS.map(m => h('option', { value: m.id, text: m.name, selected: m.id === apiModel() })));
    apiSel.onchange = () => { LS.set('apiModel', apiSel.value); stCache = null; refreshStatus(true); };
    setBox.append(
      h('h4', { text: 'Claude hesabı (Excello.exe ile)' }),
      h('div', { class: 'xai-note', text: 'Bilgisayarda Excello.exe ile açınca asistan, bu bilgisayardaki Claude Code üzerinden kendi Claude hesabınızı kullanır; anahtar gerekmez. Kullanım hesabınızın kotasından düşer.' }),
      h('label', { text: 'Model (Claude Code)' }), cliSel,
      h('h4', { text: 'API anahtarı (yedek: iPad / web sayfası)', style: { marginTop: '12px' } }),
      key ? h('div', { class: 'xai-saved', text: 'Kayıtlı anahtar: ' + key.slice(0, 7) + '…' + key.slice(-4) }) : h('div', { class: 'xai-saved', text: 'Kayıtlı anahtar yok.' }),
      h('div', { class: 'xai-keyrow' }, keyIn, show, save, del),
      h('div', { class: 'xai-note', text: 'Anahtar yalnız bu cihazda (tarayıcı belleğinde) saklanır ve yalnız api.anthropic.com\'a gönderilir; başka hiçbir yere gitmez. Paylaşılan cihazda "Sil" ile kaldırın.' }),
      h('label', { text: 'Model (API anahtarı)' }), apiSel);
  }
  renderLog(); refreshStatus(false);
  renderThumbs();
}
function hasFiles(e) { const dt = e.dataTransfer; return !!dt && [...(dt.types || [])].includes('Files'); }
async function refreshStatus(force) {
  const ui = S.ui; if (!ui) return;
  if (customTransport) { ui.dot.className = 'xai-dot ok'; ui.stxt.textContent = 'Test taşıyıcısı (sahte bağlantı)'; return; }
  const st = await status(force);
  ui.dot.className = 'xai-dot ' + (st.mode === 'bridge' ? 'ok' : st.mode === 'key' ? (st.ok ? 'ok' : 'warn') : 'bad');
  ui.stxt.textContent = st.detail;
  ui.root.dataset.mode = st.mode;
}
function renderThumbs() {
  const ui = S.ui; if (!ui) return;
  ui.thumbs.innerHTML = '';
  S.images.forEach((im, i) => ui.thumbs.append(h('div', { class: 'xai-thumb', title: `${im.name} · ${im.w}×${im.h} · ${fmtSize(im.size)}` + (im.resized ? ' (küçültüldü)' : '') },
    h('img', { src: im.dataUrl, alt: im.name }), h('small', { text: fmtSize(im.size) }),
    h('button', { 'aria-label': 'Görseli kaldır', title: 'Kaldır', html: icon('x'), onclick: () => { S.images.splice(i, 1); renderThumbs(); } }))));
}
async function addFiles(files) {
  files = (files || []).filter(Boolean); if (!files.length) return;
  const errs = [];
  for (const f of files) {
    if (S.images.length >= MAX_IMAGES) { errs.push(`En çok ${MAX_IMAGES} görsel eklenebilir.`); break; }
    try { S.images.push(await prepImage(f)); } catch (e) { errs.push(e.message || String(e)); }
  }
  renderThumbs();
  if (errs.length) U.toast(errs[0], 'warn');
  else U.toast('✓ ' + files.length + ' görsel eklendi');
  if (S.ui) S.ui.ta.focus();
}
function scrollEnd() { const ui = S.ui; if (ui) requestAnimationFrame(() => { ui.log.scrollTop = ui.log.scrollHeight; }); }
function renderLog() {
  const ui = S.ui; if (!ui) return;
  ui.log.innerHTML = '';
  if (!S.msgs.length) {
    ui.log.append(h('div', { class: 'xai-empty' },
      h('p', { text: 'Asistan isteğinizi ya da eklediğiniz görseli inceler; hücreleri doldurur, fonksiyon (def) yazar, komutları çalıştırır. Her değişiklik önce ön izlemede gösterilir; onaylamadan tabloya bir şey yazılmaz.' }),
      h('div', { class: 'xai-chips' }, ...EXAMPLES.map(x => h('button', { class: 'xai-chip', text: x, onclick: () => { ui.ta.value = x; ui.ta.focus(); ui.ta.dispatchEvent(new Event('input')); } })))));
  }
  S.msgs.forEach(m => ui.log.append(renderMsg(m)));
  scrollEnd();
}
function actionLine(a) {
  switch (a.type) {
    case 'set_cells': return { t: (a.start === 'new_sheet' ? `Yeni sayfa «${a.sheet_name || 'Yeni tablo'}»: ` : (a.start === 'append' || !a.start) ? 'Tablonun altına: ' : a.start + ' hücresinden: ') + `${(a.rows || []).length} satır` + (a.headers ? `, ${a.headers.length} sütun (${clip(a.headers.join(', '), 60)})` : '') };
    case 'set_formula': return { t: `${a.cell}: ${a.formula}` };
    case 'def': return { t: 'Fonksiyon: ' + clip(String(a.code).split('\n')[0], 80), code: true };
    case 'run': { const dg = isDanger(a.command); return { t: 'Komut: ' + a.command + (a.choose_term ? ` (arama: «${a.choose_term}»)` : ''), d: dg.length ? (dg.includes('del') ? ' — satır siler' : ' — satır taşır') : '', code: true }; }
    case 'style': return { t: `Biçim ${a.range}` + (a.bg ? ' dolgu ' + a.bg : '') + (a.fc ? ' yazı ' + a.fc : '') + (a.bold ? ' kalın' : '') };
    case 'add_sheet': return { t: `Yeni sayfa: «${a.name}»` };
    case 'rename_sheet': return { t: `Sayfa adı: «${a.sheet}» → «${a.new_name}»` };
  }
  return { t: a.type };
}
function renderMsg(m) {
  if (m.role === 'user') {
    return h('div', { class: 'xai-msg u' }, m.text || '', m.images && m.images.length ? h('div', { class: 'xai-mthumbs' }, ...m.images.map(im => h('img', { src: im.dataUrl, alt: im.name, title: im.name }))) : null);
  }
  if (m.role === 'error') {
    return h('div', { class: 'xai-errbox', role: 'alert' }, h('b', { text: 'Asistan çalışmadı: ' }), m.text,
      h('div', { class: 'xai-mfoot' }, m.retry ? h('button', { class: 'xp-btn sm xai-retry', onclick: () => { S.msgs.splice(S.msgs.indexOf(m), 1); renderLog(); runReq(S.lastReq); } }, 'Yeniden dene') : null));
  }
  const el = h('div', { class: 'xai-msg a' });
  if (m.say) el.append(h('div', { class: 'xai-say', text: m.say }));
  if (m.actions && m.actions.length) {
    const ul = h('ul', { class: 'xai-acts' });
    m.actions.forEach(a => { const L = actionLine(a); ul.append(h('li', { class: L.d ? 'd' : '' }, L.code ? h('code', { text: L.t }) : L.t, L.d || '')); });
    el.append(ul);
  }
  if (m.questions && m.questions.length) {
    const inp = h('input', { class: 'xai-qin', placeholder: 'Yanıtınız…' });
    const go = () => { const v = inp.value.trim(); if (!v) return; submit(v); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    el.append(h('div', { class: 'xai-qs' }, h('b', { text: 'Asistanın sorusu:' }), ...m.questions.map(q => h('div', { text: '• ' + q })),
      h('div', { class: 'xai-qrow' }, inp, h('button', { class: 'xp-btn sm primary', onclick: go }, 'Yanıtla'))));
  }
  const foot = h('div', { class: 'xai-mfoot' });
  if (m.state === 'applied') {
    foot.append(h('span', { class: 'xai-tag ok', text: '✓ Uygulandı' }));
    if (m.undo) foot.append(h('button', { class: 'xp-btn sm xai-undo', onclick: async () => { const ok = await m.undo(); if (ok) { m.state = 'undone'; m.undo = null; renderLog(); U.toast('Asistanın değişikliği geri alındı'); } } }, h('span', { html: icon('undo') }), 'Geri al'));
  } else if (m.state === 'rejected') {
    foot.append(h('span', { class: 'xai-tag no', text: 'Uygulanmadı (vazgeçildi)' }), h('button', { class: 'xp-btn sm xai-reapply', onclick: () => doApply(m) }, h('span', { html: icon('eye') }), 'Yeniden ön izle'));
  } else if (m.state === 'undone') foot.append(h('span', { class: 'xai-tag no', text: 'Geri alındı' }));
  else if (m.state === 'failed') foot.append(h('span', { class: 'xai-tag err', text: 'Uygulanamadı' }));
  else if (m.state === 'pending' && m.actions && m.actions.length) foot.append(h('button', { class: 'xp-btn sm primary xai-apply', onclick: () => doApply(m) }, h('span', { html: icon('eye') }), 'Ön izle ve uygula'));
  if (m.applied && m.applied.length && m.state === 'applied') el.append(h('div', { class: 'xai-note xai-applied', title: (m.details || []).join(' / '), text: m.applied.join(' · ') }));
  if (m.errors && m.errors.length) el.append(h('div', { class: 'xai-note', style: { color: '#b91c1c' }, text: 'Atlanan: ' + m.errors.join(' · ') }));
  if (foot.childNodes.length) el.append(foot);
  return el;
}
function setBusy(on, label) {
  const ui = S.ui; S.busy = on;
  clearInterval(S.timer);
  if (!ui) return;
  ui.run.classList.toggle('on', on); ui.send.disabled = on;
  const txt = ui.run.querySelector('.xai-rtxt');
  if (on) {
    S.t0 = Date.now();
    const tick = () => { txt.textContent = (label || 'Claude düşünüyor…') + ' ' + Math.round((Date.now() - S.t0) / 1000) + ' sn'; };
    tick(); S.timer = setInterval(tick, 1000);
  }
}
function submit(textOverride) {
  const ui = S.ui; if (!ui) { open(); return; }
  if (S.busy) { U.toast('Asistan çalışıyor; bitmesini bekleyin ya da Durdur\'a basın', 'warn'); return; }
  const text = (textOverride != null ? String(textOverride) : ui.ta.value).trim();
  if (!text && !S.images.length) { U.toast('Bir istek yazın ya da görsel ekleyin', 'warn'); ui.ta.focus(); return; }
  const images = S.images.slice();
  S.msgs.push({ role: 'user', text, images });
  if (textOverride == null) { ui.ta.value = ''; ui.ta.style.height = ''; }
  S.images = []; renderThumbs(); renderLog();
  runReq({ text, images });
}
async function runReq(req) {
  if (!req) return;
  S.lastReq = req;
  const ui = S.ui;
  const ctrl = new AbortController(); S.ctrl = ctrl;
  const t = setTimeout(() => { try { ctrl.abort('timeout'); } catch (e) { } }, S.timeoutMs);
  let mode = ''; try { mode = customTransport ? 'test' : (await status()).mode; } catch (e) { }
  setBusy(true, mode === 'bridge' ? 'Claude düşünüyor (Claude hesabınız)…' : 'Claude düşünüyor…');
  let plan;
  try {
    const host = (ui && ui.host) || defaultHost();
    plan = await ask({ text: req.text, images: req.images, host, signal: ctrl.signal, history: hist().slice(0, -1) });
  } catch (e) {
    clearTimeout(t); setBusy(false); S.ctrl = null;
    const code = e.code || (ctrl.signal.aborted ? (ctrl.signal.reason === 'timeout' ? 'timeout' : 'cancelled') : 'error');
    if (code === 'cancelled') S.msgs.push({ role: 'error', text: MSG.cancelled, retry: true });
    else S.msgs.push({ role: 'error', text: e.code ? e.message : (code === 'timeout' ? MSG.timeout : 'Beklenmeyen hata: ' + (e.message || e)), retry: !['none'].includes(code), code });
    renderLog(); refreshStatus(false);
    return;
  }
  clearTimeout(t); setBusy(false); S.ctrl = null;
  const m = { role: 'assistant', say: plan.say, actions: plan.actions, questions: plan.questions, raw: plan.raw, state: plan.actions.length ? 'pending' : 'info' };
  S.msgs.push(m); renderLog();
  if (plan.actions.length) doApply(m);
}
async function doApply(m) {
  const host = (S.ui && S.ui.host) || defaultHost();
  let r;
  try { r = await apply({ actions: m.actions }, host); }
  catch (e) { console.error(e); r = { ok: false, error: 'Uygulanamadı: ' + (e.message || e) }; }
  if (r.ok && !r.nothing) { m.state = 'applied'; m.applied = r.applied; m.details = r.details; m.errors = r.errors; m.undo = r.undo; U.toast('✓ ' + (r.applied[0] || 'Uygulandı') + (r.applied.length > 1 ? ' (+' + (r.applied.length - 1) + ')' : '')); }
  else if (r.ok && r.nothing) { m.state = 'info'; m.errors = r.errors; m.applied = r.applied; }
  else if (r.cancelled) m.state = 'rejected';
  else { m.state = 'failed'; m.errors = [r.error || 'Bilinmeyen hata']; }
  renderLog();
  return r;
}
function cancel() {
  if (S.ctrl) { try { S.ctrl.abort('cancel'); } catch (e) { } }
  const b = bridge(); if (b && !customTransport) fetch(b.base + '/iptal', { method: 'POST', headers: { 'X-Excello-Token': b.token } }).catch(() => { });
}

// ================= açma / kısayollar =================
function panel() { try { return XP().panels[0] || null; } catch (e) { return null; } }
function open(text) {
  const p = panel(); if (!p) { U.toast('Panel hazır değil'); return; }
  p.show('ai');
  setTimeout(() => { if (S.ui) { if (text) { S.ui.ta.value = text; } S.ui.ta.focus(); refreshStatus(false); } }, 30);
}
function toggle() { const p = panel(); if (!p) return; if (p.isOpen() && p.current() === 'ai') p.close(); else open(); }

if (G.XP && G.XP.registerTab) G.XP.registerTab({ id: 'ai', title: 'Asistan', icon: 'wand', order: 40, render: renderTab, update: () => refreshStatus(false) });

// üst çubuğa "Asistan" düğmesi (panel.js / app.js / modern.js değişmeden)
function topButtons() {
  const mk = cls => { const b = h('button', { class: cls, title: 'Asistan (Claude): resimden tablo, fonksiyon ve komut', 'aria-label': 'Asistan', html: icon('wand') + '<span class="xp-tl">Asistan</span>', onclick: () => toggle() }); return b; };
  const cp = document.getElementById('btnPanel');
  if (cp && !document.getElementById('btnAI')) { const b = mk('xp-topbtn xai-topbtn'); b.id = 'btnAI'; cp.parentNode.insertBefore(b, cp); }
  // modern: üst alan her çizimde yeniden kuruluyor; kaybolursa yeniden ekle
  const m = document.getElementById('m'); if (!m) return;
  const put = () => {
    const grp = m.querySelector('.m-panelgrp'); if (!grp) return false;
    const hd = grp.parentNode; if (!hd.querySelector('.m-aibtn')) { const b = mk('btn m-aibtn xai-topbtn'); b.innerHTML = icon('wand') + '<span>Asistan</span>'; hd.insertBefore(b, grp); }
    return hd;
  };
  let hd = put();
  const watchHd = el => new MutationObserver(() => put()).observe(el, { childList: true });
  if (hd) watchHd(hd);
  else { const mo = new MutationObserver(() => { const x = put(); if (x) { mo.disconnect(); watchHd(x); } }); mo.observe(m, { childList: true, subtree: true }); }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', topButtons); else setTimeout(topButtons, 0);

// komut çubuğunda "? …" ya da "ai: …" → asistana
const AI_PREFIX = /^\s*(?:\?|ai:)\s*(\S[\s\S]*)$/i;
function barToAi(inp) {
  const m = AI_PREFIX.exec(inp.value || ''); if (!m) return false;
  const text = m[1].trim();
  if (inp.id === 'fInput') { const c = document.getElementById('fCancel'); if (c) c.click(); else { inp.value = ''; inp.blur(); } }
  else { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.blur(); }
  open();
  setTimeout(() => submit(text), 60);
  return true;
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  const t = e.target; if (!t || !(t.id === 'fInput' || (t.classList && t.classList.contains('xp-cinp')))) return;
  if (!AI_PREFIX.test(t.value || '')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  barToAi(t);
}, true);
document.addEventListener('click', e => {
  const b = e.target && e.target.closest && e.target.closest('.xp-run'); if (!b) return;
  const inp = b.parentNode && b.parentNode.querySelector('.xp-cinp'); if (!inp || !AI_PREFIX.test(inp.value || '')) return;
  e.preventDefault(); e.stopImmediatePropagation(); barToAi(inp);
}, true);

// tabloya doğrudan sürükle-bırak (yalnız görseller; xlsx vb. uygulamanın kendi içe aktarmasına kalır)
let gdrop = null;
const imgDrag = e => { const dt = e.dataTransfer; if (!dt || ![...(dt.types || [])].includes('Files')) return false; const it = [...(dt.items || [])]; return it.length > 0 && it.every(x => x.kind === 'file' && /^image\//.test(x.type)); };
const inAiPane = t => !!(t && t.closest && t.closest('.xai-root'));
addEventListener('dragover', e => {
  if (inAiPane(e.target) || !imgDrag(e)) return;
  e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy';
  if (!gdrop) { gdrop = h('div', { class: 'xai-gdrop', text: 'Görseli asistana bırakın' }); document.body.append(gdrop); }
  gdrop.classList.add('on'); clearTimeout(gdrop._t); gdrop._t = setTimeout(() => gdrop.classList.remove('on'), 250);
}, true);
addEventListener('drop', e => {
  if (inAiPane(e.target)) return;
  const fs = [...((e.dataTransfer && e.dataTransfer.files) || [])];
  if (!fs.length || !fs.every(f => /^image\//.test(f.type))) return;
  e.preventDefault(); e.stopPropagation();
  if (gdrop) gdrop.classList.remove('on');
  open(); setTimeout(() => addFiles(fs), 40);
}, true);
// panodan görsel (Ctrl+V): asistan sekmesindeyken her zaman; tabloda yalnız panoda metin yoksa (Excel'den kopyalanan hücreler bozulmasın)
document.addEventListener('paste', e => {
  const cd = e.clipboardData; if (!cd) return;
  const files = [...(cd.files || [])].filter(f => /^image\//.test(f.type));
  if (!files.length) return;
  const t = e.target; const inPane = inAiPane(t) || inAiPane(document.activeElement);
  const hasText = [...(cd.types || [])].some(x => x === 'text/plain' || x === 'text/html');
  if (!inPane) { if (hasText) return; const tag = (t && t.tagName) || ''; if (/^(INPUT|TEXTAREA)$/.test(tag) && !(t.classList && t.classList.contains('editor'))) return; }
  e.preventDefault(); e.stopPropagation();
  open(); setTimeout(() => addFiles(files), 40);
}, true);

// ================= dışa açık =================
G.XAI = {
  ask, apply, status: (force) => customTransport ? Promise.resolve({ mode: 'test', ok: true, detail: 'Test taşıyıcısı' }) : status(force), setTransport, open, toggle, cancel,
  // arayüz / testler için
  submit, addFiles, prepImage, parsePlan, extractJSON, systemPrompt, buildContext, execPlan, state: S, bridge, PLAN_SCHEMA, API_MODELS, CLI_MODELS,
  _reset() { S.msgs = []; S.images = []; renderLog(); renderThumbs(); }
};
})(window);
