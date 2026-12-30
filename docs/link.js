// 把另一個專案的任務複製成子任務
// live：自動更新用。任務編號固定成「摘要編號-來源編號」方便比對，並用 at 記住來源算好的時刻，日期與來源完全相同
export function copyTasks(S, T, f, dst, cid, live, uid) {
  const sch = S.run(T, f), ids = new Map(sch.rows.map(r => [r.id, live ? `${cid}-${r.id}` : uid()])), out = new Map();
  const own = c => Object.entries(c || {}).filter(([, v]) => v && !v.gone), to = own(dst.cols), cols = own(f.cols).flatMap(([k, c]) => { const m = to.find(([, d]) => d.n === c.n && d.t === c.t); return m ? [[k, m[0]]] : []; }); // 自訂欄位：名稱與類型相同才帶入
  for (const r of sch.rows) { // 這個專案比來源晚開始時，記下來源的開始日，日期才不會被往後推
    const t = r.t, preds = (t.preds || []).filter(p => ids.has(p.id)); let tied = false;
    for (let a = r; a; a = sch.by.get(a.par)) tied ||= (a.t.preds || []).some(p => ids.has(p.id));
    const fix = !r.sum && (t.at || (!t.start && !tied)), x = {};
    for (const [a, b] of cols) if (t.x?.[a] != null) x[b] = t.x[a];
    const d = { name: t.name, parent: r.par ? ids.get(r.par) : cid, ord: t.ord ?? 0, dur: t.dur ?? 1, pct: t.pct || 0, x,
      start: r.sum ? null : fix ? S.toS(r.ds) : t.start || (f.start && (dst.start || S.toS(S.today())) > f.start ? f.start : null), pm: r.sum ? null : fix ? r.sp === '下午' || null : t.pm || null,
      preds: sch.cyc ? [] : preds.map(p => ({ id: ids.get(p.id), type: p.type || 'FS', lag: p.lag || 0 })) };
    if (t.st) d.st = t.st;
    if (t.mile) d.mile = true;
    if (live) { d.k = cid; if (r.sum) d.sd = r.dur; else d.at = { s: r.S, e: r.E, eod: !!r.eod }; const v = t.src?.p || t.via; if (v) d.via = v; }
    out.set(ids.get(r.id), d);
  }
  return out;
}
// 整個專案的工期，用來源的行事曆算
export function span(S, T, f) { const { rows, cal } = S.run(T, f); return rows.length ? cal.count(Math.min(...rows.map(r => r.S)), Math.max(...rows.map(r => r.E))) : null; }
// 這份任務是否已經連到專案 p（直接或間接），避免互相匯入繞圈
export const uses = (T, p) => [...T.values()].some(t => t.src?.p === p || t.via === p);
