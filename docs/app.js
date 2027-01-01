import { makePages, svgUrl, toPdf, FONTS, fontOf, sizeOf, lookOf } from './export.js?v=20270101085626';
import { toProject } from './msproject.js?v=20270101085626';
import { readProject, tableModel, guess, build, workdays, decode, isMpp, ROLES } from './import.js?v=20270101085626';
import { readXlsx, readCsv, readPdf } from './files.js?v=20270101085626';
import { copyTasks, span, uses } from './link.js?v=20270101085626';
import { Store } from './store.js?v=20270101085626';
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('ps:' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('ps:' + k, JSON.stringify(v)); } catch {} } };
const RH = 36; let HH = 48;
const WD = '日一二三四五六';
const show = n => Sched.toS(n).replaceAll('-', '/');

let db = null, me = null, role = null, who0 = { google: false, name: '', spaces: [] }, ws = null, at = null, // who0：登入身分與可用的環境；ws、at：目前畫面所在的環境
  ro = true, people = new Map();
const spaces = new Map(); // 環境 id → { sp, at, people, folders, projects, raw }，全部同時保持同步
let folders = null, projects = null, F = null, pid = null, gid = null; // F：目前的專案；gid：目前的資料夾
let srv = new Map(), T = new Map(), sch = Sched.run(T, {}), loaded = false, off = null;
let cur = null, sel = new Set(), anchor = null, E = null, drag = null, dirty = false;
let undo = [], redo = [], flash = new Set();
let view = store.get('view', innerWidth < 600 ? 'grid' : 'both'), zoom = store.get('zoom', 'd');
const ZOOM = { d: ['日', 28], w: ['週', 10], m: ['月', 3.4], q: ['季', 1.2], y: ['年', .35] }; if (!Object.hasOwn(ZOOM, zoom)) zoom = 'd'; // 時間刻度：名稱、一天幾點寬
let widths = store.get('w', {}), closed = new Set();
const G = { crit: false, multi: false, only: false, time: false, half: false, hol: true, now: true, pct: false, wbs: true, lh: true, lv: true, row: true, ...store.get('gopt', {}), only: false }; // 甘特圖顯示：要徑、時間、上午下午、假日虛線
const md = n => show(n).slice(5).replace(/^0/, '').replace('/0', '/');
const when = r => { const a = md(r.ds) + (G.half ? ' ' + r.sp : ''), b = md(r.de) + (G.half ? ' ' + r.ep : ''); return r.ms || a === b ? a : r.ds === r.de ? `${a}–${r.ep}` : `${a} – ${b}`; };
if (innerWidth < 600 && view === 'both') view = 'grid';

