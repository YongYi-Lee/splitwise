{
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US');
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const uid = (n = 12) => { let s = ''; while (s.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n))) if (b < 224 && s.length < n) s += ABC[b % 56]; return s; };
const today = () => Store.iso(new Date());
const COLORS = ['#c2331f', '#1f6fa8', '#2f7a4a', '#6b4a9c', '#b83f72', '#7a4526', '#53606b'];
const MODES = [['each', '各點各的'], ['equal', '均分'], ['shares', '份數']];
const LINES = ['無債一身輕', '今天不用躲人', '誰也不欠誰', '可以再訂一輪', '這餐吃得問心無愧', '可以放心加大薯條', '帳比 code 還乾淨', '債務已 merge，<wbr>無conflict'];
const app = $('#app'), dlg = $('#dlg'), toastEl = $('#toast');

let db = Store.load(), queue = Store.loadQ(), view = 'list', shown = 60, draft = null, undoFn = null, timer = 0, flushing = false, acks = 0, again = 0, offline = '', fresh = '', lastTouch = Date.now();
const save = () => Store.save(db), saveQ = () => Store.saveQ(queue);

/* ---------- 網址：# 後面是小程式代碼，拿到連結又有工號的人才能用 ---------- */
const depIn = h => /^#([\w-]{20,200})$/.exec(h)?.[1] || '';
function readLink() {
  const d = depIn(location.hash);
  if (d && d !== db.dep) { db = { dep: d, eid: '', mode: db.mode, data: null }; save(); }
  // 網址一直帶著代碼，加到主畫面才打得開同一本帳
  else if (!d && db.dep) try { history.replaceState(null, '', '#' + db.dep); } catch {}
}
const linkOf = () => location.origin + location.pathname + '?openExternalBrowser=1#' + db.dep;
const real = id => db.data.members.find(m => m.id === id)?.name ?? '已移除';
const who = id => id === db.data.me ? '你' : real(id);
const dayLabel = d => { if (d === today()) return '今天'; const x = new Date(d + 'T00:00'); return `${x.getFullYear() === new Date().getFullYear() ? '' : x.getFullYear() + '/'}${x.getMonth() + 1}/${x.getDate()}（${'日一二三四五六'[x.getDay()]}）`; };

/* ---------- 先記在手機、背景上傳 ---------- */
const pending = () => queue.filter(x => x.dep === db.dep);
const ridOf = x => x.q.op === 'del' ? x.q.rid : x.q.record.id;
// 畫面上的帳＝試算表的帳，加上還沒傳完的變更
function records() {
  const m = new Map(db.data.records.map(r => [r.id, r]));
  for (const x of pending()) {
    if (x.q.op === 'del') m.delete(x.q.rid);
    else m.set(x.q.record.id, { ...x.q.record, v: m.get(x.q.record.id)?.v ?? x.q.record.v, by: x.by, at: '剛剛', wait: true });
  }
  return [...m.values()];
}
const cur = id => records().find(r => r.id === id);
const shareText = r => Object.entries(Core.sharesOf(r)).map(([k, v]) => `${real(k)} ${v}`).join('、');
function push(q, what, msg, undo) {
  queue.push({ q, what, dep: db.dep, eid: db.eid, by: real(db.data.me), tries: 0 }); saveQ();
  if (dlg.open) dlg.close();
  render(); toast(msg, undo); flush();
}
function putRec(r, msg, undo) {
  const { wait, by, at, ...record } = r;
  record.op = uid();
  push({ op: 'put', record, text: r.type === 'exp' ? shareText(r) : '' }, `${r.type === 'pay' ? '還款' : r.title} ${money(r.amount)}`, msg, undo);
}
const delRec = (r, msg, undo) => push({ op: 'del', rid: r.id, v: r.v }, `刪除「${r.type === 'pay' ? '還款' : r.title}」`, msg, undo);
const undoNew = id => () => { const r = cur(id); if (r) delRec(r, '已復原'); };
const undoPut = old => () => putRec({ ...old, v: cur(old.id)?.v ?? old.v }, '已復原');

