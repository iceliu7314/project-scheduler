// 匯入 MS Project 的 XML，以及從 Excel、PDF 讀出來的表格（讀檔在 files.js）。純函式：只把檔案變成任務，不碰畫面與資料庫。
// 讀取結果 M：{ name, F, cols:[{n,t}], tasks:[{ name, par, dur, start, pm, pct, mile, preds:[{i,type,lag}], x, want:{s,e} }], notes:[文字] }
//   par、preds.i 是 tasks 的索引；want 是檔案裡的開始／完成時刻，用來核對排出來的日期

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = s => s.includes('&') ? s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, h, n) => { if (n) return ENT[n] ?? m; const c = d ? +d : parseInt(h, 16); return c <= 0x10ffff ? String.fromCodePoint(c) : ''; }) : s;
const attr = s => { let A; return k => { if (!A) { A = {}; for (const m of s.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) A[m[1].replace(/^.*:/, '')] ??= unesc(m[2] ?? m[3]); } return A[k]; }; };
export function parseXml(s) {
  const root = { n: '', c: [], t: '' }, st = [root], re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][^>]*>|<(\/?)([^\s>\/]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(s));) {
    const top = st.at(-1);
    if (m[1] !== undefined) top.t += m[1];
    else if (m[6] !== undefined) top.t += unesc(m[6]);
    else if (m[3]) {
      if (m[2]) { if (st.length < 2 || top.n !== m[3].replace(/^.*:/, '')) throw Error('xml'); st.pop(); }
      else { const e = { n: m[3].replace(/^.*:/, ''), c: [], t: '', a: attr(m[4]) }; top.c.push(e); if (!m[5]) st.push(e); }
    }
  }
  if (st.length !== 1) throw Error('xml');
  return root;
}
export const kids = (e, n) => e ? e.c.filter(k => k.n === n) : [], kid = (e, n) => e?.c.find(k => k.n === n), val = (e, n) => { const k = kid(e, n); return k ? k.t.trim() : ''; };
export function decode(buf) { // Project 存的是 UTF-8；也接受 UTF-16
  const b = new Uint8Array(buf), k = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(k).decode(b);
}
export const isMpp = buf => { const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength)); return b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0; };
const half = n => Math.round(n * 2) / 2, clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const mins = s => { const m = /^(-?)P(?:(\d+)D)?T?(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?$/.exec(s || ''); return m ? (m[1] ? -1 : 1) * ((+m[2] || 0) * 1440 + (+m[3] || 0) * 60 + (+m[4] || 0) + (+m[5] || 0) / 60) : null; };
export const fail = m => Object.assign(Error(m), { say: m });

export function readProject(S, text) {
  let P; try { P = kid(parseXml(text), 'Project'); } catch { throw fail('這個檔案不完整或不是 XML，請在 MS Project 重新另存一次。'); }
  if (!P || !kid(P, 'Tasks')) throw fail('這不是 MS Project 的 XML 檔。請在 Project 按「檔案 → 另存新檔」，類型選「XML 格式 (*.xml)」。');
  const stamp = s => { const m = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)/.exec(s || ''), n = m && S.toN(m[1]); return n == null ? null : { n, h: +m[2] + m[3] / 60 }; };
  const at = (t, ms) => t && (t.h < 12 || (ms && t.h === 12) ? t.n : ms || t.h < 17 ? t.n + .5 : t.n + 1), end = t => t && (t.h <= 9 ? t.n : t.h <= 13 ? t.n + .5 : t.n + 1);
  const mpd = +val(P, 'MinutesPerDay') || 480, notes = [], cnt = {}, hit = k => { cnt[k] = (cnt[k] || 0) + 1; };

  /* 行事曆：先看例外日，再看星期幾；沒寫的沿用基準行事曆 */
  const cals = new Map(kids(kid(P, 'Calendars'), 'Calendar').map(c => {
    const wd = {}, exc = [], old = [];
    for (const w of kids(kid(c, 'WeekDays'), 'WeekDay')) {
      const d = +val(w, 'DayType'), on = val(w, 'DayWorking') === '1', p = kid(w, 'TimePeriod');
      if (d) wd[d - 1] = on; else if (p) old.push([stamp(val(p, 'FromDate')), stamp(val(p, 'ToDate')), on]);
    }
    if (!old.length) for (const e of kids(kid(c, 'Exceptions'), 'Exception')) { const p = kid(e, 'TimePeriod'); if ((val(e, 'Type') || '1') === '1') exc.push([stamp(val(p, 'FromDate')), stamp(val(p, 'ToDate')), val(e, 'DayWorking') === '1']); else hit('rep'); }
    return [val(c, 'UID'), { wd, base: val(c, 'BaseCalendarUID'), exc: [...old, ...exc].filter(e => e[0] && e[1] && e[1].n - e[0].n < 3700) }];
  }));
  const chain = []; for (let u = val(P, 'CalendarUID') || '1'; cals.has(u) && chain.length < 5; u = cals.get(u).base) { if (chain.includes(cals.get(u))) break; chain.push(cals.get(u)); }
  const special = new Map(); for (const c of [...chain].reverse()) for (const [a, b, on] of c.exc) for (let n = a.n; n <= b.n; n++) special.set(n, on);
  const week = d => { for (const c of chain) if (d in c.wd) return c.wd[d]; return d > 0 && d < 6; };
  const all7 = [0, 1, 2, 3, 4, 5, 6].map(week), skip = !(all7[0] && all7[6]), base = n => !skip || (S.dow(n) > 0 && S.dow(n) < 6);

  /* 任務 */
  const raw = kids(kid(P, 'Tasks'), 'Task').filter(t => { if (val(t, 'IsNull') === '1' || val(t, 'UID') === '0' || val(t, 'OutlineLevel') === '0') return false; if (val(t, 'Active') === '0') { hit('off'); return false; } return true; });
  if (!raw.length) throw fail('這個檔案裡沒有任務。');
  const idx = new Map(raw.map((t, i) => [val(t, 'UID'), i])), st = [], tasks = [];
  raw.forEach((t, i) => {
    const lv = +val(t, 'OutlineLevel') || 1; while (st.length && st.at(-1)[1] >= lv) st.pop();
    const par = st.length ? st.at(-1)[0] : null; st.push([i, lv]); if (par !== null) tasks[par].sum = true;
    tasks.push({ name: (val(t, 'Name') || '未命名').slice(0, 300), par, x: {} });
  });
  const span = [Infinity, -Infinity];
  raw.forEach((t, i) => {
    const o = tasks[i], len = mins(val(t, 'Duration')) ?? mpd, fmt = +val(t, 'DurationFormat'), a = stamp(val(t, 'Start')), z = stamp(val(t, 'Finish')), ct = +val(t, 'ConstraintType'), cd = stamp(val(t, 'ConstraintDate'));
    if (a) span[0] = Math.min(span[0], a.n); if (z) span[1] = Math.max(span[1], z.n);
    o.elapsed = [4, 6, 8, 10, 12, 20, 36, 38, 40, 42, 44, 52].includes(fmt) && len > 0; o.raw = len / mpd;
    const ms = !len; o.dur = o.elapsed ? null : clamp(half(len / mpd), ms ? 0 : .5, 3650);
    if (!o.sum && !o.elapsed && Math.abs(o.dur - len / mpd) > .001) hit('round');
    o.pct = clamp(Math.round(+val(t, 'PercentComplete') || 0), 0, 100); if (val(t, 'Milestone') === '1' && !ms && !o.sum) o.mile = true;
    o.want = { s: at(a, ms), e: ms ? null : end(z) };
    if (!o.sum) { if (ct === 4 && cd) o.keep = at(cd, ms); if (![0, 4].includes(ct)) hit('cons'); if (val(t, 'Manual') === '1') { hit('man'); o.keep = o.want.s; } if (!['', '-1', '0'].includes(val(t, 'CalendarUID'))) hit('tcal'); }
    const note = val(t, 'Notes'); if (note) o.note = note.slice(0, 2000);
  });
  raw.forEach((t, i) => { // 前置作業：延隔以 1/10 分鐘計，也可能是前置任務工期的百分比
    tasks[i].preds = kids(t, 'PredecessorLink').flatMap(l => {
      const j = idx.get(val(l, 'PredecessorUID')), lag = +val(l, 'LinkLag') || 0, f = +val(l, 'LagFormat'); if (j === undefined || val(l, 'CrossProject') === '1') { hit('lost'); return []; }
      const d = [19, 20, 51, 52].includes(f) ? tasks[j].raw * lag / 100 : lag / 10 / ([4, 6, 8, 10, 12, 36, 38, 40, 42, 44].includes(f) ? 1440 : mpd);
      if (Math.abs(half(d) - d) > .001) hit('lag');
      return [{ i: j, type: ['FF', 'FS', 'SF', 'SS'][val(l, 'Type') || 1] || 'FS', lag: clamp(half(d), -999, 999) }];
    });
  });

  /* 自訂欄位、備註、資源名稱 */
  const cols = [], add = (n, t, get) => { const L = tasks.map((o, i) => get(o, i)); if (!L.some(v => v != null && v !== '')) return; const k = cols.push({ n: n.slice(0, 40), t }) - 1; L.forEach((v, i) => { if (v != null && v !== '') tasks[i].x[k] = v; }); };
  const res = new Map(kids(kid(P, 'Resources'), 'Resource').filter(r => val(r, 'UID') !== '0').map(r => [val(r, 'UID'), val(r, 'Name')])), who = tasks.map(() => []);
  for (const a of kids(kid(P, 'Assignments'), 'Assignment')) { const n = res.get(val(a, 'ResourceUID')), i = idx.get(val(a, 'TaskUID')); if (n && i !== undefined && !who[i].includes(n)) who[i].push(n); }
  add('資源名稱', 'text', (o, i) => who[i].join('、').slice(0, 2000));
  const ext = raw.map(t => new Map(kids(t, 'ExtendedAttribute').map(e => [val(e, 'FieldID'), val(e, 'Value')])));
  for (const d of kids(kid(P, 'ExtendedAttributes'), 'ExtendedAttribute')) {
    const id = val(d, 'FieldID'), f = val(d, 'FieldName'), n = val(d, 'Alias') || f; if (!f || +id >= 188745000) continue;
    const L = ext.map(m => m.get(id)).filter(Boolean); if (!L.length) continue;
    if (/^(旗標|標幟|Flag)/i.test(f)) add(n, 'check', (o, i) => ext[i].get(id) === '1' ? true : null);
    else if (/^(文字|Text)/i.test(f)) add(n, 'text', (o, i) => ext[i].get(id)?.slice(0, 2000));
    else if (L.every(v => stamp(v))) add(n, 'date', (o, i) => ext[i].get(id)?.slice(0, 10));
    else if (L.every(v => mins(v) !== null)) add(n, 'text', (o, i) => ext[i].get(id) && `${+(mins(ext[i].get(id)) / mpd).toFixed(2)} 天`);
    else if (L.every(v => Number.isFinite(+v))) add(n, 'num', (o, i) => ext[i].has(id) ? +ext[i].get(id) : null);
    else add(n, 'text', (o, i) => ext[i].get(id)?.slice(0, 2000));
  }
  add('備註', 'text', o => o.note);

  /* 換成我們的工期型態：和「週一到週五」或「每天」不同的日子，逐日列成休假日或補班日 */
  const p0 = stamp(val(P, 'StartDate'))?.n ?? span[0], lo = Math.min(p0, span[0]), hi = Math.min(lo + 3700, span[1] + 366), hol = new Set(), mk = new Set();
  for (const [n, on] of special) if (on !== base(n)) (on ? mk : hol).add(n);
  const odd = all7.some((v, d) => v !== (!skip || (d > 0 && d < 6)));
  if (odd) for (let n = lo; n <= hi; n++) if (!special.has(n) && week(S.dow(n)) !== base(n)) (week(S.dow(n)) ? mk : hol).add(n);
  const list = s => [...s].sort((a, b) => a - b).slice(0, 2000).map(S.toS), F = { start: S.toS(p0), skip, ext: true, hol: list(hol), mk: list(mk), gov: { on: false } };
  if (odd) notes.push(`Project 的上班日是週${'日一二三四五六'.split('').filter((_, d) => all7[d]).join('、')}，和「工作天」不同；不一樣的日子會列成特殊休假日或補班日，列到完工後一年為止。`);
  const N = { off: n => `${n} 個停用的任務不會匯入。`, round: n => `${n} 個任務的工期不是半天的倍數，已換成最接近的半天。`, lag: n => `${n} 條引線的延隔不是半天的倍數，已換成最接近的半天。`, cons: n => `${n} 個任務用了「越晚越好」「必須完成於」這類限制，這裡沒有對應的功能，改成固定開始日。`, man: n => `${n} 個手動排程的任務，改成固定開始日。`, tcal: n => `${n} 個任務有自己的行事曆，這裡改用專案的行事曆。`, lost: n => `${n} 條引線連到這個檔案以外或停用的任務，不會匯入。`, rep: n => `${n} 個重複性的休假日沒有匯入，請自行補上。` };
  for (const k in N) if (cnt[k]) notes.push(N[k](cnt[k]));
  return { name: (val(P, 'Title') || val(P, 'Name').replace(/\.(xml|mpp)$/i, '')).slice(0, 80), F, cols, tasks, notes };
}

