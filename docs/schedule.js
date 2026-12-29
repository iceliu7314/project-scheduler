// 排程計算：純函式，不碰畫面與資料庫。
// 日期一律用「1970-01-01 起的天數」整數；S 是開始日，E 是完成日的隔天。
const Sched = (() => {
  const toN = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) / 864e5 : null; };
  const toS = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const today = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
  const dow = n => (((n + 4) % 7) + 7) % 7;

  function calendar(f) {
    const hol = new Set((f.hol || []).map(toN)), wk = f.skip !== false;
    const work = n => !(wk && (dow(n) === 0 || dow(n) === 6)) && !hol.has(n);
    const next = n => { while (!work(n)) n++; return n; };
    const add = (b, k) => {
      for (; k > 0; k--) b = next(b) + 1;
      for (; k < 0; k++) { b--; while (!work(b)) b--; }
      return b;
    };
    const count = (a, b) => { let c = 0; for (; a < b; a++) if (work(a)) c++; return c; };
    return { work, next, add, count };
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
    const walk = (id, par, lv) => {
      if (by.has(id)) return;
      const r = { id, t: T.get(id), par, lv, n: rows.length + 1, kids: [] };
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
        let w = 0, wp = 0, S = Infinity, E = -Infinity, ds = Infinity, de = -Infinity;
        for (const k of r.kids) {
          const c = calc(k); if (!c) continue;
          S = Math.min(S, c.S); E = Math.max(E, c.E); ds = Math.min(ds, c.ds); de = Math.max(de, c.de);
          w += c.w; wp += c.wp;
        }
        if (S === Infinity) { S = ds = cal.next(p0); E = S; de = S; }
        Object.assign(r, { S, E, ds, de, w, wp, dur: cal.count(S, E), pct: w ? Math.round(wp / w) : 0, eod: true });
      } else {
        const t = r.t, d = Math.max(0, t.dur ?? 1);
        let b = toN(t.start) ?? p0, eod = false;
        for (let a = r; a; a = by.get(a.par)) for (const l of a.t.preds || []) {
          if (!T.has(l.id)) continue;
          const P = calc(l.id); if (!P) continue;
          const ty = l.type || 'FS', fin = ty[0] === 'F';
          const base = cal.add(fin ? P.E : P.S, l.lag || 0);
          const cand = ty[1] === 'S' ? base : cal.add(base, -d);
          if (cand > b) { b = cand; eod = P.ms ? P.eod : fin; }
        }
        if (d) { const S = cal.next(b), E = cal.add(S, d); Object.assign(r, { S, E, ds: S, de: E - 1, ms: false }); }
        else { if (!eod) b = cal.next(b); Object.assign(r, { S: b, E: b, ds: eod ? b - 1 : b, de: eod ? b - 1 : b, ms: true, eod }); }
        r.dur = d; r.pct = t.pct || 0; r.w = d; r.wp = d * r.pct;
      }
      busy.delete(id); r.ok = true;
      return r;
    };
    for (const r of rows) calc(r.id);
    return { rows, by, cyc, cal };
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
      const m = /^(\d+)(FS|SS|FF|SF)?(?:([+-]\d+)(?:d|天|日)?)?$/i.exec(x);
      if (!m) return { err: `看不懂「${raw.trim()}」，格式如 3 或 3FS+2` };
      const r = rows[m[1] - 1];
      if (!r) return { err: `沒有編號 ${m[1]} 的任務` };
      if (!out.some(l => l.id === r.id)) out.push({ id: r.id, type: (m[2] || 'FS').toUpperCase(), lag: Math.max(-999, Math.min(999, +(m[3] || 0))) });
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
  return { toN, toS, today, dow, calendar, run, fmtPreds, parsePreds, parseDate };
})();
if (typeof module !== 'undefined') module.exports = Sched;