// 一筆一筆照順序傳。斷線就留著下次再傳，同一筆重送不會記兩次
async function flush() {
  if (flushing || !queue.length) return;
  flushing = true;
  try {
    while (queue.length) {
      const x = queue[0], id = ridOf(x), same = () => x.dep === db.dep && x.eid === db.eid;
      try {
        const r = await Store.call(x.dep, { ...x.q, eid: x.eid });
        acks++; again = 0;
        queue = queue.filter(y => y !== x);
        // 後面排隊的是接著自己這次改的，版本跟著往前
        const now = r.records.find(y => y.id === id);
        if (now && x.q.op === 'put' && now.op === x.q.record.op) {
          for (const y of queue) if (y.dep === x.dep && ridOf(y) === id) { if (y.q.op === 'del') y.q.v = now.v; else y.q.record.v = now.v; }
          if (dlg.open && draft?.id === id && draft.op0 === now.op) draft.v = now.v;
        }
        saveQ();
        if (same()) apply(r);
        render();
      } catch (e) {
        if (e.code === 'net' || e.code === 'busy' || (e.code === 'error' && ++x.tries < 5)) { if (offline !== e.message) { offline = e.message; render(); } again = Math.min(8000, (again || 1000) * 2); setTimeout(flush, again); break; }
        // 試算表不收：拿掉這筆和接在它後面的變更，留一則訊息說清楚
        queue = queue.filter(y => !(y.dep === x.dep && ridOf(y) === id)); saveQ();
        db.notes = [...(db.notes || []), `沒存進去：${x.what || ''}。${e.message || '請重新記一次'}`].slice(-5); save();
        if (e.code === 'login' && same()) logout(e.message); else { render(); pull(true); }
      }
    }
  } finally { flushing = false; }
}

/* ---------- 同步 ---------- */
function apply(r, force) {
  offline = '';
  if (r.same || (db.data && !force && r.rev < db.data.rev)) return false;
  db.data = { rev: r.rev, tag: r.tag, me: r.me, members: r.members, records: r.records }; save();
  return true;
}
function logout(msg) { db.eid = ''; db.data = null; save(); if (dlg.open) dlg.close(); render(); if (msg) toast(msg); }
async function pull(full) {
  const was = offline, eid = db.eid, dep = db.dep, before = acks;
  try {
    const r = await Store.call(dep, { op: 'get', eid, tag: full ? undefined : db.data?.tag });
    if (eid !== db.eid || dep !== db.dep) return;
    if (apply(r, full && before === acks && !flushing) || was) render();
  } catch (e) {
    if (eid !== db.eid || dep !== db.dep) return;
    if (e.code === 'login') return logout(e.message);
    if (offline !== e.message) { offline = e.message; render(); }
  }
}
function toast(msg, undo) {
  undoFn = undo || null;
  toastEl.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button data-act="undo">復原</button>' : ''}`;
  toastEl.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { toastEl.hidden = true; }, 5000);
}

/* ---------- 畫面 ---------- */
const color = id => COLORS[(db.data.members.findIndex(m => m.id === id) + 7) % 7];
// 中文名取最後一個字，比較不會撞；英文取第一個字母
const ini = id => { const c = [...real(id)]; return esc(/[a-z0-9]/i.test(c[0]) ? c[0].toUpperCase() : c[c.length - 1]); };
const av = id => `<span class="av" style="--c:${color(id)}" aria-hidden="true">${ini(id)}</span>`;
function byDay(list, row) {
  let last = '';
  return list.map(r => (r.date !== last ? `<h2 class="day">${dayLabel(last = r.date)}</h2>` : '') + row(r)).join('');
}
const door = body => `<div class="door"><div class="w"><h1>拆帳本</h1><div class="slip">${body}</div><div style="height:48px"></div></div></div>`;