/* ---------- 表格 ---------- */
export function readTable(text, sep = '\t') {
  const rows = []; let row = [], c = '', q = false; text = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const h = text[i];
    if (q) { if (h === '"') { if (text[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += h; }
    else if (h === '"' && !c) { const e = closing(text, i, sep); if (e) q = true; else c += h; }
    else if (h === sep) { row.push(c); c = ''; } else if (h === '\n') { row.push(c); rows.push(row); row = []; c = ''; } else c += h;
  }
  row.push(c); rows.push(row);
  return tidy(rows);
}
export function tidy(rows) { // 去掉空白的列與欄
  const L = rows.filter(r => r.some(v => v?.trim())), w = L.reduce((m, r) => Math.max(m, r.length), 0), keep = [...Array(w).keys()].filter(j => L.some(r => (r[j] || '').trim()));
  return L.map(r => keep.map(j => (r[j] ?? '').replace(/\s+$/, '')));
}
// 開頭的引號要有對應的結尾（後面接 Tab、換行或結束）才算 Excel 的引號，否則就是內容
function closing(t, i, sep) { for (let j = i + 1; j < t.length; j++) if (t[j] === '"') { if (t[j + 1] === '"') j++; else return j + 1 === t.length || t[j + 1] === sep || t[j + 1] === '\n'; } return false; }

export const ROLES = [['', '不匯入'], ['name', '任務名稱'], ['dur', '工期'], ['start', '開始'], ['end', '完成'], ['preds', '前置作業'], ['pct', '進度'], ['wbs', 'WBS 碼'], ['lv', '階層（數字）'], ['id', '編號'], ['x', '自訂欄位']];
const HEAD = { name: /^(任務|工作|作業|工項|施工|工程|分項|項目)?(名稱|項目|內容)$|^(任務|工項|工作|作業)$|^(task ?)?name$|^task$/, dur: /^(預定|計畫|預計|施工)?(工期|工作天數|日曆天數|天數|日數)$|^duration$/, start: /^(預定|計畫|預計)?(開始|開工|起始)(時間|日期?)?$|^start( date)?$/, end: /^(預定|計畫|預計)?(完成|結束|完工|截止)(時間|日期?)?$|^(finish|end)( date)?$/, preds: /^(前置|先行)(任務|作業|工項|工作)?$|^predecessors?$/, pct: /^(完成)?(進度|百分比|完成率)$|^%? ?complete$|^progress$/, wbs: /^(wbs ?碼?|大綱編號|outline number)$/, lv: /^(大綱)?(階層|層級|階)$|^(outline )?level$/, id: /^(#|編號|識別碼|序號|項次|id|no\.?)$/ };
const norm = s => s.normalize('NFKC').replace(/[（(][^）)]*[)）]/g, '').replace(/\s+/g, ' ').replace(/(?<=[\u3400-\u9fff]) (?=[\u3400-\u9fff])/g, '').trim().toLowerCase();
export const roleOf = h => { const s = norm(h); return Object.keys(HEAD).find(k => HEAD[k].test(s)) || ''; };
export function guess(all) { // → { head, map, at }：at 是標題在第幾列，前面的表格名稱等不算
  if (!all.length) return { head: false, map: [], at: 0 };
  const at = Math.max(0, all.slice(0, 30).findIndex(r => new Set(r.map(roleOf).filter(Boolean)).size > 1)), rows = all.slice(at);
  const used = new Set(), map = rows[0].map(h => { const k = Object.keys(HEAD).find(k => !used.has(k) && HEAD[k].test(norm(h))); if (k) used.add(k); return k || ''; }), head = used.size > 0;
  if (head) { let n = 0; return { head, at, map: map.map((k, j) => k || (rows[0][j].trim() && !day(rows[0][j]) && !/^[\d.\s\/]+$/.test(rows[0][j]) && n++ < 15 ? 'x' : '')) }; } // 日期或數字當標題的，多半是畫在格子裡的甘特圖
  const col = j => rows.slice(0, 50).map(r => r[j].trim()).filter(Boolean), W = rows[0].map((_, j) => col(j)), pick = (k, ok) => { const j = W.findIndex((L, j) => !map[j] && L.length && L.filter(ok).length >= L.length * .7); if (j >= 0) map[j] = k; };
  pick('start', v => day(v)); pick('end', v => day(v)); pick('dur', v => /天|日|day|^\d+(\.\d+)?d$/i.test(v)); pick('pct', v => /%$/.test(v));
  pick('wbs', v => /^\d+(\.\d+)*$/.test(v) && W.some(L => L.some(q => /^\d+\.\d/.test(q) && L.includes(v)))); pick('name', v => !/^[\d.,%\s-]+$/.test(v)); { const j = W.findIndex((L, j) => !map[j] && L.length > 1 && L.every((v, i) => /^\d+$/.test(v) && (!i || +v > +L[i - 1]))); if (j >= 0) map[j] = 'id'; } if (!map.includes('dur')) pick('dur', v => /^\d+(\.\d+)?$/.test(v));
  if (!map.includes('name')) map[0] = 'name';
  return { head, map, at };
}
// 日期 → { y, m, d, pm }：西元、民國、月/日/西元年；只有月日時年份另外補
export function day(v) {
  const s = v.normalize('NFKC'), t = /(\d{1,2}):\d\d/.exec(s), pm = /下午|pm/i.test(s) || !!(t && +t[1] >= 12 && !/上午|am/i.test(s)); let m;
  const ok = (y, mo, d) => { const x = new Date(Date.UTC(y, mo - 1, d)); return y >= 1990 && y <= 2110 && x.getUTCMonth() === mo - 1 && x.getUTCDate() === d ? { y, m: mo, d, pm } : null; };
  if ((m = /(?:^|\D)(\d{3,4})\s*[-\/.年]\s*(\d{1,2})\s*[-\/.月]\s*(\d{1,2})(?!\d)/.exec(s))) return ok(+m[1] + (m[1].length === 3 ? 1911 : 0), +m[2], +m[3]);
  if ((m = /(?:^|\D)(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/.exec(s))) return ok(+m[3], +m[1], +m[2]);
  if ((m = /^(?:週.|星期.)?\s*(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?(?:\s*\(.*\))?$/.exec(s))) { const o = ok(2028, +m[1], +m[2]); return o && { ...o, y: null }; }
  return null;
}
export function days(v, wk) { // 「5」「5 天」「5d」「2 週」「4 小時」→ 天數
  const m = /^(\d+(?:\.\d+)?)\s*(.*?)\??$/.exec(v.normalize('NFKC').replace(/,/g, '').trim()); if (!m) return null; const u = m[2].toLowerCase().replace(/\s|個/g, '');
  const k = !u || /^(天|日|工作天|工作日|日曆天|工期天|d|days?|dys?)$/.test(u) ? 1 : /^(週|周|星期|w|wks?|weeks?)$/.test(u) ? wk ? 5 : 7 : /^(月|mo|mons?|months?)$/.test(u) ? wk ? 20 : 30 : /^(小時|工時|時|h|hrs?|hours?)$/.test(u) ? 1 / 8 : /^(分鐘?|m|mins?)$/.test(u) ? 1 / 480 : null;
  return k === null ? null : m[1] * k;
}
/* f：{ skip } 決定一週算幾天；map：每一欄的用途；head：第一列是不是標題 */
export function tableModel(S, rows, map, head, f, year = new Date().getUTCFullYear()) {
  const at = k => map.indexOf(k), body = head ? rows.slice(1) : rows, line = i => rows.no?.[i + (head ? 1 : 0)] ?? i + (head ? 2 : 1), bad = [], notes = [], tasks = [];
  if (at('name') < 0) throw fail('請先指定哪一欄是「任務名稱」。'); if (!body.length) throw fail('除了標題列以外，沒有任務。');
  const get = (r, k) => at(k) < 0 ? '' : r[at(k)].trim(), oops = (i, k, v, why) => bad.push(`第 ${line(i)} 列「${ROLES.find(q => q[0] === k)[1]}」的「${v.slice(0, 30)}」${why}`);
  const P = body.map(r => get(r, 'pct')).filter(Boolean), frac = P.length && P.every(v => /^(0?\.\d+|0|1(\.0+)?)$/.test(v)) && P.some(v => v.includes('.')); let noYear = false, rounded = 0;
  const date = (i, k) => { const v = get(body[i], k); if (!v || /^(na|n\/a|-)$/i.test(v)) return null; const d = day(v); if (!d) { oops(i, k, v, '看不懂，已略過'); return null; } if (d.y === null) { noYear = true; d.y = year; } return Date.UTC(d.y, d.m - 1, d.d) / 864e5 + (d.pm && k === 'start' ? .5 : 0); };
  const st = [], byId = new Map(), byWbs = new Map(), group = rows.lv && !body.some(r => /^\s/.test(r[at('name')])) ? i => rows.lv[i + (head ? 1 : 0)] || 0 : null; // Excel 的群組層次
  body.forEach((r, i) => {
    const full = at('name') < 0 ? '' : r[at('name')], name = full.trim(), w = get(r, 'wbs').normalize('NFKC').replace(/(\.0+)+$|\.+$/g, ''), l = get(r, 'lv'); let lv = 0;
    if (at('wbs') >= 0) lv = w ? w.split(/[.\-]/).length - 1 : (st.at(-1)?.[1] ?? 0); else if (at('lv') >= 0) { lv = parseInt(l.normalize('NFKC')); if (!Number.isFinite(lv)) { if (l) oops(i, 'lv', l, '不是數字'); lv = st.at(-1)?.[1] ?? 0; } } else if (group) lv = group(i); else for (const c of full) { if (c === '\u3000' || c === '\t') lv += 2; else if (/\s/.test(c)) lv += 1; else break; }
    while (st.length && st.at(-1)[1] >= lv) st.pop();
    const par = st.length ? st.at(-1)[0] : null; st.push([i, lv]); if (par !== null) tasks[par].sum = true;
    if (!name) oops(i, 'name', '', '是空的，先命名為「未命名」');
    const id = get(r, 'id').normalize('NFKC') || (at('id') < 0 ? String(i + 1) : ''); if (id && !byId.has(id)) byId.set(id, i); if (w && !byWbs.has(w)) byWbs.set(w, i);
    tasks.push({ name: (name || '未命名').replace(/\s*\n\s*/g, ' ').slice(0, 300), par, x: {}, preds: [], pct: 0 });
  });
  body.forEach((r, i) => {
    const o = tasks[i], v = get(r, 'dur'), s = date(i, 'start'), e = date(i, 'end'), p = get(r, 'pct');
    let d = v ? days(v, f.skip !== false) : null; if (v && d === null && !o.sum) oops(i, 'dur', v, '看不懂，請寫成 5 或 5 天');
    if (d !== null) { const h = clamp(half(d), d > 0 ? .5 : 0, 3650); if (Math.abs(h - d) > .001 && !o.sum) rounded++; d = h; }
    if (s !== null && e !== null && e < Math.floor(s)) { oops(i, 'end', get(r, 'end'), '早於開始日，已略過'); o.want = { s, e: null, day: true }; } else o.want = { s, e: e === null ? null : e + 1, day: true };
    o.dur = d; if (p && !o.sum) { const n = parseFloat(p.normalize('NFKC')); if (Number.isFinite(n) && n >= 0) o.pct = clamp(Math.round(frac ? n * 100 : n), 0, 100); else oops(i, 'pct', p, '不是數字'); }
    for (const tk of get(r, 'preds').normalize('NFKC').split(/[,;、\n]+/)) {
      const q = tk.trim(); if (!q) continue; const m = /^([\d.]+)\s*(FS|SS|FF|SF)?\s*(?:([+-])\s*(\d+(?:\.\d+)?)\s*(%|[^\d%]*))?$/i.exec(q), j = m && (byId.get(m[1]) ?? byWbs.get(m[1])), g = m?.[3] ? m[5] === '%' ? 'pct' : days(m[4] + m[5], f.skip !== false) : 0;
      if (!m || g === null) { oops(i, 'preds', q, '看不懂，格式如 3 或 3FS+2'); continue; } if (j === undefined || j === i) { oops(i, 'preds', q, '找不到這個編號'); continue; }
      if (!o.preds.some(x => x.i === j)) o.preds.push({ i: j, type: (m[2] || 'FS').toUpperCase(), lag: g === 'pct' ? { p: (m[3] === '-' ? -1 : 1) * m[4] / 100 } : clamp(half((m[3] === '-' ? -1 : 1) * g), -999, 999) });
    }
  });
  if (at('start') >= 0) { // 沒有日期的任務放在上層任務的開始日，才不會把上層的開始日拉早
    let n = 0; for (const o of tasks) { if (o.sum || o.preds.length || o.want.s !== null || o.want.e !== null) continue; let p = o.par; while (p !== null && tasks[p].want.s === null) p = tasks[p].par; if (p !== null) { o.want.s = tasks[p].want.s; n++; } }
    if (n) notes.push(`${n} 個任務在檔案裡沒有日期，先放在上層任務的開始日。`);
  }
  for (const o of tasks) for (const l of o.preds) if (l.lag?.p !== undefined) l.lag = clamp(half((tasks[l.i].dur ?? 1) * l.lag.p), -999, 999);
  const cols = [];
  map.forEach((k, j) => {
    if (k !== 'x') return; const L = body.map(r => r[j].trim()), V = L.filter(Boolean); if (!V.length) return;
    const num = v => /^-?[\d,]+(\.\d+)?$/.test(v) && !/^0\d/.test(v), pc = v => /^-?[\d.]+\s*%$/.test(v), t = V.every(pc) ? 'pct' : V.every(num) ? 'num' : V.every(v => day(v)?.y) ? 'date' : 'text';
    const c = cols.push({ n: (head && rows[0][j].trim().replace(/\s+/g, ' ') || `欄位 ${j + 1}`).slice(0, 40), t }) - 1;
    L.forEach((v, i) => { if (v) { const d = t === 'date' && day(v); tasks[i].x[c] = t === 'text' ? v.slice(0, 2000) : d ? S.toS(Date.UTC(d.y, d.m - 1, d.d) / 864e5) : parseFloat(v.replace(/,/g, '')); } });
  });
  if (noYear) notes.push(`有些日期沒有年份，當成 ${year} 年。`); if (rounded) notes.push(`${rounded} 個任務的工期不是半天的倍數，已換成最接近的半天。`);
  const s = tasks.map(t => t.want.s).filter(n => n !== null);
  return { name: '', F: { start: S.toS(s.length ? Math.floor(Math.min(...s)) : S.today()) }, cols, tasks, notes, bad };
}

// 從工期和起訖日看出檔案算的是工作天（true）還是日曆天（false）；看不出來是 null
export function workdays(M) {
  let a = 0, b = 0;
  for (const { dur, want: { s, e } } of M.tasks) {
    if (!dur || s === null || e === null || e - s > 4000) continue; const n0 = Math.floor(s), c = e - n0; let w = 0; for (let n = n0; n < e; n++) if ((n + 4) % 7 % 6) w++;
    if (c !== w) Math.abs(c - dur) < Math.abs(w - dur) ? b++ : a++;
  }
  return a + b ? a >= b : null;
}

/* ---------- 變成任務，並核對日期 ----------
 * F：要放進去的專案；T0：專案原本的任務；par：放在哪個任務底下（null 是最上層）；own：專案既有的自訂欄位
 * 排出來比檔案早的任務，固定開始日；還是不一樣的列在 diff，讓使用者匯入前就看得到 */
export function build(S, M, F, { uid, T0 = new Map(), par = null, ord = 1024 }) {
  const ids = M.tasks.map(() => uid()), T = new Map(T0), cal = S.calendar(F), notes = [], cols = {}, own = Object.entries(F.cols || {}).filter(([, c]) => c && !c.gone);
  let o = Math.max(0, ...Object.values(F.cols || {}).map(c => c?.o || 0));
  const keys = M.cols.map(c => { const e = own.find(([, d]) => d.n === c.n && d.t === c.t); if (e) return e[0]; const k = uid(); cols[k] = { n: c.n, t: c.t, opts: [], o: ++o, gone: false }; return k; });
  const nth = new Map(), day0 = n => cal.work(n) ? n : cal.next(n);
  M.tasks.forEach((t, i) => {
    const key = t.par === null ? '' : t.par, k = (nth.get(key) || 0) + 1; nth.set(key, k);
    let { s, e } = t.want, dur = t.dur, from = t.keep ?? null;
    if (t.sum) dur = 1;
    else if (dur == null && s !== null && e !== null) dur = Math.max(.5, cal.count(s, e)); // 沒有工期（或以經過時間計）：用起訖日算
    else if (dur == null) dur = 1;
    if (!t.sum && s === null && e !== null) { s = cal.add(e, -dur); t = { ...t, want: { ...t.want, s } }; }
    const d = { name: t.name, parent: t.par === null ? par : ids[t.par], ord: t.par === null ? ord + (k - 1) * 1024 : k * 1024, start: from === null ? null : S.toS(Math.floor(from)), dur, pct: t.sum ? 0 : t.pct || 0, preds: t.preds.map(l => ({ id: ids[l.i], type: l.type, lag: l.lag })), x: Object.fromEntries(Object.entries(t.x).map(([c, v]) => [keys[c], v])) };
    if (from !== null && from % 1) d.pm = true; if (t.mile && !t.sum) d.mile = true;
    T.set(ids[i], d);
  });
  const want = M.tasks.map((t, i) => { let s = t.want.s; if (s === null && t.dur != null && t.want.e !== null) s = cal.add(t.want.e, -t.dur); return { s, e: t.want.e, day: t.want.day }; });
  let r = S.run(T, F);
  if (r.cyc) { notes.push('檔案裡的前置作業互相繞圈，所以前置作業沒有匯入，改用固定開始日。'); ids.forEach(id => T.set(id, { ...T.get(id), preds: [] })); r = S.run(T, F); }
  // 開始位置：里程碑看顯示的那半天，其他看實際開工的時刻
  const pos = q => q.ms ? q.ds + (q.sp === '下午' ? .5 : 0) : q.S, aim = (w, q) => q.ms ? w.s : day0(w.s);
  const off = i => { const w = want[i], q = r.by.get(ids[i]); if (q.sum || w.s === null) return 0; const a = pos(q), b = aim(w, q); return w.day && !(w.s % 1) ? Math.floor(a) - Math.floor(b) : a - b; };
  const pinned = new Set(), idx = new Map(ids.map((id, i) => [id, i])), leaves = id => { const q = r.by.get(id); return q.sum ? q.kids.flatMap(leaves) : [id]; };
  const pin = i => { const w = want[i].s; pinned.add(i); T.set(ids[i], { ...T.get(ids[i]), start: S.toS(Math.floor(w)), pm: w % 1 ? true : null }); };
  for (let z = 0; z <= ids.length; z++) { // 從最上游開始固定，下游跟著引線走，才不會每個任務都變成固定日期
    const L = ids.map((_, i) => i).filter(i => !pinned.has(i) && off(i)); if (!L.length) break; const wait = new Set(L.map(i => ids[i]));
    const go = L.filter(i => { for (let a = r.by.get(ids[i]); a; a = r.by.get(a.par)) for (const l of a.t.preds || []) if (T.has(l.id) && leaves(l.id).some(k => wait.has(k))) return false; return true; });
    (go.length ? go : L.slice(0, 1)).forEach(pin); r = S.run(T, F);
  }
  for (const i of [...pinned]) if (off(i)) { // 固定了也沒用（被前置作業推得更晚），就不要留下固定日期
    const was = T.get(ids[i]), a = pos(r.by.get(ids[i])); if (M.tasks[i].keep != null) continue;
    T.set(ids[i], { ...was, start: null, pm: null }); const n = S.run(T, F); if (pos(n.by.get(ids[i])) === a) { r = n; pinned.delete(i); } else T.set(ids[i], was);
  }
  r = S.run(T, F);
  const diff = ids.map((id, i) => i).filter(i => { const w = want[i], q = r.by.get(ids[i]); if (q.sum) return false; if (off(i)) return true; return w.e !== null && !q.ms && (w.day ? day0(q.de) !== day0(w.e - 1) && q.de !== w.e - 1 : cal.next(w.e) !== cal.next(q.E)); });
  return { ids, T: new Map(ids.map(id => [id, T.get(id)])), cols, r, diff, want, pins: [...pinned].filter(i => !r.by.get(ids[i]).sum).length, notes };
}
