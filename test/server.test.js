const test = require('node:test'), assert = require('node:assert/strict'), fake = require('./fake-google.js');
const G = 'g'.repeat(22), H = 'h'.repeat(22), A = 'aaaa', B = 'bbbb';
const rec = (o = {}) => ({ id: 'rec001', op: 'op1', v: 0, type: 'exp', date: '2026-12-07', title: '麥當勞', cat: 'eat', amount: 218, payer: A, by: '阿明', split: { mode: 'each', parts: { [A]: 129, [B]: 89 } }, ...o });
function start() { const s = fake(); s.call({ op: 'create', gid: G, name: '麥當勞', members: [{ id: A, name: '阿明' }, { id: B, name: '小雯' }] }); return s; }

test('建立、記帳、讀回；沒變動時回 same', () => {
  const s = start(), r = s.call({ op: 'put', gid: G, record: rec() });
  assert.equal(r.records.length, 1); assert.equal(r.records[0].v, 1);
  assert.deepEqual(s.call({ op: 'get', gid: G, rev: r.group.rev }), { ok: true, same: true });
  assert.equal(s.call({ op: 'get', gid: G }).records[0].title, '麥當勞');
});
test('斷線重送不會記兩次、不會建兩個群組', () => {
  const s = start();
  s.call({ op: 'put', gid: G, record: rec() });
  assert.equal(s.call({ op: 'put', gid: G, record: rec() }).records.length, 1);
  s.call({ op: 'create', gid: G, name: '麥當勞', members: [{ id: A, name: '阿明' }] });
  assert.equal(s.sheets['群組'].d.length, 2);
});
test('兩人同時改同一筆，後到的會被擋', () => {
  const s = start();
  s.call({ op: 'put', gid: G, record: rec() });
  assert.ok(s.call({ op: 'put', gid: G, record: rec({ op: 'x', v: 1, amount: 250 }) }).ok);
  assert.equal(s.call({ op: 'put', gid: G, record: rec({ op: 'y', v: 1, amount: 300 }) }).code, 'conflict');
  assert.equal(s.call({ op: 'del', gid: G, rid: 'rec001', v: 1 }).code, 'conflict');
});
test('刪除留底，可以復原', () => {
  const s = start();
  s.call({ op: 'put', gid: G, record: rec() });
  assert.equal(s.call({ op: 'del', gid: G, rid: 'rec001', v: 1 }).records.length, 0);
  assert.equal(s.sheets['明細'].d[1][8], '已刪除');
  assert.equal(s.call({ op: 'put', gid: G, record: rec({ op: 'z', v: 1 }) }).records.length, 1);
  assert.equal(s.sheets['明細'].d.length, 2);
});
test('拿別的群組代碼碰不到這個群組的帳', () => {
  const s = start();
  s.call({ op: 'create', gid: H, name: '別團', members: [{ id: A, name: '路人' }] });
  s.call({ op: 'put', gid: G, record: rec() });
  assert.equal(s.call({ op: 'get', gid: H }).records.length, 0);
  assert.equal(s.call({ op: 'del', gid: H, rid: 'rec001', v: 1 }).code, 'bad');
  assert.equal(s.call({ op: 'get', gid: 'z'.repeat(22) }).code, 'gone');
  assert.equal(s.call({ op: 'get', gid: '' }).code, 'bad');
});
test('不合理的資料會擋，公式當純文字', () => {
  const s = start(), bad = o => assert.equal(s.call({ op: 'put', gid: G, record: rec(o) }).code, 'bad');
  bad({ amount: 0 }); bad({ amount: 1.5 }); bad({ amount: '5' }); bad({ payer: 'zzzz' }); bad({ split: { mode: 'each', parts: { zzzz: 5 } } }); bad({ split: { mode: 'each', parts: {} } });
  assert.equal(s.call({ op: 'put', gid: G, record: rec({ title: '=1+1' }) }).records[0].title, '=1+1');
  assert.equal(s.sheets['明細'].d[1][2], '=1+1');
  assert.equal(JSON.parse(s.raw('不是 JSON')).ok, false);
});
test('成員：同名擋下、有帳不能移除、刪群組後讀不到', () => {
  const s = start();
  s.call({ op: 'put', gid: G, record: rec() });
  assert.equal(s.call({ op: 'addMember', gid: G, member: { id: 'cccc', name: '小雯' } }).code, 'bad');
  assert.equal(s.call({ op: 'addMember', gid: G, member: { id: 'cccc', name: '冠宇' } }).group.members.length, 3);
  assert.equal(s.call({ op: 'rmMember', gid: G, mid: B }).code, 'bad');
  assert.equal(s.call({ op: 'rmMember', gid: G, mid: 'cccc' }).group.members.length, 2);
  for (let i = 0; i < 6; i++) assert.ok(s.call({ op: 'put', gid: G, record: rec({ id: 'more00' + i }) }).ok); // 超過預設列數
  s.call({ op: 'delGroup', gid: G });
  assert.equal(s.call({ op: 'get', gid: G }).code, 'gone');
});