function setupView() {
  return door(`<p>要記帳的話，請點朋友傳給你的連結，不是從這頁進去。</p>
  <div class="due"></div><h2 class="h">第一次架設，用電腦做一次就好</h2>
  <ol class="steps">
    <li>開一份空白的 <a href="https://sheets.new" target="_blank" rel="noopener">Google 試算表</a>，名稱隨意。帳會存在這裡。</li>
    <li>選單「擴充功能」→「Apps Script」，把裡面原本的字全部刪掉。<br><button class="btn alt" data-act="copyCode">複製小程式</button>貼進去，按儲存。</li>
    <li>右上「部署」→「新增部署作業」，類型選「網頁應用程式」。執行身分選<b>我</b>，誰可以存取選<b>任何人</b>，按「部署」並授權。</li>
    <li>把拿到的網址貼到下面，按連接。</li>
    <li>試算表會多一個「成員」分頁，把每個人的工號和名字填進去，就能用工號登入。</li>
  </ol>
  <form id="setup" class="f"><div><label for="url">網頁應用程式網址</label><input id="url" type="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec"></div>
  <p class="err" id="serr" role="alert"></p><button class="btn wide">連接試算表</button></form>`);
}
const loginView = () => door(`<form id="login" class="f"><div><label for="eid">工號</label><input id="eid" class="amt n" type="text" autocomplete="username" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="30"></div>
  <p class="err" id="serr" role="alert"></p><button class="btn wide">進入帳本</button><p class="dim">不用密碼，這支手機登入一次就會記得。</p></form>`);
const loadingView = () => door(offline ? `<div class="empty"><strong>打不開</strong>${esc(offline)}<p style="margin-top:16px"><button class="btn" data-act="retry">再試一次</button></p></div>` : '<div class="empty" role="status">讀取中…</div>');

