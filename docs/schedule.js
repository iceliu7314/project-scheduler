// 排程計算：純函式，不碰畫面與資料庫。
// 日期一律用「1970-01-01 起的天數」，最小單位是半天：整數是當天上午開始，.5 是下午開始。
// S 是開始時刻，E 是結束時刻（整天做完就是隔天 0 點）；ds、de 是畫面上的開始日與完成日。
const Sched = (() => {
  const toN = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) / 864e5 : null; };
  const toS = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const today = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
  const dow = n => (((n + 4) % 7) + 7) % 7;

  // f.skip：工作天（週末不算工期）；false 是日曆天，每一天都算，只扣掉 f.hol。f.ext：工作天遇國定假日與休假日自動延長；f.hol：自訂休假日；f.mk：自訂補班日（只在工作天有用）
  // f.gov：{ on, y2027: ['2027-01-01 開國紀念日', '+2027-02-20'] }，「+」是補班日
  function calendar(f) {
    const wk = f.skip !== false, ext = !wk || f.ext !== false, names = new Map(), extra = new Set();
    if (wk && f.gov?.on) for (const [k, l] of Object.entries(f.gov)) if (/^y\d{4}$/.test(k) && Array.isArray(l)) for (const d of l)
      d[0] === '+' ? extra.add(toN(d.slice(1, 11))) : names.set(toN(d.slice(0, 10)), d.slice(11) || '國定假日');
    for (const d of f.hol || []) if (!names.has(toN(d))) names.set(toN(d), '休假日');
    if (wk) for (const d of f.mk || []) { extra.add(toN(d)); names.delete(toN(d)); } // f.mk：自訂補班日，假日也照常上班
    const work = n => { n = Math.floor(n); return !(ext && names.has(n)) && (!wk || extra.has(n) || (dow(n) !== 0 && dow(n) !== 6)); };
    const next = n => { while (!work(n)) n = Math.floor(n) + 1; return n; };
    const add = (b, k) => {
      for (; k > 0; k -= .5) b = next(b) + .5;
      for (; k < 0; k += .5) { b -= .5; while (!work(b)) b = Math.floor(b) - .5; }
      return b;
    };
    const count = (a, b) => { let c = 0; for (; a < b; a += .5) if (work(a)) c += .5; return c; };
    const runs = (a, b, off) => { // [a, b) 之間連續符合 off 的日期區段
      const l = []; for (let n = Math.floor(a); n < b; n++) if (off(n)) { const q = l.at(-1); if (q && q[1] === n) q[1]++; else l.push([n, n + 1]); }
      return l;
    };
    return { work, next, add, count, name: n => names.get(n), off: n => !work(n) || names.has(n), runs };
  }

  // 休假日文字：一行一筆，「116/1/1」或「116/1/1~116/1/10」；年份只接受 3 碼民國或 4 碼西元，其餘一律當錯誤
  function parseHol(text) {
    const list = [], days = new Set(), fail = (i, m) => ({ err: `第 ${i + 1} 行：${m}` }), L = text.normalize('NFKC').replace(/[〜∼]/g, '~').split('\n');
    const one = s => {
      const m = /^(\d{3}|\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s); if (!m) return null;
      const y = +m[1] + (m[1].length === 3 ? 1911 : 0), n = Date.UTC(y, m[2] - 1, +m[3]) / 864e5, d = new Date(n * 864e5);
      return y >= 2000 && y <= 2110 && d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3] ? n : undefined;
    };
    for (let i = 0; i < L.length; i++) {
      const s = L[i].replace(/\s+/g, ''); if (!s) continue;
      const p = s.split('~'), v = p.map(one), bad = v.findIndex(x => x == null);
      if (p.length > 2 || v.includes(null)) return fail(i, `「${L[i].trim()}」格式不對，請寫成 116/1/1 或 116/1/1~116/1/10。`);
      if (bad >= 0) return fail(i, `沒有「${p[bad]}」這一天，請檢查日期。`);
      const [a, b = a] = v;
      if (b < a) return fail(i, '結束日不能早於開始日。');
      if (b - a > 365) return fail(i, '一段最多 366 天，請檢查年份。');
      list.push([a, b]); for (let n = a; n <= b; n++) days.add(n);
    }
    if (days.size > 2000) return { err: '休假日總共最多 2000 天。' };
    return { list, days: [...days].sort((a, b) => a - b).map(toS) };
  }
  function fmtHol(days) { // 連續的日子合併成一段，用民國年
    const roc = n => { const d = new Date(n * 864e5); return `${d.getUTCFullYear() - 1911}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`; }, l = [];
    for (const n of [...new Set((days || []).map(toN))].filter(n => n !== null).sort((a, b) => a - b)) l.at(-1)?.[1] === n - 1 ? l.at(-1)[1] = n : l.push([n, n]);
    return l.map(([a, b]) => a === b ? roc(a) : `${roc(a)}~${roc(b)}`).join('\n');
  }

  // T: Map(id → 任務)。傳回 rows（大綱順序）、by（id → 計算結果）、cyc（是否有循環）
  function run(T, f) {
    const cal = calendar(f), p0 = toN(f.start) ?? today();
    const kids = new Map([[null, []]]), by = new Map(), rows = [];
    const srt = (a, b) => (T.get(a).ord ?? 0) - (T.get(b).ord ?? 0) || (a < b ? -1 : 1);
    for (const [id, t] of T) {
      const p = t.parent && T.has(t.parent) && t.parent !== id ? t.parent : null;
      if (!kids.has(p)) kids.set(p, []);
      kids.get(p).push(id);
    }
    for (const l of kids.values()) l.sort(srt);
    let top = 0; // WBS 碼：依階層與順序自動編，例如 1.2.1
    const walk = (id, par, lv) => {
      if (by.has(id)) return;
      const up = by.get(par), r = { id, t: T.get(id), par, lv, n: rows.length + 1, kids: [], wbs: up ? `${up.wbs}.${up.kids.length}` : String(++top) };
      by.set(id, r); rows.push(r);
      for (const k of kids.get(id) || []) if (!by.has(k)) { r.kids.push(k); walk(k, id, lv + 1); }
      r.sum = r.kids.length > 0;
    };
    for (const id of kids.get(null)) walk(id, null, 0);
    for (const id of [...T.keys()].sort(srt)) walk(id, null, 0); // 兩人同時搬動造成的孤立環

    let cyc = false;
    const busy = new Set();
    const calc = id => {
      const r = by.get(id);
      if (r.ok) return r;
      if (busy.has(id)) { cyc = true; return null; }
      busy.add(id);
      if (r.sum) {
        let w = 0, wp = 0, S = Infinity, E = -Infinity, ds = Infinity, de = -Infinity, x0 = Infinity, x1 = -Infinity;
        for (const k of r.kids) {
          const c = calc(k); if (!c) continue;
          S = Math.min(S, c.S); E = Math.max(E, c.E); ds = Math.min(ds, c.ds); de = Math.max(de, c.de);
          x0 = Math.min(x0, c.x0); x1 = Math.max(x1, c.x1); w += c.w; wp += c.wp;
        }
        if (S === Infinity) { S = ds = x0 = cal.next(p0); E = S; de = S; x1 = S + 1; }
        Object.assign(r, { S, E, ds, de, x0, x1, w, wp, dur: r.t.sd ?? cal.count(S, E), pct: w ? Math.round(wp / w) : 0, eod: true });
      } else {
        const t = r.t, d = Math.max(0, t.dur ?? 1);
        let b = toN(t.start) ?? p0, eod = false; const L = [];
        if (t.start && t.pm) b += .5;
        for (let a = r; a; a = by.get(a.par)) for (const l of a.t.preds || []) {
          if (!T.has(l.id)) continue;
          const P = calc(l.id); if (!P) continue;
          const ty = l.type || 'FS', fin = ty[0] === 'F';
          const base = cal.add(fin ? P.E : P.S, l.lag || 0);
          const cand = ty[1] === 'S' ? base : cal.add(base, -d);
          L.push({ id: l.id, to: a.id, fin, cand });
          // 0 天里程碑落在前一天收工還是當天開工，和 MS Project 一樣：往後延隔算收工，往前算開工，沒有延隔就跟著前置
          const end = l.lag > 0 || (!l.lag && (P.ms ? P.eod : fin));
          if (cand > b) { b = cand; eod = end; } else if (cand === b && !end) eod = false;
        }
        if (t.at) { // 自動更新的子任務：直接用來源專案算好的時刻
          const { s: S, e: E, eod } = t.at, n = eod ? Math.ceil(S) - 1 : Math.floor(S);
          Object.assign(r, d ? { S, E, ds: Math.floor(S), de: Math.ceil(E) - 1, x0: S, x1: E, ms: false } : { S, E, ds: n, de: n, x0: n, x1: n + 1, ms: true, eod });
        } else if (d) { const S = cal.next(b), E = cal.add(S, d); Object.assign(r, { S, E, ds: Math.floor(S), de: Math.ceil(E) - 1, x0: S, x1: E, ms: false }); }
        else { if (!eod) b = cal.next(b); const n = eod ? Math.ceil(b) - 1 : Math.floor(b); Object.assign(r, { S: b, E: b, ds: n, de: n, x0: n, x1: n + 1, ms: true, eod }); }
        r.drv = L.filter(l => l.cand === r.S || cal.next(l.cand) === cal.next(r.S)); // 真正決定開始時間的引線
        r.mk = r.ms || !!t.mile; // 里程碑：工期 0 的一定是；有工期的可以標記，日期不變，只在完成日畫菱形
        r.dur = d; r.pct = t.pct || 0; r.w = d; r.wp = d * r.pct;
      }
      // 上午／下午：開始與完成各落在哪半天
      if (r.ms) r.sp = r.ep = (r.S % 1 ? !r.eod : r.eod) ? '下午' : '上午';
      else { r.sp = r.x0 % 1 ? '下午' : '上午'; r.ep = r.x1 % 1 ? '上午' : '下午'; }
      busy.delete(id); r.ok = true;
      return r;
    };
    for (const r of rows) calc(r.id);
    return { rows, by, cyc, cal };
  }

  // 要徑：從最晚完成的任務沿著「決定開始時間的引線」往回找；其中任一個延後，專案完成日就會延後
  // multi：多重要徑，和 MS Project 的「計算多重要徑」實測相同：每個「完成後沒有人接」的任務，各自往回找一條。
  // 只用開始端牽後續（SS、SF）也算沒人接；自己沒有後續、但上層摘要有的，以摘要為準（摘要沒人接時，只算裡面最晚完成的）
  function critical({ rows, by }, multi = false) {
    const on = new Set(), links = new Set(), leaf = rows.filter(r => !r.sum && r.drv), last = Math.max(...leaf.map(r => r.E)), todo = leaf.filter(r => r.E === last).map(r => [r, true]);
    if (multi) {
      const next = new Map(); // id → 完成端有沒有後續
      for (const r of rows) for (const l of r.t.preds || []) if (by.has(l.id)) next.set(l.id, next.get(l.id) || (l.type || 'FS')[0] === 'F');
      for (const r of leaf) {
        let a = r; while (a && !next.has(a.id)) a = by.get(a.par); // 自己或最近的上層，誰有後續就看誰
        if (!a || (!next.get(a.id) && a.E === r.E)) todo.push([r, true]);
      }
    }
    while (todo.length) {
      const [r, fin] = todo.pop(); if (!r?.ok) continue;
      if (r.sum) { if (fin) for (const k of r.kids) { const c = by.get(k); if (c.E === r.E) todo.push([c, true]); } continue; } // 從摘要的開始端牽出去的，Project 不往子任務找
      if (on.has(r.id)) continue;
      on.add(r.id);
      for (const l of r.drv) { links.add(l.id + '>' + l.to); todo.push([by.get(l.id), l.fin]); }
    }
    return { on, links };
  }

  // 「3」「3FS+2」「4SS-1天, 6」⇄ 連結
  const fmtPreds = (t, by) => (t.preds || []).filter(l => by.has(l.id)).map(l => {
    const lag = l.lag || 0, ty = l.type || 'FS';
    return by.get(l.id).n + (ty !== 'FS' || lag ? ty : '') + (lag ? (lag > 0 ? '+' : '') + lag : '');
  }).join(', ');
  const parsePreds = (s, rows) => {
    const out = [];
    for (const raw of s.normalize('NFKC').split(/[,;、]+/)) {
      const x = raw.replace(/\s+/g, ''); if (!x) continue;
      const m = /^(\d+)(FS|SS|FF|SF)?(?:([+-]\d+(?:\.\d+)?)(?:d|天|日)?)?$/i.exec(x);
      if (!m) return { err: `看不懂「${raw.trim()}」，格式如 3 或 3FS+2` };
      const r = rows[m[1] - 1];
      if (!r) return { err: `沒有編號 ${m[1]} 的任務` };
      if (!out.some(l => l.id === r.id)) out.push({ id: r.id, type: (m[2] || 'FS').toUpperCase(), lag: Math.max(-999, Math.min(999, Math.round((m[3] || 0) * 2) / 2)) });
    }
    return { preds: out };
  };
  const parseDate = s => {
    s = s.normalize('NFKC').trim();
    let m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(s), y;
    if (m) y = +m[1]; else { m = /^()(\d{1,2})[-/.月](\d{1,2})日?$/.exec(s); y = new Date().getFullYear(); }
    if (!m) return null;
    const n = Date.UTC(y, m[2] - 1, +m[3]) / 864e5, d = new Date(n * 864e5);
    return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3] ? toS(n) : null;
  };
  // 「2027/1/5 下午」→ { s: '2027-01-05', pm: true }；沒寫上午下午時 pm 是 null
  const parseWhen = s => { const m = /\s*(上午|下午|am|pm)$/i.exec(s.normalize('NFKC').trim()); return { s: parseDate(m ? s.normalize('NFKC').trim().slice(0, m.index) : s), pm: m ? /下午|pm/i.test(m[1]) : null }; };
  return { critical, parseWhen, toN, toS, today, dow, calendar, run, fmtPreds, parsePreds, parseDate, parseHol, fmtHol };
})();
if (typeof module !== 'undefined') module.exports = Sched;
