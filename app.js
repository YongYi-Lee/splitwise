{
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US');
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const uid = (n = 12) => { let s = ''; while (s.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n))) if (b < 224 && s.length < n) s += ABC[b % 56]; return s; };
const today = () => Store.iso(new Date());
const CATS = [['eat', '吃喝', '吃', '#b3263f'], ['move', '交通', '車', '#2b6cb0'], ['stay', '住宿', '宿', '#85562f'], ['play', '娛樂', '玩', '#6d4fa3'], ['shop', '購物', '買', '#a8467f'], ['home', '生活', '家', '#2f7a55'], ['misc', '其他', '他', '#5d6b79']];
const MODES = [['each', '各點各的'], ['equal', '均分'], ['shares', '份數']];
const cat = id => CATS.find(c => c[0] === id) || CATS[6];
const app = $('#app'), dlg = $('#dlg'), toastEl = $('#toast');

let db = Store.load(), view = 'list', month = today().slice(0, 7), draft = null, undoFn = null, timer = 0, busy = false, offline = false, lastTouch = Date.now();
const save = () => Store.save(db);

/* ---------- 網址：#部署代碼~群組代碼 就是鑰匙 ---------- */
const route = () => location.hash.slice(1);
const go = h => { if (route() === h) render(); else location.hash = h; };
const parse = h => { const m = /^([\w-]{20,200})~([A-Za-z0-9]{20,40})$/.exec(h); return m && { dep: m[1], gid: m[2] }; };
const keyOf = b => b.dep + '~' + b.gid;
const ready = b => b.data && b.data.group.members.some(m => m.id === b.me);
const linkOf = b => location.origin + location.pathname + '?openExternalBrowser=1#' + keyOf(b);
function book() {
  const k = parse(route());
  if (!k) return null;
  let b = db.books.find(x => x.gid === k.gid && x.dep === k.dep);
  if (!b) { b = { ...k, me: '', data: null }; db.books.unshift(b); save(); }
  return b;
}
const G = b => ({ members: b.data.group.members, records: b.data.records });
const real = (b, id) => b.data.group.members.find(m => m.id === id)?.name ?? '已移除';
const who = (b, id) => id === b.me ? '你' : real(b, id);
const dayLabel = d => { const x = new Date(d + 'T00:00'); return `${x.getMonth() + 1}/${x.getDate()}（${'日一二三四五六'[x.getDay()]}）`; };

/* ---------- 同步 ---------- */
function apply(b, r) {
  offline = false;
  if (r.same || (b.data && r.group.rev < b.data.group.rev)) return false;
  b.data = { group: r.group, records: r.records }; save();
  return true;
}
async function pull(b, full) {
  try {
    const was = offline, first = !b.data;
    if (apply(b, await Store.call(b.dep, { op: 'get', gid: b.gid, rev: full ? undefined : b.data?.group.rev })) || was || first) render();
  } catch (e) {
    if (e.code === 'gone') { db.books = db.books.filter(x => x !== b); save(); if (dlg.open) dlg.close(); if (route() === keyOf(b)) go(''); else render(); return toast(e.message); }
    if (!offline) { offline = true; b.err = e.message; render(); }
  }
}
// 送出變更。成功才關表單；失敗時表單留著，再按一次不會重複記
async function send(b, q, msg, undo) {
  if (busy) return false;
  busy = true;
  const btn = dlg.open && dlg.querySelector('.btn'), label = btn && btn.textContent;
  if (btn) { btn.disabled = true; btn.textContent = '儲存中…'; } else toast('儲存中…');
  try {
    apply(b, await Store.call(b.dep, { ...q, gid: b.gid }));
    if (dlg.open) dlg.close();
    render(); toast(msg, undo);
    return true;
  } catch (e) {
    if (dlg.open) fail(e.message); else toast(e.message);
    if (e.code === 'conflict' || e.code === 'bad') pull(b, true);
    return false;
  } finally { busy = false; if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = label; } }
}
const myName = b => real(b, b.me);
const shareText = (b, r) => Object.entries(Core.sharesOf(r)).map(([k, v]) => `${real(b, k)} ${v}`).join('、');
const putQ = (b, r) => ({ op: 'put', record: { ...r, op: r.op || uid(), by: myName(b) }, text: r.type === 'exp' ? shareText(b, r) : '' });
const cur = (b, id) => b.data.records.find(r => r.id === id);
const undoNew = (b, id) => () => cur(b, id) && send(b, { op: 'del', rid: id, v: cur(b, id).v, by: myName(b) }, '已復原');
const undoPut = (b, old) => () => send(b, putQ(b, { ...old, op: '', v: cur(b, old.id)?.v ?? old.v }), '已復原');