const payBtn = t => `<button class="pill" data-act="pay" data-id="${esc([t.from, t.to, t.amount].join())}">${t.from === db.data.me ? '我還了' : t.to === db.data.me ? '收到了' : '已還'}</button>`;
function slip(bal, tr) {
  const me = db.data.me, n = bal[me] || 0, my = tr.filter(t => t.from === me || t.to === me);
  return `<div class="slip">${n ? `<p>${n < 0 ? '你該付' : '你該收'}</p><span class="n big ${n < 0 ? 'red' : 'green'}">${money(Math.abs(n))}</span>` : `<p class="clear">${LINES[line]}</p>`}
    ${my.map(t => { const o = t.from === me ? t.to : t.from; return `<div class="due">${av(o)}<p>${t.from === me ? '給' : '向'}${esc(real(o))}${t.from === me ? '' : '收'}<span class="n">${money(t.amount)}</span></p>${payBtn(t)}</div>`; }).join('')}</div>`;
}
function bookView() {
  const list = records().map((r, i) => [r, i]).sort((a, b) => b[0].date.localeCompare(a[0].date) || b[1] - a[1]).map(x => x[0]);
  const bal = Core.balances({ members: db.data.members, records: list }), tr = Core.settle(bal), left = pending().length;
  const row = r => {
    const pay = r.type === 'pay', mine = pay ? 0 : Core.sharesOf(r)[db.data.me] || 0;
    const sub = r.wait ? '<span class="dim wait">上傳中</span>' : pay ? '<span class="dim">還款</span>' : `<span class="dim">${mine ? '你的 ' + money(mine) : '沒有你的'}</span>`;
    return `<button class="row${r.id === fresh ? ' new' : ''}" data-act="edit" data-id="${esc(r.id)}">${av(pay ? r.from : r.payer)}<span><strong>${pay ? `${esc(who(r.from))}還給${esc(who(r.to))}` : esc(r.title)}</strong>${pay ? '' : `<span class="dim">${esc(who(r.payer))}付的</span>`}</span><span class="r"><span class="n">${money(r.amount)}</span>${sub}</span></button>`;
  };
  return `<header class="top"><div class="w"><div class="bar"><h1>拆帳本</h1><button class="lk" data-act="share">傳連結</button><button class="av" style="--c:${color(db.data.me)}" data-act="account" aria-label="${esc(real(db.data.me))}，切換帳號">${ini(db.data.me)}</button></div>${slip(bal, tr)}</div></header>
  <main class="w">${(db.notes || []).map((t, i) => `<div class="off" role="alert"><span>${esc(t)}</span><button data-act="note" data-id="${i}">知道了</button></div>`).join('')}
  ${offline ? `<div class="off" role="status"><span>${left ? `連不上，有 ${left} 筆還沒上傳，連上會自動補傳` : '連不上，先顯示上次的資料'}</span></div>` : ''}
  <div class="all">${db.data.members.filter(m => !m.off || bal[m.id]).map(m => `<div>${av(m.id)}<b>${esc(who(m.id))}</b>${bal[m.id] ? `<span class="n ${bal[m.id] < 0 ? 'red' : 'green'}">${money(Math.abs(bal[m.id]))}</span><small>${bal[m.id] < 0 ? '該付' : '該收'}</small>` : '<small>結清</small>'}</div>`).join('')}</div>
  <div class="seg"><button data-act="tab" data-id="list" aria-pressed="${view === 'list'}">明細</button><button data-act="tab" data-id="settle" aria-pressed="${view === 'settle'}">結算${tr.length ? `（${tr.length}）` : ''}</button></div>
  ${view === 'list'
    ? (list.length ? byDay(list.slice(0, shown), row) + (list.length > shown ? `<button class="more" data-act="more">看更早的 ${list.length - shown} 筆</button>` : '') : '<div class="empty"><strong>還沒有帳</strong>按下面的「記一筆」開始。</div>')
    : (tr.length ? `<p class="day">轉 ${tr.length} 次，全部人就結清</p>` + tr.map(t => `<div class="due">${av(t.from)}<p>${esc(who(t.from))}給${esc(who(t.to))}<span class="n">${money(t.amount)}</span></p>${payBtn(t)}</div>`).join('') + '<p style="margin-top:22px"><button class="btn alt wide" data-act="copy">複製結算文字</button></p>'
      : '<div class="empty"><strong>都結清了</strong>沒有人欠錢。</div>')}
  </main><footer class="foot"><button class="btn" data-act="add"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v16M2 10h16"/></svg>記一筆</button></footer>`;
}
function render() {
  // 正在打字的頁面不重畫，免得字被清掉
  const typing = document.activeElement;
  if (typing && app.contains(typing) && typing.matches('input') && typing.value) return;
  app.innerHTML = !db.dep ? setupView() : !db.eid ? loginView() : db.data ? bookView() : loadingView();
  if (db.data) fresh = '';
}

