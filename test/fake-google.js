// 在 Node（測試）或瀏覽器（展示版）裡模擬 Google 試算表，執行真正的 Code.gs
(function (root) {
  function fakeGoogle() {
    const sheets = {}, props = {};
    const cell = v => typeof v === 'string' && v[0] === "'" ? v.slice(1) : typeof v === 'string' && v[0] === '=' ? '#FORMULA' : v;
    function sheet() {
      const d = [];
      return { d, max: 4, setFrozenRows() {}, hideColumns() {}, getLastRow: () => d.length, getMaxRows() { return this.max; }, insertRowAfter() { this.max++; },
        getDataRange: () => ({ getValues: () => { const w = Math.max(...d.map(r => r.length)); return d.map(r => Array.from({ length: w }, (_, i) => r[i] ?? '')); } }),
        getRange(r, c, h, w) {
          if (r + h - 1 > Math.max(this.max, d.length)) throw new Error('超出範圍');
          return { setNumberFormat() {}, setValues(v) { if (v.length !== h || v[0].length !== w) throw new Error('大小不符'); d[r - 1] ??= []; v[0].forEach((x, i) => { d[r - 1][c - 1 + i] = cell(x); }); } };
        } };
    }
    return { sheets, props, env: {
      SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = sheet()) }), flush() {} },
      LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
      PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty(k, v) { props[k] = v; } }) },
      ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ s, setMimeType() { return this; } }) },
      Utilities: { formatDate: d => new Date(+d + 288e5).toISOString().slice(0, 16).replace('T', ' '), getUuid: () => Array.from({ length: 4 }, () => Math.random().toString(16).slice(2, 10).padEnd(8, '0')).join('-') },
    } };
  }
  if (typeof module === 'undefined') { root.fakeGoogle = fakeGoogle; return; }
  module.exports = function () {
    const f = fakeGoogle(), vm = require('vm'), ctx = vm.createContext(f.env);
    vm.runInContext(require('fs').readFileSync(require('path').join(__dirname, '../apps-script/Code.gs'), 'utf8'), ctx);
    f.raw = body => ctx.doPost({ postData: { contents: body } }).s;
    f.call = q => JSON.parse(f.raw(JSON.stringify(q)));
    return f;
  };
})(typeof window !== 'undefined' ? window : globalThis);
