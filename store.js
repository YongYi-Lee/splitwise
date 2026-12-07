// 資料層：正本在試算表，這支手機留一份快取、登入的工號，和還沒上傳的帳。
window.Store = (() => {
  const KEY = 'split-v2', pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function load() {
    try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && 'dep' in d) return d; } catch {}
    return { dep: '', eid: '', mode: 'each', data: null };
  }
  function save(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} }
  // 待上傳清單分開存，別的分頁更新快取時才不會蓋掉
  function loadQ() { try { const q = JSON.parse(localStorage.getItem(KEY + '-q')); if (Array.isArray(q)) return q; } catch {} return []; }
  function saveQ(q) { try { localStorage.setItem(KEY + '-q', JSON.stringify(q)); } catch {} }
  // 不設 Content-Type，瀏覽器就會當一般文字送，Apps Script 才收得到
  async function call(dep, body) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 30000);
    let r;
    try {
      const res = await fetch(`https://script.google.com/macros/s/${dep}/exec`, { method: 'POST', body: JSON.stringify(body), credentials: 'omit', keepalive: body.op === 'put' || body.op === 'del', signal: ac.signal });
      r = await res.json();
    } catch { throw Object.assign(new Error('連不上，請檢查網路再按一次'), { code: 'net' }); } finally { clearTimeout(t); }
    if (!r.ok) throw Object.assign(new Error(r.error || '小程式沒有正常回應'), { code: r.code });
    return r;
  }
  return { load, save, loadQ, saveQ, call, iso };
})();