/* ---------- 表單 ---------- */
const sheet = (title, body, end, close = '取消') => {
  dlg.innerHTML = `<form><div class="hd"><h2>${esc(title)}</h2><button type="button" data-act="close">${close}</button></div><div class="f">${body}</div><div class="end"><p class="err" id="err" role="alert"></p>${end}</div></form>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
};
const digits = s => +String(s).normalize('NFKC').replace(/\D/g, '').slice(0, 8);
const fail = m => { const e = $('#err'); if (e) { e.textContent = m; e.className = 'err'; } };

function expenseSheet(r) {
  const ms = db.data.members.filter(m => !m.off || (r && (r.payer === m.id || r.split.parts[m.id]))), p = r?.split.parts;
  draft = r ? { ...structuredClone(r), op0: r.op, isNew: false } : { id: uid(), v: 0, title: '', amount: 0, isNew: true, manual: false, payer: db.data.me };
  draft.ms = ms;
  draft.mode = r?.split.mode || db.mode;
  draft.on = Object.fromEntries(ms.map(m => [m.id, p && draft.mode !== 'each' ? p[m.id] > 0 : true]));
  const val = (mode, d) => Object.fromEntries(ms.map(m => [m.id, r?.split.mode === mode ? p[m.id] || 0 : d]));
  draft.val = { shares: val('shares', 1), each: val('each', 0) };
  if (r) draft.manual = draft.mode !== 'each' || draft.amount !== sumEach();
  draw();
}
const sumEach = () => Object.values(draft.val.each).reduce((a, b) => a + b, 0);
function draw() {
  const d = draft, each = d.mode === 'each', keep = dlg.scrollTop;
  const amt = `<div><label for="amt">${each ? '實付總額，有運費或折扣才改' : '金額（元）'}</label><input id="amt" class="amt n" type="text" inputmode="numeric" autocomplete="off" placeholder="0" value="${d.amount || ''}"></div>`;
  const people = `<div>${d.ms.map((m, i) => `<div class="pp ${d.mode}">${each ? `<label class="ck" for="v${i}">${av(m.id)}${esc(who(m.id))}</label>` : `<label class="ck"><input type="checkbox" id="on${i}" data-on="${esc(m.id)}" ${d.on[m.id] ? 'checked' : ''}>${esc(who(m.id))}</label>`}${d.mode === 'equal' ? '' : `<input type="text" inputmode="numeric" autocomplete="off" id="v${i}" data-val="${esc(m.id)}" ${each ? '' : `aria-label="${esc(real(m.id))}的份數"`} value="${d.val[d.mode][m.id] || ''}" placeholder="${each ? '點多少' : '0'}">`}<span class="n" data-out="${esc(m.id)}"></span></div>`).join('')}</div>`;
  sheet(d.isNew ? '記一筆' : '修改', `
    <div><label for="ttl">項目</label><input id="ttl" type="text" maxlength="40" autocomplete="off" placeholder="例如：麥當勞" value="${esc(d.title)}"></div>
    <div class="seg" role="group" aria-label="怎麼分">${MODES.map(([id, t]) => `<button type="button" data-act="mode" data-id="${id}" aria-pressed="${d.mode === id}">${t}</button>`).join('')}</div>
    ${each ? people + amt : amt + people}
    <div><span class="lab">誰付的</span><div class="chips">${d.ms.map(m => `<button type="button" data-act="payer" data-id="${esc(m.id)}" aria-pressed="${m.id === d.payer}">${av(m.id)}${esc(who(m.id))}</button>`).join('')}</div></div>
    ${d.isNew ? '' : `<p class="dim">${esc(d.by)} 在 ${esc(d.at)} 最後修改</p>`}`,
    `<button class="btn wide">${d.isNew ? '儲存' : '儲存修改'}</button>${d.isNew ? '' : '<button type="button" class="red" data-act="del">刪除這筆</button>'}`);
  dlg.scrollTop = keep;
  preview();
}
function built() {
  const d = draft, parts = {};
  for (const m of d.ms) { const k = m.id, v = d.mode === 'each' ? d.val.each[k] : !d.on[k] ? 0 : d.mode === 'equal' ? 1 : d.val.shares[k]; if (v > 0) parts[k] = v; }
  return { id: d.id, v: d.v, type: 'exp', date: d.date || today(), title: d.title.trim() || '沒寫項目', amount: d.amount, payer: d.payer, split: { mode: d.mode, parts } };
}
function preview() {
  const d = draft, each = d.mode === 'each';
  if (each && !d.manual) { d.amount = sumEach(); $('#amt').value = d.amount || ''; }
  const s = Core.sharesOf(built()), diff = each && d.manual ? d.amount - sumEach() : 0;
  dlg.querySelectorAll('[data-out]').forEach(el => { const k = el.dataset.out; el.textContent = each ? (diff && s[k] ? money(s[k]) : '') : d.on[k] ? money(s[k] || 0) : ''; });
  fail(diff && sumEach() ? `實付比加總${diff > 0 ? '多' : '少'} ${money(Math.abs(diff))}，按比例分給有點的人` : '');
  $('#err').className = 'err note';
}
function saveExpense() {
  const d = draft, r = built(), bad = d.mode === 'each' && !sumEach() ? '請填每個人點多少' : Core.validate(r);
  if (bad) return fail(bad);
  const old = d.isNew ? null : cur(d.id);
  if (!d.isNew && !old) return fail('這筆剛被別人刪掉了');
  db.mode = d.mode; save();
  fresh = r.id; view = 'list';
  putRec(r, d.isNew ? '記好了' : '改好了', old ? undoPut(old) : undoNew(r.id));
}
function paySheet(from, to, amount) {
  draft = { form: 'pay', from, to, amount, id: uid() };
  sheet('標記已還', `<p>${esc(who(from))}給${esc(who(to))}</p><div><label for="pa">實際還的金額，只還一部分也可以</label><input id="pa" class="amt n" type="text" inputmode="numeric" autocomplete="off" value="${amount}"></div>`, '<button class="btn wide">標記已還</button>');
}
function submit() {
  const d = draft;
  if (d.form === 'pay') {
    const a = digits($('#pa').value);
    if (!a) return fail('請輸入金額');
    if (a > d.amount) return fail(`最多 ${money(d.amount)}`);
    putRec({ id: d.id, v: 0, type: 'pay', date: today(), from: d.from, to: d.to, amount: a }, '已標記還款', undoNew(d.id));
  } else if (d.form !== 'view') saveExpense();
}
const serr = m => { const e = $('#serr'); if (e) e.textContent = m; };
async function pageSubmit(f) {
  const btn = f.querySelector('button.btn.wide'), input = f.querySelector('input'), v = input.value.trim();
  if (btn.disabled) return;
  if (f.id === 'setup') {
    const m = /\/s\/([\w-]{20,200})\/exec/.exec(v);
    if (!m) return serr('網址要像 https://script.google.com/macros/s/一長串/exec');
    btn.disabled = true; serr('連接中…');
    try {
      const r = await Store.call(m[1], { op: 'ping' });
      if (!(r.version >= 2)) { serr('小程式是舊版，請重新複製、貼上，再部署新版本。'); btn.disabled = false; return; }
      db.dep = m[1]; save(); input.value = ''; readLink(); render();
      toast(r.members ? '連上了，輸入工號就能進去' : '連上了。先到試算表的「成員」分頁填工號和名字');
    } catch { serr('連不上。檢查網路，以及部署時「誰可以存取」是不是選「任何人」。'); btn.disabled = false; }
  } else {
    if (!v) return serr('請輸入工號');
    btn.disabled = true; btn.textContent = '登入中…'; serr('');
    try { const r = await Store.call(db.dep, { op: 'get', eid: v }); db.eid = v; apply(r, true); input.value = ''; render(); scrollTo(0, 0); }
    catch (e) { serr(e.message); btn.disabled = false; btn.textContent = '進入帳本'; }
  }
}
async function copyText(t, ok) { try { await navigator.clipboard.writeText(t); toast(ok); } catch { toast('瀏覽器不允許複製'); } }

/* ---------- 操作 ---------- */
let code = '';
const acts = {
  tab: id => { view = id; render(); },
  more: () => { shown += 100; render(); },
  note: i => { db.notes.splice(+i, 1); save(); render(); },
  retry: () => { offline = ''; render(); pull(true); },
  add: () => expenseSheet(null),
  edit: id => {
    const r = cur(id);
    if (!r) return render();
    if (r.type === 'exp') return expenseSheet(r);
    draft = { form: 'view', id, v: r.v, op0: r.op };
    sheet('還款', `<p>${esc(who(r.from))}還給${esc(who(r.to))}<span class="n big">${money(r.amount)}</span></p><p class="dim">${esc(r.by)} 在 ${esc(r.at)} 記的</p>`, '<button type="button" class="red" data-act="del">刪除這筆還款</button>', '關閉');
  },
  account: () => { draft = { form: 'view' }; sheet(real(db.data.me), '<p>這支手機目前用你的工號登入。</p>', '<button type="button" class="btn alt wide" data-act="logout">換一個工號登入</button>', '關閉'); },
  logout: () => logout(),
  close: () => dlg.close(),
  payer: v => { draft.payer = v; draw(); },
  mode: v => { if (v === 'each' && draft.mode !== 'each') draft.manual = draft.amount > 0 && draft.amount !== sumEach(); draft.mode = v; draw(); },
  del: () => { const old = cur(draft.id); if (!old) return fail('這筆已經不在了'); delRec({ ...old, v: draft.v }, '已刪除', undoPut(old)); },
  pay: s => { const [f, t, a] = s.split(','); paySheet(f, t, +a); },
  undo: () => { const f = undoFn; undoFn = null; toastEl.hidden = true; if (f && db.data) f(); },
  share: async () => {
    const url = linkOf(), text = '一起記帳，點開輸入工號就能用：';
    if (navigator.share) { try { await navigator.share({ text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    copyText(text + '\n' + url, '連結已複製，貼到 LINE 給大家');
  },
  copy: () => copyText('拆帳本結算\n' + Core.settle(Core.balances({ members: db.data.members, records: records() })).map(x => `${real(x.from)} 給 ${real(x.to)} ${money(x.amount)}`).join('\n'), '已複製，可以貼到 LINE'),
  copyCode: () => code ? copyText(code, '已複製，貼到 Apps Script') : toast('小程式還沒載入，等一下再按'),
};
document.addEventListener('click', e => {
  if (e.target === dlg) return draft?.form === 'view' ? dlg.close() : undefined; // 填到一半不因點到外面而關掉
  const b = e.target.closest('[data-act]');
  if (b) acts[b.dataset.act](b.dataset.id);
});
dlg.addEventListener('submit', e => { e.preventDefault(); if (dlg.open) submit(); });
app.addEventListener('submit', e => { e.preventDefault(); pageSubmit(e.target); });
dlg.addEventListener('input', e => {
  const t = e.target;
  if (draft.form) return fail('');
  if (t.id === 'amt') { draft.amount = digits(t.value); draft.manual = draft.amount > 0; }
  if (t.id === 'ttl') draft.title = t.value;
  if (t.dataset.on) draft.on[t.dataset.on] = t.checked;
  if (t.dataset.val) { const v = digits(t.value); draft.val[draft.mode][t.dataset.val] = v; const c = t.closest('.pp').querySelector('[data-on]'); if (v && c) { draft.on[t.dataset.val] = true; c.checked = true; } }
  preview();
});
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); readLink(); render(); sync(true); });

/* 開著的時候每 8 秒看一次有沒有新帳；5 分鐘沒碰就停，回來再繼續。沒傳完的帳一直重試 */
let syncing = false;
async function sync(full) {
  if (syncing || document.hidden) return;
  if (queue.length && !flushing) flush();
  if (flushing || !db.dep || !db.eid) return;
  syncing = true;
  try { await pull(full); } finally { syncing = false; }
}
setInterval(() => { if (queue.length || Date.now() - lastTouch < 300000) sync(); }, 8000);
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { lastTouch = Date.now(); }, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastTouch = Date.now(); sync(); } });
addEventListener('online', () => sync());
readLink();
// 每次打開或重新整理換一句：像洗牌，抽完一輪才重洗，換輪時也不會連續兩次同一句
let bag = (Array.isArray(db.bag) ? db.bag : []).filter(i => LINES[i]);
if (!bag.length) {
  bag = LINES.map((_, i) => i);
  for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  if (bag[bag.length - 1] === db.line) bag.reverse();
}
const line = db.line = bag.pop();
db.bag = bag;
save();
render();
sync(true);
if (!db.dep) fetch('apps-script/Code.gs').then(r => r.ok ? r.text() : '').then(t => { code = t; }).catch(() => {});
}