/* ---------- 訊息與對話框 ---------- */
let tt;
const toast = m => { $('toast').textContent = m; $('toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('toast').classList.remove('on'), Math.max(4500, m.length * 160)); };
const note = m => { $('note').textContent = m || ''; $('note').hidden = !m; };
function dialog(html, on) {
  const d = $('dlg');
  d.innerHTML = `<form method="dialog"><button value="ok" hidden></button>${html}</form>`;
  const f = d.firstChild; // 隱藏的第一顆送出鈕讓 Enter 等於「儲存」，而不是「取消」
  f.onsubmit = e => { e.preventDefault(); const k = e.submitter?.value || 'ok'; if (k === 'x' || on(k, f) !== false) d.close(); };
  d.onclose = () => focusCell();
  d.showModal();
}
const acts = (ok, more = '') => `<div class="act">${more}<span class="gap"></span><button value="x" formnovalidate>取消</button><button class="pri" value="ok">${ok}</button></div>`;

/* ---------- 寫入：先改本機畫面，再依序送出 ---------- */
const chain = new Map(), pend = new Map();
let live = 0, fails = 0; const wait = [];
const slot = async () => { if (live >= 4) await new Promise(r => wait.push(r)); live++; };
const free = () => { live--; wait.shift()?.(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function attempt(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) { if (i > 4 || !['resource-exhausted', 'unavailable'].includes(e?.code)) throw e; await sleep(500 * 2 ** i + Math.random() * 400); }
  }
}
function send(path, fn) {
  const w = ws.id; pend.set(path, (pend.get(path) || 0) + 1); status();
  const p = (chain.get(path) || Promise.resolve()).then(async () => {
    await slot();
    try { await attempt(fn); }
    catch (e) {
      fails++;
      toast(e?.code === 'resource-exhausted' ? '今天的免費用量已用完，這次修改沒有存入。' : ['not-found', 'permission-denied'].includes(e?.code) ? '沒有存入：項目可能已被刪除，或你沒有權限。' : '連線失敗，這次修改沒有存入。');
    }
    finally { free(); }
  }).then(() => {
    const n = pend.get(path) - 1;
    if (n) pend.set(path, n); else { pend.delete(path); chain.delete(path); path.split('/').length === 2 ? rebuild(w) : reconcile(); }
    status();
  });
  chain.set(path, p);
  return p;
}
function status(s) { $('sync').textContent = s || (!db ? '' : pend.size ? '儲存中…' : ro ? '唯讀' : '已同步'); }

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const merge = (a, d) => { const o = { ...a }; for (const k in d) o[k] = isObj(d[k]) ? merge(isObj(o[k]) ? o[k] : {}, d[k]) : d[k]; return o; };
const before = (a, d) => { const o = {}; for (const k in d) o[k] = isObj(d[k]) ? before(isObj(a?.[k]) ? a[k] : {}, d[k]) : a?.[k] ?? null; return o; };
const tpath = id => `projects/${pid}/tasks/${id}`;
const applyTo = (M, o) => { if (o.op === 'del') M.delete(o.id); else if (o.op === 'set') M.set(o.id, o.d); else if (M.has(o.id)) M.set(o.id, merge(M.get(o.id), o.d)); };

// ops：{op:'set'|'up'|'del', id, d}；id 為 '@' 代表專案本身
function push(ops) {
  const dead = new Set(ops.filter(o => o.op === 'del').map(o => o.id)); // 摘要任務刪除時，後來自動加入的子任務一起刪
  if (dead.size) ops = [...ops, ...[...T].filter(([id, t]) => t.k && dead.has(t.k) && !dead.has(id)).map(([id]) => ({ op: 'del', id }))];
  for (const o of ops) {
    if (o.op === 'up' && o.id !== '@' && !T.has(o.id)) continue; // 已被別人刪除
    if (o.id === '@') {
      F = merge(F, o.d); projects.set(pid, F);
      const r = db.doc('projects/' + pid); send('projects/' + pid, () => r.update(o.d));
    } else {
      applyTo(T, o);
      const p = tpath(o.id), r = db.doc(p);
      send(p, () => o.op === 'del' ? r.delete() : o.op === 'set' ? r.set(o.d) : r.update(o.d));
    }
  }
  draw(); clearTimeout(rolling); rolling = setTimeout(rollup, 1500);
}
// 把專案的起訖與進度寫回專案文件，總覽頁就不必讀取全部任務
let rolling = 0;
function sumOf(s) {
  const top = s.rows.filter(r => r.par === null), w = top.reduce((a, r) => a + r.w, 0);
  return { n: s.rows.length, ds: top.length ? Sched.toS(Math.min(...top.map(r => r.ds))) : null, de: top.length ? Sched.toS(Math.max(...top.map(r => r.de))) : null, w, wp: top.reduce((a, r) => a + r.wp, 0) };
}
function rollup() {
  clearTimeout(rolling); rolling = 0;
  if (!pid || !F || ro || !projects?.has(pid)) return;
  const sum = sumOf(sch);
  if (same(sum, F.sum)) return;
  const id = pid, r = db.doc('projects/' + id); F = { ...F, sum }; projects.set(id, F);
  send('projects/' + id, () => r.update({ sum }));
}
function commit(ops) {
  if (ro || !ops.length) return false;
  if (blocked(ops)) { toast(HELD); return false; }
  const M = new Map(T), un = [];
  for (const o of ops) {
    const was = o.id === '@' ? F : M.get(o.id);
    un.unshift(o.op === 'set' ? { op: 'del', id: o.id } : o.op === 'del' ? { op: 'set', id: o.id, d: was } : { op: 'up', id: o.id, d: before(was, o.d) });
    if (o.id !== '@') applyTo(M, o);
  }
  if (!sch.cyc && Sched.run(M, F).cyc) { toast('不能這樣設定：引線會繞回自己（含摘要任務與其子任務之間的引線）。'); return false; }
  undo.push({ ops, un }); if (undo.length > 100) undo.shift(); redo = [];
  const o = ops.length === 1 && ops[0].op === 'up' && ops[0].d.preds?.length ? R(ops[0].id) : null;
  push(ops);
  const r = o && R(o.id), m = r && late(r); if (m) toast(m); else if (r && r.S === o.S && r.E === o.E) toast(`第 ${r.n} 列的日期沒有變，因為設定的條件已經符合。開始日由${cause(r)}決定。`);
  return true;
}
function late(r) { // 前置作業是在下班時發生的里程碑，同時開始卻排到隔天：說明原因
  for (const l of r.sum || r.t.at ? [] : r.drv || []) {
    const P = R(l.id), p = l.to === r.id && r.t.preds.find(p => p.id === l.id); if (!p || p.type !== 'SS' || p.lag || !P?.ms || !P.eod || r.ds <= P.ds) continue;
    return `第 ${P.n} 列是工期 0 天的里程碑，在 ${md(P.ds)} 下班時發生，所以第 ${r.n} 列從 ${md(r.ds)} 開始。要同一天開始，請改成 ${P.n}SS-1。`;
  }
  return '';
}
function cause(r) { // 開始日是被什麼決定的
  if (r.sum) { const k = r.kids.map(R).reduce((a, b) => b.S < a.S ? b : a); return `最早開始的子任務（第 ${k.n} 列）`; }
  if (r.t.at) return '來源專案';
  const l = r.drv?.find(l => l.to === r.id) || r.drv?.[0];
  if (l) { const a = R(l.to), x = Sched.fmtPreds({ preds: a.t.preds.filter(p => p.id === l.id) }, sch.by); return a === r ? `自己的前置作業 ${x} ` : `上層第 ${a.n} 列的前置作業 ${x} `; }
  return r.t.start ? '固定的開始日（紅點）' : '專案開始日';
}
const stepBack = () => { const h = undo.pop(); if (h) { redo.push(h); push(h.un); } };
const stepOn = () => { const h = redo.pop(); if (h) { undo.push(h); push(h.ops); } };

function reconcile() {
  if (!pid) return;
  const N = new Map();
  for (const [id, d] of srv) if (!pend.has(tpath(id))) N.set(id, d);
  for (const [id, d] of T) if (pend.has(tpath(id))) N.set(id, d);
  T = N; draw();
}

/* ---------- 任務操作 ---------- */
const R = id => sch.by.get(id);
const sibs = p => p ? R(p).kids : sch.rows.filter(r => r.par === null).map(r => r.id);
const lastOrd = p => { const s = sibs(p); return s.length ? (T.get(s.at(-1)).ord ?? 0) + 1024 : 1024; };
function ordAfter(p, id, ops) { // 緊接在 id 之後的排序值；空隙用完就重新編號
  const s = sibs(p), i = s.indexOf(id), a = i < 0 ? 0 : T.get(id).ord ?? 0, nx = s[i + 1];
  if (!nx) return a + 1024;
  const b = T.get(nx).ord ?? 0;
  if (b - a > 1e-6) return (a + b) / 2;
  s.forEach((k, j) => ops.push({ op: 'up', id: k, d: { ord: (j + 1) * 1024 } }));
  return (i + 1) * 1024 + 512;
}
const blank = (name, parent, ord) => ({ name, parent, ord, start: null, dur: 1, pct: 0, preds: [], x: {} });
const picked = () => { // 選取的任務（大綱順序，去掉祖先也被選取的）
  const s = sel.size ? sel : new Set(cur && cur.id !== '+' ? [cur.id] : []);
  return sch.rows.filter(r => { if (!s.has(r.id)) return false; for (let p = R(r.par); p; p = R(p.par)) if (s.has(p.id)) return false; return true; }).map(r => r.id);
};
const plain = id => ({ id, type: 'FS', lag: 0 });
const need = l => l.length || (toast('請先點選任務。'), 0);
function each(list, fn) { // 逐一處理並合併成一次復原
  const all = [], keepT = T, keepS = sch;
  for (const id of list) {
    const ops = fn(id); if (!ops) continue;
    T = new Map(T); for (const o of ops) { applyTo(T, o); all.push(o); }
    sch = Sched.run(T, F);
  }
  T = keepT; sch = keepS;
  return all.length && commit(all);
}
const A = {
  add() { insert(cur && cur.id !== '+' ? cur.id : null, 1); },
  indent() {
    const l = picked(); if (!need(l)) return;
    let no = 0;
    each(l, id => { const p = R(id).par, s = sibs(p), prev = s[s.indexOf(id) - 1]; if (!prev) { no++; return; } closed.delete(prev); return [{ op: 'up', id, d: { parent: prev, ord: lastOrd(prev) } }]; });
    if (no === l.length) toast('上方沒有同階任務，無法降階。');
  },
  outdent() { const l = picked(); if (need(l)) each(l.reverse(), id => { const p = R(id).par; if (!p) return; const ops = [], g = R(p).par, ord = ordAfter(g, p, ops); return [...ops, { op: 'up', id, d: { parent: g, ord } }]; }); },
  wrap() {
    const l = picked(); if (!need(l)) return;
    const f = R(l[0]), id = uid(), ops = [{ op: 'set', id, d: blank('新摘要任務', f.par, f.t.ord) }];
    l.forEach((k, i) => ops.push({ op: 'up', id: k, d: { parent: id, ord: (i + 1) * 1024 } }));
    if (commit(ops)) { sel = new Set([id]); pick(id, 'name'); startEdit(); E?.el.select(); }
  },
  link() {
    const l = sch.rows.filter(r => sel.has(r.id)).map(r => r.id);
    if (l.length < 2) return toast('請先選兩個以上的任務：按住 Ctrl 或 Shift 點列編號；也可在甘特圖從任務條右端的圓點拖到另一個任務。');
    commit(l.slice(1).flatMap((id, i) => { const p = T.get(id).preds || []; return p.some(x => x.id === l[i]) ? [] : [{ op: 'up', id, d: { preds: [...p, plain(l[i])] } }]; }));
  },
  unlink() { const s = sel.size ? [...sel] : picked(); if (need(s)) commit(s.filter(id => T.get(id)?.preds?.length).map(id => ({ op: 'up', id, d: { preds: [] } }))); },
  auto() { // 清除固定的開始日，恢復自動排程：先處理選取的任務（含子任務），選取的都沒有固定時才問要不要整個專案
    const pinned = l => l.filter(r => !r.sum && r.t.start && !held(r.t)).map(r => r.id), S = new Set(), walk = id => { S.add(id); R(id).kids.forEach(walk); };
    picked().forEach(walk); sel.forEach(id => S.add(id));
    const go = l => { const n = l.filter(id => T.get(id)?.start); if (commit(n.map(id => ({ op: 'up', id, d: { start: null, pm: null } })))) toast(`${n.length} 個任務已改為自動排程，可按「復原」取消。`); };
    const mine = pinned(sch.rows.filter(r => S.has(r.id))), all = pinned(sch.rows), pj = pid;
    if (mine.length) return go(mine);
    const h = sch.rows.find(r => S.has(r.id) && (held(r.t) || r.t.src)); // 選到自動更新的子任務：說明原因
    if (h) { const c = held(h.t) ? R(h.t.k) : h, o = srcOf(c.t.src)?.p.name || c.t.src.n; dialog(`<h2>日期跟著來源專案</h2><p>「${esc(h.t.name)}」是從「${esc(o)}」自動更新進來的，所以「自動排程」不會改它的日期。</p><p>要改日期，請到「${esc(o)}」修改，這裡會跟著更新。</p><p>要直接在這裡改，請到「專案設定 → 匯入子任務」按「停止更新」，之後就不再跟著來源變動。</p><div class="act"><span class="gap"></span><button class="pri" value="ok">知道了</button></div>`, () => {}); return; }
    if (!all.length) return toast(sch.rows.some(r => r.t.src) ? '這個專案自己的任務都已經是自動排程；自動更新匯入的子任務，日期跟著來源專案。' : '所有任務都已經是自動排程。');
    dialog(`<h2>整個專案自動排程？</h2><p>${S.size ? '選取的任務沒有固定的開始日。' : ''}這個專案有 ${all.length} 個任務固定了開始日（紅點）。改成自動後，日期由前置作業推算；沒有前置作業的，會從專案開始日 ${esc((F.start || Sched.toS(Sched.today())).replaceAll('-', '/'))} 開始。</p>` + acts('全部自動排程'), () => { if (pj === pid && !ro) go(all); });
  },
  milenew() { insert(cur && cur.id !== '+' ? cur.id : null, 1, { name: '新里程碑', dur: 0 }); },
  mile() { // 設為／取消里程碑：和 MS Project 一樣，標記不改工期與日期
    const all = marks(), l = all.filter(r => !r.sum); if (!need(all)) return;
    if (!l.length) return toast('摘要任務不能設為里程碑，請選底下的任務。');
    const off = l.every(r => r.mk), z = l.filter(r => r.ms).length, w = off ? l : l.filter(r => !r.mk);
    if (commit(w.map(r => ({ op: 'up', id: r.id, d: off ? { mile: null, ...(r.ms ? { dur: 1 } : {}) } : { mile: true } })))) toast(off ? '已取消里程碑。' + (z ? '工期 0 天的已改為 1 天。' : '') : '已設為里程碑，甘特圖在完成日顯示 ◆；工期與日期不變。');
  },
  up() { move(-1); }, down() { move(1); },
  del() {
    const l = picked(); if (!need(l)) return;
    const ids = []; const walk = id => { ids.push(id); R(id).kids.forEach(walk); }; l.forEach(walk);
    const i = R(ids[0]).n - 1;
    if (commit(ids.map(id => ({ op: 'del', id })))) { sel.clear(); pick(sch.rows[Math.min(i, sch.rows.length - 1)]?.id || '+', 'name'); toast(`已刪除 ${ids.length} 個任務，可按「復原」救回。`); }
  },
  undo() { undo.length ? stepBack() : toast('沒有可以復原的動作。'); }, redo() { redo.length ? stepOn() : toast('沒有可以重做的動作。'); },
  pdf() { outDialog(false); }, print() { outDialog(true); }, mpp() { projectFile(); }, inp() { fileDialog('p'); }, inx() { fileDialog('x'); }, ind() { fileDialog('d'); },
  cal() { calDialog(); }, fmt() { showC(); }, color() { cx.hidden ? showC() : hideC(); }, style() { styleDialog(); }, imp() { impDialog(); }, lock() { lockDialog(); },
  today() { if (view === 'grid') setView(innerWidth < 600 ? 'gantt' : 'both'); goto(Sched.today()); }
};
const marks = () => (sel.size ? [...sel] : cur && cur.id !== '+' ? [cur.id] : []).map(R).filter(Boolean);
// 在 id 的正上方（-1）或正下方（1）插入空白任務，其他列往下推
function insert(id, dir, o) {
  if (ro) return;
  const at = id && R(id), nid = uid(), ops = [];
  let par = null, ord;
  if (!at) ord = lastOrd(null);
  else if (dir > 0 && at.sum && !closed.has(id) && !at.t.src) { par = id; ord = ordAfter(id, null, ops); }
  else { par = at.par; const s = sibs(par); ord = ordAfter(par, dir > 0 ? id : s[s.indexOf(id) - 1] ?? null, ops); }
  ops.push({ op: 'set', id: nid, d: { ...blank('新任務', par, ord), ...o } }); if (thin()) stay.add(nid);
  if (commit(ops)) { if (view === 'gantt') setView('grid'); pick(nid, 'name'); startEdit(); E?.el.select(); }
}
// 把 list 依序搬到 par 底下、排在 before 之前（null 代表最後）；只改位置，不動內容
function moveTo(list, par, before) {
  const S = new Set(list), s = sibs(par), end = before ? s.indexOf(before) : s.length;
  let prev = s.slice(0, end).filter(k => !S.has(k)).at(-1) ?? null;
  each(list, id => { const ops = [], ord = ordAfter(par, prev, ops); prev = id; return [...ops, { op: 'up', id, d: { parent: par, ord } }]; });
}
function move(dir) {
  const l = picked(); if (!need(l)) return;
  if (thin()) return toast(`請先按「${flt.size ? '清除篩選' : '顯示全部'}」，再上下移動任務。`);
  const S = new Set(l);
  each(dir < 0 ? l : l.reverse(), id => {
    const s = sibs(R(id).par), i = s.indexOf(id), o = s[i + dir]; if (!o || S.has(o)) return;
    const a = T.get(id).ord ?? 0, b = T.get(o).ord ?? 0;
    return a === b ? s.map((k, j) => ({ op: 'up', id: k, d: { ord: ((j === i ? i + dir : j === i + dir ? i : j) + 1) * 1024 } })) : [{ op: 'up', id, d: { ord: b } }, { op: 'up', id: o, d: { ord: a } }];
  });
}
function setStart(id, n) { // n 可帶 .5，代表下午
  const free = Sched.run(new Map(T).set(id, { ...T.get(id), start: null, pm: null }), F).by.get(id), min = free.ms ? free.ds : free.S, half = n % 1 !== 0, day = Math.floor(n);
  let linked = false; for (let r = R(id); r; r = R(r.par)) linked ||= (r.t.preds || []).some(p => T.has(p.id));
  if (linked ? n <= min : n === min) { // 回到自動排程的位置就不必固定
    if (commit([{ op: 'up', id, d: { start: null, pm: null } }]) && n < min) toast(`受前置作業限制，最早只能從 ${show(min)}${min % 1 ? ' 下午' : ''} 開始。`); return; }
  if (commit([{ op: 'up', id, d: { start: Sched.toS(day), pm: half || null } }]) && R(id).ds !== day) toast(`${show(day)} 不是工作日，已排到 ${show(R(id).ds)}。`);
}
// 輸入完成日：和 MS Project 一樣，工期不變，整個任務移到那天完成。am：上午就完成
function setEnd(id, n, am) {
  const r = R(id), cal = sch.cal; if (r.ms) return setStart(id, n);
  const day = cal.work(n) ? n : Math.floor(cal.next(n)); // 休假日就順延到下一個工作日
  setStart(id, cal.add(day + (am && day === n ? .5 : 1), -r.dur));
  const de = R(id)?.de;
  if (de > day) toast(`受前置作業限制，最早只能在 ${show(de)} 完成。`); else if (day !== n) toast(`${show(n)} 不是工作日，完成日已排到 ${show(de)}。`);
}
function toggleHalf(id, col) {
  const r = R(id); if (!r || r.sum) return;
  if (col === 'start' || r.ms) return setStart(id, r.ds + (r.sp === '下午' ? 0 : .5));
  setEnd(id, r.de, r.ep === '下午');
}

/* ---------- 欄位 ---------- */
const TY = { text: '文字', num: '數字', pct: '百分比 (%)', date: '日期', list: '下拉選項', check: '勾選' };
function cols(all) { // all：連隱藏的欄位也算
  const b = [{ k: 'n', n: '#', w: 60 }, ...(all || G.wbs ? [{ k: 'wbs', n: 'WBS 碼', w: 88 }] : []), { k: 'name', n: '任務名稱', w: 230 }, { k: 'dur', n: '工期', w: 74 }, { k: 'start', n: '開始', w: G.half ? 154 : 122, t: 'date' }, { k: 'end', n: '完成', w: G.half ? 154 : 122, t: 'date' }, { k: 'preds', n: '前置作業', w: 102 }, ...(all || G.pct ? [{ k: 'pct', n: '進度', w: 74 }] : [])];
  const x = Object.entries(F?.cols || {}).filter(([, c]) => c && !c.gone).sort((a, b) => a[1].o - b[1].o).map(([k, c]) => ({ k: 'x-' + k, x: k, n: c.n, t: c.t, opts: c.opts || [], w: c.t === 'date' ? 122 : 116 }));
  const at = k => { const i = (F?.ord || []).indexOf(k); return i >= 0 ? i : { wbs: -2, name: -1 }[k] ?? 1e6; }; // 只有編號固定在最左邊；沒排過的 WBS 碼、名稱在最前面，新欄位在最後
  return [...b.slice(0, 1), ...[...b.slice(1), ...x].sort((a, c) => at(a.k) - at(c.k))].map(c => ({ ...c, w: Math.max(widths[c.k] || c.w, G.half && ['start', 'end'].includes(c.k) ? 148 : 0) }));
}
// 把欄位 k 移到第 i 個位置（從編號右邊算起）；順序存在專案裡，所有人看到的一樣
// 欄位 k 可以移動的位置範圍：鎖定的欄位不能動，其他欄位也不能越過它，才不會把它擠開
function room(k) {
  const l = cols().slice(1).map(c => c.k), on = locked(), j = l.indexOf(k); let a = j, b = j;
  if (j >= 0 && !on.has(k)) { while (a > 0 && !on.has(l[a - 1])) a--; while (b < l.length - 1 && !on.has(l[b + 1])) b++; }
  return [a, b];
}
function moveCol(k, i) {
  const l = cols().slice(1).map(c => c.k), j = l.indexOf(k), [lo, hi] = room(k); if (j < 0 || i < lo || i > hi) return;
  l.splice(j, 1); l.splice(Math.max(0, i), 0, k);
  const a = cols(true).slice(1).map(c => c.k); a.forEach((q, n) => { if (!l.includes(q)) l.splice(l.indexOf(a[n - 1]) + 1, 0, q); }); // 記住隱藏欄位的位置
  if (l.join() !== a.join()) commit([{ op: 'up', id: '@', d: { ord: l } }]);
}
function colDialog(k) {
  const c = k ? F.cols[k] : { n: '', t: 'text' }, all = cols().slice(1), i = all.findIndex(c => c.x === k), [lo, hi] = k ? room('x-' + k) : [];
  dialog(`<h2>${k ? '編輯欄位' : '新增欄位'}</h2>
    <label>欄位名稱<input id="cn" required maxlength="40" value="${esc(c.n)}" placeholder="例如：負責人"></label>
    <label>類型<select id="ct">${Object.entries(TY).map(([v, n]) => `<option value="${v}"${v === c.t ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label id="cow">選項（用逗號分隔）<input id="co" value="${esc((c.opts || []).join('，'))}" placeholder="未開始，進行中，已完成"></label>` +
    (k ? `<div class="act"><button value="l" formnovalidate${i > lo ? '' : ' disabled'}>← 左移</button><button value="r" formnovalidate${i < hi ? '' : ' disabled'}>右移 →</button><button value="d" formnovalidate class="bad">刪除欄位</button></div>${locked().has('x-' + k) ? '<p class="mut">這個欄位已鎖定，不能移動。</p>' : ''}` : '') + acts(k ? '儲存' : '新增'),
    a => {
      if (a === 'd') { commit([{ op: 'up', id: '@', d: { cols: { [k]: { gone: true } } } }]); toast('欄位已刪除，可按「復原」救回。'); return; }
      if (a === 'l' || a === 'r') return moveCol('x-' + k, i + (a === 'l' ? -1 : 1));
      const n = $('cn').value.trim(); if (!n) return false;
      const d = { n, t: $('ct').value, opts: [...new Set($('co').value.split(/[,，、;；]/).map(s => s.trim()).filter(Boolean))] };
      const id = k || uid();
      if (!k) { d.o = Math.max(0, ...Object.values(F.cols || {}).map(c => c?.o || 0)) + 1; d.gone = false; }
      if (commit([{ op: 'up', id: '@', d: { cols: { [id]: d } } }]) && !k) { $('gs').scrollLeft = 1e6; }
    });
  const t = () => { $('cow').hidden = $('ct').value !== 'list'; }; $('ct').onchange = t; t(); $('cn').focus();
}
/* 國定假日：行政院人事行政總處「政府行政機關辦公日曆表」，經公開鏡像 ruyut/TaiwanCalendar 查詢；只送出年份 */
const years = new Map();
function getYear(y) { // → ['2027-01-01 開國紀念日', …]；政府還沒公布時是 null
  if (!years.has(y)) {
    const p = fetch(`https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${y}.json`).then(async r => {
      if (r.status === 404) return null;
      if (!r.ok) throw Error(r.status);
      const L = await r.json(); if (!Array.isArray(L) || L.length < 365) throw Error('資料不完整');
      return L.flatMap(d => {
        const m = /^(\d{4})(\d\d)(\d\d)$/.exec(d.date); if (!m || +m[1] !== y) return [];
        const s = m.slice(1).join('-'), w = Sched.dow(Sched.toN(s)), end = w === 0 || w === 6, name = String(d.description || '').slice(0, 30);
        return d.isHoliday ? (name || !end ? [`${s} ${name || '放假'}`] : []) : end ? ['+' + s] : [];
      });
    });
    years.set(y, p); p.catch(() => years.delete(y));
  }
  return years.get(y);
}
const spanYears = s => { const l = [], Y = n => +Sched.toS(n).slice(0, 4), a = Y(s.rows.reduce((m, r) => Math.min(m, r.ds), Sched.toN(F.start) ?? Sched.today())), b = Math.min(a + 20, Y(s.rows.reduce((m, r) => Math.max(m, r.de), Sched.today()))); for (let y = a; y <= b; y++) l.push(y); return l; };
// 開啟專案、或排程延伸到新的年份時，自動查詢並更新（只有能編輯的人會寫入）
const asked = new Set();
async function syncGov() {
  if (!loaded || ro || !F.gov?.on) return;
  const id = pid, L = spanYears(sch).filter(y => !asked.has(id + y)); if (!L.length) return;
  L.forEach(y => asked.add(id + y));
  try {
    const got = await Promise.all(L.map(getYear)); if (pid !== id || ro || !F?.gov?.on) return;
    const d = {}; L.forEach((y, i) => { if (got[i] && !same(got[i], F.gov['y' + y])) d['y' + y] = got[i]; });
    if (Object.keys(d).length) { push([{ op: 'up', id: '@', d: { gov: d } }]); toast(`已帶入 ${Object.keys(d).map(k => k.slice(1)).join('、')} 年國定假日。`); }
  } catch { toast('現在查不到國定假日，下次開啟專案會再試一次。'); }
}
function calDialog() {
  const gov = { ...(F.gov || {}) }, pj = pid, sum = s => s.rows.length ? Math.max(...s.rows.map(r => r.de)) : null, was = sum(sch);
  dialog(`<h2>行事曆與工期</h2>
    <label>專案開始日<input id="ps" type="date" required value="${esc(F.start)}"></label>
    <h3>工期型態</h3>
    <div class="opt" role="radiogroup" aria-label="工期型態"><label><input type="radio" name="wk" value="1"${F.skip !== false ? ' checked' : ''}><span>工作天</span></label><label><input type="radio" name="wk" value="0"${F.skip === false ? ' checked' : ''}><span>日曆天</span></label></div>
    <p id="pw" class="mut"></p>
    <div id="pz"><label><input id="pt" type="checkbox"${F.ext !== false ? ' checked' : ''}>遇假日自動延長</label>
    <p id="px" class="mut"></p>
    <h3>國定假日</h3>
    <label><input id="pg" type="checkbox"${gov.on ? ' checked' : ''}>自動查詢政府國定假日</label>
    <div id="pl" role="status"></div></div>
    <h3>特殊休假日</h3>
    <label>一行一筆，單日或一段日期<textarea id="ph" rows="3" spellcheck="false" placeholder="116/1/1&#10;116/1/1~116/1/10" aria-describedby="pk">${esc(Sched.fmtHol(F.hol))}</textarea></label>
    <div id="pk" class="mut" role="status"></div>
    <div id="pmz"><h3>補班日</h3><label>週末或假日要上班的日子，寫法相同<textarea id="pm2" rows="2" spellcheck="false" aria-describedby="pmk">${esc(Sched.fmtHol(F.mk))}</textarea></label><div id="pmk" class="mut" role="status"></div></div>
    <p id="pr" role="status"></p>
    <div id="pf" hidden><h3>專案擁有者</h3><label>可以改名稱的人；除了管理者，只有他能編輯<select id="fo"></select></label></div><p id="pe" class="bad" role="alert"></p>` + acts('儲存'), () => {
    const by = $('fo').value, d = read(); if (pj !== pid || ro) return; if (!d) { (Sched.parseHol($('ph').value).err ? $('ph') : $('pm2')).focus(); return false; }
    if (busy) { $('pe').textContent = '正在查詢國定假日，請稍候。'; return false; }
    if (!same(d, Object.fromEntries(Object.keys(d).map(k => [k, F[k]])))) commit([{ op: 'up', id: '@', d }]);
    if (by && by !== F.by) { const D = db; send('projects/' + pj, () => D.doc('projects/' + pj).update({ by })); }
  });
  if (role === 'admin') Promise.all([at.admins(), at.members(F.folder)]).then(L => { // 管理者可以把專案轉給別人
    const ids = [...new Set([F?.by, ...L.flat()])]; if (pj !== pid || $('pf')?.closest('form') !== f || ids.length < 2) return;
    $('fo').innerHTML = ids.map(id => `<option value="${esc(id)}"${id === F.by ? ' selected' : ''}>${esc(who(id))}</option>`).join(''); $('pf').hidden = false;
  }).catch(() => {});
  let busy = false, state = {};
  const f = $('dlg').firstChild, wk = () => f.elements.wk.value === '1';
  const read = () => {
    const h = Sched.parseHol($('ph').value), m = Sched.parseHol($('pm2').value); $('pe').textContent = '';
    const put = (el, h) => { el.className = h.err ? 'bad' : 'mut'; el.innerHTML = h.err ? esc(h.err) : h.list.length > 12 ? `共 ${h.days.length} 天` : h.list.length ? `<ul>${h.list.map(([a, b]) => `<li>${show(a)}（${WD[Sched.dow(a)]}）${b > a ? ` – ${show(b)}（${WD[Sched.dow(b)]}）` : ''}，${b - a + 1} 天</li>`).join('')}</ul>` : ''; }; put($('pk'), h); put($('pmk'), m);
    return !h.err && !m.err && $('ps').value ? { start: $('ps').value, skip: wk(), ext: $('pt').checked, hol: h.days, mk: m.days, gov: { ...gov, on: $('pg').checked } } : null;
  };
  const tell = () => {
    $('pw').textContent = wk() ? '週六、週日不算工期。' : '每一天都算工期，包含週六、週日與國定假日（例如 1/1）；只有下方的特殊休假日不算，碰到時完成日會往後延。'; $('pz').hidden = $('pmz').hidden = !wk();
    $('px').textContent = $('pt').checked ? '國定假日與特殊休假日不算工期，碰到時完成日會往後延。' : '國定假日與特殊休假日照算工期，只在甘特圖上標示。';
    const d = read(), n = d && was !== null ? sum(Sched.run(T, merge(F, d))) : null;
    $('pr').textContent = n === null ? '' : n === was ? `專案完成日：${show(was)}（不變）` : `專案完成日：${show(was)} → ${show(n)}`;
    $('pl').hidden = !$('pg').checked;
    $('pl').innerHTML = busy ? '<p class="mut">正在查詢…</p>' : Object.entries(state).map(([y, v]) => typeof v === 'string' ? `<p class="mut">${y} 年：${v}</p>` : `<details><summary>${y} 年：${v.filter(d => d[0] !== '+').length} 天</summary><ul>${v.map(d => { const a = d[0] === '+' ? d.slice(1) : d, n = Sched.toN(a.slice(0, 10)); return `<li>${md(n)}（${WD[Sched.dow(n)]}）${esc(d[0] === '+' ? '補班' : a.slice(11))}</li>`; }).join('')}</ul></details>`).join('');
  };
  const look = async () => {
    if (!$('pg').checked) return tell();
    busy = true; tell();
    for (let i = 0; i < 3; i++) { // 假日讓工期延到下一年時，再查下一年
      const d = read(), L = d ? spanYears(Sched.run(T, merge(F, d))).filter(y => !(y in state)) : []; if (!L.length) break;
      await Promise.all(L.map(async y => {
        try { const v = await getYear(y); state[y] = v || '政府尚未公布，公布後開啟專案會自動帶入'; if (v) gov['y' + y] = v; }
        catch { state[y] = gov['y' + y] || '現在查不到，請稍後再試'; }
      }));
    }
    busy = false; if ($('pg')?.closest('form') === f) tell();
  };
  f.oninput = e => { if (e.target.id === 'pg' || e.target.id === 'ps') look(); else tell(); };
  look();
}
function linkDialog(from, to) {
  const l = (T.get(to).preds || []).find(p => p.id === from); if (!l) return;
  dialog(`<h2>引線</h2><p>${esc(T.get(from).name)} → ${esc(T.get(to).name)}</p>
    <label>關係<select id="lt">${[['FS', '完成後才開始 (FS)'], ['SS', '同時開始 (SS)'], ['FF', '同時完成 (FF)'], ['SF', '開始後才完成 (SF)']].map(([v, n]) => `<option value="${v}"${v === (l.type || 'FS') ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label>延隔天數（可輸入 0.5；負數代表提前）<input id="ll" type="number" step="0.5" min="-999" max="999" value="${+l.lag || 0}"></label>` + acts('儲存', '<button value="d" formnovalidate class="bad">刪除引線</button>'), a => {
    const p = T.get(to)?.preds || []; if (ro) return;
    return commit([{ op: 'up', id: to, d: { preds: a === 'd' ? p.filter(x => x.id !== from) : p.map(x => x.id === from ? { id: from, type: $('lt').value, lag: Math.round(+$('ll').value * 2) / 2 || 0 } : x) } }]);
  });
}

/* ---------- 字體與顏色 ---------- */
const BARS = [['綠', '#a8dcb6'], ['藍', '#9cc8ee'], ['靛', '#b3b5f0'], ['紫', '#d3b1ea'], ['粉', '#f3b3cd'], ['紅', '#f0a59c'], ['橘', '#f6c28b'], ['黃', '#f0dc7e'], ['青', '#97d9d6'], ['灰', '#c3cbc6']];
const INKS = [['紅', '#b3260a'], ['橘', '#a85400'], ['綠', '#2a7a4b'], ['青', '#0f6f73'], ['藍', '#1f5fae'], ['紫', '#7a3fa6'], ['灰', '#5f6b64']];
function swatches(name, label, L, v) { // 色塊：預設、常用色、自選
  const own = v && !L.some(c => c[1] === v);
  return `<h3>${label}</h3><div class="sws" role="radiogroup" aria-label="${label}"><label title="預設"><input type="radio" name="${name}" value=""${v ? '' : ' checked'}><span class="df">預設</span></label>${L.map(([n, c]) => `<label title="${n}色"><input type="radio" name="${name}" value="${c}" aria-label="${n}色"${v === c ? ' checked' : ''}><span style="background:${c}"></span></label>`).join('')}<label title="自選顏色"><input type="radio" name="${name}" value="own"${own ? ' checked' : ''}><span class="df">自選</span></label><input type="color" data-own="${name}" aria-label="自選${label}" value="${v || L[0][1]}"></div>`;
}
const swOn = f => { const g = e => { const n = e.target.dataset?.own; if (n) f.elements[n].value = 'own'; }; f.addEventListener('input', g); f.addEventListener('click', g); };
const swVal = (f, n) => { const v = f.elements[n].value; return v === 'own' ? f.querySelector(`[data-own="${n}"]`).value : v || null; };
/* 顏色工具框：開著就能繼續點選其他任務，按下去立刻套用到選取的任務 */
const cx = $('cx'); let cxHtml = '', cxKids = false;
const hideC = () => { cx.hidden = true; cxHtml = ''; $('clr').setAttribute('aria-expanded', 'false'); };
const mine = () => marks().filter(r => !held(r.t)); // 可以改的；自動更新的子任務跟著來源專案
function showC() {
  cx.hidden = false; $('clr').setAttribute('aria-expanded', 'true'); drawC();
  const q = $('clr').getBoundingClientRect();
  cx.style.left = Math.max(8, Math.min(q.left, innerWidth - cx.offsetWidth - 8)) + 'px'; cx.style.top = Math.max(8, Math.min(q.bottom + 4, innerHeight - cx.offsetHeight - 8)) + 'px';
}
function drawC() {
  if (cx.hidden) return; if (ro) return hideC();
  const all = marks(), l = mine(), r = l[0], s = r ? lookOf(r, null) : {}, off = r ? '' : ' disabled';
  const row = (k, label, L, v) => `<h3>${label}</h3><div class="sws" role="group" aria-label="${label}"><button type="button" class="df" data-k="${k}" data-v="" aria-pressed="${!v}"${off}>預設</button>${L.map(([n, c]) => `<button type="button" class="sw" data-k="${k}" data-v="${c}" title="${n}色" aria-label="${n}色" aria-pressed="${v === c}" style="background:${c}"${off}></button>`).join('')}<label class="pk${v && !L.some(c => c[1] === v) ? ' on' : ''}" title="自選顏色">自選<input type="color" data-k="${k}" aria-label="自選${label}" value="${v || L[0][1]}"${off}></label></div>`;
  const html = `<div class="ct"><b>${l.length > 1 ? `已選 ${l.length} 個任務` : r ? esc(r.t.name) : all.length ? '自動更新的子任務' : '請先點選任務'}</b><button type="button" data-k="x" aria-label="關閉">✕</button></div>${!r && all.length ? '<p class="mut">字體與顏色跟著來源專案，不能在這裡改。</p>' : ''}
    <div class="bi"><button type="button" data-k="b" aria-pressed="${!!s.b}"${off}><b>粗體</b></button><button type="button" data-k="i" aria-pressed="${!!s.i}"${off}><i>斜體</i></button></div>
    ${row('c', '文字顏色', INKS, s.c)}${row('g', '甘特圖顏色', r && (r.sum || r.mk) ? INKS : BARS, s.g)}
    ${l.some(r => r.sum) ? `<label class="kid"><input type="checkbox" data-k="kids"${cxKids ? ' checked' : ''}>子任務也一起套用</label>` : ''}
    <div class="ft"><button type="button" data-k="z"${off}>恢復預設</button><button type="button" data-k="all">整個專案…</button></div>`;
  if (html === cxHtml) return; // 內容沒變就不重畫，選色視窗才不會被關掉
  const a = document.activeElement, key = cx.contains(a) ? `[data-k="${a.dataset.k}"]${a.dataset.v != null ? `[data-v="${a.dataset.v}"]` : ''}` : '';
  cxHtml = html; cx.innerHTML = html; if (key) cx.querySelector(key)?.focus();
}
function tint(d) {
  const S = new Set(mine().map(r => r.id)), walk = id => { S.add(id); R(id).kids.forEach(walk); };
  if (cxKids) [...S].forEach(walk);
  if (need([...S])) commit([...S].filter(id => !held(T.get(id))).map(id => ({ op: 'up', id, d: { st: d } })));
}
cx.onclick = e => {
  const b = e.target.closest('button'), k = b?.dataset.k; if (!k) return;
  if (k === 'x') { hideC(); return focusCell(); }
  if (k === 'all') { hideC(); return styleDialog(); }
  if (E) endEdit(true);
  if (k === 'z') tint({ b: null, i: null, c: null, g: null }); else tint({ [k]: k === 'b' || k === 'i' ? b.getAttribute('aria-pressed') !== 'true' : b.dataset.v || null });
  if (e.detail) focusCell(); // 用滑鼠按的，焦點回到表格，方向鍵與 Ctrl+Z 才能繼續用
};
cx.onchange = e => { const k = e.target.dataset.k; if (k === 'kids') { cxKids = e.target.checked; cxHtml = ''; } else if (k) { if (E) endEdit(true); tint({ [k]: e.target.value }); } };
cx.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); hideC(); focusCell(); } };
addEventListener('pointerdown', e => { if (!cx.hidden && !cx.contains(e.target) && !e.target.closest('#gb,#cb,#clr,#undo,#redo,#menu')) hideC(); }, true);
function styleDialog() { // 整個專案
  const pj = pid, s = F.style || {}, bar = lookOf({ t: {} }, s).g, sum = lookOf({ t: {}, sum: true }, s).g;
  dialog(`<h2>整體字體與顏色</h2><p class="mut">套用到整個專案，所有成員看到的都一樣，列印與 PDF 也會套用。</p>
    <label>字型<select id="sf"><option value="">預設</option>${Object.entries(FONTS).map(([k, [n]]) => `<option value="${k}"${s.ff === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <h3>字體大小</h3><div class="opt" role="radiogroup" aria-label="字體大小">${[[12, '小'], [14, '標準'], [16, '大'], [18, '特大']].map(([v, n]) => `<label><input type="radio" name="sz" value="${v}"${sizeOf(s) === v ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>
    ${swatches('sg', '任務條顏色', BARS, bar)}${swatches('ss', '摘要任務與里程碑顏色', INKS, sum)}` + acts('套用', '<button value="z" formnovalidate>恢復預設</button>'), (a, f) => {
    if (pj !== pid || ro) return;
    const d = a === 'z' ? { ff: null, fs: null, bar: null, sum: null } : { ff: $('sf').value || null, fs: +f.elements.sz.value, bar: swVal(f, 'sg'), sum: swVal(f, 'ss') };
    commit([{ op: 'up', id: '@', d: { style: d } }]);
  });
  swOn($('dlg').firstChild);
}

/* ---------- 匯入子任務：把另一個專案放進來 ---------- */
const HELD = '這是自動更新的子任務，請到來源專案修改；要在這裡改，先到「專案設定 → 匯入子任務」停止更新。';
const held = t => !!t?.k && T.has(t.k);
const srcOf = s => { const o = spaces.get(s.w), p = o?.projects?.get(s.p); return p && !p.gone ? { o, p } : null; };
function blocked(ops) { // 自動更新的子任務不能在這裡改，也不能把別的任務放進去
  const dead = new Set(ops.filter(o => o.op === 'del').map(o => o.id));
  return ops.some(o => {
    if (o.id === '@') return false;
    const t = T.get(o.id), p = o.op !== 'del' && o.d.parent ? T.get(o.d.parent) : null;
    return held(t) && !(o.op === 'del' && dead.has(t.k)) && !(o.op === 'up' && o.d.k === null) || p && (p.src || held(p)) && !o.d.k || t?.src && o.op === 'up' && o.d.preds?.length > 0;
  });
}
const keyOf = s => s ? s.w + '/' + s.p : '';
const subs = new Map(); // 摘要任務 → { key, off, T, f, timer }
const calOf = p => ({ start: p.start, skip: p.skip, ext: p.ext, hol: p.hol, mk: p.mk, gov: p.gov, cols: p.cols });
function unsub(id) { const o = subs.get(id); if (o) { clearTimeout(o.timer); o.off?.(); subs.delete(id); } }
// 能編輯的人開著專案時，持續讀取來源專案，有變動就更新這裡的子任務
function links() {
  if (!pid || !loaded || ro) { for (const id of [...subs.keys()]) unsub(id); return; }
  for (const [id, o] of [...subs]) if (keyOf(T.get(id)?.src) !== o.key) unsub(id);
  for (const [id, t] of T) {
    if (!t.src) continue;
    const s = srcOf(t.src), o = subs.get(id); if (!s) continue;
    if (o) { if (!same(o.f, calOf(s.p))) { o.f = calOf(s.p); plan(id); } continue; }
    const n = { key: keyOf(t.src), f: calOf(s.p), T: null, timer: 0 }; subs.set(id, n);
    n.off = s.o.at.db.collection(`projects/${t.src.p}/tasks`).onSnapshot(q => { if (subs.get(id) !== n || q.metadata.fromCache) return; n.T = new Map(q.docs.map(d => [d.id, d.data()])); plan(id); }, () => { n.T = null; });
  }
}
function plan(id) { const o = subs.get(id); if (!o) return; clearTimeout(o.timer); o.timer = setTimeout(() => pull(id), 800); }
function pull(id) {
  const o = subs.get(id), t = T.get(id), s = t?.src && srcOf(t.src); if (!o?.T?.size || !s || ro) return; // 來源被刪除、清空或讀不到時，保留最後的內容
  if (drag) return plan(id);
  if (uses(o.T, pid)) return toast(`「${s.p.name}」也匯入了這個專案，兩邊會互相繞圈，已暫停自動更新。`);
  const want = copyTasks(Sched, o.T, s.p, F, id, true), ops = [];
  const sd = span(Sched, o.T, s.p); if (t.sd !== sd) ops.push({ op: 'up', id, d: { sd } });
  for (const [k, d] of want) if (!same(T.get(k), d)) ops.push({ op: 'set', id: k, d });
  for (const [k, d] of T) if (d.k === id && !want.has(k)) ops.push({ op: 'del', id: k });
  if (ops.length) push(ops);
}
function impDialog() {
  const pj = pid, one = picked(), ok0 = r => !r.t.src && !held(r.t), par0 = one.length === 1 && ok0(R(one[0])) ? one[0] : ''; let got = null, no = 0;
  const list = [...spaces.values()].sort((a, b) => (b.sp.id === me) - (a.sp.id === me)).flatMap(s => newest([...s.folders || []]).map(([f, d]) => {
    const L = newest(inFolder(f, s.projects || new Map())).filter(([p, v]) => !v.gone && !(p === pid && s.sp.id === ws.id)); if (!L.length) return '';
    const mine = s.sp.id === me, by = who(s.sp.id, s.people);
    return `<optgroup label="${esc(mine ? '我的專案／' + d.name : `與我共享／${d.name}（${by === '已離開的成員' ? s.sp.name : by}）`)}">${L.map(([p, v]) => `<option value="${esc(s.sp.id + '/' + p)}">${esc(v.name)}</option>`).join('')}</optgroup>`;
  })).join('');
  const on = sch.rows.filter(r => r.t.src);
  dialog(`<h2>匯入子任務</h2>
    ${on.length ? `<h3>自動更新中</h3>${on.map(r => { const s = srcOf(r.t.src); return `<div class="mem"><span>${esc(r.t.name)}${s ? `<br><small class="mut">來源：${esc(s.p.name)}</small>` : '<br><small class="bad">來源已刪除或讀不到，保留最後的內容</small>'}</span><button type="button" data-stop="${esc(r.id)}">停止更新</button></div>`; }).join('')}<h3>匯入另一個專案</h3>` : ''}
    ${list ? `<label>選擇專案<select id="is"><option value="">請選擇</option>${list}</select></label>
    <label>放在這個任務底下<select id="ip"><option value="">（最上層）</option>${sch.rows.filter(ok0).map(r => `<option value="${esc(r.id)}"${r.id === par0 ? ' selected' : ''}>${'\u3000'.repeat(r.lv)}${r.n}. ${esc(r.t.name)}</option>`).join('')}</select></label>
    <h3>匯入方式</h3>
    <div class="opt" role="radiogroup" aria-label="匯入方式"><label><input type="radio" name="im" value="1" checked><span>自動更新子任務</span></label><label><input type="radio" name="im" value="0"><span>純排程匯入</span></label></div>
    <p id="iw" class="mut"></p>` : '<p class="mut">目前沒有其他專案可以匯入。</p>'}
    <p id="ie" class="bad" role="alert"></p><div id="iv" role="status"></div>` + acts('匯入'), () => {
    if (pj !== pid || ro) return; if (!got) return false;
    const par = $('ip').value || null, live = f.elements.im.value === '1', id = uid(), { w, p, P, T: S } = got;
    if (par && !T.has(par)) { $('ie').textContent = '選的任務剛被刪除，請重新選擇。'; return false; }
    if (live && uses(S, pid)) { $('ie').textContent = '那個專案已經自動匯入這個專案，兩邊會互相繞圈。請改用「純排程匯入」。'; return false; }
    const ops = [{ op: 'set', id, d: { ...blank(P.name, par, lastOrd(par)), ...(live ? { src: { w, p, n: P.name }, sd: span(Sched, S, P) } : {}) } }];
    for (const [k, d] of copyTasks(Sched, S, P, F, id, live, uid)) ops.push({ op: 'set', id: k, d });
    if (!commit(ops)) return false;
    if (par) closed.delete(par); if (thin()) ops.forEach(o => stay.add(o.id));
    if (view === 'gantt') setView(innerWidth < 600 ? 'grid' : 'both');
    pick(id, 'name'); toast(`已匯入「${P.name}」的 ${ops.length - 1} 個任務，可按「復原」取消。`);
  });
  const f = $('dlg').firstChild, ok = f.querySelector('.act .pri'); ok.disabled = true; if (!list) ok.hidden = true;
  const tell = () => {
    if (!list) return; const live = f.elements.im.value === '1';
    $('iw').textContent = (live ? '來源專案有修改時，這裡會跟著更新，日期也一樣。這些子任務只能在來源專案修改。' : '把目前的排程複製一份進來，之後可以自由修改，和來源專案互不影響。日期依這個專案的工期型態與假日計算。') + '看得到這個專案的人，也看得到匯入的任務。';
  };
  tell();
  const load = async () => {
    const v = $('is').value, n = ++no; got = null; ok.disabled = true; $('ie').textContent = ''; $('iv').innerHTML = v ? '<p class="mut">正在讀取…</p>' : ''; if (!v) return;
    const [w, p] = v.split('/'), s = srcOf({ w, p }), here = () => n === no && $('is')?.closest('form') === f;
    try {
      if (!s) throw 0; const q = await s.o.at.db.collection(`projects/${p}/tasks`).get(); if (!here()) return;
      const S = new Map(q.docs.map(d => [d.id, d.data()])), L = Sched.run(S, s.p).rows; $('iv').innerHTML = '';
      if (!L.length) { $('ie').textContent = '這個專案還沒有任務。'; return; }
      if (L.length > 500) { $('ie').textContent = `一次最多匯入 500 個任務，這個專案有 ${L.length} 個。`; return; }
      got = { w, p, P: s.p, T: S }; ok.disabled = false;
      $('iv').innerHTML = `<p><b>會新增「${esc(s.p.name)}」和它的 ${L.length} 個任務</b></p><div class="it"><table><tr><th>任務名稱</th><th>開始</th><th>完成</th></tr>${L.map(r => `<tr><td style="padding-left:${8 + r.lv * 16}px">${esc(r.t.name)}</td><td>${show(r.ds)}</td><td>${show(r.de)}</td></tr>`).join('')}</table></div>`;
    } catch { if (here()) { $('iv').innerHTML = ''; $('ie').textContent = '讀不到這個專案，可能已被刪除或使用權被移除。'; } }
  };
  f.onchange = e => { if (e.target.id === 'is') load(); else { $('ie').textContent = ''; tell(); } };
  f.onclick = e => {
    const id = e.target.dataset?.stop; if (!id || pj !== pid || !T.get(id)?.src) return;
    if (commit([{ op: 'up', id, d: { src: null, sd: null } }, ...[...T].filter(([, t]) => t.k === id).map(([k]) => ({ op: 'up', id: k, d: { k: null, at: null, via: null, sd: null } }))])) { $('dlg').close(); toast('已停止更新，這些任務現在可以自由修改。'); }
  };
}

/* ---------- 從檔案匯入：MS Project、Excel、PDF。在專案裡匯入到該專案，在資料夾裡建成新專案 ---------- */
const MAXIN = 1000, PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.149/';
const KIND = { p: ['.xml 檔案', '.xml,.mpp,text/xml,application/xml'], x: ['Excel 表格', '.xlsx,.xlsm,.xls,.csv'], d: ['PDF', '.pdf,application/pdf'] };
async function pdfLib() { // 用到才下載
  try { const L = await import(PDFJS + 'legacy/build/pdf.min.mjs'); L.GlobalWorkerOptions.workerSrc = PDFJS + 'legacy/build/pdf.worker.min.mjs'; return L; } catch (e) { console.error(e); throw Object.assign(Error('pdf'), { say: '讀取 PDF 的元件載入失敗，請檢查網路後再選一次檔案。' }); }
}
let take = null; // 匯入視窗開著時，接收拖進來的檔案
function fileDialog(kind, first) {
  const pj = pid, folder = pj ? F.folder : gid, D = db, one = pj ? picked() : [], ok0 = r => !r.t.src && !held(r.t), par0 = one.length === 1 && ok0(R(one[0])) ? one[0] : '';
  if (!folder || cut) return;
  const want = kind; let M = null, B = null, sheets = [], rows = [], map = [], head = false, file = '', named = false, chose = false, wd = null, busy = false, no = 0, gov = {};
  const seg = (n, label, L, v) => `<div class="opt" role="radiogroup" aria-label="${label}">${L.map(([k, l]) => `<label><input type="radio" name="${n}" value="${k}"${k === v ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  dialog(`<div class="pdf"><div class="side"><h2>匯入 ${KIND[kind][0]}</h2>
    <label class="dz">選擇檔案，或拖曳到這裡<input id="if" type="file" accept="${KIND[kind][1]}"></label>
    ${pj ? `<label>放在這個任務底下<select id="ip"><option value="">（最上層）</option>${sch.rows.filter(ok0).map(r => `<option value="${esc(r.id)}"${r.id === par0 ? ' selected' : ''}>${'\u3000'.repeat(r.lv)}${r.n}. ${esc(r.t.name)}</option>`).join('')}</select></label>` : ''}
    <label>${pj ? '摘要任務名稱' : '新專案名稱'}<input id="in" maxlength="80" autocomplete="off"></label>
    ${pj ? '' : `<div id="i4" hidden><label>專案開始日<input id="is" type="date"></label><h3>工期型態</h3>${seg('iw', '工期型態', [['1', '工作天'], ['0', '日曆天']], '1')}<label class="ck"><input type="checkbox" id="ig" checked>自動查詢政府國定假日</label></div>`}
    <p id="ie" class="bad" role="alert"></p><p id="iq" role="status"></p><div class="act"><button value="x" formnovalidate>取消</button><button class="pri" value="ok" disabled>匯入</button></div></div>
    <div id="iv" tabindex="0" aria-label="預覽"><div id="im"></div><div id="io"></div></div></div>`, () => { if (!busy && B) go(); return false; });
  const dlg = $('dlg'), f = dlg.firstChild, ok = f.querySelector('.act .pri'), here = () => $('iv')?.closest('form') === f && dlg.open, fresh = () => !pj, table = () => kind !== 'p';
  dlg.classList.add('wide'); dlg.addEventListener('close', () => { dlg.classList.remove('wide'); take = null; }, { once: true });
  const hint = '<p class="mut">選擇檔案或拖曳進來後，這裡會顯示預覽。</p>'; $('io').innerHTML = hint;
  const bad = m => { M = B = null; ok.disabled = true; $('io').innerHTML = ''; $('iq').textContent = ''; $('ie').textContent = m; };
  // 目標專案的設定：加進目前專案就用目前的；新專案用檔案裡的行事曆，Excel 和 PDF 沒有行事曆所以在左邊選
  const target = () => !fresh() ? F : kind === 'p' ? { cols: {}, ...M.F } : { cols: {}, start: $('is').value || M.F.start, skip: f.elements.iw.value === '1', ext: true, hol: [], mk: [], gov: { ...gov, on: $('ig').checked && f.elements.iw.value === '1' } };
  const wid = uid();
  async function calc() { // 重新排程並更新預覽
    const n = ++no; $('ie').textContent = ''; ok.disabled = true; B = null;
    try {
      if (table()) {
        if (!rows.length) return bad(''); M = tableModel(Sched, rows, map, head, { skip: fresh() ? f.elements.iw.value === '1' : F.skip }); wd = workdays(M);
        if (fresh()) { if (!chose && wd !== null && wd !== (f.elements.iw.value === '1')) { f.elements.iw.value = wd ? '1' : '0'; M = tableModel(Sched, rows, map, head, { skip: wd }); } if (!$('is').value) $('is').value = M.F.start; }
      }
      if (!M) return;
      if (M.tasks.length > MAXIN) return bad(`一次最多匯入 ${MAXIN} 個任務，這個檔案有 ${M.tasks.length} 個。`);
      const make = () => { const t = target(), par = fresh() ? null : wid, up = $('ip')?.value || null, T0 = fresh() ? new Map() : new Map(T).set(wid, blank($('in').value.trim() || '匯入的任務', up, lastOrd(up))); return build(Sched, M, t, { uid, T0, par }); };
      let b = make();
      if (fresh() && table() && target().gov.on) for (let i = 0; i < 3; i++) {
        const Y = b.r.rows.flatMap(r => [r.ds, r.de]).map(n => +Sched.toS(n).slice(0, 4)), L = []; for (let y = Math.min(...Y); y <= Math.min(Math.max(...Y), Math.min(...Y) + 20); y++) if (!('y' + y in gov)) L.push(y);
        if (!L.length) break; $('iq').textContent = '正在查詢國定假日…';
        await Promise.all(L.map(async y => { try { gov['y' + y] = await getYear(y) || []; } catch { gov['y' + y] = []; miss = true; } })); if (n !== no || !here()) return;
        b = make();
      }
      B = b; preview(); ok.disabled = busy;
    } catch (e) { if (!e.say) console.error(e); bad(e.say || '這份資料讀不出來。'); }
  }
  let miss = false;
  function preview() {
    const L = B.ids.map(id => B.r.by.get(id)).sort((a, b) => a.n - b.n), at = new Map(B.ids.map((id, i) => [id, i])), off = new Set(B.diff), lv0 = Math.min(...L.map(r => r.lv)), d1 = n => show(Math.floor(n)) + (n % 1 ? ' 下午' : '');
    const tips = [...M.notes, ...B.notes, ...(B.pins ? [`${B.pins} 個任務會固定開始日（紅點），日期才會和檔案一樣。`] : []), ...(!fresh() && kind === 'p' ? ['日期依目前專案的行事曆計算，檔案裡的假日不會帶進來。'] : []), ...(!fresh() && table() && wd !== null && wd !== (F.skip !== false) ? [`檔案的工期看起來是${wd ? '工作天' : '日曆天'}，但這個專案是${wd ? '日曆天' : '工作天'}，所以完成日會不同。`] : []), ...(miss ? ['有些年份的國定假日現在查不到，開啟專案時會再查一次。'] : [])], nc = Object.values(B.cols);
    if (nc.length) tips.push(`會新增欄位：${nc.map(c => c.n).join('、')}。`);
    const box = (c, h, L) => L.length ? `<details class="tip ${c}"${L.length < 12 ? ' open' : ''}><summary>${h}</summary><ul>${L.slice(0, 100).map(t => `<li>${esc(t)}</li>`).join('')}${L.length > 100 ? `<li>還有 ${L.length - 100} 項</li>` : ''}</ul></details>` : '';
    $('iq').textContent = `共 ${L.length} 個任務，${show(Math.min(...L.map(r => r.ds)))} – ${show(Math.max(...L.map(r => r.de)))}`;
    $('io').innerHTML = box('bad', `${M.bad?.length} 個地方看不懂`, M.bad || []) + (off.size ? `<p class="tip bad">${off.size} 個任務的日期和檔案不同，下表用紅字標出檔案裡的日期。</p>` : L.length && B.want.some(w => w.s !== null || w.e !== null) ? '<p class="tip">所有任務的日期都和檔案相同。</p>' : '') + box('', '說明', tips)
      + `<div class="it"><table><tr><th>#</th><th>任務名稱</th><th>工期</th><th>開始</th><th>完成</th><th>前置作業</th><th>進度</th></tr>${L.slice(0, 500).map(r => { const i = at.get(r.id), w = B.want[i], o = off.has(i); return `<tr${r.sum ? ' class="s"' : ''}><td>${r.n}</td><td style="padding-left:${8 + (r.lv - lv0) * 16}px">${r.mk && !r.sum ? '◆ ' : ''}${esc(r.t.name)}</td><td>${r.dur} 天</td><td>${show(r.ds)}${r.sp === '下午' && !r.ms ? ' 下午' : ''}${o && w.s !== null && (Math.floor(w.s) !== r.ds || (!w.day && !r.ms && (w.s % 1 > 0) !== (r.sp === '下午'))) ? `<br><span class="bad">檔案：${d1(w.s)}</span>` : ''}</td><td>${show(r.de)}${r.ep === '上午' && !r.ms ? ' 上午' : ''}${o && w.e !== null && (Math.ceil(w.e) - 1 !== r.de || (!w.day && (w.e % 1 > 0) !== (r.ep === '上午'))) ? `<br><span class="bad">檔案：${show(Math.ceil(w.e) - 1)}${w.e % 1 ? ' 上午' : ''}</span>` : ''}</td><td>${esc(Sched.fmtPreds(r.t, B.r.by))}</td><td>${r.pct}%</td></tr>`; }).join('')}</table></div>${L.length > 500 ? `<p class="mut">預覽只列前 500 個，匯入時會全部匯入。</p>` : ''}`;
  }
  function mapper() { // Excel、PDF：每一欄是什麼
    $('im').innerHTML = !rows.length ? '' : (sheets.length > 1 ? `<label>工作表<select id="iz">${sheets.map((q, i) => `<option value="${i}"${q.rows === sheets.on ? ' selected' : ''}>${esc(q.name)}</option>`).join('')}</select></label>` : '') + `<label class="ck"><input type="checkbox" id="ih"${head ? ' checked' : ''}>第一列是標題</label><p class="mut">確認每一欄的用途：</p><div class="it"><table><tr>${map.map((k, j) => `<th><select data-j="${j}" aria-label="第 ${j + 1} 欄的用途">${ROLES.map(([v, n]) => `<option value="${v}"${v === k ? ' selected' : ''}>${n}</option>`).join('')}</select></th>`).join('')}</tr>${rows.slice(0, 4).map((r, i) => `<tr${!i && head ? ' class="s"' : ''}>${r.map(v => `<td>${esc(v.slice(0, 60))}</td>`).join('')}</tr>`).join('')}</table></div>`;
  }
  function sheet(q) { // 換工作表，或剛讀完檔案
    const g = guess(q.rows), k = g.at; sheets.on = q.rows; rows = q.rows.slice(k); rows.no = q.rows.no?.slice(k); rows.lv = q.rows.lv?.slice(k); ({ head, map } = g); chose = false; if (fresh()) $('is').value = ''; mapper(); return calc();
  }
  async function load() {
    const x = $('if').files[0], n = ++no, stale = () => n !== no || !here(); bad(''); rows = []; sheets = []; $('im').innerHTML = ''; if (!pj) $('i4').hidden = true; if (!x) { $('io').innerHTML = hint; return; } if (x.size > 6e7) return bad('檔案太大，最多 60 MB。'); $('iq').textContent = '正在讀取…';
    try {
      const b = await x.arrayBuffer(); if (stale()) return; const h = new TextDecoder('latin1').decode(b.slice(0, 1024)), ext = /\.(\w+)$/.exec(x.name)?.[1].toLowerCase();
      if (isMpp(b)) return bad(ext === 'mpp' || (kind === 'p' && ext !== 'xls') ? '.mpp 檔不能直接匯入。請用 MS Project 開啟它，按「檔案 → 另存新檔」，類型選「XML 格式 (*.xml)」，再選那個檔案。' : '這是舊版的 .xls，或是有密碼的檔案。請用 Excel 開啟它，另存成沒有密碼的「Excel 活頁簿 (*.xlsx)」，再選那個檔案。');
      // 看內容決定怎麼讀，選錯選單也沒關係
      kind = h.startsWith('PK') ? 'x' : h.includes('%PDF-') ? 'd' : ext === 'csv' || (want === 'x' && ext === 'txt') ? 'x' : 'p'; let L;
      if (kind === 'p' && !/^\W*</.test(h)) { const w = { xml: ' MS Project 的 XML ', xlsx: ' Excel ', xlsm: ' Excel ', xls: ' Excel ', pdf: ' PDF ' }[ext]; return bad(w ? `這不是${w}檔，或檔案已損壞。` : '不能匯入這種檔案，請用 .xml、Excel（.xlsx、.csv）或 PDF。'); }
      if (kind === 'x') L = h.startsWith('PK') ? await readXlsx(b) : readCsv(b);
      if (kind === 'd') { const lib = await pdfLib(); if (stale()) return; L = [{ name: '', rows: await readPdf(lib, b, { cMapUrl: PDFJS + 'cmaps/', cMapPacked: true, isEvalSupported: false }, (k, m) => { if (!stale()) $('iq').textContent = `正在讀取第 ${k} / ${m} 頁…`; }) }]; }
      if (stale()) return; if (kind === 'p') M = readProject(Sched, decode(b)); else if (!L[0]?.rows.length) return bad('這個檔案裡沒有資料。');
      file = x.name.replace(/\.\w+$/, ''); if (!named) $('in').value = ((kind === 'p' && M.name) || file).slice(0, 80);
      f.querySelector('h2').textContent = '匯入 ' + KIND[kind][0]; if (!pj) $('i4').hidden = !table();
      if (!table()) return calc(); sheets = L; await sheet(L.find(q => new Set(guess(q.rows).map.filter(k => k && k !== 'x')).size > 1 && guess(q.rows).head) || L[0]);
    } catch (e) { if (!e.say) console.error(e); if (!stale()) bad(e.say || '這個檔案讀不出來。'); }
  }
  f.onchange = e => {
    const t = e.target; if (busy) return;
    if (t.id === 'if') return load();
    if (t.id === 'iz') return sheet(sheets[+t.value]), $('iz').focus();
    if (t.name === 'iw') chose = true;
    if (t.id === 'ih') { head = t.checked; return calc(), mapper(); }
    if (t.dataset.j) { const j = +t.dataset.j; if (t.value && t.value !== 'x') map.forEach((k, i) => { if (k === t.value) map[i] = ''; }); map[j] = t.value; mapper(); f.querySelector(`[data-j="${j}"]`).focus(); return calc(); }
    if (t.id !== 'in' && (M || rows.length)) calc();
  };
  f.oninput = e => { if (e.target.id === 'in') named = !!e.target.value; };
  async function go() {
    const name = $('in').value.trim() || file || '匯入的任務'; if (cut) return;
    if (!fresh()) {
      if (pj !== pid || ro) return dlg.close(); const up = $('ip').value || null;
      if (up && !T.has(up)) { $('ie').textContent = '選的任務剛被刪除，請重新選擇。'; return; }
      const ops = [{ op: 'set', id: wid, d: blank(name, up, lastOrd(up)) }, ...[...B.T].map(([id, d]) => ({ op: 'set', id, d }))]; if (Object.keys(B.cols).length) ops.unshift({ op: 'up', id: '@', d: { cols: B.cols } });
      if (!commit(ops)) return; dlg.close(); if (up) closed.delete(up); if (thin()) ops.forEach(o => stay.add(o.id)); if (view === 'gantt') setView(innerWidth < 600 ? 'grid' : 'both');
      pick(wid, 'name'); return toast(`已匯入 ${B.ids.length} 個任務，可按「復原」取消。`);
    }
    busy = true; f.querySelectorAll('input,select,textarea,button').forEach(b => { b.disabled = true; });
    const id = uid(), n = fails, P = projects, t = target(), d = { name, by: me, at: Date.now(), folder, start: t.start, skip: t.skip, ext: true, hol: t.hol, mk: t.mk, gov: t.gov, cols: B.cols, sum: sumOf(B.r) }; let k = 0;
    await send('projects/' + id, () => D.doc('projects/' + id).set(d));
    if (fails === n) { P.set(id, d); await Promise.all([...B.T].map(async ([q, d]) => { const p = `projects/${id}/tasks/${q}`; await send(p, () => D.doc(p).set(d)); if (here()) $('iq').textContent = `正在存入 ${++k} / ${B.ids.length} 個任務…`; })); }
    const lost = fails > n; dlg.close(); if (!P.has(id)) return;
    location.hash = to('p', id); toast(lost ? '有些任務沒有存入。請刪除這個新專案，稍後再匯入一次。' : `已建立「${name}」，匯入 ${B.ids.length} 個任務。`);
  }
  take = x => { if (busy) return; const t = new DataTransfer(); t.items.add(x); $('if').files = t.files; load(); };
  $('if').focus(); if (first) take(first);
}
// 從電腦拖檔案進來：匯入視窗開著就放進視窗，否則在專案頁或資料夾頁直接開啟匯入
let dragT = 0;
const isFile = e => [...e.dataTransfer?.types || []].includes('Files'), canDrop = () => $('dlg').open ? !!take : !cut && (pid ? !ro && !!F && loaded : !!gid);
const dropOff = () => { clearTimeout(dragT); document.body.classList.remove('dropin'); };
addEventListener('dragover', e => {
  if (!isFile(e)) return; e.preventDefault(); const ok = canDrop(); e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
  clearTimeout(dragT); document.body.classList.toggle('dropin', ok); dragT = setTimeout(dropOff, 250);
});
addEventListener('drop', e => {
  if (!isFile(e)) return; e.preventDefault(); dropOff(); if (!canDrop()) return;
  const L = [...e.dataTransfer.files], x = L[0]; if (!x) return; if (L.length > 1) toast('一次匯入一個檔案，先讀取第一個。');
  if (take) return take(x); if (E) endEdit(true); hide();
  fileDialog(/\.(xlsx|xlsm|xls|csv)$/i.test(x.name) ? 'x' : /\.pdf$/i.test(x.name) ? 'd' : 'p', x);
});

/* ---------- 表格 ---------- */
let C = [], rows = [];
const thin = () => flt.size > 0 || G.only; // 有篩選或只顯示要徑：畫面上只有一部分任務
const flt = new Map(), stay = new Set(); // flt：欄位 → { q, lo, hi, vals }；stay：篩選中新增或改過的任務先留著
let hits = new Set();
const NONE = '（空白）';
const fval = (r, c) => c.t === 'check' ? (r.t.x?.[c.x] ? '已勾選' : '未勾選') : String(text(r, c) ?? '') || NONE;
const fnum = (r, c) => c.k === 'start' ? r.ds : c.k === 'end' ? r.de : c.k === 'dur' ? r.dur : c.k === 'pct' ? r.pct : c.t === 'date' ? Sched.toN(r.t.x?.[c.x]) : r.t.x?.[c.x] ?? null;
function match(r, L) {
  return L.every(([c, f]) => {
    if (f.vals && !f.vals.has(fval(r, c))) return false;
    if (f.q && c.k === 'wbs') { const q = f.q.normalize('NFKC').replace(/\.+$/, ''); if (r.wbs !== q && !r.wbs.startsWith(q + '.')) return false; }
    else if (f.q && !String(text(r, c) ?? '').toLowerCase().includes(f.q.toLowerCase())) return false;
    if (f.lo == null && f.hi == null) return true;
    const v = fnum(r, c); return v != null && (f.lo == null || v >= f.lo) && (f.hi == null || v <= f.hi);
  });
}
function visible() {
  const L = [...flt].map(([k, f]) => [cdef(k), f]).filter(x => x[0]); hits = new Set();
  if (!L.length && !G.only) return unfold();
  const crit = G.only && sch.rows.length ? Sched.critical(sch, G.multi).on : null;
  const keep = new Set();
  for (const r of sch.rows) { const m = (!crit || crit.has(r.id)) && match(r, L); if (m) hits.add(r.id); if (m || stay.has(r.id)) for (let a = r; a; a = R(a.par)) keep.add(a.id); }
  return sch.rows.filter(r => keep.has(r.id)); // 上層摘要一起顯示，才看得出任務在哪裡
}
const unfold = () => sch.rows.filter(r => { for (let p = R(r.par); p; p = R(p.par)) if (closed.has(p.id)) return false; return true; });
function text(r, c) {
  if (c.x) { const v = r.t.x?.[c.x]; return v == null || v === false ? '' : c.t === 'date' ? String(v).replaceAll('-', '/') : String(v) + (c.t === 'pct' && Number.isFinite(v) ? '%' : ''); }
  return { n: r.n, wbs: r.wbs, name: r.t.name, dur: r.dur + ' 天', start: show(r.ds) + (G.half ? ' ' + r.sp : ''), end: show(r.de) + (G.half ? ' ' + r.ep : ''), preds: Sched.fmtPreds(r.t, sch.by), pct: r.pct + '%' }[c.k];
}
const FI = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1.5h10L7 6.5V11L5 9.5v-3Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
let queued = false;
function draw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } if (pid && F) sch = Sched.run(T, F); }
function paint() {
  if (!pid || !F) return;
  if (drag) { dirty = true; return; }
  C = cols(); rows = visible(); syncGov(); links();
  $('fbar').hidden = !thin(); $('fbar').querySelector('button').textContent = flt.size ? '清除篩選' : '顯示全部'; if (thin()) $('fbar').firstChild.textContent = !flt.size ? `只顯示要徑：${hits.size} 個任務（共 ${sch.rows.length} 個）` : `篩選中：${hits.size} 個任務符合（共 ${sch.rows.length} 個）`;
  for (const id of sel) if (!T.has(id)) sel.delete(id);
  if (cur && cur.id !== '+' && !T.has(cur.id)) { if (E?.id === cur.id) { stopEdit(); toast('這個任務剛被其他人刪除。'); } cur = null; }
  const tpl = `grid-template-columns:${C.map(c => c.w + 'px').join(' ')}`;
  $('title').textContent = F.name;
  $('split').style.setProperty('--cf', fontOf(F.style) || 'inherit'); $('split').style.setProperty('--cs', sizeOf(F.style) + 'px'); $('split').style.setProperty('--gs', sizeOf(F.style) - 1 + 'px');
  $('wkd').textContent = '工期型態：' + (F.skip !== false ? '工作天' : '日曆天');
  $('gh').style = tpl + (ro ? '' : ' 92px');
  const lkd = locked(); $('gb').classList.toggle('nlh', !G.lh); $('gb').classList.toggle('nlv', !G.lv);
  $('gh').innerHTML = C.map((c, i) => `<div class="k-${c.k}" data-c="${c.k}" title="${esc(c.n)}${ro || i < 1 ? '' : lkd.has(c.k) ? '（已鎖定，不能拖動）' : '（拖曳可移動欄位）'}">${c.x && !ro ? `<button class="cn" data-col="${esc(c.x)}">${esc(c.n)}</button>` : `<span class="cn">${esc(c.n)}</span>`}${i ? `<button class="fb${flt.has(c.k) ? ' has' : ''}" data-flt="${esc(c.k)}" aria-label="篩選「${esc(c.n)}」" title="篩選">${FI}</button>` : ''}<i></i></div>`).join('') + (ro ? '' : '<div><button data-col="">＋ 欄位</button></div>');
  $('gb').innerHTML = rows.map(r => [r, lookOf(r, F.style)]).map(([r, K]) => `<div class="r${K.own ? K.b ? ' fb1' : ' fb0' : ''}${K.i ? ' fi' : ''}${K.c ? ' fc' : ''}${r.sum ? ' sum' : ''}${held(r.t) ? ' syn' : ''}${sel.has(r.id) ? ' on' : ''}${flash.has(r.id) ? ' fl' : ''}${thin() && !hits.has(r.id) && !stay.has(r.id) ? ' ctx' : ''}" data-id="${esc(r.id)}" style="${tpl}${K.c ? `;--tc:${K.c}` : ''}">` + C.map(c => {
    const s = text(r, c), is = cur?.id === r.id && cur.col === c.k ? ' cur' : '';
    const auto = r.sum && ['dur', 'start', 'end', 'pct'].includes(c.k) ? ' auto' : '';
    const pin = c.k === 'start' && !r.sum && !r.t.at && r.t.start ? ' pin' : '';
    let h = `<span>${esc(s)}</span>`;
    if (c.k === 'name') h = `<b class="sp" style="width:${r.lv * 18}px"></b>` + (r.sum ? `<button class="tg" tabindex="-1" aria-expanded="${!closed.has(r.id)}" aria-label="展開或收合">${closed.has(r.id) ? '▶' : '▼'}</button>` : r.mk ? '<b class="sp ml" role="img" aria-label="里程碑" title="里程碑">◆</b>' : '<b class="sp"></b>') + h + (r.t.src ? `<em class="src" title="自動更新，來源專案：${esc(srcOf(r.t.src)?.p.name || r.t.src.n)}">⟳</em>` : '');
    if (G.half && !ro && !r.sum && (c.k === 'start' || c.k === 'end')) h = `<span>${show(c.k === 'start' ? r.ds : r.de)}</span><button class="hf" tabindex="-1" title="切換上午／下午">${c.k === 'start' ? r.sp : r.ep}</button>`;
    if (c.t === 'check') h = `<span>${r.t.x?.[c.x] ? '☑' : '☐'}</span>`;
    if (c.k === 'n' && !ro) h = `<b class="grip"></b>${h}<button class="ins" tabindex="-1" aria-label="在第 ${r.n} 列下方插入任務" title="在下方插入任務">＋</button>`;
    return `<div class="c k-${c.k}${['dur', 'pct'].includes(c.k) || ['num', 'pct'].includes(c.t) ? ' num' : ''}${is}${auto}${pin}" data-c="${c.k}" title="${c.k === 'n' ? (ro ? '' : '拖曳可移動；按右鍵可插入') : pin ? '固定開始日；清空可恢復自動排程' : c.k === 'start' ? late(r) || `開始日由${cause(r)}決定` : c.t === 'check' ? '' : esc(s)}">${h}</div>`;
  }).join('') + '</div>').join('') + (ro ? '' : `<div class="r ghost" data-id="+" style="${tpl}">` + C.map(c => `<div class="c k-${c.k}${cur?.id === '+' && c.k === 'name' ? ' cur' : ''}" data-c="${c.k}">${c.k === 'name' ? '<span>＋ 輸入新任務名稱</span>' : ''}</div>`).join('') + '</div>');
  flash.clear();
  $('empty').hidden = !loaded || T.size > 0 || ro;
  $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
  lock(); place(); gantt(); drawC();
}
// 鎖定的欄位在左右捲動時留在左邊；設定記在自己的瀏覽器，每個專案分開。表格太窄時，放不下的先不鎖，留空間看其他欄位
let LK = {};
const locked = () => new Set(store.get('lock:' + pid, ['name']));
function lock() {
  const on = locked(), max = $('gs').clientWidth - 100; let x = C[0].w, last = 'n'; LK = { n: 0 };
  for (const c of C.slice(1)) if (on.has(c.k) && x + c.w <= max) { LK[c.k] = x; x += c.w; last = c.k; }
  const s = [...on].map(k => `#gh .k-${k}{cursor:default}`).join('') + Object.entries(LK).map(([k, l]) => `#gh .k-${k}{position:sticky;left:${l}px;z-index:3}#gb .k-${k}{position:sticky;left:${l}px;z-index:2}`).join('') + `#gh .k-${last},#gb .k-${last}{border-right-color:var(--mut)}`;
  if ($('lks').textContent !== s) $('lks').textContent = s;
}
function lockDialog() {
  const on = locked();
  dialog(`<h2>鎖定欄位</h2><p>左右捲動表格時，勾選的欄位會固定在左邊，而且不能拖動位置，其他欄位也不能移到它的另一側。「#」一律鎖定。</p><div class="cks">${C.slice(1).map(c => `<label><input type="checkbox" value="${esc(c.k)}"${on.has(c.k) ? ' checked' : ''}>${esc(c.n)}</label>`).join('')}</div>` + acts('儲存'), (a, f) => {
    for (const b of f.querySelectorAll('.cks input')) b.checked ? on.add(b.value) : on.delete(b.value);
    store.set('lock:' + pid, [...on]); if (view === 'gantt') setView(innerWidth < 600 ? 'grid' : 'both');
    paint(); hideF(); const no = C.filter(c => on.has(c.k) && !(c.k in LK)).map(c => `「${c.n}」`);
    if (no.length) toast(`表格目前不夠寬，${no.join('、')}暫時沒有鎖定；把表格拉寬後會自動鎖上。`);
  });
}
function setView(v) {
  view = v; store.set('view', v); $('split').className = 'v-' + v;
  for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.v === v);
  requestAnimationFrame(() => { if (C.length) { lock(); place(); } gantt(); $('cs').scrollTop = $('gs').scrollTop; });
}
function setZoom(z) {
  const left = $('cs').scrollLeft < 2, mid = org + ($('cs').scrollLeft + $('cs').clientWidth / 3) / px;
  zoom = z; store.set('zoom', z); $('zoomb').textContent = ZOOM[z][0] + ' ▾';
  gantt(); if (pid) $('cs').scrollLeft = left ? 0 : (mid - org) * px - $('cs').clientWidth / 3; // 停在開頭就留在開頭
}

/* ---------- 儲存格編輯：輸入框獨立於表格，別人的更新不會打斷輸入 ---------- */
const ed = $('ed'), dt = $('dt'), sl = $('sl');
const cdef = k => C.find(c => c.k === k) || cols().find(c => c.k === k);
const touch = matchMedia('(pointer:coarse)').matches;
function place() {
  const el = E?.el || ed;
  ed.classList.toggle('idle', E?.el !== ed); dt.hidden = E?.el !== dt; sl.hidden = E?.el !== sl;
  const i = !cur ? -1 : cur.id === '+' ? rows.length : rows.findIndex(r => r.id === cur.id), j = cur ? C.findIndex(c => c.k === cur.col) : -1;
  if (i < 0 || j < 0) { ed.style.left = ed.style.top = 0; if (E && cur && cur.id !== '+') stopEdit(); return; }
  let x = C.slice(0, j).reduce((a, c) => a + c.w, 0), w = C[j].w;
  if (cur.col in LK) x = Math.max(x, $('gs').scrollLeft + LK[cur.col]);
  if (cur.col === 'name') { const d = E && cur.id !== '+' ? R(cur.id).lv * 18 + 18 : 0; x += d; w = Math.max(120, w - d); }
  Object.assign(el.style, { left: x + 'px', top: i * RH + 'px', width: w + 'px' });
  el.setAttribute('aria-label', `${cdef(cur.col).n}，${cur.id === '+' ? '新任務' : T.get(cur.id)?.name ?? ''}`);
}
const focusCell = () => { if (cur && !E && !touch && !ro) ed.focus({ preventScroll: true }); };
function see() {
  const i = cur.id === '+' ? rows.length : rows.findIndex(r => r.id === cur.id), g = $('gs'), y = i * RH;
  if (i < 0) return;
  if (y < g.scrollTop) g.scrollTop = y; else if (y + RH > g.scrollTop + g.clientHeight - HH) g.scrollTop = y + RH - g.clientHeight + HH;
  const j = C.findIndex(c => c.k === cur.col), nm = cur.col === 'name'; if (j < 0) return;
  if (cur.col in LK) return; // 鎖定的欄位一直看得到
  const x = C.slice(0, j).reduce((a, c) => a + c.w, 0), st = C.slice(0, j).reduce((a, c) => a + (c.k in LK ? c.w : 0), 0);
  if (nm && x + C[j].w <= g.clientWidth) { g.scrollLeft = 0; return; }
  if (x - st < g.scrollLeft) g.scrollLeft = x - st; else if (x + C[j].w > g.scrollLeft + g.clientWidth) g.scrollLeft = x + C[j].w - g.clientWidth;
}
function pick(id, col, keep, still) { // still：在甘特圖上點選，畫面不要跳走
  const was = cur?.id;
  cur = { id, col: id === '+' ? 'name' : col };
  if (!keep) { sel = new Set(id === '+' ? [] : [id]); anchor = id; }
  if (pid) sch = Sched.run(T, F);
  paint(); see(); focusCell(); if (!keep && !still && was !== id) follow();
}
function startEdit(typed) {
  if (ro || !cur || E) return;
  const { id, col } = cur, c = cdef(col), r = id === '+' ? null : R(id);
  if (!c || col === 'n') { ed.value = ''; return; }
  if (col === 'wbs') { ed.value = ''; return toast('WBS 碼依階層與順序自動編號；用「升階」「降階」或拖曳任務就會跟著變。'); }
  if (r && held(r.t)) { ed.value = ''; return toast(HELD); }
  if (r?.sum && ['dur', 'start', 'end', 'pct'].includes(col)) { ed.value = ''; return toast('摘要任務的日期、工期與進度由子任務自動計算。'); }
  if (c.t === 'check') { ed.value = ''; return setX(id, c, !r.t.x?.[c.x]); }
  const raw = !r ? '' : c.x ? r.t.x?.[c.x] ?? '' : col === 'dur' ? r.dur : col === 'pct' ? r.pct : col === 'start' ? Sched.toS(r.ds) : col === 'end' ? Sched.toS(r.de) : text(r, c);
  let el = ed;
  if (c.t === 'date' && !typed) { el = dt; dt.value = raw; }
  else if (c.t === 'list') { el = sl; ed.value = ''; const o = [...c.opts]; if (raw && !o.includes(raw)) o.push(raw); sl.innerHTML = ['', ...o].map(v => `<option value="${esc(v)}"${v === raw ? ' selected' : ''}>${esc(v || '（無）')}</option>`).join(''); }
  else if (!typed) ed.value = raw;
  E = { id, col, el, was: typed ? null : el.value }; place(); el.focus({ preventScroll: true });
}
function stopEdit() { E = null; ed.value = ''; place(); }
function endEdit(save) {
  if (!E) return;
  const { id, col, el } = E, v = el.value;
  stopEdit();
  if (save) put(id, col, v.trim());
}
const setX = (id, c, v) => (T.get(id)?.x?.[c.x] ?? null) !== v && commit([{ op: 'up', id, d: { x: { [c.x]: v } } }]);
function put(id, col, v) {
  if (id === '+') { if (v) { let l = sch.rows.at(-1); if (l && held(l.t)) l = R(l.t.k); const p = l ? l.par : null; const nid = uid(); if (thin()) stay.add(nid); commit([{ op: 'set', id: nid, d: blank(v.slice(0, 300), p, lastOrd(p)) }]); } return; }
  const r = R(id), c = cdef(col); if (!r || !c) return;
  if (thin()) stay.add(id);
  const up = d => commit([{ op: 'up', id, d }]), num = s => parseFloat(s.normalize('NFKC').replace(/[,\s]/g, ''));
  if (c.x) {
    let x = v || null;
    if (x && ['num', 'pct'].includes(c.t) && !Number.isFinite(x = num(v))) return toast(`「${c.n}」請輸入數字${c.t === 'pct' ? '，例如 50 或 50%' : ''}。`);
    if (x && c.t === 'date' && !(x = Sched.parseDate(v))) return toast('日期請寫成 2027/1/5。');
    return setX(id, c, typeof x === 'string' ? x.slice(0, 2000) : x);
  }
  if (col === 'name') { if (v && v !== r.t.name) up({ name: v.slice(0, 300) }); }
  else if (col === 'dur') { const n = Math.round(num(v) * 2) / 2; if (!(n >= 0 && n <= 3650)) return toast('工期請輸入 0 到 3650 的天數，可以有半天（0.5），0 代表里程碑。'); if (n !== r.dur) up({ dur: n }); }
  else if (col === 'pct') { const n = Math.round(num(v)); if (!(n >= 0 && n <= 100)) return toast('進度請輸入 0 到 100。'); if (n !== r.pct) up({ pct: n }); }
  else if (col === 'preds') { const p = Sched.parsePreds(v, sch.rows); if (p.err) return toast(p.err); if (JSON.stringify(p.preds) !== JSON.stringify(r.t.preds || [])) up({ preds: p.preds }); }
  else {
    if (!v) { if (col === 'start' && r.t.start) up({ start: null, pm: null }); return; }
    const { s, pm } = Sched.parseWhen(v), n = Sched.toN(s); if (!s) return toast('日期請寫成 2027/1/5，也可以加「上午」或「下午」。');
    if (pm === null ? n === (col === 'start' ? r.ds : r.de) : false) return;
    if (col === 'start') setStart(id, n + (pm ? .5 : 0));
    else setEnd(id, n, pm === false);
  }
}
function step(di, dj) {
  if (!cur) return;
  let i = cur.id === '+' ? rows.length : rows.findIndex(r => r.id === cur.id), j = C.findIndex(c => c.k === cur.col) + dj;
  if (j >= C.length) { j = 1; i++; } if (j < 1) { j = dj ? 1 : j; }
  i = Math.max(0, Math.min(ro ? rows.length - 1 : rows.length, i + di));
  pick(rows[i]?.id || '+', C[Math.max(1, j)].k);
}
ed.addEventListener('compositionstart', () => { if (!E) startEdit(true); });
ed.addEventListener('input', () => { if (!E) startEdit(true); });
// Ctrl+Z／Ctrl+Y：專案頁任何地方都有效；正在打字時先復原文字
addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || !pid || ro || drag || $('dlg').open) return;
  const z = e.code === 'KeyZ' || e.key.toLowerCase() === 'z', y = e.code === 'KeyY' || e.key.toLowerCase() === 'y'; if (!z && !y) return;
  if (E) { if (E.el.value !== E.was) return; endEdit(false); }
  else if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target !== ed) return;
  e.preventDefault(); hide(); y || e.shiftKey ? A.redo() : A.undo(); focusCell();
});
function keys(e) {
  if (e.isComposing || e.keyCode === 229) return;
  const k = e.key, mod = e.ctrlKey || e.metaKey, stop = () => e.preventDefault();
  if (E) {
    if (k === 'Enter') { stop(); endEdit(true); draw(); C = cols(); rows = visible(); if (cur.id === '+') pick('+', 'name'); else step(1, 0); }
    else if (k === 'Tab') { stop(); const g = cur.id === '+'; endEdit(true); C = cols(); rows = visible(); if (g && rows.length) pick(rows.at(-1).id, 'dur'); else step(0, e.shiftKey ? -1 : 1); }
    else if (k === 'Escape') { stop(); endEdit(false); focusCell(); }
    return;
  }
  if (mod && !e.altKey) return; // 復原與重做由整頁的快速鍵處理
  if (e.altKey) { if (e.shiftKey && k === 'ArrowRight') { stop(); A.indent(); } else if (e.shiftKey && k === 'ArrowLeft') { stop(); A.outdent(); } return; }
  const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
  if (mv) { stop(); step(...mv); }
  else if (k === 'Tab' && cur) { const last = cur.id === '+'; if (!last) { stop(); step(0, e.shiftKey ? -1 : 1); } }
  else if (k === 'Enter' || k === 'F2') { stop(); startEdit(); }
  else if (k === 'Insert') { stop(); A.add(); }
  else if (k === 'Delete' && cur && cur.id !== '+' && !ro) {
    stop(); const c = cdef(cur.col);
    if (c.x) setX(cur.id, c, null); else if (cur.col === 'preds') put(cur.id, 'preds', ''); else if (cur.col === 'start') put(cur.id, 'start', ''); else if (cur.col === 'name' || cur.col === 'n') A.del();
  }
}
for (const el of [ed, dt, sl]) {
  el.addEventListener('keydown', keys);
  el.addEventListener('blur', () => setTimeout(() => { if (E?.el === el && document.activeElement !== el && document.hasFocus()) endEdit(true); }));
}
sl.addEventListener('change', () => { if (E?.el === sl) { endEdit(true); focusCell(); } });

