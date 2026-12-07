const test = require('node:test'), assert = require('node:assert/strict'), fake = require('./fake-google.js');
function start() {
  const s = fake();
  assert.equal(s.call({ op: 'ping' }).members, 0);
  const d = s.sheets['成員'].d; d.push([1001, '阿明'], ['mtk0022', '小雯'], ['', '']);
  const r = s.call({ op: 'get', eid: '1001' });
  s.A = r.members[0].id; s.B = r.members[1].id; s.first = r;
  s.rec = (o = {}) => ({ id: 'rec001', op: 'op1', v: 0, type: 'exp', date: '2026-12-07', title: '麥當勞', amount: 218, payer: s.A, split: { mode: 'each', parts: { [s.A]: 129, [s.B]: 89 } }, ...o });
  s.put = (o, eid = '1001') => s.call({ op: 'put', eid, record: s.rec(o) });
  return s;
}
test('工號登入：大小寫、全形、空白都認得；不在表上或停用就擋', () => {
  const s = start();
  assert.equal(s.first.me, s.A); assert.match(s.A, /^m[0-9a-f]{11}$/); assert.notEqual(s.A, s.B);
  for (const e of ['mtk0022', ' MTK0022 ', 'ＭＴＫ００２２']) assert.equal(s.call({ op: 'get', eid: e }).me, s.B);
  for (const e of ['', undefined, '9999', '100']) for (const op of ['get', 'put', 'del']) assert.equal(s.call({ op, eid: e, record: s.rec() }).code, 'login');
  s.sheets['成員'].d[2][2] = 'x';
  assert.equal(s.call({ op: 'get', eid: 'mtk0022' }).code, 'login');
  assert.equal(s.call({ op: 'get', eid: '1001' }).members[1].off, true);
});
test('不會把工號傳給別人', () => {
  const s = start();
  assert.ok(!/1001|mtk0022/i.test(JSON.stringify(s.put({}, 'mtk0022')).replace(/"(id|me|tag|payer|by|at)":"[^"]*"/g, '')));
  assert.ok(!('eid' in s.call({ op: 'get', eid: '1001' }).members[0]));
});
test('記帳、讀回、修改者取自工號；沒變動回 same，改成員表會更新', () => {
  const s = start(), r = s.put({}, 'mtk0022');
  assert.equal(r.records[0].by, '小雯'); assert.equal(r.records[0].v, 1);
  assert.deepEqual(s.call({ op: 'get', eid: '1001', tag: r.tag }), { ok: true, same: true });
  s.sheets['成員'].d.push(['1003', '冠宇']);
  assert.equal(s.call({ op: 'get', eid: '1001', tag: r.tag }).members.length, 3);
});
test('斷線重送不會記兩次；同時改同一筆，後到的會被擋', () => {
  const s = start();
  s.put(); assert.equal(s.put().records.length, 1);
  assert.ok(s.put({ op: 'x', v: 1, amount: 250 }).ok);
  assert.equal(s.put({ op: 'y', v: 1, amount: 300 }).code, 'conflict');
  assert.equal(s.call({ op: 'del', eid: '1001', rid: 'rec001', v: 1 }).code, 'conflict');
});
test('刪除留底，可以復原；超過預設列數也能記', () => {
  const s = start(); s.put();
  assert.equal(s.call({ op: 'del', eid: '1001', rid: 'rec001', v: 1 }).records.length, 0);
  assert.equal(s.sheets['帳本'].d[1][6], '已刪除');
  assert.equal(s.put({ op: 'z', v: 1 }).records.length, 1);
  assert.equal(s.sheets['帳本'].d.length, 2);
  for (let i = 0; i < 6; i++) assert.ok(s.put({ id: 'more00' + i }).ok);
});
test('不合理的資料會擋，公式當純文字', () => {
  const s = start(), bad = o => assert.equal(s.put(o).code, 'bad');
  bad({ amount: 0 }); bad({ amount: -5 }); bad({ amount: 1.5 }); bad({ amount: '5' }); bad({ payer: 'zzzz' }); bad({ payer: '' }); bad({ split: { mode: 'each', parts: { zzzz: 5 } } }); bad({ split: { mode: 'each', parts: {} } });
  assert.equal(s.put({ title: '=1+1' }).records[0].title, '=1+1');
  assert.equal(s.sheets['帳本'].d[1][1], '=1+1');
  assert.equal(JSON.parse(s.raw('不是 JSON')).ok, false);
});
test('成員列被刪掉，帳還是算得平', () => {
  const s = start(), C = require('../core.js'); s.put();
  s.sheets['成員'].d.splice(2, 1);
  const r = s.call({ op: 'get', eid: '1001' });
  assert.equal(r.members.length, 2); assert.equal(r.members[1].name, '已移除');
  assert.equal(Object.values(C.balances(r)).reduce((a, b) => a + b, 0), 0);
});
