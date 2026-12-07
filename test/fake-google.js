// 測試用：在 Node 裡模擬 Google 試算表，直接執行真正的 Code.gs
const fs = require('fs'), path = require('path'), vm = require('vm');
module.exports = function () {
  const sheets = {};
  const cell = v => typeof v === 'string' && v[0] === "'" ? v.slice(1) : typeof v === 'string' && v[0] === '=' ? '#FORMULA' : v;
  function sheet() {
    const d = [];
    return { d, max: 3, setFrozenRows() {}, hideColumns() {}, getLastRow: () => d.length, getMaxRows() { return this.max; }, insertRowAfter() { this.max++; },
      getDataRange: () => ({ getValues: () => d.map(r => [...r]) }),
      getRange(r, c, h, w) { if (r > this.max) throw new Error('超出範圍'); return { setValues(v) { if (v[0].length !== w) throw new Error('欄數不符'); d[r - 1] = v[0].map(cell); } }; } };
  }
  const ctx = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = sheet()) }), flush() {} },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ s, setMimeType() { return this; } }) },
    Utilities: { formatDate: () => '2026-12-07 18:30' },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), ctx);
  return { sheets, raw: body => ctx.doPost({ postData: { contents: body } }).s, call: q => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(q) } }).s) };
};