$('gb').addEventListener('mousedown', e => { if (e.button === 0) e.preventDefault(); });
$('gb').addEventListener('click', e => {
  const row = e.target.closest('.r'), c = e.target.closest('.c'); if (!row || !c) return;
  const id = row.dataset.id, col = c.dataset.c, same = cur?.id === id && cur.col === (id === '+' ? 'name' : col);
  if (E) { endEdit(true); C = cols(); rows = visible(); }
  if (e.target.closest('.ins')) return insert(id, 1);
  if (e.target.closest('.hf')) { toggleHalf(id, col); return pick(id, col); }
  if (e.target.closest('.tg') && thin()) return toast(`現在會自動展開；按「${flt.size ? '清除篩選' : '顯示全部'}」後可以收合。`);
  if (e.target.closest('.tg')) { closed.has(id) ? closed.delete(id) : closed.add(id); store.set('c:' + pid, [...closed]); return paint(); }
  if (id !== '+' && !T.has(id)) return;
  if (id !== '+' && (e.shiftKey || e.ctrlKey || e.metaKey)) {
    if (e.shiftKey && anchor && anchor !== '+') { const a = rows.findIndex(r => r.id === anchor), b = rows.findIndex(r => r.id === id); sel = new Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1).map(r => r.id)); }
    else { sel.has(id) ? sel.delete(id) : sel.add(id); anchor = id; }
    return pick(id, col === 'n' ? 'name' : col, true);
  }
  if (touch && col === 'n' && id !== '+') { sel.has(id) ? sel.delete(id) : sel.add(id); return pick(id, 'name', true); }
  pick(id, col === 'n' ? 'name' : col); follow(); // 再點同一個任務也會移回來
  if (id === '+' || (same && col !== 'n') || cdef(col)?.t === 'check') startEdit();
});
$('gb').addEventListener('dblclick', e => { if (e.target.closest('.c') && !e.target.closest('.tg,.k-n,.hf') && !E && cdef(cur?.col)?.t !== 'check') startEdit(); });
/* 拖曳列編號：放在某列上半部＝插到它前面，下半部＝插到它後面 */
$('gb').addEventListener('pointerdown', e => {
  const c = e.target.closest('.k-n'), id = c?.parentNode.dataset.id;
  if (!c || ro || e.button || id === '+' || e.target.closest('.ins') || (e.pointerType === 'touch' && !sel.has(id))) return;
  const x0 = e.clientX, y0 = e.clientY; let last = e, list = null, to = null, tick = 0;
  const line = $('drop'), gs = $('gs');
  const aim = () => {
    const y = last.clientY - $('gb').getBoundingClientRect().top, k = Math.max(0, Math.min(rows.length, Math.floor(y / RH))), low = y - k * RH > RH / 2;
    let par = null, before = null, at = rows.length, lv = 0;
    if (y < 0) { before = rows[0].id; at = 0; }
    else if (k < rows.length) {
      const r = rows[k], next = rows[k + 1];
      if (!low) { par = r.par; before = r.id; at = k; lv = r.lv; }
      else if (next?.par === r.id) { par = r.id; before = next.id; at = k + 1; lv = next.lv; }
      else { const s = sibs(r.par); par = r.par; before = s[s.indexOf(r.id) + 1] ?? null; at = k + 1; lv = r.lv; }
    }
    let bad = false; for (let q = par; q; q = R(q).par) bad ||= list.includes(q); // 不能放進自己的子任務
    to = bad ? null : { par, before };
    line.hidden = bad; Object.assign(line.style, { top: at * RH - 2 + 'px', left: C.slice(0, C.findIndex(c => c.k === 'name')).reduce((s, c) => s + c.w, 0) + lv * 18 + 'px', width: Math.max(80, cdef('name').w - lv * 18) + 'px' });
  };
  const stop = () => { clearInterval(tick); line.hidden = true; $('gb').classList.remove('moving'); $('gb').querySelectorAll('.lift').forEach(n => n.classList.remove('lift')); removeEventListener('keydown', esc1, true); };
  const esc1 = k => { if (k.key === 'Escape' && list) { k.preventDefault(); k.stopPropagation(); to = null; stop(); } };
  track(e, m => {
    last = m;
    if (!list) {
      if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5 || !T.has(id)) return;
      if (thin()) return toast(`請先按「${flt.size ? '清除篩選' : '顯示全部'}」，再拖曳任務。`);
      if (E) { endEdit(true); C = cols(); rows = visible(); }
      list = sel.has(id) ? picked() : [id]; drag = { id };
      $('gb').classList.add('moving');
      const all = new Set(); const walk = k => { all.add(k); R(k).kids.forEach(walk); }; list.forEach(walk);
      for (const n of $('gb').children) n.classList.toggle('lift', all.has(n.dataset.id));
      addEventListener('keydown', esc1, true);
      tick = setInterval(() => { // 靠近上下緣時自動捲動
        const b = gs.getBoundingClientRect(), d = last.clientY < b.top + HH + 24 ? -14 : last.clientY > b.bottom - 36 ? 14 : 0;
        if (d && !line.hidden) { gs.scrollTop += d; aim(); }
      }, 40);
    }
    if ($('gb').classList.contains('moving')) aim();
  }, m => {
    if (!list) return;
    stop(); drag = null; dirty = false; skip = true; setTimeout(() => { skip = false; });
    const live = list.filter(k => T.has(k)), keep = sel.has(id) ? new Set(sel) : new Set([id]);
    if (to && m.type === 'pointerup' && live.length && (!to.par || T.has(to.par)) && (!to.before || T.has(to.before))) { moveTo(live, to.par, live.includes(to.before) ? after(to, live) : to.before); }
    if (T.has(id)) { sel = keep; pick(id, 'name', true); } else draw();
  });
});
/* 在列上按住左鍵拖曳：一次選多列（編號欄是搬移任務） */
$('gb').addEventListener('pointerdown', e => {
  const id = e.target.closest('.r')?.dataset.id, col = e.target.closest('.c')?.dataset.c;
  if (!id || id === '+' || !col || col === 'n' || e.button || e.pointerType !== 'mouse' || e.shiftKey || e.ctrlKey || e.metaKey || e.target.closest('button')) return;
  const gs = $('gs'); let on = false, last = e, tick = 0;
  const aim = () => {
    const a = rows.findIndex(r => r.id === id), k = Math.max(0, Math.min(rows.length - 1, Math.floor((last.clientY - $('gb').getBoundingClientRect().top) / RH)));
    if (a < 0 || (!on && k === a)) return;
    if (!on) { if (E) { endEdit(true); C = cols(); rows = visible(); } on = true; cur = { id, col }; anchor = id; place(); tick = setInterval(() => { const b = gs.getBoundingClientRect(), d = last.clientY < b.top + HH + 12 ? -14 : last.clientY > b.bottom - 24 ? 14 : 0; if (d) { gs.scrollTop += d; aim(); } }, 40); }
    sel = new Set(rows.slice(Math.min(a, k), Math.max(a, k) + 1).map(r => r.id));
    for (const n of $('gb').children) n.classList.toggle('on', sel.has(n.dataset.id));
  };
  track(e, m => { last = m; aim(); }, () => {
    clearInterval(tick); if (!on) return;
    skip = true; setTimeout(() => { skip = false; });
    for (const k of sel) if (!T.has(k)) sel.delete(k);
    T.has(id) ? pick(id, col, true) : draw();
  });
});
let skip = false; // 放開拖曳後的那一下 click 不算點選
const after = (to, live) => { const s = sibs(to.par); return s.slice(s.indexOf(to.before)).find(k => !live.includes(k)) ?? null; };
$('gb').addEventListener('click', e => { if (skip) e.stopImmediatePropagation(); }, true);

