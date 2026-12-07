const test = require('node:test'), assert = require('node:assert/strict');
const C = require('../core.js');
const total = o => Object.values(o).reduce((a, b) => a + b, 0);
const exp = (id, amount, payer, mode, parts) => ({ id, type: 'exp', amount, payer, split: { mode, parts } });

test('除不盡：加總等於原金額，每人最多差 1 元', () => {
  for (let i = 0; i < 300; i++) {
    const s = C.sharesOf(exp('x' + i, 1000 + i, 'a', 'equal', { a: 1, b: 1, c: 1 }));
    assert.equal(total(s), 1000 + i);
    assert.ok(Math.max(...Object.values(s)) - Math.min(...Object.values(s)) <= 1);
  }
});
test('零頭不會總是同一人付', () => {
  const who = new Set();
  for (let i = 0; i < 30; i++) who.add(Object.entries(C.sharesOf(exp('e' + i, 100, 'a', 'equal', { a: 1, b: 1, c: 1 }))).find(x => x[1] === 34)[0]);
  assert.equal(who.size, 3);
});
test('份數 2:1，與人員順序無關', () => {
  assert.deepEqual(C.sharesOf(exp('k', 900, 'a', 'shares', { a: 2, b: 1, c: 0 })), { a: 600, b: 300 });
  assert.deepEqual(C.sharesOf(exp('k', 100, 'a', 'equal', { a: 1, b: 1, c: 1 })), C.sharesOf(exp('k', 100, 'a', 'equal', { c: 1, b: 1, a: 1 })));
});
test('退款剛好抵銷原支出', () => {
  for (const [mode, parts] of [['equal', { a: 1, b: 1, c: 1 }], ['each', { a: 50, b: 51 }]]) {
    const g = { members: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], records: [exp('same', 101, 'a', mode, parts), exp('same', -101, 'a', mode, parts)] };
    assert.deepEqual(C.balances(g), { a: 0, b: 0, c: 0 });
  }
});
test('各點各的：沒有差額時就付自己點的，運費與折扣按比例', () => {
  assert.deepEqual(C.sharesOf(exp('q', 347, 'a', 'each', { a: 129, b: 89, c: 129 })), { a: 129, b: 89, c: 129 });
  assert.deepEqual(C.sharesOf(exp('q', 330, 'a', 'each', { a: 200, b: 100 })), { a: 220, b: 110 });
  assert.deepEqual(C.sharesOf(exp('q', 270, 'a', 'each', { a: 200, b: 100 })), { a: 180, b: 90 });
});
test('沒填金額或沒選人會擋下', () => {
  assert.ok(C.validate(exp('q', 0, 'a', 'equal', { a: 1 })));
  assert.ok(C.validate(exp('q', 10, 'a', 'equal', { a: 0 })));
  assert.match(C.validate(exp('q', 10, 'a', 'each', {})), /每個人點多少/);
});
test('結算：貪婪法會多轉的例子能找到最少次數', () => {
  // {5,-5} 與 {4,3,-7} 可拆成兩組，共 3 次；直接由大配大要 4 次
  assert.equal(C.settle({ a: 5, b: -5, c: 4, d: 3, e: -7 }).length, 3);
});
// 獨立的暴力法：逐一清掉第一個人的餘額，搜尋最少次數
function brute(v) {
  v = v.filter(Boolean);
  if (!v.length) return 0;
  let best = Infinity;
  for (let i = 1; i < v.length; i++) if (v[0] * v[i] < 0) {
    const r = v.slice(1); r[i - 1] += v[0];
    best = Math.min(best, 1 + brute(r));
  }
  return best;
}
test('隨機 400 組：結算後全部歸零，且次數與暴力法相同', () => {
  let s = 7; const rnd = n => (s = s * 16807 % 2147483647) % n;
  for (let t = 0; t < 400; t++) {
    const n = 2 + rnd(6), v = Array.from({ length: n - 1 }, () => rnd(13) - 6);
    v.push(-v.reduce((a, b) => a + b, 0));
    const bal = Object.fromEntries(v.map((x, i) => ['m' + i, x])), tr = C.settle(bal);
    assert.equal(tr.length, brute(v));
    for (const x of tr) { assert.ok(x.amount > 0); bal[x.from] += x.amount; bal[x.to] -= x.amount; }
    assert.ok(Object.values(bal).every(x => x === 0));
  }
});
test('14 人與 30 人都能結清且夠快', () => {
  for (const n of [14, 30]) {
    const b = {}; let z = 0;
    for (let i = 0; i < n - 1; i++) { const x = (i * 37 % 101) - 50 || 1; b['p' + i] = x; z -= x; }
    b.z = z; const t0 = Date.now();
    for (const x of C.settle(b)) { b[x.from] += x.amount; b[x.to] -= x.amount; }
    assert.ok(Object.values(b).every(x => x === 0)); assert.ok(Date.now() - t0 < 500);
  }
});