function toast(msg, undo) {
  undoFn = undo || null;
  toastEl.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button data-act="undo">復原</button>' : ''}`;
  toastEl.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { toastEl.hidden = true; }, 6000);
}

/* ---------- 畫面 ---------- */
const tag = c => `<span class="tag" style="--c:${cat(c)[3]}" aria-hidden="true">${cat(c)[2]}</span>`;
const foot = at => `<footer class="foot"><div class="w">
  <button class="tab" data-act="home" ${at === 'home' ? 'aria-current="page"' : ''}>群組</button>
  ${db.books.some(ready) ? '<button class="btn" data-act="add">記一筆</button>' : '<span></span>'}
  <button class="tab" data-act="me" ${at === 'me' ? 'aria-current="page"' : ''}>我的花費</button></div></footer>`;
const net = () => offline ? '<p class="off" role="status">連不上，先顯示上次的資料</p>' : '';
function byDay(list, row) {
  const s = [...list].map((r, i) => [r, i]).sort((a, b) => b[0].date.localeCompare(a[0].date) || b[1] - a[1]).map(x => x[0]);
  let last = '';
  return s.map(r => (r.date !== last ? `<h2 class="day">${dayLabel(last = r.date)}</h2>` : '') + row(r)).join('');
}
const plain = (title, body, back) => `<header class="top"><div class="w"><div class="bar">${back ? '<button class="back" data-act="home" aria-label="回群組列表">‹</button>' : ''}<h1>${esc(title)}</h1></div></div></header><main class="w">${body}</main>`;