/* 選單：工具列下拉與右鍵共用 */
const menu = $('menu'); let from = null;
const hide = () => { menu.hidden = true; from?.setAttribute('aria-expanded', 'false'); from = null; };
const MENUS = {
  edit: [['above', '在上方插入任務'], ['below', '在下方插入任務', 'Insert'], ['wrap', '把選取的包成摘要任務'], null, ['milenew', '插入里程碑'], ['mile', '設為里程碑'], null, ['up', '上移'], ['down', '下移'], null, ['link', '依序連結選取的任務'], ['unlink', '移除前置作業'], null, ['del', '刪除任務']],
  proj: [['cal', '行事曆與工期'], ['imp', '匯入子任務'], ['style', '整體字體與顏色']],
  in: [['inp', '.xml 檔案'], ['inx', 'Excel 表格'], ['ind', 'PDF']],
  out: [['print', '列印'], ['pdf', 'PDF'], ['mpp', 'MS Project（.xml）']],
  zoom: Object.entries(ZOOM).map(([k, [n]]) => ['z-' + k, n]),
  gantt: [['g-crit', '要徑線'], ['g-multi', '多重要徑'], ['g-only', '只顯示要徑'], ['g-time', '時間（起訖日期）'], ['g-half', '上午／下午'], ['g-hol', '假日線'], ['g-now', '本日線'], ['g-row', '每列分隔線']],
  grid: [['g-wbs', 'WBS 碼欄位'], ['g-pct', '進度欄位'], null, ['g-lh', '橫格線'], ['g-lv', '直格線'], null, ['lock', '鎖定欄位']],
  row: [['above', '在上方插入任務'], ['below', '在下方插入任務', 'Insert'], null, ['milenew', '插入里程碑'], ['mile', '設為里程碑'], null, ['up', '上移'], ['down', '下移'], ['outdent', '升階', 'Alt+Shift+←'], ['indent', '降階', 'Alt+Shift+→'], null, ['fmt', '字體與顏色'], null, ['del', '刪除任務']]
};
function popup(name, x, y, btn) {
  const ml = marks().filter(r => !r.sum), un = ml.length && ml.every(r => r.mk);
  menu.innerHTML = MENUS[name].map(m => m ? `<button ${m[0].startsWith('g-') ? `role="menuitemcheckbox" aria-checked="${G[m[0].slice(2)]}"` : m[0].startsWith('z-') ? `role="menuitemradio" aria-checked="${m[0].slice(2) === zoom}"` : 'role="menuitem"'} data-m="${m[0]}">${m[0] === 'mile' && un ? '取消里程碑' : m[1]}${m[2] ? `<kbd>${m[2]}</kbd>` : ''}</button>` : '<hr>').join('');
  menu.hidden = false; from = btn || null; from?.setAttribute('aria-expanded', 'true');
  menu.style.left = Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8)) + 'px'; menu.style.top = Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8)) + 'px';
  menu.querySelector('button').focus({ preventScroll: true });
}
function setG(k) { // 甘特圖顯示選項：記在自己的瀏覽器
  G[k] = !G[k]; if (k === 'multi' && G.multi) G.crit = true; if (k === 'only') { stay.clear(); if (G.only) G.crit = true; } if (k === 'crit' && !G.crit) G.multi = G.only = false; // 多重要徑、只顯示要徑都要和要徑線一起開
  store.set('gopt', G); menu.querySelectorAll('[data-m^="g-"]').forEach(b => b.setAttribute('aria-checked', G[b.dataset.m.slice(2)]));
  const col = k === 'pct' || k === 'wbs', line = k === 'lh' || k === 'lv';
  if (col && !G[k]) { flt.delete(k); if (cur?.col === k) cur.col = 'name'; }
  if ((col || line) && view === 'gantt' && (line || G[k])) setView(innerWidth < 600 ? 'grid' : 'both');
  if (!col && !line && (G[k] || k === 'row') && k !== 'half' && view === 'grid') setView(innerWidth < 600 ? 'gantt' : 'both');
  setZoom(zoom); paint();
}
A.above = () => cur && cur.id !== '+' ? insert(cur.id, -1) : A.add();
A.below = () => A.add();
$('gb').addEventListener('contextmenu', e => {
  const id = e.target.closest('.r')?.dataset.id; if (ro || !id || id === '+' || drag) return;
  e.preventDefault(); if (E) { endEdit(true); C = cols(); rows = visible(); }
  if (!T.has(id)) return;
  pick(id, 'name', sel.has(id)); popup('row', e.clientX, e.clientY);
});
menu.onclick = e => { const k = e.target.closest('button')?.dataset.m; if (!k) return; if (k.startsWith('g-')) return setG(k.slice(2)); hide(); if (k.startsWith('z-')) setZoom(k.slice(2)); else A[k](); if (!E && !$('dlg').open) focusCell(); };
menu.onkeydown = e => {
  const b = [...menu.querySelectorAll('button')], i = b.indexOf(document.activeElement);
  if (e.key === 'Escape' || e.key === 'Tab') { hide(); focusCell(); } else if (e.key === 'ArrowDown') b[(i + 1) % b.length].focus(); else if (e.key === 'ArrowUp') b[(i + b.length - 1) % b.length].focus(); else return;
  e.preventDefault(); e.stopPropagation();
};
addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !from?.contains(e.target)) hide(); }, true);
$('gs').addEventListener('scroll', hide, { passive: true });

