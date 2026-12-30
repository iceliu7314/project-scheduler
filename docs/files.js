// 把 Excel、CSV、PDF 檔案讀成表格（每格都是文字）。檔案只在瀏覽器裡讀，不會上傳。
// 結果 rows：[[文字…]…]，rows.no 是每一列在檔案裡的列號，用來告訴使用者哪一列有問題
import { parseXml, kids, kid, readTable, tidy, roleOf, day, days, fail } from './import.js?v=20261230080153';

const MAXROW = 5000;

/* ---------- Excel（.xlsx）：壓縮檔裡的 XML ---------- */
async function unzip(buf) {
  const v = new DataView(buf), b = new Uint8Array(buf), F = new Map(); let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw Error('zip');
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n--;) {
    if (v.getUint32(p, true) !== 0x02014b50) throw Error('zip');
    const l = v.getUint16(p + 28, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + l));
    F.set(name.replace(/^\//, '').toLowerCase(), { way: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), full: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) });
    p += 46 + l + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async name => {
    const f = F.get(name.replace(/^\//, '').toLowerCase()); if (!f) return null; if (f.full > 2e8) throw fail('這個 Excel 檔太大，請只留下要匯入的工作表再試。');
    const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), d = b.subarray(s, s + f.size);
    if (f.way !== 0 && f.way !== 8) throw Error('zip');
    return new TextDecoder().decode(f.way ? await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer() : d);
  };
}
const DATE = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
function kindOf(id, code) { // 儲存格格式 → d 日期、p 百分比、數字是小數位數
  if (code === undefined) return DATE.has(id) ? 'd' : id === 9 || id === 10 ? 'p' : id === 2 || id === 4 ? 2 : null;
  const c = code.split(';')[0].replace(/"[^"]*"|\\.|_.|\*.|\[[^\]]*\]/g, ''); if (/[yd]/i.test(c) || (/m/i.test(c) && !/[hs]/i.test(c))) return 'd';
  if (c.includes('%')) return 'p'; const m = /^[#,]*0\.(0+)$/.exec(c.trim()); return m ? m[1].length : null;
}
const num = n => String(+n.toPrecision(12));
function shown(v, k, d1904) {
  const n = Number(v); if (v === '' || !Number.isFinite(n)) return v;
  if (k === 'd' && n >= 1 && n < 2958466) {
    const m = Math.round((n + (d1904 ? 1462 : 0)) * 1440), d = new Date((Math.floor(m / 1440) - 25569) * 864e5), t = m % 1440, z = x => String(x).padStart(2, '0');
    return `${d.getUTCFullYear()}/${z(d.getUTCMonth() + 1)}/${z(d.getUTCDate())}` + (t ? ` ${z(Math.floor(t / 60))}:${z(t % 60)}` : '');
  }
  return k === 'p' ? num(n * 100) + '%' : typeof k === 'number' ? n.toFixed(k) : num(n);
}
const colOf = r => { let n = 0; for (const c of r) { const k = c.charCodeAt(0) - 64; if (k < 1 || k > 26) break; n = n * 26 + k; } return n - 1; };
export async function readXlsx(buf) { // → [{ name, rows }]，不含隱藏與空白的工作表
  let get; try { get = await unzip(buf); } catch (e) { throw e.say ? e : fail('這個 Excel 檔不完整，請重新另存一次。'); }
  const xml = async p => { const s = await get(p); return s ? parseXml(s) : null; };
  let wb; try { wb = kid(await xml('xl/workbook.xml'), 'workbook'); } catch { /* 下面統一說明 */ }
  if (!wb) throw fail('這不是 Excel 檔（.xlsx）。');
  const [rel, sst, sty] = await Promise.all(['xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml', 'xl/styles.xml'].map(xml));
  const path = new Map(kids(kid(rel, 'Relationships'), 'Relationship').map(r => [r.a('Id'), r.a('Target')])), d1904 = /^(1|true)$/.test(kid(wb, 'workbookPr')?.a('date1904') || '');
  const str = e => e.c.map(k => k.n === 't' ? k.t : k.n === 'r' ? kids(k, 't').map(t => t.t).join('') : '').join(''), S = kids(kid(sst, 'sst'), 'si').map(str);
  const ss = kid(sty, 'styleSheet'), codes = new Map(kids(kid(ss, 'numFmts'), 'numFmt').map(f => [+f.a('numFmtId'), f.a('formatCode')]));
  const X = kids(kid(ss, 'cellXfs'), 'xf').map(x => ({ k: kindOf(+x.a('numFmtId'), codes.get(+x.a('numFmtId'))), in: +kid(x, 'alignment')?.a('indent') || 0 })), out = [];
  for (const s of kids(kid(wb, 'sheets'), 'sheet')) {
    if (/hidden/i.test(s.a('state') || '')) continue; const t = path.get(s.a('id')); if (!t) continue;
    const doc = kid(await xml(t.startsWith('/') ? t : 'xl/' + t.replace(/^\.\//, '')), 'worksheet'); if (!doc) continue; // 圖表工作表沒有表格
    const rows = [], no = [], lv = []; let r0 = 0;
    for (const r of kids(kid(doc, 'sheetData'), 'row')) {
      r0 = +r.a('r') || r0 + 1; const L = []; let j = -1;
      for (const c of r.c) {
        const ref = c.a('r'); j = ref ? colOf(ref) : j + 1; if (j < 0 || j > 199) continue;
        const ty = c.a('t'), v = kid(c, 'v')?.t ?? '', x = X[+c.a('s') || 0]; let q = ty === 's' ? S[+v] ?? '' : ty === 'inlineStr' ? str(kid(c, 'is') || { c: [] }) : ty === 'e' ? '' : ty === 'b' ? (v === '1' ? '是' : '') : ty === 'str' ? v : ty === 'd' ? v.replace('T', ' ') : shown(v, x?.k, d1904);
        if (q.trim() && x?.in && ty !== 'n') q = ' '.repeat(x.in) + q; L[j] = q;
      }
      if (!L.some(q => q?.trim())) continue; rows.push(L); no.push(r0); lv.push(+r.a('outlineLevel') || 0); if (rows.length >= MAXROW) break;
    }
    const T = tidy(rows); if (!T.length) continue; T.no = no; T.lv = lv; out.push({ name: s.a('name') || '工作表', rows: T });
  }
  if (!out.length) throw fail('這個 Excel 檔裡沒有資料。');
  return out;
}

export function readCsv(buf) {
  let s; try { s = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { s = new TextDecoder('big5').decode(buf); }
  const h = s.split('\n', 1)[0], sep = ['\t', ';', ','].find(c => h.split(c).length > 2) || ',';
  return [{ name: 'CSV', rows: readTable(s, sep) }];
}

/* ---------- PDF：文字和它的座標 → 表格 ---------- */
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export async function readPdf(lib, buf, more = {}, tell) {
  let doc; try { doc = await lib.getDocument({ data: new Uint8Array(buf), ...more }).promise; } catch (e) { throw fail(e?.name === 'PasswordException' ? '這個 PDF 有密碼，請先另存成沒有密碼的檔案。' : '這個 PDF 檔打不開，可能不完整。'); }
  try {
    const P = [], n = Math.min(doc.numPages, 200);
    for (let k = 1; k <= n; k++) {
      tell?.(k, n); const pg = await doc.getPage(k), V = pg.getViewport({ scale: 1 }).transform, items = [];
      for (const t of (await pg.getTextContent()).items) {
        if (!t.str?.trim()) continue; const m = mul(V, t.transform), h = Math.hypot(m[2], m[3]); if (Math.abs(m[1]) > Math.abs(m[0]) * .1 || m[0] <= 0) continue; // 只看橫排
        items.push({ s: t.str, x: m[4], y: m[5] - h * .35, w: t.width, h });
      }
      P.push({ items, edges: head(lines(items)) ? await edges(lib, pg, V) : [] }); pg.cleanup();
    }
    return pdfTable(P);
  } finally { doc.destroy(); }
}
async function edges(lib, pg, V) { // 格線：直線與方框的四邊，用來分欄、分列
  const o = await pg.getOperatorList(), O = lib.OPS, E = [], st = []; let m = V;
  o.fnArray.forEach((f, i) => {
    const a = o.argsArray[i];
    if (f === O.save) st.push(m); else if (f === O.restore) m = st.pop() || V; else if (f === O.transform) m = mul(m, a);
    else if (f === O.paintFormXObjectBegin) { st.push(m); if (a?.[0]) m = mul(m, a[0]); } else if (f === O.paintFormXObjectEnd) m = st.pop() || V;
    else if (f === O.constructPath && a?.[2]) {
      const b = a[2], X = [b[0], b[2]].flatMap(x => [b[1], b[3]].map(y => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]])), xs = X.map(p => p[0]), ys = X.map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
      if (y1 - y0 >= 5) for (const x of [Math.min(...xs), Math.max(...xs)]) if (Number.isFinite(x)) E.push({ x, y0, y1 });
      const x0 = Math.min(...xs), x1 = Math.max(...xs); if (x1 - x0 >= 15) for (const y of [y0, y1]) if (Number.isFinite(y)) E.push({ y, x0, x1 });
    }
  });
  return E;
}
const join = L => { let s = '', e = null; for (const t of L) { s += (e !== null && t.x - e > t.h * .25 && !/\s$/.test(s) ? ' ' : '') + t.s; e = t.x + t.w; } return s; };
function lines(items) {
  const L = [];
  for (const t of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const l = L.at(-1); if (l && t.y - l.y < Math.max(t.h, l.h) * .32) { if (!l.t.some(q => q.s === t.s && Math.abs(q.x - t.x) < 1.5)) l.t.push(t); } else L.push({ y: t.y, h: t.h, t: [t] }); // 粗體有時是同一段字疊印兩次
  }
  for (const l of L) l.t.sort((a, b) => a.x - b.x); return L;
}
// 甘特圖上方的時間刻度，不是欄位標題
const scale = s => !!day(s) || /^[^\p{L}\p{N}]*\d|^[日一二三四五六]$|^[smtwf]$|^(mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|qtr)|月|第.+[季週周]|[上中下]旬|^[^\p{L}\p{N}]*$/iu.test(s.normalize('NFKC').trim());
function head(L) { // 找標題列：要有任務名稱，再加上至少一個認得的欄位
  for (const l of L) {
    const G = []; for (const t of l.t) { const g = G.at(-1); if (g && t.x - g.x1 < t.h * (roleOf(t.s) || roleOf(join(g.t)) ? .15 : .6)) { // 「工 期」可能拆成兩段；認得的標題不和隔壁黏在一起
        g.t.push(t); g.x1 = t.x + t.w; } else G.push({ x0: t.x, x1: t.x + t.w, t: [t] }); }
    const seen = new Set(), H = G.map(g => { const s = join(g.t).trim(), k = roleOf(s); return { ...g, s, k: k && !seen.has(k) && seen.add(k) ? k : '' }; }); if (!seen.has('name') || seen.size < 2) continue;
    const keep = []; let last = -1; H.forEach((h, i) => { if (h.k) last = i; }); let stop = Infinity;
    H.forEach((h, i) => { if (h.k || (h.x0 < stop && !scale(h.s))) keep.push(h); else if (i > last) stop = Math.min(stop, h.x0); });
    return { y: l.y, h: l.h, H: keep, stop };
  }
  return null;
}
const fits = (k, s) => { const v = s.normalize('NFKC').trim(), ok = { dur: () => days(v, true) !== null, start: () => day(v), end: () => day(v), pct: () => /^[\d.]+\s*%?$/.test(v), id: () => /^\d+$/.test(v), wbs: () => /^\d+(\.\d+)*$/.test(v) }[k]; return ok ? ok() ? 1 : -1 : 0; };
const mid = t => t.x + Math.min(t.w / 2, t.h / 2);
export function pdfTable(P) { // P：[{ items:[{s,x,y,w,h}], edges:[{x,y0,y1} 直的 或 {y,x0,x1} 橫的] }]
  if (!P.some(p => p.items.length)) throw fail('這個 PDF 是掃描或圖片，裡面沒有文字，無法讀出表格。');
  let C = null, first = null; const R = [], seen = new Set();
  for (const p of P) {
    const L = lines(p.items), hd = head(L), own = !!hd; if (hd) {
      const B = [], V = p.edges.filter(e => e.x !== undefined && e.y0 < hd.y + 1 && e.y1 > hd.y - 1), body = p.items.filter(t => t.y > hd.y + hd.h * .5);
      for (let i = 1; i < hd.H.length; i++) { // 欄界在兩個標題之間：跨過的文字最少 → 兩邊內容最像那一欄 → 有格線 → 空隙最大
        const a = hd.H[i - 1].x1, b = hd.H[i].x0, S = body.filter(t => t.x < b && t.x + t.w > a), X = [...new Set([a, b, ...S.flatMap(t => [t.x, t.x + t.w]).filter(x => x > a && x < b)])].sort((x, y) => x - y);
        const Q = [...X.slice(1).map((x, k) => ({ x: (x + X[k]) / 2, w: x - X[k], e: 0 })), ...V.filter(e => e.x > a + .8 && e.x < b - .8).map(e => ({ x: e.x, w: 0, e: 1 }))];
        for (const q of Q) { q.n = S.filter(t => t.x < q.x - 1 && t.x + t.w > q.x + 1).length; q.f = S.reduce((n, t) => n + fits(hd.H[mid(t) > q.x ? i : i - 1].k, t.s), 0); }
        Q.sort((p, q) => p.n - q.n || q.f - p.f || q.e - p.e || q.w - p.w); B.push(Q[0]?.x ?? b);
      }
      const z = hd.H.at(-1).x1, E = V.filter(e => e.x > z + 2).map(e => e.x); C = { H: hd.H, B, end: Math.min(hd.stop, ...E) }; first ||= C.H;
    }
    if (!C || (first && C.H.length !== first.length)) continue;
    const j = k => C.H.findIndex(h => h.k === k), ji = j('id'), jw = j('wbs'), jn = j('name'), tab = L.filter(l => !own || l.y > hd.y + hd.h * .5).map(l => {
      const c = C.H.map(() => []); for (const t of l.t) if (t.x < C.end - 1) { const x = mid(t); let i = 0; while (i < C.B.length && x > C.B[i]) i++; c[i].push(t); }
      return { y: l.y, h: l.h, c: c.map(join), x: c[jn][0]?.x, x1: c[jn].length ? c[jn].at(-1).x + c[jn].at(-1).w : undefined };
    });
    const ok = l => { const v = i => l.c[i].normalize('NFKC').trim(); if (ji >= 0) return /^\d+$/.test(v(ji)); if (jw >= 0) return /^[\w.\-]+$/.test(v(jw)); return ['start', 'end'].some(k => j(k) >= 0 && day(v(j(k)))) || (j('dur') >= 0 && days(v(j('dur')), true) !== null); };
    const K = tab.filter(ok), gap = K.slice(1).map((l, i) => l.y - K[i].y).sort((a, b) => a - b), pitch = gap[gap.length >> 1] || Infinity, add = [], Y = p.edges.filter(e => e.y !== undefined);
    const cut = (a, l) => Y.some(e => e.y > Math.min(a.y, l.y) && e.y < Math.max(a.y, l.y) && e.x0 < l.x - .8 && e.x1 > l.x1 + .8), ruled = K.length > 1 && K.slice(1).filter((l, i) => l.x !== undefined && cut(K[i], l)).length > (K.length - 1) / 2;
    for (const l of tab) {
      if (ok(l) || !l.c[jn].trim()) continue; const a = K.reduce((m, k) => !m || Math.abs(k.y - l.y) < Math.abs(m.y - l.y) ? k : m, null), d = a ? Math.abs(a.y - l.y) : Infinity;
      if (d <= l.h * (ruled ? 6 : ji >= 0 || jw >= 0 ? 1.6 : .9) && !(ruled && cut(a, l))) (a.more ||= []).push(l); // 名稱太長而換行
      else if (own && ji < 0 && jw < 0 && K.length && l.y > K[0].y - pitch * 1.5 && l.y < K.at(-1).y) add.push(l); // 沒有日期的標題任務
    }
    for (const l of [...K, ...add].sort((a, b) => a.y - b.y)) {
      if (ji >= 0) { const id = l.c[ji].trim(); if (seen.has(id)) continue; seen.add(id); }
      const M = [l, ...(l.more || [])].sort((a, b) => a.y - b.y);
      R.push({ x: M.find(m => m.x !== undefined)?.x, c: C.H.map((_, i) => M.map(m => m.c[i].trim()).filter(Boolean).reduce((a, b) => a + (/\w$/.test(a) && /^\w/.test(b) ? ' ' : '') + b, '')) });
    }
  }
  if (!first) throw fail('這個 PDF 裡找不到任務表格。表格要有標題列，並包含「任務名稱」和工期、開始或完成。'); if (!R.length) throw fail('這個 PDF 的表格裡沒有任務。');
  const jn = first.findIndex(h => h.k === 'name');
  if (!first.some(h => h.k === 'wbs' || h.k === 'lv')) { // 沒有 WBS 碼，用名稱的縮排當階層
    const X = []; for (const x of R.map(r => r.x).filter(x => x !== undefined).sort((a, b) => a - b)) if (!X.length || x - X.at(-1) > 2.5) X.push(x);
    if (X.length > 1 && X.length <= Math.max(3, Math.min(10, R.length / 3))) for (const r of R) if (r.x !== undefined) r.c[jn] = ' '.repeat(X.findLastIndex(x => r.x >= x - .01)) + r.c[jn];
  }
  const rows = tidy([first.map((h, i) => R.some(r => r.c[i].trim()) ? h.s : ''), ...R.slice(0, MAXROW).map(r => r.c)]); rows.no = rows.map((_, i) => i); return rows;
}
