// 分帳計算核心：純函式，金額一律為整數元。瀏覽器與 Node 測試共用。
(function (root) {
  // 依權重把 total 拆成整數；餘數給小數最大者，同分時由 seed 決定起點，避免總是同一人多付
  function allocate(total, weights, seed = '') {
    const sum = weights.reduce((a, b) => a + b, 0);
    if (!(sum > 0)) return weights.map(() => 0);
    const sign = total < 0 ? -1 : 1, t = Math.abs(total), n = weights.length;
    const out = weights.map(w => Math.floor(t * w / sum));
    let left = t - out.reduce((a, b) => a + b, 0);
    let h = 0;
    for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const order = weights.map((w, i) => ({ i, frac: (t * w) % sum, rank: (i - h % n + n) % n }))
      .filter(o => weights[o.i] > 0)
      .sort((a, b) => b.frac - a.frac || a.rank - b.rank);
    for (let k = 0; left > 0; k++, left--) out[order[k % order.length].i]++;
    return out.map(v => v ? v * sign : 0);
  }

  // 一筆支出 → { 成員: 應負擔金額 }。退款的 amount 為負數。
  // split: { mode:'equal'|'shares'|'each', parts:{ 成員: 份數或各自點的金額 } }
  // each：實付等於加總時，每人就付自己點的；有運費或折扣時，差額按比例分
  function sharesOf(e) {
    const ids = Object.keys(e.split.parts).filter(k => e.split.parts[k] > 0).sort();
    const vals = allocate(e.amount, ids.map(k => e.split.mode === 'equal' ? 1 : e.split.parts[k]), e.id);
    return Object.fromEntries(ids.map((k, i) => [k, vals[i]]));
  }

  function validate(e) {
    if (!Number.isSafeInteger(e.amount) || e.amount === 0) return '請輸入金額';
    if (Math.abs(e.amount) > 99999999) return '金額太大，請確認位數';
    const v = Object.values(e.split.parts).filter(x => x > 0);
    if (!v.length) return e.split.mode === 'each' ? '請填每個人點多少' : '至少選一個人分攤';
    return '';
  }

  // 正數＝別人該給他，負數＝他該給別人
  function balances(group) {
    const b = Object.fromEntries(group.members.map(m => [m.id, 0]));
    for (const r of group.records) {
      if (r.type === 'pay') { b[r.from] += r.amount; b[r.to] -= r.amount; continue; }
      b[r.payer] += r.amount;
      for (const [k, v] of Object.entries(sharesOf(r))) b[k] -= v;
    }
    return b;
  }

  function greedy(list) {
    const pos = list.filter(x => x.v > 0).map(x => ({ ...x })).sort((a, b) => b.v - a.v);
    const neg = list.filter(x => x.v < 0).map(x => ({ id: x.id, v: -x.v })).sort((a, b) => b.v - a.v);
    const out = [];
    let i = 0, j = 0;
    while (i < neg.length && j < pos.length) {
      const amount = Math.min(neg[i].v, pos[j].v);
      out.push({ from: neg[i].id, to: pos[j].id, amount });
      if (!(neg[i].v -= amount)) i++;
      if (!(pos[j].v -= amount)) j++;
    }
    return out;
  }

  // 最少轉帳次數：把人拆成最多個「總和為 0」的小組，次數＝人數−組數。
  // 超過 14 人未結清時改用近似法（最多 人數−1 次）。
  function settle(bal) {
    const list = Object.entries(bal).filter(([, v]) => v).map(([id, v]) => ({ id, v }));
    const n = list.length;
    if (!n) return [];
    if (n > 14) return greedy(list);
    const N = 1 << n, sum = new Array(N).fill(0), dp = new Int8Array(N), prev = new Int8Array(N);
    for (let m = 1; m < N; m++) {
      const low = 31 - Math.clz32(m & -m);
      sum[m] = sum[m & (m - 1)] + list[low].v;
      let best = -1;
      for (let i = 0; i < n; i++) if (m >> i & 1 && dp[m ^ (1 << i)] > best) { best = dp[m ^ (1 << i)]; prev[m] = i; }
      dp[m] = best + (sum[m] === 0 ? 1 : 0);
    }
    const out = [];
    let cur = [];
    for (let m = N - 1; m; m ^= 1 << prev[m]) {
      if (sum[m] === 0 && cur.length) { out.push(...greedy(cur)); cur = []; }
      cur.push(list[prev[m]]);
    }
    out.push(...greedy(cur));
    return out;
  }

  const api = { allocate, sharesOf, validate, balances, settle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