let skipH = false; // 放開拖曳後的那一下 click 不算點選
$('gh').addEventListener('click', e => {
  if (skipH) return;
  const q = e.target.closest('[data-flt]'); if (q) return filterBox(q.dataset.flt, q);
  const b = e.target.closest('[data-col]'); if (b) { if (E) endEdit(true); colDialog(b.dataset.col || null); }
});
$('gh').addEventListener('pointerdown', e => { // 拖曳欄位標題換位置
  const k = e.target.closest('[data-c]')?.dataset.c;
  if (!k || ro || e.button || e.pointerType === 'touch' || e.target.closest('i,[data-flt]') || C.findIndex(c => c.k === k) < 1) return;
  const x0 = e.clientX, gs = $('gs'), bar = $('cdrop'), [lo, hi] = room(k), fixed = locked().has(k); let on = false, to = -1, last = e, tick = 0;
  const aim = () => {
    const x = last.clientX - $('gb').getBoundingClientRect().left; let a = C.slice(0, 1).reduce((s, c) => s + c.w, 0); to = 0;
    for (const c of C.slice(1)) { if (to > hi || (to >= lo && x < a + c.w / 2)) break; a += c.w; to++; }
    bar.hidden = false; bar.style.left = a - 2 + 'px';
  };
  const stop = () => { clearInterval(tick); bar.hidden = true; document.body.classList.remove('dragc'); $('gh').querySelector('.lift')?.classList.remove('lift'); drag = null; dirty = false; removeEventListener('keydown', esc2, true); };
  const esc2 = q => { if (q.key === 'Escape') { q.preventDefault(); q.stopPropagation(); to = -1; stop(); } };
  track(e, m => {
    last = m;
    if (!on) {
      if (Math.abs(m.clientX - x0) < 5) return;
      if (fixed) { on = true; return toast(`「${cdef(k).n}」已鎖定，不能拖動。要移動請先到「表格顯示 → 鎖定欄位」取消勾選。`); }
      if (E) { endEdit(true); C = cols(); rows = visible(); }
      on = true; drag = { col: k }; hideF(); document.body.classList.add('dragc'); addEventListener('keydown', esc2, true);
      [...$('gh').children].find(n => n.dataset.c === k)?.classList.add('lift');
      tick = setInterval(() => { const b = gs.getBoundingClientRect(), d = last.clientX < b.left + C.reduce((s, c) => s + (c.k in LK ? c.w : 0), 0) + 20 ? -14 : last.clientX > b.right - 30 ? 14 : 0; if (d) { gs.scrollLeft += d; aim(); } }, 40);
    }
    if (drag) aim();
  }, m => {
    if (!on) return;
    skipH = true; setTimeout(() => { skipH = false; });
    const live = !!drag, i = C.slice(1).findIndex(c => c.k === k); stop();
    if (live && m.type === 'pointerup' && to >= 0) moveCol(k, to > i ? to - 1 : to);
    draw();
  });
});
/* 篩選小視窗：文字與選項用包含或勾選，日期與數字用範圍 */
const fx = $('fx'); let fkey = null;
const hideF = () => { fx.hidden = true; fkey = null; };
function filterBox(k, btn) {
  if (fkey === k) return hideF();
  if (E) endEdit(true); hide();
  const c = cdef(k), f = flt.get(k) || {}, date = c.t === 'date', num = ['num', 'pct'].includes(c.t) || k === 'dur' || k === 'pct', i = C.findIndex(x => x.k === k), [lo, hi] = room(k); fkey = k;
  const vals = date || num || ['name', 'preds', 'wbs'].includes(k) ? [] : [...new Set(sch.rows.map(r => fval(r, c)))].sort((a, b) => (a === NONE) - (b === NONE) || a.localeCompare(b, 'zh-Hant')).slice(0, 300);
  const rng = v => v == null ? '' : date ? Sched.toS(v) : v, ty = date ? 'date' : 'number';
  fx.setAttribute('aria-label', `篩選「${c.n}」`);
  fx.innerHTML = `<b>${esc(c.n)}</b>` + (date || num ? `<label>${date ? '從' : '最小'}<input data-f="lo" type="${ty}" step="any" value="${rng(f.lo)}"></label><label>${date ? '到' : '最大'}<input data-f="hi" type="${ty}" step="any" value="${rng(f.hi)}"></label>`
    : c.t === 'check' ? '' : `<label>${k === 'wbs' ? 'WBS 碼（連同下層，例如 1.2）' : '包含文字'}<input data-f="q" value="${esc(f.q || '')}" autocomplete="off"></label>`)
    + (vals.length ? `<div class="vals">${vals.map(v => `<label><input type="checkbox" value="${esc(v)}"${!f.vals || f.vals.has(v) ? ' checked' : ''}>${esc(v)}</label>`).join('')}</div>` : '')
    + `<div class="fa"><button data-f="off">清除</button>${ro || i < 1 ? '' : `<button data-f="l"${i - 1 > lo ? '' : ' disabled'}>← 左移欄位</button><button data-f="r"${i - 1 < hi ? '' : ' disabled'}>右移欄位 →</button>`}</div>`;
  fx.hidden = false; const q = btn.getBoundingClientRect();
  fx.style.left = Math.max(8, Math.min(q.left - 8, innerWidth - fx.offsetWidth - 8)) + 'px'; fx.style.top = Math.max(8, Math.min(q.bottom + 8, innerHeight - fx.offsetHeight - 8)) + 'px';
  fx.querySelector('input')?.focus();
}
fx.oninput = () => {
  const c = cdef(fkey), v = n => fx.querySelector(`[data-f="${n}"]`)?.value.trim() || '', n = s => s === '' ? null : c.t === 'date' ? Sched.toN(s) : +s;
  const b = [...fx.querySelectorAll('.vals input')], on = b.filter(x => x.checked), f = { q: v('q'), lo: n(v('lo')), hi: n(v('hi')), vals: on.length === b.length ? null : new Set(on.map(x => x.value)) };
  f.q || f.lo != null || f.hi != null || f.vals ? flt.set(fkey, f) : flt.delete(fkey);
  stay.clear(); paint();
};
fx.onclick = e => {
  const a = e.target.dataset?.f, k = fkey; if (e.target.tagName !== 'BUTTON') return;
  hideF(); if (a === 'off') { flt.delete(k); stay.clear(); paint(); } else moveCol(k, C.findIndex(c => c.k === k) - 1 + (a === 'l' ? -1 : 1));
  focusCell();
};
fx.onkeydown = e => { if (e.key === 'Escape' || e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); hideF(); focusCell(); } };
$('fbar').querySelector('button').onclick = () => { flt.clear(); stay.clear(); G.only = false; hideF(); paint(); focusCell(); };
addEventListener('pointerdown', e => { if (!fx.hidden && !fx.contains(e.target) && !e.target.closest('[data-flt]')) hideF(); }, true);
$('gh').addEventListener('pointerdown', e => {
  if (e.target.tagName !== 'I') return;
  const k = e.target.parentNode.dataset.c, w0 = cdef(k).w, x0 = e.clientX; e.preventDefault();
  track(e, m => { widths[k] = Math.max(44, Math.min(700, w0 + m.clientX - x0)); paint(); }, () => store.set('w', widths));
});
function track(e, mv, up) {
  const id = e.pointerId, m = x => { if (x.pointerId === id) mv(x); };
  const u = x => { if (x.pointerId !== id) return; removeEventListener('pointermove', m); removeEventListener('pointerup', u); removeEventListener('pointercancel', u); up(x); };
  addEventListener('pointermove', m); addEventListener('pointerup', u); addEventListener('pointercancel', u);
}
$('sash').addEventListener('pointerdown', e => { e.preventDefault(); const l = $('split').getBoundingClientRect(); track(e, m => { $('gs').style.width = Math.max(15, Math.min(85, (m.clientX - l.left) / l.width * 100)) + '%'; }, () => { store.set('sash', $('gs').style.width); if (C.length) { lock(); place(); } gantt(); }); });
$('gs').addEventListener('scroll', () => { $('cs').scrollTop = $('gs').scrollTop; if (cur && cur.col in LK) place(); }, { passive: true });
$('cs').addEventListener('scroll', () => { $('gs').scrollTop = $('cs').scrollTop; }, { passive: true });