function setupView() {
  return plain('拆帳本', `<p>收到朋友的連結？直接點那個連結就能記帳，不用看這頁。</p>
  <h2 class="h">第一次架設，用電腦做一次就好</h2>
  <ol class="steps">
    <li>開一份空白的 <a href="https://sheets.new" target="_blank" rel="noopener">Google 試算表</a>，名稱隨意。帳會存在這裡。</li>
    <li>選單「擴充功能」→「Apps Script」，把裡面原本的字全部刪掉。<br><button class="btn alt" data-act="copyCode">複製小程式</button>貼進去，按儲存。</li>
    <li>右上「部署」→「新增部署作業」，類型選「網頁應用程式」。執行身分選<b>我</b>，誰可以存取選<b>任何人</b>，按「部署」並授權。</li>
    <li>把拿到的網址貼到這裡：</li>
  </ol>
  <form id="setup" class="f" style="padding:0"><div><label for="url">網頁應用程式網址</label><input id="url" type="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec"></div>
  <p class="err" id="serr" role="alert"></p><button class="btn wide">連接試算表</button></form>`);
}
function homeView() {
  if (!db.dep && !db.books.length) return setupView();
  const list = db.books.filter(b => b.data), nets = list.map(b => ready(b) ? Core.balances(G(b))[b.me] : 0);
  const get = nets.filter(n => n > 0).reduce((a, b) => a + b, 0), owe = -nets.filter(n => n < 0).reduce((a, b) => a + b, 0);
  return `<header class="top"><div class="w"><div class="bar"><h1>拆帳本</h1><button data-act="newGroup">新群組</button></div>
    <div class="sum"><p>你該收<span class="n">${money(get)}</span></p><p>你該付<span class="n">${money(owe)}</span></p></div></div></header>
  <main class="w">${net()}${list.map((b, i) => `<button class="row" data-act="open" data-id="${esc(keyOf(b))}">
      <span class="tag" style="--c:${CATS[(b.gid.charCodeAt(0) + b.gid.charCodeAt(1)) % 7][3]}" aria-hidden="true">${esc([...b.data.group.name][0])}</span>
      <span><strong>${esc(b.data.group.name)}</strong><span class="dim">${b.data.group.members.length} 人，${b.data.records.length} 筆</span></span>
      <span class="r">${nets[i] ? `<span class="dim">${nets[i] > 0 ? '你該收' : '你該付'}</span><span class="n ${nets[i] < 0 ? 'red' : 'act'}">${money(Math.abs(nets[i]))}</span>` : `<span class="dim">${!ready(b) ? '還沒加入' : b.data.group.members.length > 1 ? '已結清' : '個人'}</span>`}</span></button>`).join('')
    || '<div class="empty"><strong>還沒有群組</strong>建一個，再把連結傳給一起花錢的人。<p style="margin-top:16px"><button class="btn" data-act="newGroup">新群組</button></p></div>'}</main>${foot('home')}`;
}
function joinView(b) {
  if (!b.data) return plain('打開群組', offline ? `<div class="empty"><strong>打不開</strong>${esc(b.err || '')}<p style="margin-top:16px"><button class="btn" data-act="retry">再試一次</button></p></div>` : '<div class="empty" role="status">讀取中…</div>', true);
  return plain(b.data.group.name, `<h2 class="h" style="margin-top:4px">你是誰？</h2><p class="dim">選一次就好，之後這支手機會記得。</p>
    <div class="who">${b.data.group.members.map(m => `<button class="btn alt" data-act="iam" data-id="${esc(m.id)}">${esc(m.name)}</button>`).join('')}</div>
    <form id="join" class="f" style="padding:22px 0 0"><div><label for="jn">不在上面就加自己的名字</label><div class="add"><input id="jn" type="text" maxlength="12" autocomplete="off"><button class="btn">加入</button></div></div><p class="err" id="serr" role="alert"></p></form>`, true);
}
function groupView(b) {
  const g = b.data.group, solo = g.members.length < 2, bal = Core.balances(G(b)), max = Math.max(1, ...Object.values(bal).map(Math.abs));
  const tr = Core.settle(bal), spent = b.data.records.filter(r => r.type === 'exp').reduce((a, r) => a + r.amount, 0);
  const tab = solo ? 'list' : view;
  const row = r => {
    if (r.type === 'pay') return `<button class="row" data-act="edit" data-id="${esc(r.id)}"><span class="tag" style="--c:#5d6b79" aria-hidden="true">還</span><span><strong>${esc(who(b, r.from))}還給${esc(who(b, r.to))}</strong><span class="dim">還款</span></span><span class="r"><span class="n">${money(r.amount)}</span></span></button>`;
    const mine = Core.sharesOf(r)[b.me] || 0;
    return `<button class="row" data-act="edit" data-id="${esc(r.id)}">${tag(r.cat)}<span><strong>${esc(r.title)}</strong><span class="dim">${solo ? cat(r.cat)[1] : esc(who(b, r.payer)) + (r.amount < 0 ? '收到退款' : '付的')}</span></span><span class="r"><span class="n">${money(r.amount)}</span>${solo ? '' : `<span class="dim">${mine ? '你分攤 ' + money(mine) : '你沒分攤'}</span>`}</span></button>`;
  };
  return `<header class="top"><div class="w"><div class="bar"><button class="back" data-act="home" aria-label="回群組列表">‹</button><h1>${esc(g.name)}</h1><button data-act="members">成員</button><button data-act="share">邀請</button></div>
    ${solo ? `<p style="margin-top:12px">總共花了<span class="n big">${money(spent)}</span></p>` : `<div class="bal">${g.members.map(m => `<div class="${bal[m.id] < 0 ? 'neg' : ''}"><b>${esc(who(b, m.id))}</b><i style="--p:${Math.abs(bal[m.id]) / max * 50}%"></i><span class="n">${money(Math.abs(bal[m.id]))}</span></div>`).join('')}</div>
    <div class="key"><span><span>該付</span><span>該收</span></span></div>`}</div></header>
  <main class="w">${net()}${solo ? '' : `<div class="seg"><button data-act="tab" data-id="list" aria-pressed="${tab === 'list'}">明細</button><button data-act="tab" data-id="settle" aria-pressed="${tab === 'settle'}">結算${tr.length ? `（${tr.length}）` : ''}</button></div>`}
  ${tab === 'list'
    ? (b.data.records.length ? (solo ? '' : `<p class="dim" style="margin-top:12px">總共花了 <span class="n">${money(spent)}</span></p>`) + byDay(b.data.records, row) : `<div class="empty"><strong>還沒有帳</strong>按下面的「記一筆」開始。${solo ? '<br>要和別人分帳，按右上「邀請」傳連結。' : ''}</div>`)
    : (tr.length ? `<p style="margin:14px 0 4px">轉 ${tr.length} 次就結清。</p>` + tr.map(t => `<div class="due"><p>${esc(who(b, t.from))} 給 ${esc(who(b, t.to))}<br><span class="n">${money(t.amount)}</span></p><button class="btn alt" data-act="pay" data-id="${esc([t.from, t.to, t.amount].join())}">標記已還</button></div>`).join('') + '<p style="margin-top:18px"><button class="btn wide" data-act="copy">複製結算文字</button></p>'
      : '<div class="empty"><strong>都結清了</strong>沒有人欠錢。</div>')}
  </main>${foot('')}`;
}
function meView() {
  const items = [];
  for (const b of db.books.filter(ready)) for (const r of b.data.records) if (r.type === 'exp') {
    const v = Core.sharesOf(r)[b.me]; if (v) items.push({ ...r, amount: v, src: b.data.group.name, key: keyOf(b) });
  }
  const list = items.filter(x => x.date.startsWith(month)), sum = list.reduce((a, x) => a + x.amount, 0);
  const tot = CATS.map(c => [c, list.filter(x => cat(x.cat) === c).reduce((a, x) => a + x.amount, 0)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...tot.map(x => x[1])), [y, m] = month.split('-');
  return `<header class="top"><div class="w"><div class="bar"><button class="back" data-act="month" data-id="-1" aria-label="上個月">‹</button><h1 style="text-align:center">${y} 年 ${+m} 月</h1><button class="back" data-act="month" data-id="1" aria-label="下個月">›</button></div>
    <p style="margin-top:12px">這個月花了<span class="n big">${money(sum)}</span></p><p style="font-size:14px">所有群組裡你分攤的部分</p></div></header>
  <main class="w">${list.length ? `<div>${tot.map(([c, v]) => `<div class="cat"><span>${c[1]}</span><i style="--c:${c[3]};--p:${Math.max(0, v) / max * 100}%"></i><span class="n">${money(v)}</span></div>`).join('')}</div>` + byDay(list, x => `<button class="row" data-act="open" data-id="${esc(x.key)}">${tag(x.cat)}<span><strong>${esc(x.title)}</strong><span class="dim">${esc(x.src)}</span></span><span class="r"><span class="n">${money(x.amount)}</span></span></button>`)
    : '<div class="empty"><strong>這個月沒有花費</strong>想記自己的花費，可以建一個只有自己的群組。</div>'}</main>${foot('me')}`;
}
function render() {
  // 正在打字的頁面不重畫，免得字被清掉
  const typing = document.activeElement;
  if (typing && app.contains(typing) && typing.matches('input') && typing.value) return;
  const b = book();
  app.innerHTML = b ? (ready(b) ? groupView(b) : joinView(b)) : route() === 'me' ? meView() : homeView();
  document.title = b?.data ? b.data.group.name + '｜拆帳本' : '拆帳本';
}

/* ---------- 表單 ---------- */
const sheet = (title, body, end, close = '取消') => {
  dlg.innerHTML = `<form><div class="hd"><h2>${esc(title)}</h2><button type="button" data-act="close">${close}</button></div><div class="f">${body}</div><div class="end"><p class="err" id="err" role="alert"></p>${end}</div></form>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
};
const digits = s => +String(s).normalize('NFKC').replace(/\D/g, '').slice(0, 8);
const fail = m => { const e = $('#err'); if (e) { e.textContent = m; e.className = 'err'; } };
const bookOf = k => db.books.find(b => keyOf(b) === k);

function expenseSheet(b, r) {
  draft = r ? { ...structuredClone(r), amount: Math.abs(r.amount), refund: r.amount < 0, isNew: false, manual: true } : { id: uid(), v: 0, date: '', title: '', cat: 'eat', amount: 0, refund: false, isNew: true, manual: false };
  draft.op = uid();
  draft.where = keyOf(b);
  fillPeople(b);
  if (r && draft.mode === 'each') draft.manual = draft.amount !== sumEach();
  draw();
}
function fillPeople(b) {
  const ms = b.data.group.members, p = draft.split?.parts;
  if (!ms.some(m => m.id === draft.payer)) draft.payer = b.me;
  draft.mode = ms.length < 2 ? 'equal' : draft.split?.mode || db.mode;
  draft.on = Object.fromEntries(ms.map(m => [m.id, p ? p[m.id] > 0 : true]));
  const val = (mode, d) => Object.fromEntries(ms.map(m => [m.id, draft.split?.mode === mode ? p[m.id] || 0 : d]));
  draft.val = { shares: val('shares', 1), each: val('each', 0) };
}
const sumEach = () => Object.keys(draft.on).reduce((a, k) => a + (draft.on[k] ? draft.val.each[k] : 0), 0);
const pressed = (act, list, on) => `<div class="chips">${list.map(([id, t]) => `<button type="button" data-act="${act}" data-id="${esc(id)}" aria-pressed="${id === on}">${esc(t)}</button>`).join('')}</div>`;
function draw() {
  const d = draft, b = bookOf(d.where), ms = b.data.group.members, solo = ms.length < 2, keep = dlg.scrollTop;
  const amt = `<div><label for="amt">${d.mode === 'each' ? '實付總額，有運費或折扣才改' : '金額（元）'}</label><input id="amt" class="amt n" type="text" inputmode="numeric" autocomplete="off" placeholder="0" value="${d.amount || ''}"></div>`;
  const people = solo ? '' : `<div>${ms.map((m, i) => `<div class="pp ${d.mode}"><label class="ck"><input type="checkbox" id="on${i}" data-on="${esc(m.id)}" ${d.on[m.id] ? 'checked' : ''}>${esc(who(b, m.id))}</label>${d.mode === 'equal' ? '' : `<input type="text" inputmode="numeric" autocomplete="off" id="v${i}" data-val="${esc(m.id)}" aria-label="${esc(real(b, m.id))}${d.mode === 'each' ? '點了多少' : '的份數'}" value="${d.val[d.mode][m.id] || ''}" placeholder="${d.mode === 'each' ? '點多少' : '0'}">`}<span class="n" data-out="${esc(m.id)}"></span></div>`).join('')}</div>`;
  sheet(d.isNew ? '記一筆' : '修改', `
    ${d.isNew && db.books.filter(ready).length > 1 ? `<div><label for="wh">記在</label><select id="wh">${db.books.filter(ready).map(x => `<option value="${esc(keyOf(x))}" ${keyOf(x) === d.where ? 'selected' : ''}>${esc(x.data.group.name)}</option>`).join('')}</select></div>` : ''}
    ${solo ? '' : `<div class="seg" role="group" aria-label="怎麼分">${MODES.map(([id, t]) => `<button type="button" data-act="mode" data-id="${id}" aria-pressed="${d.mode === id}">${t}</button>`).join('')}</div>`}
    ${d.mode === 'each' ? people + amt : amt + people}
    ${solo ? '' : `<div><span class="lab">${d.refund ? '誰收到退款' : '誰付的'}</span>${pressed('payer', ms.map(m => [m.id, who(b, m.id)]), d.payer)}</div>`}
    <div><label for="ttl">項目</label><input id="ttl" type="text" maxlength="40" autocomplete="off" placeholder="例如：麥當勞" value="${esc(d.title)}"></div>
    <div><span class="lab">類別</span>${pressed('cat', CATS.map(c => [c[0], c[1]]), d.cat)}</div>
    <div class="two"><div><label for="dt">日期</label><input id="dt" type="date" value="${d.date || today()}"></div>
    <div><span class="lab">類型</span><div class="seg"><button type="button" data-act="kind" data-id="" aria-pressed="${!d.refund}">支出</button><button type="button" data-act="kind" data-id="1" aria-pressed="${d.refund}">退款</button></div></div></div>
    ${d.isNew ? '' : `<p class="dim">${esc(d.by)} 在 ${esc(d.at)} 記的</p>`}`,
    `<button class="btn wide">${d.isNew ? '儲存' : '儲存修改'}</button>${d.isNew ? '' : '<button type="button" class="red" data-act="del">刪除這筆</button>'}`);
  dlg.scrollTop = keep;
  d.op = uid(); // 內容有變就是新的一次儲存
  preview();
}
function built() {
  const d = draft, parts = {};
  for (const k in d.on) { const v = d.on[k] ? (d.mode === 'equal' ? 1 : d.val[d.mode][k]) : 0; if (v > 0) parts[k] = v; }
  return { id: d.id, op: d.op, v: d.v, type: 'exp', date: d.date || today(), title: d.title.trim() || cat(d.cat)[1], cat: d.cat, amount: d.refund ? -d.amount : d.amount, payer: d.payer, split: { mode: d.mode, parts } };
}
function preview() {
  const d = draft;
  if (d.mode === 'each' && !d.manual) { d.amount = sumEach(); $('#amt').value = d.amount || ''; }
  const s = Core.sharesOf(built()), diff = d.mode === 'each' && d.manual ? d.amount - sumEach() : 0;
  dlg.querySelectorAll('[data-out]').forEach(el => { const k = el.dataset.out; el.textContent = d.on[k] && (d.mode !== 'each' || diff) ? money(s[k] || 0) : ''; });
  fail(diff && sumEach() ? `實付比加總${diff > 0 ? '多' : '少'} ${money(Math.abs(diff))}，按比例分給有點的人` : '');
  $('#err').className = 'err act';
}
async function saveExpense() {
  const d = draft, b = bookOf(d.where), r = built(), bad = d.mode === 'each' && !sumEach() ? '請填每個人點多少' : Core.validate(r);
  if (bad) return fail(bad);
  const old = d.isNew ? null : structuredClone(cur(b, d.id));
  if (await send(b, putQ(b, r), d.isNew ? '已儲存' : '已修改', old ? undoPut(b, old) : undoNew(b, r.id)) && b.data.group.members.length > 1) { db.mode = d.mode; save(); }
}
function groupSheet() {
  draft = { form: 'group', gid: uid(24), ids: {} };
  sheet('新群組', `<div><label for="gn">群組名稱</label><input id="gn" type="text" maxlength="30" autocomplete="off" placeholder="例如：午餐團"></div>
    <div><label for="my">你的名字</label><input id="my" type="text" maxlength="12" autocomplete="off" value="${esc(db.name || '')}"></div>
    <div><label for="gm">其他人，用空格或頓號分開（可以不填）</label><input id="gm" type="text" autocomplete="off" placeholder="阿凱、小雯"></div>
    <p class="dim">建好後把連結傳給大家。只有自己也可以，當成個人記帳本。</p>`, '<button class="btn wide">建立群組</button>');
  $('#gn').focus();
}
function memberSheet(b) {
  draft = { form: 'member', mid: uid() };
  const used = new Set([b.me]);
  for (const r of b.data.records) (r.type === 'pay' ? [r.from, r.to] : [r.payer, ...Object.keys(r.split.parts)]).forEach(x => used.add(x));
  sheet('成員', `<div>${b.data.group.members.map(m => `<div class="mem"><span>${esc(m.name)}${m.id === b.me ? '（你）' : ''}</span>${m.id === b.me ? '<button type="button" class="link" data-act="switch">不是我</button>' : used.has(m.id) ? '<span class="dim" style="flex:none">已有帳，不能移除</span>' : `<button type="button" class="red" data-act="rmMember" data-id="${esc(m.id)}">移除</button>`}</div>`).join('')}</div>
    <div><label for="mn">加成員</label><div class="add"><input id="mn" type="text" maxlength="12" autocomplete="off" placeholder="名字"><button class="btn">加入</button></div></div>`, '<button type="button" class="red" data-act="delGroup">刪除整個群組</button>', '完成');
}
function paySheet(b, from, to, amount) {
  draft = { form: 'pay', from, to, amount, id: uid(), op: uid() };
  sheet('標記已還', `<p>${esc(who(b, from))} 給 ${esc(who(b, to))}</p><div><label for="pa">實際還的金額，只還一部分也可以</label><input id="pa" class="amt n" type="text" inputmode="numeric" autocomplete="off" value="${amount}"></div>`, '<button class="btn wide">標記已還</button>');
}
const names = s => [...new Set(s.split(/[\s、,，]+/).map(x => x.trim().slice(0, 12)).filter(Boolean))];

async function submit() {
  const b = book(), d = draft;
  if (d.form === 'group') {
    const n = $('#gn').value.trim(), my = $('#my').value.trim();
    if (!n) return fail('請輸入群組名稱');
    if (!my) return fail('請輸入你的名字');
    const members = [my, ...names($('#gm').value).filter(x => x !== my)].map(name => ({ id: d.ids[name] ??= uid(), name }));
    const nb = { dep: db.dep || db.books[0].dep, gid: d.gid, me: members[0].id, data: null };
    if (await send(nb, { op: 'create', name: n, members }, '群組已建立，按右上「邀請」傳給大家')) { db.books.unshift(nb); db.name = my; save(); view = 'list'; go(keyOf(nb)); }
  } else if (d.form === 'member') {
    const n = $('#mn').value.trim();
    if (!n) return fail('請輸入名字');
    if (b.data.group.members.some(m => m.name === n)) return fail('已經有同名的成員');
    if (await send(b, { op: 'addMember', member: { id: d.mid, name: n } }, '已加入' + n)) memberSheet(b);
  } else if (d.form === 'pay') {
    const a = digits($('#pa').value);
    if (!a) return fail('請輸入金額');
    if (a > d.amount) return fail(`最多 ${money(d.amount)}`);
    send(b, putQ(b, { id: d.id, op: d.op, v: 0, type: 'pay', date: today(), from: d.from, to: d.to, amount: a }), '已標記還款', undoNew(b, d.id));
  } else if (d.form !== 'view') saveExpense();
}
const serr = m => { const e = $('#serr'); if (e) e.textContent = m; };
async function pageSubmit(f) {
  const btn = f.querySelector('.btn'), input = f.querySelector('input'), v = input.value.trim();
  if (btn.disabled) return;
  if (f.id === 'setup') {
    const m = /\/s\/([\w-]{20,200})\/exec/.exec(v);
    if (!m) return serr('網址要像 https://script.google.com/macros/s/一長串/exec');
    btn.disabled = true; serr('連接中…');
    try { await Store.call(m[1], { op: 'ping' }); db.dep = m[1]; save(); input.value = ''; render(); toast('連上了，先建一個群組'); }
    catch { serr('連不上。檢查網路，以及部署時「誰可以存取」是不是選「任何人」。'); btn.disabled = false; }
  } else {
    const b = book();
    if (!v) return serr('請輸入名字');
    b.newId ??= uid();
    btn.disabled = true; serr('加入中…');
    try {
      const r = await Store.call(b.dep, { op: 'addMember', gid: b.gid, member: { id: b.newId, name: v } });
      apply(b, r); b.me = b.newId; delete b.newId; db.name = v; save(); input.value = ''; render();
    } catch (e) { serr(e.code === 'bad' ? e.message + '，是你的話直接點上面的名字' : e.message); btn.disabled = false; }
  }
}
async function copyText(t, ok) { try { await navigator.clipboard.writeText(t); toast(ok); } catch { toast('瀏覽器不允許複製'); } }

/* ---------- 操作 ---------- */
let code = '';
const acts = {
  home: () => go(''), me: () => go('me'),
  open: id => { view = 'list'; go(id); },
  tab: id => { view = id; render(); },
  month: n => { const [y, m] = month.split('-'); month = Store.iso(new Date(+y, +m - 1 + +n, 1)).slice(0, 7); render(); },
  retry: () => { offline = false; render(); pull(book(), true); },
  iam: id => { const b = book(); b.me = id; db.name = real(b, id); save(); render(); },
  switch: () => { const b = book(); b.me = ''; save(); dlg.close(); render(); },
  add: () => { const b = book(); expenseSheet(b && ready(b) ? b : db.books.find(ready), null); },
  edit: id => {
    const b = book(), r = cur(b, id);
    if (r.type === 'exp') return expenseSheet(b, r);
    draft = { form: 'view', id, where: keyOf(b), v: r.v };
    sheet('還款', `<p>${esc(who(b, r.from))}還給${esc(who(b, r.to))}<span class="n big">${money(r.amount)}</span></p><p class="dim">${esc(r.by)} 在 ${esc(r.at)} 記的</p>`, '<button type="button" class="red" data-act="del">刪除這筆還款</button>', '關閉');
  },
  close: () => dlg.close(),
  kind: v => { draft.refund = !!v; draw(); },
  cat: v => { draft.cat = v; draw(); },
  payer: v => { draft.payer = v; draw(); },
  mode: v => { if (v === 'each' && draft.mode !== 'each') draft.manual = draft.amount > 0 && draft.amount !== sumEach(); draft.mode = v; draw(); },
  del: () => { const b = bookOf(draft.where), old = structuredClone(cur(b, draft.id)); if (!old) return fail('這筆已經不在了'); send(b, { op: 'del', rid: old.id, v: draft.v, by: myName(b) }, '已刪除', undoPut(b, old)); },
  newGroup: groupSheet, members: () => memberSheet(book()),
  rmMember: async id => { const b = book(); if (await send(b, { op: 'rmMember', mid: id }, '已移除')) memberSheet(b); },
  delGroup: async (_, el) => {
    if (!draft.sure) { draft.sure = true; el.textContent = '所有人都會看不到，再按一次確定刪除'; return; }
    const b = book();
    if (busy) return;
    busy = true; el.textContent = '刪除中…';
    try { await Store.call(b.dep, { op: 'delGroup', gid: b.gid }).catch(e => { if (e.code !== 'gone') throw e; }); db.dep ||= b.dep; db.books = db.books.filter(x => x !== b); save(); dlg.close(); go(''); toast('已刪除群組'); }
    catch (e) { fail(e.message); el.textContent = '刪除整個群組'; draft.sure = false; } finally { busy = false; }
  },
  pay: s => { const [f, t, a] = s.split(','); paySheet(book(), f, t, +a); },
  undo: () => { const f = undoFn; undoFn = null; toastEl.hidden = true; if (f) f(); },
  share: async () => {
    const b = book(), url = linkOf(b), text = `「${b.data.group.name}」一起記帳，點開選自己的名字就能用：`;
    if (navigator.share) { try { await navigator.share({ text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    copyText(text + '\n' + url, '連結已複製，貼到 LINE 給大家');
  },
  copy: () => { const b = book(); copyText(`${b.data.group.name} 結算\n` + Core.settle(Core.balances(G(b))).map(x => `${real(b, x.from)} 給 ${real(b, x.to)} ${money(x.amount)}`).join('\n'), '已複製，可以貼到 LINE'); },
  copyCode: () => code ? copyText(code, '已複製，貼到 Apps Script') : toast('小程式還沒載入，等一下再按'),
};
document.addEventListener('click', e => {
  if (e.target === dlg) return draft?.form === 'view' || draft?.form === 'member' ? dlg.close() : undefined; // 填到一半不因點到外面而關掉
  const b = e.target.closest('[data-act]');
  if (b && !(busy && dlg.contains(b) && b.dataset.act !== 'close')) acts[b.dataset.act](b.dataset.id, b);
});
dlg.addEventListener('submit', e => { e.preventDefault(); submit(); });
app.addEventListener('submit', e => { e.preventDefault(); pageSubmit(e.target); });
dlg.addEventListener('input', e => {
  const t = e.target;
  if (draft.form) return fail('');
  // 內容改了就是新的一次儲存，不能被當成斷線重送
  draft.op = uid();
  if (t.id === 'amt') { draft.amount = digits(t.value); draft.manual = draft.amount > 0; }
  if (t.id === 'ttl') draft.title = t.value;
  if (t.id === 'dt') draft.date = t.value;
  if (t.dataset.on) draft.on[t.dataset.on] = t.checked;
  if (t.dataset.val) { const v = digits(t.value); draft.val[draft.mode][t.dataset.val] = v; if (v) { draft.on[t.dataset.val] = true; t.closest('.pp').querySelector('[data-on]').checked = true; } }
  if (t.id === 'wh') { draft.where = t.value; fillPeople(bookOf(t.value)); return draw(); }
  preview();
});
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); offline = false; document.activeElement?.blur(); render(); scrollTo(0, 0); sync(true); });

/* 打開中的群組每 8 秒看一次有沒有新帳；5 分鐘沒碰就停，回來再繼續 */
let syncing = false;
async function sync(full) {
  if (syncing || busy || document.hidden) return;
  syncing = true;
  const b = book();
  try { await Promise.all((b ? [b] : db.books.slice(0, 10)).map(x => pull(x, full))); } finally { syncing = false; }
  const now = book();
  if (now && now !== b && !now.data) sync(true);
}
setInterval(() => { if (Date.now() - lastTouch < 300000 && book()) sync(); }, 8000);
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { lastTouch = Date.now(); }, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastTouch = Date.now(); sync(); } });
render();
sync(true);
if (!db.dep && !db.books.length) fetch('apps-script/Code.gs').then(r => r.ok ? r.text() : '').then(t => { code = t; }).catch(() => {});
}
