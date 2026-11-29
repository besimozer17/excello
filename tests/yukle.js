// Testler için: tarayıcı dosyalarını (IIFE) sahte bir window içinde yükler. io.js gerekmez.
'use strict';
const vm = require('vm');
const fs = require('fs');
const path = require('path');

module.exports = function yukle(dosyalar) {
  const ctx = { console, Date, Math, JSON, Intl, setTimeout, clearTimeout, Promise };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of dosyalar || ['formula.js', 'model.js', 'cmd.js']) {
    const p = path.join(__dirname, '..', 'js', f);
    vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: p });
  }
  return { XF: ctx.XF, XM: ctx.XM, XCMD: ctx.XCMD, ctx };
};