/* ---------- 甘特圖 ---------- */
let org = Sched.today() - 14, end = org + 60, px = 28, once = false;
const X = n => (n - org) * px;
const goto = n => { $('cs').scrollLeft = X(n) - $('cs').clientWidth / 4; };
const fol = $('fol').firstChild; fol.checked = store.get('follow', false); // 甘特圖跟隨：選到任務就移到它的開始日
function follow() { const r = fol.checked && view !== 'grid' && R(cur?.id); if (r) goto(r.ds); }
fol.onchange = () => { store.set('follow', fol.checked); if (fol.checked && view === 'grid' && innerWidth >= 600) setView('both'); follow(); };
// x：日期換算位置，u：一天的寬度，k：縮放（匯出 PDF 時用）
const box = (r, x = X, u = px, k = 1) => r.mk ? { a: x(r.de) + u / 2 - 8 * k, b: x(r.de) + u / 2 + 8 * k, c: x(r.de) + u / 2 } : { a: x(r.x0), b: Math.max(x(r.x0) + 4 * k, x(r.x1)), c: x(r.x0) + 6 * k };
const tag = r => r.t.name + (G.time ? '　' + when(r) : '');
function wire(p, s, ty, y1, y2, rh = RH, k = 1) {
  const x1 = ty[0] === 'F' ? p.b : p.a, x2 = ty[1] === 'F' ? s.b : s.a, dn = y2 > y1, mid = y2 + (dn ? -rh / 2 : rh / 2);
  if (ty === 'FS') {
    if (s.c >= x1 + 2 * k) return `M${x1} ${y1}H${s.c}V${y2 + (dn ? -10 : 10) * k}`;
    return `M${x1} ${y1}h${8 * k}V${mid}H${x2 - 12 * k}V${y2}H${x2 - k}`;
  }
  if (ty === 'SS') return `M${x1} ${y1}H${Math.min(x1, x2) - 12 * k}V${y2}H${x2 - k}`;
  if (ty === 'FF') return `M${x1} ${y1}H${Math.max(x1, x2) + 12 * k}V${y2}H${x2 + k}`;
  return `M${x1} ${y1}h${-8 * k}V${mid}H${x2 + 12 * k}V${y2}H${x2 + k}`;
}
// 甘特圖從哪天畫起：最早開始日所在的刻度往前空兩格（日、週、月、季、年）
function lead(n) {
  if (zoom === 'd') return n - 2;
  if (zoom === 'w') return n - (Sched.dow(n) + 6) % 7 - 14;
  const d = new Date(n * 864e5), Y = d.getUTCFullYear(), M = d.getUTCMonth();
  return (zoom === 'm' ? Date.UTC(Y, M - 2) : zoom === 'q' ? Date.UTC(Y, M - M % 3 - 6) : Date.UTC(Y - 2, 0)) / 864e5;
}
function gantt() {
  const tall = G.half && zoom === 'd'; HH = tall ? 66 : 48; $('split').style.setProperty('--hh', HH + 'px');
  if (!pid || !F || view === 'grid' || drag) return;
  const cal = sch.cal, crit = G.crit && sch.rows.length ? Sched.critical(sch, G.multi) : null;
  const cs = $('cs'), old = org, opx = px, td = Sched.today();
  px = tall ? 44 : ZOOM[zoom][1]; const far = px < 5, wide = zoom === 'q' ? 3 : 6; // far：月、季、年；上排只寫年
  let lo = sch.rows.length ? Infinity : Sched.toN(F.start) ?? td, hi = sch.rows.length ? -Infinity : lo;
  for (const r of sch.rows) { lo = Math.min(lo, r.ds); hi = Math.max(hi, r.de); }
  lo = lead(lo);
  hi = Math.max(hi + Math.ceil((G.time ? 440 : 260) / px), lo + Math.ceil(cs.clientWidth / px) + 1);
  org = lo; end = hi;
  const W = (end - org) * px, H = Math.max((rows.length + (ro ? 0 : 1)) * RH, cs.clientHeight - HH - 1);
  let h1 = '', h2 = '', bg = '', shade = '', prev = '';
  for (let n = org; n < end; n++) {
    const d = new Date(n * 864e5), D = d.getUTCDate(), M = d.getUTCMonth() + 1, Y = d.getUTCFullYear(), x = X(n), w = Sched.dow(n);
    const big = far ? `${Y} 年` : `${Y} 年 ${M} 月`;
    if (big !== prev) { if (n > org || ((far ? Date.UTC(Y + 1, 0) : Date.UTC(Y, M)) / 864e5 - n) * px > (far ? 70 : 110)) h1 += `<text x="${x + 6}" y="17">${big}</text>`; if (n > org) h1 += `<path class="g" d="M${x + .5} 0V24"/>`; prev = big; }
    if (zoom === 'd') {
      h2 += `<text class="d${n === td ? ' nw' : cal.name(n) ? ' hd' : ''}" x="${x + px / 2}" y="40"><title>星期${WD[w]}${cal.name(n) ? '，' + esc(cal.name(n)) : ''}</title>${D}</text>`;
      if (tall) { h2 += `<text class="d ap" x="${x + px / 4}" y="58">上</text><text class="d ap" x="${x + px * .75}" y="58">下</text><path class="g" d="M${x + .5} 24V65"/>`; bg += `<path class="g mid" d="M${x + px / 2} 0V${H}"/>`; }
    }
    else if (zoom === 'w' && w === 1) { h2 += `<text class="d" x="${x + 35}" y="40">${M}/${D}</text>`; bg += `<path class="g" d="M${x + .5} 0V${H}"/>`; }
    else if (zoom === 'm' && D === 1) { h2 += `<text class="d" x="${x + 50}" y="40">${M} 月</text>`; bg += `<path class="g" d="M${x + .5} 0V${H}"/>`; }
    else if ((zoom === 'q' || zoom === 'y') && (n === org || (D === 1 && (M - 1) % wide === 0))) { // 季：第 1–4 季；年：上、下半年
      const k = Math.floor((M - 1) / wide), stop = (Date.UTC(Y, (k + 1) * wide) / 864e5 - n) * px;
      if (stop > 50) h2 += `<text class="d" x="${x + stop / 2}" y="40">${zoom === 'q' ? `第 ${k + 1} 季` : k ? '下半年' : '上半年'}</text>`;
      if (n > org) bg += `<path class="g" d="M${x + .5} 0V${H}"/>`;
    }
    if (!far && cal.off(n)) shade += `<rect class="offd" x="${x}" width="${px}" height="${H}"/>`;
  }
  if (G.hol && px > 2) for (const [a, b] of cal.runs(org, end, far ? cal.name : cal.off)) shade += `<path class="hv" d="M${X(a) + .5} 0V${H}M${X(b) + .5} 0V${H}"/>`;
  bg = shade + bg;
  $('ch').innerHTML = `<svg width="${W}" height="${HH - 1}">${h1}<path class="g" d="M0 24.5H${W}"/>${h2}</svg>`;
  const at = new Map(rows.map((r, i) => [r.id, i])), Yc = i => i * RH + RH / 2;
  let bars = '', wires = '';
  rows.forEach((r, i) => {
    const b = box(r), y = i * RH, w = b.b - b.a, s = sel.has(r.id), K = lookOf(r, F.style);
    if (s) bg += `<rect class="hl" y="${y}" width="${W}" height="${RH - 1}"/>`;
    if (G.row) bg += `<path class="g" d="M0 ${y + RH - .5}H${W}" stroke-opacity=".6"/>`;
    const hot = crit?.on.has(r.id), tip = `<title>${esc(r.t.name)}${hot ? '（要徑）' : ''}\n${show(r.ds)}${G.half ? r.sp : ''} – ${show(r.de)}${G.half ? r.ep : ''}，${r.dur} 天，${r.pct}%</title>`;
    const paint = (p, c) => c && !hot ? ` style="${p}:${c}"` : '';
    const shape = r.sum ? `<path${paint('fill', K.g)} d="M${b.a} ${y + 11}H${b.b}V${y + 24}L${b.b - Math.min(6, w / 2)} ${y + 18}H${b.a + Math.min(6, w / 2)}L${b.a} ${y + 24}Z"/>`
      : r.mk ? `<path${paint('fill', K.g)} d="M${b.c} ${y + 9}l9 9l-9 9l-9-9Z"/>`
      : `<rect class="bg"${paint('fill', K.g)} x="${b.a}" y="${y + 8}" width="${w}" height="20" rx="2"/><rect class="pg"${paint('fill', K.dk)} x="${b.a}" y="${y + 8}" width="${w * r.pct / 100}" height="20" rx="2"/>${G.hol ? cal.runs(r.x0, r.x1, n => !cal.work(n)).filter(([a, z]) => (z - a) * px > 5).map(([a, z]) => `<rect class="gp" x="${X(a)}" y="${y + 8}" width="${(z - a) * px}" height="20"/><path class="gd"${paint('stroke', K.dk)} d="M${X(a)} ${y + 18}H${X(z)}"/>`).join('') : ''}<rect class="rz" x="${b.b - 6}" y="${y + 6}" width="9" height="24"/>`;
    bars += `<g class="b${r.sum ? ' s' : r.mk ? ' m' : ''}${s ? ' sel' : ''}${hot ? ' crit' : ''}" data-id="${esc(r.id)}">${tip}${shape}<circle class="lk" cx="${b.b + 9}" cy="${y + 18}" r="5"/><text style="${K.c ? `fill:${K.c};` : ''}${K.own && K.b ? 'font-weight:600;' : ''}${K.i ? 'font-style:italic' : ''}" x="${b.b + 20}" y="${y + 23}">${esc(tag(r))}</text></g>`;
    for (const l of r.t.preds || []) if (at.has(l.id)) {
      const j = at.get(l.id), d = wire(box(rows[j]), b, l.type || 'FS', Yc(j), Yc(i));
      wires += `<path class="wh" data-f="${esc(l.id)}" data-t="${esc(r.id)}" d="${d}"><title>${esc(rows[j].t.name)} → ${esc(r.t.name)}，點一下編輯</title></path><path class="w${crit?.links.has(l.id + '>' + r.id) ? ' crit' : ''}" d="${d}" marker-end="url(#mk${crit?.links.has(l.id + '>' + r.id) ? 'c' : ''})"/>`;
    }
  });
  $('cb').innerHTML = `<svg width="${W}" height="${H}"><defs>${['mk', 'mkc'].map(i => `<marker id="${i}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8Z"/></marker>`).join('')}</defs>${bg}<path class="now"${G.now ? '' : ' visibility="hidden"'} d="M${X(td) + px / 2} 0V${H}"/>${wires}${bars}</svg>`;
  if (!once && loaded) { once = true; if (sch.rows.length) cs.scrollLeft = 0; else goto(td); }
  else if (old !== org && opx === px) cs.scrollLeft += (old - org) * px;
  if (view === 'both') cs.scrollTop = $('gs').scrollTop;
}
$('cb').addEventListener('click', e => { const w = e.target.closest('.wh'); if (w && !ro) linkDialog(w.dataset.f, w.dataset.t); });
$('cb').addEventListener('pointerdown', e => {
  const g = e.target.closest('.b'); if (!g || e.button) return;
  if (E) endEdit(true);
  const id = g.dataset.id, r = R(id); if (!r) return;
  const mode = e.target.classList.contains('lk') ? 'link' : e.target.classList.contains('rz') ? 'size' : 'move';
  const u = G.half && zoom === 'd' ? .5 : 1, snap = d => Math.round(d / px / u) * u, x0 = e.clientX, sx = $('cs').scrollLeft; let dx = 0; // 顯示上午下午時以半天為單位拖曳
  const done = () => { drag = null; if (dirty) { dirty = false; } };
  if (ro || (mode === 'move' && r.sum) || (e.pointerType === 'touch' && !sel.has(id))) { track(e, m => { dx = Math.max(dx, Math.abs(m.clientX - x0)); }, m => { if (dx < 5 && m.type === 'pointerup') pick(id, 'name', false, true); }); return; }
  e.preventDefault(); drag = { id };
  const svg = $('cb').firstChild, pt = m => { const q = svg.getBoundingClientRect(); return [m.clientX - q.left, m.clientY - q.top]; };
  let tmp;
  track(e, m => {
    dx = m.clientX - x0 + $('cs').scrollLeft - sx;
    if (mode === 'link') { if (!tmp) { tmp = document.createElementNS('http://www.w3.org/2000/svg', 'path'); tmp.setAttribute('class', 'tmp'); svg.append(tmp); } const [x, y] = pt(m), c = e.target; tmp.setAttribute('d', `M${c.getAttribute('cx')} ${c.getAttribute('cy')}L${x} ${y}`); }
    else if (mode === 'move') g.setAttribute('transform', `translate(${snap(dx) * px} 0)`);
    else g.querySelector('.bg').setAttribute('width', Math.max(px * u, box(r).b - box(r).a + snap(dx) * px));
  }, m => {
    done();
    const days = snap(dx), from = r.ms ? r.ds : r.S;
    if (m.type === 'pointercancel') return draw();
    if (mode === 'link') {
      const [, y] = pt(m), q = svg.getBoundingClientRect(), t = m.clientY >= q.top && m.clientX >= q.left && m.clientX <= q.right ? rows[Math.floor(y / RH)] : null;
      if (t && t.id !== id && T.has(id)) { const p = T.get(t.id).preds || []; if (p.some(l => l.id === id)) toast('這兩個任務已經有引線。'); else commit([{ op: 'up', id: t.id, d: { preds: [...p, plain(id)] } }]); }
    } else if (days && T.has(id)) {
      if (mode === 'move') setStart(id, days > 0 ? sch.cal.next(from + days) : from + days);
      else commit([{ op: 'up', id, d: { dur: Math.max(u, sch.cal.count(r.S, r.E + days)) } }]);
    }
    pick(id, 'name', false, true);
  });
});
addEventListener('resize', () => { if (innerWidth < 600 && view === 'both') setView('grid'); else draw(); });

