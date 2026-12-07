/**
 * 拆帳本小程式：把網頁送來的帳寫進這份試算表。
 * 用法：在試算表的「擴充功能 → Apps Script」貼上整份，部署成「網頁應用程式」，
 *       執行身分選「我」，誰可以存取選「任何人」。
 * 下面這行讓程式只能碰這一份試算表，碰不到你雲端硬碟的其他檔案。
 * @OnlyCurrentDoc
 */
const VERSION = 1;
const G_TAB = '群組', R_TAB = '明細';
const G_HEAD = ['群組', '成員', '狀態', '建立時間', '群組代碼', '資料'];
const R_HEAD = ['日期', '群組', '項目', '類別', '類型', '金額', '付款人', '分攤', '狀態', '最後修改', '修改者', '帳目代碼', '群組代碼', '資料'];
const G_ID = 4, G_DATA = 5, R_ID = 11, R_GID = 12, R_DATA = 13;

function doGet() { return out_({ ok: true, app: 'split', version: VERSION }); }
function doPost(e) {
  try { return out_(handle_(JSON.parse(e.postData.contents))); }
  catch (err) { return out_({ ok: false, code: err.code || 'error', error: err.code ? err.message : '小程式出錯：' + err.message }); }
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function stop_(code, msg) { const e = new Error(msg); e.code = code; throw e; }

function handle_(q) {
  if (q.op === 'ping') return { ok: true, app: 'split', version: VERSION };
  if (!/^[A-Za-z0-9]{20,40}$/.test(q.gid || '')) stop_('bad', '連結不完整');
  if (q.op === 'get') {
    const hit = group_(q.gid);
    return q.rev === hit.g.rev ? { ok: true, same: true } : state_(hit.g);
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) stop_('busy', '同時太多人在存，請再按一次');
  try {
    const g = write_(q);
    SpreadsheetApp.flush();
    return state_(g);
  } finally { lock.releaseLock(); }
}

function write_(q) {
  if (q.op === 'create') {
    const old = find_(tab_(G_TAB, G_HEAD), G_ID, q.gid);
    if (old) return group_(q.gid).g; // 斷線重送，同一個群組不重複建立
    const g = { id: q.gid, name: text_(q.name, 30, '群組名稱'), members: [], rev: 1 };
    if (!Array.isArray(q.members) || !q.members.length || q.members.length > 30) stop_('bad', '成員人數不對');
    q.members.forEach(m => addMember_(g, m));
    put_(tab_(G_TAB, G_HEAD), 0, gRow_(g, '使用中', now_()));
    return g;
  }
  const hit = group_(q.gid), g = hit.g;
  let status = '使用中';
  if (q.op === 'put') putRecord_(g, q);
  else if (q.op === 'del') delRecord_(g, q);
  else if (q.op === 'addMember') { if (!g.members.some(m => m.id === q.member.id)) addMember_(g, q.member); }
  else if (q.op === 'rmMember') {
    if (records_(g.id).some(r => uses_(r, q.mid))) stop_('bad', '這個人已經有帳，不能移除');
    if (g.members.length < 2) stop_('bad', '至少要留一個人');
    g.members = g.members.filter(m => m.id !== q.mid);
  } else if (q.op === 'delGroup') status = '已刪除';
  else stop_('bad', '小程式版本太舊，請更新');
  g.rev++;
  put_(tab_(G_TAB, G_HEAD), hit.row, gRow_(g, status, hit.created));
  return g;
}

function addMember_(g, m) {
  const name = text_(m.name, 12, '名字');
  if (!/^[A-Za-z0-9]{4,40}$/.test(m.id || '')) stop_('bad', '成員資料不對');
  if (g.members.some(x => x.name === name)) stop_('bad', '已經有同名的成員');
  g.members.push({ id: m.id, name: name });
}
function putRecord_(g, q) {
  const r = clean_(g, q.record), sh = tab_(R_TAB, R_HEAD), old = find_(sh, R_ID, r.id);
  if (old) {
    const o = JSON.parse(old.vals[R_DATA]);
    if (String(old.vals[R_GID]) !== g.id) stop_('bad', '帳目不屬於這個群組');
    if (old.vals[8] !== '已刪除') {
      if (o.op === r.op) return; // 斷線重送
      if (o.v !== q.record.v) stop_('conflict', '別人剛改過這筆，請重新打開再改');
    }
    r.v = (o.v || 0) + 1;
  } else {
    if (q.record.v) stop_('conflict', '這筆已經不在了');
    r.v = 1;
  }
  put_(sh, old ? old.row : 0, rRow_(g, r, '有效', q.text));
}
function delRecord_(g, q) {
  const sh = tab_(R_TAB, R_HEAD), old = find_(sh, R_ID, q.rid);
  if (!old || old.vals[8] === '已刪除') return;
  if (String(old.vals[R_GID]) !== g.id) stop_('bad', '帳目不屬於這個群組');
  const o = JSON.parse(old.vals[R_DATA]);
  if (o.v !== q.v) stop_('conflict', '別人剛改過這筆，請重新打開再刪');
  o.by = String(q.by || '').slice(0, 12); o.at = now_();
  put_(sh, old.row, rRow_(g, o, '已刪除', old.vals[7]));
}

// 只留下認得的欄位，並確認金額和人員合理
function clean_(g, r) {
  const has = id => g.members.some(m => m.id === id);
  const okInt = (n, max) => Number.isInteger(n) && n > 0 && n <= max;
  if (!/^[A-Za-z0-9]{6,40}$/.test(r.id || '') || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) stop_('bad', '帳目資料不對');
  const base = { id: r.id, op: String(r.op || '').slice(0, 40), date: r.date, by: String(r.by || '').slice(0, 12), at: now_() };
  if (typeof r.amount !== 'number' || !okInt(Math.abs(r.amount), 99999999)) stop_('bad', '金額不對');
  if (r.type === 'pay') {
    if (r.amount < 0 || !has(r.from) || !has(r.to) || r.from === r.to) stop_('bad', '還款資料不對');
    return Object.assign(base, { type: 'pay', from: r.from, to: r.to, amount: r.amount });
  }
  const parts = {}, mode = r.split && r.split.mode;
  if (['equal', 'shares', 'each'].indexOf(mode) < 0) stop_('bad', '分法不對');
  Object.keys(r.split.parts || {}).forEach(k => {
    if (!has(k)) stop_('bad', '成員有變動，請重新打開再記');
    if (!okInt(r.split.parts[k], 99999999)) stop_('bad', '分攤數字不對');
    parts[k] = r.split.parts[k];
  });
  if (!Object.keys(parts).length) stop_('bad', '至少選一個人分攤');
  if (!has(r.payer)) stop_('bad', '成員有變動，請重新打開再記');
  return Object.assign(base, { type: 'exp', title: text_(r.title, 40, '項目'), cat: String(r.cat || 'misc').slice(0, 10), amount: r.amount, payer: r.payer, split: { mode: mode, parts: parts } });
}
function uses_(r, id) { return r.type === 'pay' ? r.from === id || r.to === id : r.payer === id || id in r.split.parts; }
function text_(s, max, what) { s = String(s || '').trim().slice(0, max); if (!s) stop_('bad', '請輸入' + what); return s; }
function now_() { return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm'); }

/* ---------- 試算表讀寫 ---------- */
function tab_(name, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, head.length).setValues([head]);
    sh.setFrozenRows(1);
    const n = name === R_TAB ? 3 : 2; // 代碼和資料欄給程式用，藏起來
    sh.hideColumns(head.length - n + 1, n);
  }
  return sh;
}
function rows_(sh) { return sh.getDataRange().getValues().slice(1).map(v => v.map(x => typeof x === 'string' ? x.replace(/^'/, '') : x)); }
function find_(sh, col, id) {
  const all = rows_(sh), i = all.findIndex(v => String(v[col]) === String(id));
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
function group_(gid) {
  const hit = find_(tab_(G_TAB, G_HEAD), G_ID, gid);
  if (!hit || hit.vals[2] === '已刪除') stop_('gone', '這個群組不存在或已刪除');
  return { row: hit.row, g: JSON.parse(hit.vals[G_DATA]), created: hit.vals[3] };
}
function records_(gid) {
  return rows_(tab_(R_TAB, R_HEAD)).filter(v => String(v[R_GID]) === gid && v[8] !== '已刪除').map(v => JSON.parse(v[R_DATA]));
}
function state_(g) { return { ok: true, group: g, records: records_(g.id) }; }
function gRow_(g, status, created) { return [t_(g.name), t_(g.members.map(m => m.name).join('、')), status, t_(created), t_(g.id), JSON.stringify(g)]; }
const CAT_NAME = { eat: '吃喝', move: '交通', stay: '住宿', play: '娛樂', shop: '購物', home: '生活', misc: '其他' };
function rRow_(g, r, status, text) {
  const n = id => (g.members.filter(m => m.id === id)[0] || { name: '已移除' }).name, pay = r.type === 'pay';
  return [t_(r.date), t_(g.name), t_(pay ? '還款' : r.title), pay ? '' : CAT_NAME[r.cat] || '其他', pay ? '還款' : r.amount < 0 ? '退款' : '支出', r.amount,
    t_(n(pay ? r.from : r.payer)), t_(pay ? '給 ' + n(r.to) : String(text || '').slice(0, 500)), status, t_(r.at), t_(r.by), t_(r.id), t_(g.id), JSON.stringify(r)];
}
