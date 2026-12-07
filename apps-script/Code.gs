/**
 * 拆帳本小程式：把網頁送來的帳寫進這份試算表。
 * 用法：在試算表的「擴充功能 → Apps Script」貼上整份，部署成「網頁應用程式」，
 *       執行身分選「我」，誰可以存取選「任何人」。
 * 誰能登入由「成員」分頁決定：填工號和名字就能用，「停用」欄填任何字就不能再登入。
 * 下面這行讓程式只能碰這一份試算表，碰不到你雲端硬碟的其他檔案。
 * @OnlyCurrentDoc
 */
const VERSION = 2;
const M_TAB = '成員', R_TAB = '帳本';
const M_HEAD = ['工號', '名字', '停用', '代碼（程式用，不要改）'];
const R_HEAD = ['日期', '項目', '類型', '金額', '付款人', '分攤', '狀態', '最後修改', '修改者', '帳目代碼', '資料'];
const R_STATUS = 6, R_ID = 9, R_DATA = 10;

function doGet() { return out_({ ok: true, app: 'split', version: VERSION }); }
function doPost(e) {
  try { return out_(handle_(JSON.parse(e.postData.contents))); }
  catch (err) { return out_({ ok: false, code: err.code || 'error', error: err.code ? err.message : '小程式出錯：' + err.message }); }
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function stop_(code, msg) { const e = new Error(msg); e.code = code; throw e; }

function handle_(q) {
  if (q.op === 'ping') return locked_(() => { const n = members_().length; tab_(R_TAB, R_HEAD); return { ok: true, app: 'split', version: VERSION, members: n }; });
  let ms = members_();
  if (ms.some(m => !m.id)) ms = locked_(members_); // 新填的成員在這裡補上代碼
  const me = login_(ms, q.eid);
  if (q.op === 'get') return q.tag === tag_(ms) ? { ok: true, same: true } : state_(ms, me);
  return locked_(() => {
    if (q.op === 'put') putRecord_(ms, me, q);
    else if (q.op === 'del') delRecord_(ms, me, q);
    else stop_('bad', '小程式版本太舊，請更新');
    const p = PropertiesService.getScriptProperties();
    p.setProperty('rev', String(rev_() + 1));
    SpreadsheetApp.flush();
    return state_(ms, me);
  });
}
let held_ = false;
function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) stop_('busy', '同時太多人在存，請再按一次');
  held_ = true;
  try { return fn(); } finally { held_ = false; lock.releaseLock(); }
}

/* ---------- 成員與登入 ---------- */
function eid_(s) { return String(s == null ? '' : s).normalize('NFKC').trim().toUpperCase(); }
function members_() {
  const sh = tab_(M_TAB, M_HEAD), out = [];
  rows_(sh).forEach((v, i) => {
    const name = String(v[1] || '').trim().slice(0, 12), eid = eid_(v[0]);
    if (!name && !eid) return;
    let id = String(v[3] || '');
    if (!id && held_) { id = 'm' + Utilities.getUuid().replace(/-/g, '').slice(0, 11); sh.getRange(i + 2, 4, 1, 1).setValues([[id]]); }
    out.push({ id: id, eid: eid, name: name || '沒填名字', off: String(v[2] || '').trim() !== '' });
  });
  return out;
}
function login_(ms, eid) {
  const e = eid_(eid), m = e && ms.filter(x => x.eid === e && !x.off)[0];
  if (!m) stop_('login', '找不到這個工號，請管理帳本的人加進成員表');
  return m;
}