/* ---------- 匯出：列印、PDF、MS Project ---------- */
async function saveFile(f, name) {
  const a = document.createElement('a'), u = URL.createObjectURL(f);
  a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  return `已下載 ${name}`;
}
const fileName = ext => `${F.name.replace(/[\\/:*?"<>|]/g, '_')}_${Sched.toS(Sched.today()).replaceAll('-', '')}.${ext}`;
async function projectFile() { // 全部任務都匯出，不受收合與篩選影響
  if (!sch.rows.length) return toast('這個專案還沒有任務。');
  const x = cols(true).filter(c => c.x), miss = x.slice(30).map(c => c.n);
  try {
    const xml = toProject(Sched, sch, F, x.map(c => ({ n: c.n, get: r => c.t === 'check' ? (r.t.x?.[c.x] ? '是' : '') : text(r, c) })));
    const m = await saveFile(new Blob([xml], { type: 'application/xml' }), fileName('xml'));
    toast(m + (miss.length ? `。自訂欄位最多 30 個，沒有帶入：${miss.join('、')}` : ''));
  } catch (e) { console.error(e); toast('沒有下載，可以再按一次。'); }
}
function outDialog(paperOut) {
  const list = visible(), all = cols(), t = totals([[pid, { sum: null }]]), top = sch.rows.filter(r => r.par === null), w = top.reduce((a, r) => a + r.w, 0);
  const range = top.length ? `${show(Math.min(...top.map(r => r.ds)))} – ${show(Math.max(...top.map(r => r.de)))}` : t.range, by = new Map(sch.by), cal = sch.cal, name = F.name;
  const d = {
    style: F.style, title: name, sub: `${folders.get(F.folder)?.name || ''}　${range}`, prog: `　進度 ${w ? Math.round(top.reduce((a, r) => a + r.wp, 0) / w) : 0}%`, date: show(Sched.today()), today: Sched.today(),
    rows: list, cols: all, cal, box, wire, when, crit: sch.rows.length ? Sched.critical(sch, G.multi) : null,
    text: (r, c) => c.t === 'check' ? (r.t.x?.[c.x] ? '✓' : '') : c.k === 'preds' ? Sched.fmtPreds(r.t, by) : (c.k === 'name' && r.mk && !r.sum ? '◆ ' : '') + String(text(r, c))
  };
  const o = { mode: view, paper: store.get('paper', 'A4'), portrait: false, keys: new Set(), crit: G.crit, time: G.time, hol: G.hol, now: G.now, lh: G.lh, lv: G.lv, row: G.row, head: store.get('phead', true), from: null, to: null };
  const sums = sch.rows.filter(r => r.sum), last = r => { let i = sch.rows.indexOf(r); while (sch.rows[i + 1]?.lv > r.lv) i++; return sch.rows[i].n; }, iso = n => Sched.toS(n);
  const pickSum = (id, n, all) => `<select id="${id}" aria-label="${n}"><option value="">${all}</option><option value="*" hidden>自訂</option>${sums.map(r => `<option value="${esc(r.id)}">${'\u3000'.repeat(r.lv)}${r.n}. ${esc(r.t.name)}</option>`).join('')}</select>`;
  const tick = (k, n, on = o[k]) => `<label><input type="checkbox" data-g="${k}"${on ? ' checked' : ''}>${n}</label>`;
  const radio = (n, L, v) => `<div class="opt" role="radiogroup" aria-label="${n}">${L.map(([k, l]) => `<label><input type="radio" name="${n}" value="${k}"${k === v ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  dialog(`<div class="pdf"><div class="side"><h2>${paperOut ? '列印' : '匯出 PDF'}</h2><h3>內容</h3>${radio('內容', [['grid', '表格'], ['gantt', '甘特圖'], ['both', '表格＋甘特圖']], o.mode)}
    <h3>紙張</h3><div class="two">${radio('紙張', [['A4', 'A4'], ['A3', 'A3']], o.paper)}${radio('方向', [['l', '橫向'], ['p', '直向']], 'l')}</div>
    <h3>輸出列</h3>${pickSum('or', '依摘要任務選擇輸出列', '全部')}<div class="two"><input id="r0" type="number" min="1" placeholder="第幾列" aria-label="從第幾列"><i>到</i><input id="r1" type="number" min="1" placeholder="第幾列" aria-label="到第幾列"></div>
    <div id="pq"><h3>甘特圖日期</h3>${pickSum('od', '依摘要任務選擇日期', '全部')}<div class="two"><input id="d0" type="date" aria-label="開始日期"><i>到</i><input id="d1" type="date" aria-label="結束日期"></div></div>
    <details class="fold" id="pc"><summary>表格欄位</summary><div class="cks">${all.filter(c => !['name', 'dur', 'start', 'end'].includes(c.k)).map(c => `<label><input type="checkbox" value="${esc(c.k)}">${esc(c.n)}</label>`).join('')}</div></details>
    <details class="fold"><summary>顯示項目</summary><div class="cks">${tick('head', '整體進度')}${tick('grid', '格線', o.lh || o.lv || o.row)}<span id="pg">${[['crit', '要徑線'], ['time', '時間'], ['hol', '假日線'], ['now', '本日線']].map(x => tick(...x)).join('')}</span></div></details>
    ${thin() ? '<p class="mut">目前有篩選，只印出符合條件的任務。</p>' : list.length < sch.rows.length ? '<p class="mut">收合起來的子任務不會印出。</p>' : ''}
    <div class="act"><p id="pm" role="status"></p><button value="x" formnovalidate>關閉</button><button class="pri" value="ok">${paperOut ? '列印' : '下載 PDF'}</button></div></div>
    <div id="pv" tabindex="0" aria-label="預覽"></div></div>`, () => { if (!busy) paperOut ? print() : save(); return false; });
  const dlg = $('dlg'), form = dlg.firstChild; dlg.classList.add('wide');
  let pages = [], urls = [], busy = false, closed = false;
  const drop = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };
  dlg.addEventListener('close', () => { closed = true; dlg.classList.remove('wide'); drop(); $('prn')?.remove(); }, { once: true });
  const ends = () => { // 讀取輸出列與日期；填錯就回傳要給使用者看的話
    const v = k => $(k).value, r0 = +v('r0') || 1, r1 = +v('r1') || Infinity, D = k => Sched.toN(v(k)), bad = n => n !== null && (n < 10957 || n > 47846); // 2000–2100 年
    o.from = D('d0'); o.to = D('d1'); o.part = !!(v('r0') || v('r1')); d.rows = list.filter(r => r.n >= r0 && r.n <= r1);
    if (r0 > r1) return '輸出列的開始不能大於結束。';
    if (r0 > Math.max(1, sch.rows.length)) return `這個專案只有 ${sch.rows.length} 列。`;
    if (o.mode !== 'grid' && (bad(o.from) || bad(o.to))) return '日期的年份不對，請重新輸入。';
    return o.mode !== 'grid' && o.from !== null && o.to !== null && o.from > o.to ? '結束日期不能早於開始日期。' : '';
  };
  const draw = () => {
    const err = ends(); $('pc').hidden = o.mode === 'gantt'; $('pq').hidden = $('pg').hidden = o.mode === 'grid';
    if (!busy) form.querySelector('.act .pri').disabled = !!err; $('pm').classList.toggle('err', !!err); if (err) return $('pm').textContent = err;
    drop(); pages = makePages(d, o); urls = pages.map(svgUrl);
    $('pm').textContent = `共 ${pages.length} 頁`;
    $('pv').innerHTML = urls.map((u, i) => `<img src="${u}" alt="第 ${i + 1} 頁預覽" width="${pages[i].mw}" height="${pages[i].mh}">`).join(''); $('pv').scrollTop = 0;
  };
  const preset = () => { o.keys = new Set(o.mode === 'both' ? ['n', 'wbs', 'name', 'dur', 'start', 'end'] : all.map(c => c.k)); form.querySelectorAll('#pc input').forEach(i => { i.checked = o.keys.has(i.value); }); };
  form.onchange = e => {
    const { name: n, value: v, type } = e.target;
    const id = e.target.id, r = sch.by.get(v);
    if (id === 'or') { $('r0').value = r ? r.n : ''; $('r1').value = r ? last(r) : ''; }
    else if (id === 'od') { $('d0').value = r ? iso(r.ds) : ''; $('d1').value = r ? iso(r.de) : ''; }
    else if (/^[rd][01]$/.test(id)) { const k = id[0]; $(k === 'r' ? 'or' : 'od').value = $(k + 0).value || $(k + 1).value ? '*' : ''; }
    else if (e.target.dataset.g === 'grid') o.lh = o.lv = o.row = e.target.checked;
    else if (e.target.dataset.g) { o[e.target.dataset.g] = e.target.checked; if (e.target.dataset.g === 'head') store.set('phead', o.head); }
    else if (type === 'checkbox') e.target.checked ? o.keys.add(v) : o.keys.delete(v); // 任務名稱、工期、開始、完成固定輸出，不列在這裡
    else if (n === '內容') { o.mode = v; preset(); } else if (n === '紙張') { o.paper = v; store.set('paper', v); } else o.portrait = v === 'p';
    draw();
  };
  form.onkeydown = e => { if (e.key === 'Enter' && e.target.matches('.two input')) { e.preventDefault(); e.target.blur(); e.target.focus(); } }; // 按 Enter 只更新預覽，不直接下載
  async function print() { // 只印預覽的那幾頁；紙張大小跟著選項
    $('prn')?.remove(); let went = false; const { mw, mh } = pages[0], q = document.createElement('div'); q.id = 'prn';
    q.innerHTML = `<style>@page{size:${mw}mm ${mh}mm;margin:0}</style>` + urls.map(u => `<div style="width:${mw}mm;height:${mh - .3}mm"><img src="${u}" alt="" style="width:${mw}mm"></div>`).join('');
    document.body.append(q); await Promise.all([...q.querySelectorAll('img')].map(i => i.decode())); if (closed || !q.isConnected) return;
    addEventListener('beforeprint', () => { went = true; }, { once: true }); addEventListener('afterprint', () => q.remove(), { once: true });
    window.print(); setTimeout(() => { if (!went && !closed) { q.remove(); $('pm').textContent = '這裡無法開啟列印，請改用「匯出 → PDF」下載後再列印。'; } }, 1500);
  }
  async function save() {
    busy = true; const b = form.querySelector('.act .pri'); b.disabled = true;
    try {
      const f = await toPdf(pages, name, (i, n) => { $('pm').textContent = `正在製作第 ${i} / ${n} 頁…`; }); if (closed) return;
      $('pm').textContent = await saveFile(f, fileName('pdf'));
    } catch (x) { console.error(x); if (!closed) $('pm').textContent = '這個瀏覽器無法製作 PDF，請更新瀏覽器或改用 Chrome、Edge。'; }
    busy = false; b.disabled = false;
  }
  preset(); draw(); form.querySelector('.opt :checked').focus();
}

/* ---------- 工具列 ---------- */
$('bar').addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
$('bar').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (E) { endEdit(true); C = cols(); rows = visible(); }
  if (b.dataset.menu) { const o = from === b; hide(); if (!o) { const q = b.getBoundingClientRect(); popup(b.dataset.menu, q.left, q.bottom + 4, b); } return; }
  hide();
  if (b.dataset.v) setView(b.dataset.v); else A[b.dataset.a]();
  if (!E && !$('dlg').open) focusCell();
});
$('sample').onclick = () => {
  const L = [['規劃', 0, 0], ['需求訪談', 1, 3], ['規格確認', 1, 2, 2], ['製作', 0, 0], ['設計', 1, 4, 3], ['開發', 1, 8, 5], ['測試', 1, 4, 6, 'SS', 5], ['上線', 0, 0, 7]], ids = L.map(uid);
  const P = { 1: 0, 2: 0, 4: 3, 5: 3, 6: 3 };
  commit(L.map(([name, , dur, p, type = 'FS', lag = 0], i) => ({ op: 'set', id: ids[i], d: { ...blank(name, i in P ? ids[P[i]] : null, (i + 1) * 1024), dur, preds: p ? [{ id: ids[p - 1], type, lag }] : [] } })));
  once = false;
};