/* ---------- 記帳 ---------- */
function putRecord_(ms, me, q) {
  const r = clean_(ms, q.record), sh = tab_(R_TAB, R_HEAD), old = find_(sh, r.id);
  r.by = me.name;
  if (old) {
    const o = JSON.parse(old.vals[R_DATA]);
    if (old.vals[R_STATUS] !== '已刪除') {
      if (o.op === r.op) return; // 斷線重送
      if (o.v !== q.record.v) stop_('conflict', '別人剛改過這筆，請重新打開再改');
    }
    r.v = (o.v || 0) + 1;
  } else {
    if (q.record.v) stop_('conflict', '這筆已經不在了');
    r.v = 1;
  }
  put_(sh, old ? old.row : 0, rRow_(ms, r, '有效', q.text));
}
function delRecord_(ms, me, q) {
  const sh = tab_(R_TAB, R_HEAD), old = find_(sh, q.rid);
  if (!old || old.vals[R_STATUS] === '已刪除') return;
  const o = JSON.parse(old.vals[R_DATA]);
  if (o.v !== q.v) stop_('conflict', '別人剛改過這筆，請重新打開再刪');
  o.by = me.name; o.at = now_();
  put_(sh, old.row, rRow_(ms, o, '已刪除', old.vals[5]));
}
// 只留下認得的欄位，並確認金額和人員合理
function clean_(ms, r) {
  const has = id => typeof id === 'string' && id !== '' && ms.some(m => m.id === id);
  const okInt = n => Number.isInteger(n) && n > 0 && n <= 99999999;
  if (!r || !/^[A-Za-z0-9]{6,40}$/.test(r.id || '') || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) stop_('bad', '帳目資料不對');
  if (!okInt(r.amount)) stop_('bad', '金額不對');
  const base = { id: r.id, op: String(r.op || '').slice(0, 40), date: r.date, at: now_(), amount: r.amount };
  if (r.type === 'pay') {
    if (!has(r.from) || !has(r.to) || r.from === r.to) stop_('bad', '還款資料不對');
    return Object.assign(base, { type: 'pay', from: r.from, to: r.to });
  }
  const parts = {}, mode = r.split && r.split.mode;
  if (['equal', 'shares', 'each'].indexOf(mode) < 0) stop_('bad', '分法不對');
  Object.keys(r.split.parts || {}).forEach(k => {
    if (!has(k)) stop_('bad', '成員有變動，請重新打開再記');
    if (!okInt(r.split.parts[k])) stop_('bad', '分攤數字不對');
    parts[k] = r.split.parts[k];
  });
  if (!Object.keys(parts).length) stop_('bad', '至少選一個人分攤');
  if (!has(r.payer)) stop_('bad', '成員有變動，請重新打開再記');
  return Object.assign(base, { type: 'exp', title: String(r.title || '').trim().slice(0, 40) || '沒寫項目', payer: r.payer, split: { mode: mode, parts: parts } });
}

/* ---------- 回給網頁的資料：只有名字，不含任何人的工號 ---------- */
function rev_() { return Number(PropertiesService.getScriptProperties().getProperty('rev')) || 0; }
function tag_(ms) { return rev_() + '|' + ms.map(m => m.id + m.name + (m.off ? '-' : '')).join(); }
function state_(ms, me) {
  const records = rows_(tab_(R_TAB, R_HEAD)).filter(v => v[R_DATA] && v[R_STATUS] !== '已刪除').map(v => JSON.parse(v[R_DATA]));
  const list = ms.map(m => ({ id: m.id, name: m.name, off: m.off }));
  // 成員列被刪掉但還有帳的人，補一個佔位，帳才算得平
  const seen = {}; list.forEach(m => { seen[m.id] = 1; });
  records.forEach(r => (r.type === 'pay' ? [r.from, r.to] : [r.payer].concat(Object.keys(r.split.parts))).forEach(id => {
    if (!seen[id]) { seen[id] = 1; list.push({ id: id, name: '已移除', off: true }); }
  }));
  return { ok: true, rev: rev_(), tag: tag_(ms), me: me.id, members: list, records: records };
}

/* ---------- 試算表讀寫 ---------- */
function now_() { return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm'); }
function tab_(name, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, head.length).setValues([head]);
    sh.setFrozenRows(1);
    if (name === M_TAB) sh.getRange(2, 1, sh.getMaxRows() - 1, 2).setNumberFormat('@'); // 工號開頭的 0 才不會不見
    else sh.hideColumns(R_ID + 1, 2);
  }
  return sh;
}
function rows_(sh) { return sh.getDataRange().getValues().slice(1).map(v => v.map(x => typeof x === 'string' ? x.replace(/^'/, '') : x)); }
function find_(sh, id) {
  const all = rows_(sh), i = all.findIndex(v => String(v[R_ID]) === String(id));
  return i < 0 ? null : { row: i + 2, vals: all[i] };
}
function put_(sh, row, vals) {
  if (!row) {
    row = sh.getLastRow() + 1;
    if (row > sh.getMaxRows()) sh.insertRowAfter(sh.getMaxRows());
  }
  sh.getRange(row, 1, 1, vals.length).setValues([vals]);
}
// 開頭加 ' 讓試算表當純文字，避免有人打「=」變成公式
function t_(s) { return "'" + String(s == null ? '' : s); }
function rRow_(ms, r, status, text) {
  const n = id => (ms.filter(m => m.id === id)[0] || { name: '已移除' }).name, pay = r.type === 'pay';
  return [t_(r.date), t_(pay ? '還款' : r.title), pay ? '還款' : '支出', r.amount, t_(n(pay ? r.from : r.payer)),
    t_(pay ? '給 ' + n(r.to) : String(text || '').slice(0, 500)), status, t_(r.at), t_(r.by), t_(r.id), JSON.stringify(r)];
}