/* ---------- 總覽與資料夾頁 ---------- */
const same = (a, b) => a === b || (a && b && typeof a === 'object' && typeof b === 'object' && Object.keys({ ...a, ...b }).every(k => same(a[k], b[k])));
const who = (id, P = people) => P.get(id)?.name || '已離開的成員';
const to = (k, id, w = ws.id) => `${k}-${id}${w === me ? '' : '~' + w}`; // 網址：別人的環境會加上 ~環境
const canDel = d => !cut && (role === 'admin' || !!d.folder && d.by === me); // 管理者，或專案的擁有者：可編輯、可刪除
let cut = false; // 同步中斷後一律唯讀
const inFolder = (id, P = projects) => [...P].filter(([, p]) => p.folder === id);
const newest = L => L.sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
function totals(L) { // 多個專案合計：起訖與依工期加權的進度
  const S = L.map(([, p]) => p.sum).filter(s => s?.n), w = S.reduce((a, s) => a + s.w, 0);
  const ds = S.map(s => s.ds).filter(Boolean).sort()[0], de = S.map(s => s.de).filter(Boolean).sort().at(-1);
  return { n: S.reduce((a, s) => a + s.n, 0), range: ds ? `${ds.replaceAll('-', '/')} – ${de.replaceAll('-', '/')}` : '尚未排程', pct: w ? Math.round(S.reduce((a, s) => a + s.wp, 0) / w) : 0 };
}
function line(href, d, info, t, del, quit) {
  return `<div class="f"><a href="${esc(href)}"><div><b>${esc(d.name)}</b><span>${esc(info)}</span></div><span>${esc(t.range)}</span><span class="pb"><i style="--p:${t.pct}%"></i>${t.pct}%</span></a>${quit ? `<button data-quit="${esc(quit)}" aria-label="離開 ${esc(d.name)}">離開</button>` : ''}${del && !d.folder ? `<button data-share="${esc(del)}" aria-label="分享 ${esc(d.name)}">分享</button>` : ''}${del ? `<button data-del="${esc(del)}" aria-label="刪除 ${esc(d.name)}">刪除</button>` : ''}</div>`;
}
function home() {
  const wait = '<p class="mut">正在載入…</p>', over = !gid, own = spaces.get(me);
  $('mine').hidden = !over || !own; $('shared').hidden = !over; $('flist').hidden = over && !own;
  if (gid) {
    if (!projects) { $('flist').innerHTML = wait; return; }
    const L = newest(inFolder(gid));
    $('flist').innerHTML = L.map(([id, p]) => line('#' + to('p', id), p, `${p.sum?.n || 0} 個任務，${who(p.by)}建立`, totals([[id, p]]), canDel(p) && id)).join('') || '<p class="mut">這個資料夾還沒有專案。輸入名稱建立第一個。</p>';
    return;
  }
  if (own) $('flist').innerHTML = !own.folders || !own.projects ? wait : newest([...own.folders]).map(([id, f]) => { const L = inFolder(id, own.projects); return line('#' + to('f', id, me), f, `${L.length} 個專案`, totals(L), !cut && id); }).join('') || '<p class="mut">還沒有資料夾。先建立資料夾，再進去建立專案。</p>';
  const others = [...spaces.values()].filter(s => s !== own);
  $('slist').innerHTML = others.some(s => !s.folders || !s.projects) ? wait : newest(others.flatMap(s => [...s.folders].map(([id, f]) => [id, f, s]))).map(([id, f, s]) => {
    const L = inFolder(id, s.projects); return line('#' + to('f', id, s.sp.id), f, `${L.length} 個專案，${who(s.sp.id, s.people) === '已離開的成員' ? s.sp.name : who(s.sp.id, s.people)}分享`, totals(L), null, `${s.sp.id}/${id}`);
  }).join('') || '<p class="mut">還沒有人分享資料夾給你。拿到邀請碼後，按「輸入邀請碼」加入。</p>';
}
$('nf').onsubmit = async e => {
  e.preventDefault();
  const name = $('nfname').value.trim(), id = uid(), n = fails, g = gid;
  if (ro) return; if (!name) return $('nfname').focus();
  const d = { name, by: me, at: Date.now() }, path = (g ? 'projects/' : 'folders/') + id, r = db.doc(path), M = g ? projects : folders;
  if (g) Object.assign(d, { folder: g, start: Sched.toS(Sched.today()), skip: true, ext: true, hol: [], gov: { on: true }, cols: {}, sum: null });
  await send(path, () => r.set(d));
  if (fails > n) return;
  $('nfname').value = ''; M.set(id, d); location.hash = to(g ? 'p' : 'f', id);
};
$('nimp').onclick = e => { const b = e.currentTarget, o = from === b; hide(); if (!o) { const q = b.getBoundingClientRect(); popup('in', q.left, q.bottom + 4, b); } };
$('slist').onclick = e => {
  const q = e.target.dataset.quit; if (!q) return;
  const [w, f] = q.split('/'), s = spaces.get(w), n = s.folders.size, all = s.sp.role === 'admin';
  dialog(`<h2>離開「${esc(s.folders.get(f).name)}」？</h2><p>${all && n > 1 ? `你是${esc(s.sp.name)}的管理者，離開後，對方的 ${n} 個資料夾都會從你的清單消失。` : '這個資料夾會從你的清單消失。'}對方的資料不會被刪除。之後要再進來，需要對方當天的邀請碼。</p>` + acts('離開'), () => {
    if (pend.size) { toast('還有修改正在儲存，請稍後再試。'); return false; }
    Store.quit(s.sp, f).then(() => location.reload(), () => toast('沒有完成，請再試一次。'));
  });
};
$('flist').onclick = e => {
  if (e.target.dataset.share) return share(e.target.dataset.share);
  const id = e.target.dataset.del; if (!id) return;
  if (!gid) {
    if (inFolder(id).length) return toast('資料夾裡還有專案，請先進去刪除專案。');
    return dialog(`<h2>刪除資料夾「${esc(folders.get(id).name)}」？</h2><p>刪除後無法復原，已加入的成員也會失去使用權。</p>` + acts('刪除'), () => { const A = at; send('folders/' + id, () => A.dropFolder(id)); });
  }
  dialog(`<h2>刪除專案「${esc(projects.get(id).name)}」？</h2><p>裡面的任務會一起永久刪除，所有成員都看不到，而且無法復原。</p>` + acts('永久刪除'), () => { wipe(id); });
};
async function wipe(id) {
  try {
    const D = db, c = D.collection(`projects/${id}/tasks`);
    await send('projects/' + id, () => D.doc('projects/' + id).update({ gone: true })); // 先標記，匯入它的專案才不會跟著清空
    for (;;) { const s = await attempt(() => c.limit(300).get()); if (!s.docs.length) break; const n = fails; await Promise.all(s.docs.map(d => send(`projects/${id}/tasks/${d.id}`, () => D.doc(`projects/${id}/tasks/${d.id}`).delete()))); if (fails > n) return; }
    await send('projects/' + id, () => D.doc('projects/' + id).delete());
  } catch { toast('刪除沒有完成，請再試一次。'); }
}
// 點名稱直接改名：專案只有擁有者能改，資料夾只有管理者能改
const tn = $('tn'); let tk = null; // 正在改名的頁面網址
const canName = () => !cut && (pid ? !!F && F.by === me && canDel(F) : !!gid && role === 'admin');
function rename() {
  if (!canName() || tk) return;
  if (E) endEdit(true);
  tk = location.hash; tn.value = $('title').textContent; tn.setAttribute('aria-label', pid ? '專案名稱' : '資料夾名稱'); tn.hidden = false; $('title').hidden = true; tn.focus(); tn.select();
}
function named1(save) {
  if (!tk) return;
  const here = tk === location.hash, name = tn.value.trim(); tk = null; tn.hidden = true; $('title').hidden = false;
  if (!save || !here || !name || name === $('title').textContent || !canName()) return;
  if (pid) { if (commit([{ op: 'up', id: '@', d: { name } }])) $('title').textContent = name; }
  else { const D = db, path = 'folders/' + gid; send(path, () => D.doc(path).update({ name })); $('title').textContent = name; }
}
$('title').onclick = rename;
$('title').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); rename(); } };
tn.onblur = () => named1(true);
tn.onkeydown = e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); named1(e.key === 'Enter'); if (pid) focusCell(); } };
$('back').onclick = () => { location.hash = pid ? to('f', F.folder) : 'home'; };

let timer;
const slow = () => { clearTimeout(timer); timer = setTimeout(() => note('還連不上資料，畫面可能不是最新的；連線恢復後會自動更新。'), 10000); };
const fresh = s => { if (!s.metadata.fromCache) { clearTimeout(timer); note(''); } };
const dead = () => { clearTimeout(timer); note('同步已中斷，或你的使用權已被移除。請重新整理頁面。'); cut = true; route(); status('未同步'); };

// 把畫面指到某個環境的資料
function use(id) { const s = spaces.get(id); ws = s.sp; at = s.at; db = at.db; role = ws.role; people = s.people; folders = s.folders; projects = s.projects; }
const nameable = on => { const t = $('title'); t.classList.toggle('can', on); if (on) { t.tabIndex = 0; t.title = '點一下可以改名'; } else { t.removeAttribute('tabindex'); t.removeAttribute('title'); } };
function route() {
  if (tk && tk !== location.hash) named1(false);
  if (!spaces.size) return;
  const m = /^#([fp])-([a-z0-9]+)(?:~([A-Za-z0-9]+))?$/.exec(location.hash), id = m?.[1] === 'p' ? m[2] : null, base = spaces.has(me) ? me : [...spaces.keys()][0];
  if (m?.[3] && !spaces.has(m[3])) { location.hash = 'home'; return toast('這個資料夾沒有分享給你，或使用權已被移除。'); }
  const w = m?.[3] || base;
  if (id !== pid || w !== ws?.id) {
    if (E) endEdit(true);
    if (rolling) rollup();
    for (const k of [...subs.keys()]) unsub(k);
    off?.(); off = null; G.only = false; srv = new Map(); T = new Map(); sch = Sched.run(T, {}); loaded = false; once = false; undo = []; redo = []; sel.clear(); cur = null; F = null; flt.clear(); stay.clear(); hideF(); hideC(); hide();
    use(w); pid = id; closed = new Set(store.get('c:' + id, []));
  }
  if (!m) { // 總覽不必等所有資料到齊
    gid = null; $('nimp').hidden = true; ro = cut; document.body.classList.toggle('ro', ro);
    $('home').hidden = false; $('proj').hidden = true; for (const k of ['back', 'share', 'own', 'wkd']) $(k).hidden = true; nameable(false);
    $('nf').hidden = cut || !spaces.has(me); $('title').textContent = '專案進度管理系統'; $('nflabel').textContent = '建立資料夾'; $('nfname').placeholder = '例如：行銷部';
    document.body.classList.add('over'); status(cut ? '未同步' : ''); return home();
  }
  document.body.classList.remove('over');
  if (!folders || !projects) return;
  if (pid && !projects.has(pid)) { off?.(); off = null; pid = null; location.hash = 'home'; return toast('這個專案不存在或已被刪除。'); }
  const g = m?.[1] === 'f' ? m[2] : null;
  if (g && !folders.has(g)) { gid = null; location.hash = 'home'; return toast('這個資料夾不存在或已被刪除。'); }
  if (g !== gid) $('nfname').value = '';
  gid = g;
  $('home').hidden = !!pid; $('proj').hidden = !pid; $('back').hidden = !pid && !gid; $('nf').hidden = cut; $('nimp').hidden = !gid; $('share').hidden = cut || !gid || role !== 'admin';
  const doc = pid ? projects.get(pid) : gid ? folders.get(gid) : null;
  ro = cut || !!(pid && !canDel(doc)); document.body.classList.toggle('ro', ro);
  if (ro && E) stopEdit();
  nameable(!cut && !!doc && (pid ? doc.by === me && canDel(doc) : role === 'admin')); $('wkd').hidden = !pid;
  $('own').hidden = !pid || !ro || cut; $('own').textContent = pid ? `這是${who(doc.by)}的專案，你只能檢視。` : '';
  status(cut ? '未同步' : '');
  $('back').textContent = pid ? '← ' + (folders.get(projects.get(pid).folder)?.name || '總覽') : '← 總覽';
  if (!pid) {
    $('title').textContent = folders.get(gid).name; $('nflabel').textContent = '建立專案'; $('nfname').placeholder = '例如：新產品上市';
    return home();
  }
  if (!pend.has('projects/' + pid)) F = projects.get(pid);
  if (!off) {
    slow(); setView(view); setZoom(zoom);
    const mine = pid;
    off = db.collection(`projects/${mine}/tasks`).onSnapshot(s => {
      if (pid !== mine) return;
      const N = new Map(s.docs.map(d => [d.id, d.data()]));
      if (loaded) for (const [k, d] of N) if (!pend.has(tpath(k)) && !same(T.get(k), d)) flash.add(k);
      srv = N; loaded ||= !s.metadata.fromCache; fresh(s); reconcile();
    }, dead);
  }
  draw();
}
addEventListener('hashchange', route);
addEventListener('beforeunload', e => { if (rolling) rollup(); if (pend.size) e.preventDefault(); });

/* ---------- 登入、環境、邀請碼與成員 ---------- */
// 資料庫最新內容；尚未存完的項目先顯示本機版本，存完再以資料庫為準
function rebuild(w) {
  const s = spaces.get(w); if (!s) return;
  const keep = (k, old) => s.raw[k] && new Map([...s.raw[k]].map(([id, d]) => [id, w === ws.id && pend.has(k + '/' + id) && old?.get(id) || d]));
  s.folders = keep('folders', s.folders); s.projects = keep('projects', s.projects);
  if (w === ws.id) { folders = s.folders; projects = s.projects; route(); } else if (!pid && !gid) home();
  if (pid && F) links();
}
function got(w, k, s) {
  const o = spaces.get(w); if (!o || s.metadata.fromCache && !o.raw[k]) return; // 等伺服器確認過才判定有沒有資料
  o.raw[k] = new Map(s.docs.map(d => [d.id, d.data()])); fresh(s); rebuild(w);
}
function named(w, s) {
  const o = spaces.get(w); if (!o) return;
  o.people = new Map(s.docs.map(d => [d.id, d.data()])); if (w === ws.id) people = o.people;
  $('acct').textContent = myName() || '我的帳號'; if (w === ws.id) route(); else if (!pid && !gid) home();
}
const myName = () => [spaces.get(me), ...spaces.values()].map(s => s?.people.get(me)?.name).find(Boolean);
// 別人的環境中斷（多半是使用權被移除）時，只收掉那一部分，自己的專案照常使用
function lost(w) {
  if (!spaces.has(w)) return; // 同一個環境的幾個同步會各自回報一次
  if (w === me || spaces.size === 1) return dead();
  const here = w === ws.id; if (here) { if (E) stopEdit(); clearTimeout(rolling); rolling = 0; }
  spaces.delete(w); note('有分享給你的資料夾已中斷同步，可能是使用權被移除。重新整理頁面可更新清單。');
  if (here && location.hash !== '#home') location.hash = 'home'; else route();
}
function enter(s) {
  who0 = s; me = s.uid; spaces.clear(); ws = null; pid = gid = null;
  for (const sp of s.spaces) spaces.set(sp.id, { sp, at: Store.at(sp.id), people: new Map(), folders: null, projects: null, raw: { folders: null, projects: null } });
  $('gate').hidden = true; $('top').hidden = false; $('noown').hidden = s.google; $('nowhy').textContent = spaces.has(me) ? '你的專案目前只記在這台裝置。' : '想建立自己的專案，或換裝置也能登入？';
  route(); slow();
  for (const [w, o] of spaces) o.at.watch(o.sp, { people: s => named(w, s), folders: s => got(w, 'folders', s), projects: s => got(w, 'projects', s) }, () => lost(w));
}
// 加入新的資料夾後重新載入，讓它一起開始同步
function goTo(w, folder) {
  if (pend.size) return toast('已加入。還有修改正在儲存，稍後重新整理就會看到。');
  history.replaceState(null, '', location.pathname + location.search + '#' + to('f', folder, w)); location.reload();
}
const why = x => ({ bad_code: '邀請碼不正確，或已經過期。邀請碼每天更換，請向對方要今天的。',
  google_used: '這個 Google 帳號已經在別處使用過。請先登出，改用 Google 登入，再輸入邀請碼加入。',
  'auth/popup-closed-by-user': 'Google 登入視窗已關閉，還沒有登入。', 'auth/cancelled-popup-request': 'Google 登入視窗已關閉，還沒有登入。',
  'auth/popup-blocked': '瀏覽器擋下了 Google 登入視窗。請允許這個網站開啟彈出視窗，再按一次。',
  'auth/operation-not-allowed': 'Google 登入還沒有啟用，請先用邀請碼進入。', 'auth/configuration-not-found': 'Google 登入還沒有啟用，請先用邀請碼進入。',
  'auth/unauthorized-domain': '這個網址還沒有獲准使用 Google 登入，請通知管理者。' })[x?.code] || '現在連不上，請稍後再試。';
const cleanCode = v => v.trim().toLowerCase();

$('ggl').onclick = async () => {
  $('ggl').disabled = true; $('gmsg').textContent = '請在 Google 視窗中選擇帳號…';
  try { enter(await Store.google([])); } catch (x) { console.error(x); $('gmsg').textContent = why(x); }
  $('ggl').disabled = false;
};
$('gf').onsubmit = async e => {
  e.preventDefault(); const name = $('gname').value.trim(), code = cleanCode($('gcode').value); if (!name || !code) return;
  const b = $('gf').querySelector('.pri'); b.disabled = true; $('gmsg').textContent = '正在確認邀請碼…';
  try { const r = await Store.join(code, name), s = await Store.init(); me = s.uid; history.replaceState(null, '', '#' + to('f', r.folder, r.ws)); enter(s); }
  catch (x) { console.error(x); $('gmsg').textContent = why(x); $('gcode').select(); }
  b.disabled = false;
};
$('joinb').onclick = () => {
  dialog(`<h2>加入別人的資料夾</h2><p>輸入對方今天的邀請碼。加入後可以查看那個資料夾裡的專案，也能在裡面開立自己的專案。</p>
    <label>邀請碼<input id="jc" required maxlength="20" autocomplete="off" autocapitalize="none" spellcheck="false"></label><p id="je" class="bad" role="alert"></p>` + acts('加入'), () => {
    const b = $('dlg').querySelector('.pri'); b.disabled = true; $('je').textContent = '';
    Store.join(cleanCode($('jc').value), myName() || who0.name || '成員').then(r => { $('dlg').close(); if (spaces.get(r.ws)?.folders?.has(r.folder)) { location.hash = to('f', r.folder, r.ws); toast('你已經加入這個資料夾。'); } else goTo(r.ws, r.folder); }, x => { b.disabled = false; if ($('je')) $('je').textContent = why(x); });
    return false;
  });
};
async function share(f) {
  const name = folders.get(f).name, A = at; let code, mem;
  try { [code, mem] = await attempt(() => Promise.all([A.code(f), A.members(f)])); } catch (x) { console.error(x); return toast(x?.code === 'permission-denied' ? '無法產生邀請碼，請確認這台裝置的日期與時間正確。' : '無法讀取邀請碼，請再試一次。'); }
  dialog(`<h2>分享資料夾「${esc(name)}」</h2><p>今天的邀請碼：</p><output id="sc">${esc(code)}</output>
    <p>對方只看得到這個資料夾裡的專案，看不到你的其他資料夾。邀請碼今晚 12 點（台灣時間）失效，已加入的人不受影響。</p>
    <h3>已加入的成員</h3>${mem.map(m => `<div class="mem"><span>${esc(who(m))}</span><button type="button" data-kick="${esc(m)}">移除</button></div>`).join('') || '<p class="mut">還沒有人加入。</p>'}
    <div class="act"><button type="button" id="sn">換一組</button><span class="gap"></span><button value="x">關閉</button><button type="button" class="pri" id="sy">複製網址與邀請碼</button></div>`, () => {});
  const renew = async () => { code = await A.code(f, true); if ($('sc')) $('sc').textContent = code; };
  $('sn').onclick = async () => { $('sn').disabled = true; try { await renew(); toast('已換新的邀請碼，舊的立即失效。'); } catch { toast('沒有更換，請再試一次。'); } if ($('sn')) $('sn').disabled = false; };
  $('sy').onclick = async () => { try { await navigator.clipboard.writeText(`專案進度管理系統：${location.origin + location.pathname}\n資料夾「${name}」今天的邀請碼：${code}`); toast('已複製，可以貼給對方。'); } catch { toast('瀏覽器不允許複製，請手動選取邀請碼。'); } };
  confirmKick(async id => { await A.kick(f, id); try { await renew(); toast('已移除，今天的邀請碼也已更換。'); } catch { toast('已移除，但邀請碼沒有更換，請按「換一組」。'); } });
}
// 按兩次才會移除
const confirmKick = fn => $('dlg').querySelectorAll('[data-kick]').forEach(b => b.onclick = async () => {
  if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定移除'; return; }
  b.disabled = true; try { await fn(b.dataset.kick); b.parentNode.remove(); } catch { b.disabled = false; toast('移除失敗，請再試一次。'); }
});
$('share').onclick = () => share(gid);
const linkGoogle = async () => {
  if (pend.size) return toast('還有修改正在儲存，請稍後再試。');
  $('link').disabled = true;
  try { await Store.google(who0.spaces); location.reload(); } catch (x) { console.error(x); toast(why(x)); }
  $('link').disabled = false;
};
$('link').onclick = linkGoogle;
$('acct').onclick = async () => {
  let mem = []; const guest = !who0.google, own = spaces.get(me), boss = guest && !!own;
  if (own) try { mem = await own.at.admins(); } catch { return toast('讀取成員資料失敗，請再試一次。'); }
  dialog(`<h2>我的帳號</h2><p class="mut">${guest ? '目前用邀請碼進入，身分只記在這台裝置。按總覽頁的「連結 Google 帳號」，換裝置也能登入。' : '已用 Google 帳號登入。'}</p>
    <label>名字<input id="an" required maxlength="40" value="${esc(myName() || '')}"></label>` +
    (mem.length > 1 ? `<h3>我的專案的管理者</h3><p class="mut">管理者看得到你所有的資料夾，也能編輯所有專案。</p>` +
      mem.map(m => `<div class="mem"><span>${esc(who(m, own.people))}</span>${m === me ? '你' : `<button type="button" data-kick="${esc(m)}">移除</button>`}</div>`).join('') : '') +
    acts('儲存', '<button value="out" formnovalidate>登出</button>'), k => {
    if (k === 'out') {
      if (pend.size) { toast('還有修改正在儲存，請稍後再試。'); return false; }
      if (boss) { toast('請先按總覽頁的「連結 Google 帳號」再登出，否則會無法再進入你的專案。'); return false; }
      const b = $('dlg').querySelector('[value=out]');
      if (guest && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定登出'; toast('之後要再進來，需要對方當天的邀請碼，而且會被視為新成員。'); return false; }
      (async () => {
        if (guest) for (const s of who0.spaces) await Store.quit(s);
        await Store.leave(); history.replaceState(null, '', location.pathname + location.search); location.reload();
      })().catch(() => toast('沒有完成，請再試一次。'));
      return;
    }
    const name = $('an').value.trim(); if (!name) return false;
    if (name !== myName()) send('people/' + me, () => Store.rename(name, who0.spaces));
  });
  confirmKick(async id => { await own.at.dropAdmin(id); toast('已移除。'); });
};
/* ---------- 新版本檢查 ---------- */
const VER = document.querySelector('meta[name=version]').content;
async function check(boot) {
  try {
    const r = await fetch('version.txt', { cache: 'no-store' }), v = (await r.text()).trim();
    if (!r.ok || !/^\d+$/.test(v) || v <= VER) return;
    let tried = null; try { tried = sessionStorage.getItem('ps:upd'); sessionStorage.setItem('ps:upd', v); } catch { tried = v; }
    if (boot && tried !== v) return location.reload(); // 剛開啟、還沒輸入東西，直接換新版；同一版只試一次
    $('upd').hidden = false;
  } catch {} // 離線時略過
}
$('upd').querySelector('button').onclick = () => { if (E) endEdit(true); if (pend.size) return toast('還有修改正在儲存，請稍後再更新。'); location.reload(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
setInterval(check, 300000);
check(true);

async function start() {
  $('gs').style.width = store.get('sash', '52%');
  try {
    const s = await Store.init();
    if (s.spaces.length) return enter(s);
    $('gmsg').textContent = '選擇一種方式進入。'; $('gfields').hidden = false;
  } catch (e) { console.error(e); $('gmsg').textContent = e.code === 'no_config' ? '這個網站還沒有設定 Firebase，請看 README 的設定步驟。' : '連不上資料庫，請檢查網路後重新整理。'; }
}
start();
}
