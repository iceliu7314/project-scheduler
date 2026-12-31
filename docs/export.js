// PDF 與列印：每一頁先畫成 SVG（預覽看到的就是它），再以 200 dpi 無失真放進 PDF。
const FONT0 = '"Microsoft JhengHei","PingFang TC","Noto Sans TC","Noto Sans CJK TC",sans-serif';
const C = { ink: '#14261a', mut: '#4c6554', head: '#e9f6ec', line: '#cfe3d4', bar: '#a8dcb6', fill: '#2a7a4b', deep: '#1f5a38', off: '#f1f7f2', now: '#c8431a', wire: '#3d5646', crit: '#cf2e2e', critbg: '#f2b5ae', gap: '#8fa898' };
let FONT = FONT0;
// 可選的字型；匯出 PDF 與畫面用同一份
export const FONTS = { jh: ['微軟正黑體', '"Microsoft JhengHei","PingFang TC"'], ming: ['新細明體', '"PMingLiU","Songti TC","Noto Serif TC"'], kai: ['標楷體', '"DFKai-SB","BiauKai","Kaiti TC"'], arial: ['Arial', 'Arial'], times: ['Times New Roman', '"Times New Roman"'] };
export const fontOf = s => Object.hasOwn(FONTS, s?.ff ?? "") ? FONTS[s.ff][1] + ',' + FONT0 : '';
export const sizeOf = s => [12, 14, 16, 18].includes(s?.fs) ? s.fs : 14;
const hex = v => /^#[0-9a-f]{6}$/i.test(v) ? v : null; // 資料可能是別人寫入的，只接受色碼
const dark = c => '#' + [1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * .52).toString(16).padStart(2, '0')).join('');
// 一個任務的樣式：任務自己的設定優先，其次是整個專案的
export function lookOf(r, s) {
  const t = r.t.st || {}, g = hex(t.g) || hex(r.sum || r.mk ? s?.sum : s?.bar);
  return { b: t.b ?? r.sum, own: typeof t.b === 'boolean', i: t.i === true, c: hex(t.c), g, dk: g && dark(g) };
}
const PAPER = { A4: [297, 210], A3: [420, 297] }; // mm，橫向
const MM = 96 / 25.4, M = 34, TOP = 50, FOOT = 18;
const esc = s => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const pen = document.createElement('canvas').getContext('2d');
const wide = (s, size, bold) => { pen.font = `${bold ? 700 : 400} ${size}px ${FONT}`; return pen.measureText(s).width; };
function cut(s, max, size, bold) {
  if (wide(s, size, bold) <= max) return s;
  let a = 0, b = s.length; while (a < b) { const m = (a + b + 1) >> 1; wide(s.slice(0, m) + '…', size, bold) <= max ? a = m : b = m - 1; }
  return a ? s.slice(0, a) + '…' : '';
}
const txt = (x, y, s, size, o = {}) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size.toFixed(2)}" fill="${o.fill || C.ink}"${o.bold ? ' font-weight="700"' : ''}${o.it ? ' font-style="italic"' : ''}${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.halo ? ' paint-order="stroke" stroke="#fff" stroke-width="3" stroke-linejoin="round"' : ''}>${esc(s)}</text>`;

/* d：{ title, sub, rows, cols, text(r,c), cal, when(r), crit, today, wire, box }；o：{ mode:'grid'|'both'|'gantt', paper, portrait, keys } */
export function makePages(d, o) {
  FONT = fontOf(d.style) || FONT0; const z = sizeOf(d.style) / 14, L = new Map(d.rows.map(r => [r.id, lookOf(r, d.style)]));
  let [mw, mh] = PAPER[o.paper]; if (o.portrait) [mw, mh] = [mh, mw];
  const PW = mw * MM, PH = mh * MM, W = PW - 2 * M, keys = o.mode === 'gantt' ? new Set(['n', 'name', 'dur']) : o.keys, cols = d.cols.filter(c => keys.has(c.k)), hot = o.crit && d.crit;
  // 欄寬依內容自動決定；太寬時整張表一起縮小
  const need = cols.map(c => Math.min((c.k === 'name' ? 340 : 220) * Math.max(1, z), 12 + Math.max(wide(c.n, 11 * z, true), ...d.rows.map(r => wide(d.text(r, c), 11 * z, L.get(r.id).b) + (c.k === 'name' ? r.lv * 12 : 0)))));
  const sum = need.reduce((a, b) => a + b, 0), room = o.mode === 'grid' ? W : W * (o.mode === 'both' ? .58 : .36), k = Math.max(.55, Math.min(1, room / (sum || 1)));
  const fit = Math.min(1, room / (sum * k || 1)), w = need.map(x => x * k * fit);
  if (o.mode === 'grid' && cols.length) { const more = W - w.reduce((a, b) => a + b, 0), i = Math.max(0, cols.findIndex(c => c.k === 'name')); if (more > 0) w[i] += Math.min(more, 260); }
  const TW = w.reduce((a, b) => a + b, 0), fs = 11 * k * z, rh = 22 * Math.max(.75, k) * Math.max(1, z), hh = 34, gx = TW, gw = W - TW;
  const per = Math.max(1, Math.floor((PH - 2 * M - TOP - FOOT - hh) / rh)), n = Math.max(1, Math.ceil(d.rows.length / per)), out = [];
  const gantt = o.mode !== 'grid', tag = r => r.t.name + (o.time ? '　' + d.when(r) : '');
  let lo = Math.min(...d.rows.map(r => r.ds)), hi = Math.max(...d.rows.map(r => r.de)) + 1;
  if (!d.rows.length) { lo = d.today; hi = lo + 28; }
  const pad = Math.max(1, Math.ceil((hi - lo) * .03)); const own = o.from != null || o.to != null; // 使用者自己指定的日期區間（含頭尾兩天），沒填的那一端照任務自動決定
  lo = o.from ?? lo - 2; hi = o.to != null ? o.to + 1 : hi + pad; if (hi - lo < 14 && (o.from == null || o.to == null)) o.to != null ? lo = hi - 14 : hi = lo + 14;
  // 右側留位置給最後的任務名稱
  const tail = gantt && o.to == null ? Math.min(gw * .25, Math.max(0, ...d.rows.map(r => wide(tag(r), fs)))) : 0, u = gantt ? (gw - tail) / (hi - lo) : 1; hi += Math.floor(tail / u);
  const X = x => gx + (x - lo) * u;
  let bg = '', top = '', shades = '';
  if (gantt) {
    let prev = '', lastX = -99;
    const byYear = u * 30 < 46;
    for (let q = lo; q < hi; q++) {
      const t = new Date(q * 864e5), D = t.getUTCDate(), mo = t.getUTCMonth() + 1, Y = t.getUTCFullYear(), x = X(q), big = byYear ? `${Y} 年` : `${Y} 年 ${mo} 月`;
      if (big !== prev) {
        const end = byYear ? Date.UTC(Y + 1, 0, 1) / 864e5 : Date.UTC(Y, mo, 1) / 864e5;
        if ((Math.min(end, hi) - q) * u > wide(big, 10) + 6) top += txt(x + 4, 12, big, 10, { bold: true });
        if (q > lo) top += `<path d="M${x} 0V17" stroke="${C.line}"/>`; prev = big;
      }
      const dw = (((q + 4) % 7) + 7) % 7, tick = u >= 13 ? 'd' : u * 7 >= 30 ? 'w' : 'm';
      const lab = tick === 'd' ? String(D) : tick === 'w' ? (dw === 1 ? `${mo}/${D}` : '') : (D === 1 && !byYear ? '' : D === 1 ? String(mo) : '');
      if (lab && x - lastX > wide(lab, 9) + 4) { top += txt(tick === 'd' ? x + u / 2 : x + 3, 29, lab, 9, { fill: C.mut, anchor: tick === 'd' ? 'middle' : '' }); lastX = x; }
      if (u > 3 && d.cal.off(q)) shades += `<rect x="${x.toFixed(2)}" width="${u.toFixed(2)}" height="100%" fill="${C.off}"/>`;
      if (tick === 'm' ? D === 1 : dw === 1) bg += `<path d="M${x.toFixed(2)} 0V9999" stroke="${C.line}" stroke-width=".6"/>`;
    }
    if (o.hol) for (const [a, b] of d.cal.runs(lo, hi, u > 5 ? d.cal.off : d.cal.name)) shades += `<path d="M${X(a).toFixed(2)} 0V9999M${X(b).toFixed(2)} 0V9999" stroke="${C.gap}" stroke-width=".6" stroke-dasharray="3 3"/>`;
    if (o.now && d.today >= lo && d.today < hi) bg += `<path d="M${X(d.today + .5).toFixed(2)} 0V9999" stroke="${C.now}" stroke-width="1.3"/>`;
  }
  const g = Math.max(.45, .62 * k), at = new Map(d.rows.map((r, i) => [r.id, i])), box = r => d.box(r, X, u, g), mid = i => i * rh + rh / 2;
  const wires = !gantt ? '' : d.rows.flatMap((r, i) => (r.t.preds || []).filter(l => at.has(l.id)).map(l => [l, hot && hot.links.has(l.id + '>' + r.id)]).map(([l, c]) => `<path d="${d.wire(box(d.rows[at.get(l.id)]), box(r), l.type || 'FS', mid(at.get(l.id)), mid(i), rh, g)}" fill="none" stroke="${c ? C.crit : C.wire}" stroke-width="${c ? 1.4 : .9}" marker-end="url(#a${c ? 'c' : ''})"/>`)).join('');
  for (let p = 0; p < n; p++) {
    const part = d.rows.slice(p * per, (p + 1) * per), H = part.length * rh, y0 = p * per * rh;
    let bars = '', s = txt(0, 17, cut(d.title, W * .7, 18, true), 18, { bold: true }) + txt(0, 35, cut(d.sub + (o.head === false ? '' : d.prog || ''), W * .7, 11), 11, { fill: C.mut }) + txt(W, 17, d.date, 11, { fill: C.mut, anchor: 'end' });
    s += `<g transform="translate(0 ${TOP})"><rect width="${W}" height="${hh}" fill="${C.head}"/>`;
    let x = 0;
    cols.forEach((c, i) => { s += txt(x + 5, hh / 2 + fs * .36, cut(c.n, w[i] - 8, fs, true), fs, { bold: true }); x += w[i]; });
    s += top + `<g transform="translate(0 ${hh})">`;
    const clip = `<svg x="${gx}" y="0" width="${gw}" height="${H}" viewBox="${gx} 0 ${gw} ${H}" overflow="hidden">`; // 超出日期區間的部分不畫
    if (gantt && H) s += `${clip}${shades}${bg}<g transform="translate(0 ${-y0})">${wires}</g></svg>`;
    part.forEach((r, i) => {
      const y = i * rh, base = y + rh / 2 + fs * .36, K = L.get(r.id), st = { bold: K.b, it: K.i, fill: K.c || C.ink }; let x = 0;
      cols.forEach((c, j) => {
        const ind = c.k === 'name' ? r.lv * 12 * k : 0, right = ['dur', 'pct', 'n'].includes(c.k) || ['num', 'pct'].includes(c.t), v = cut(d.text(r, c), w[j] - 9 - ind, fs, K.b);
        s += right ? txt(x + w[j] - 5, base, v, fs, { ...st, anchor: 'end' }) : txt(x + 5 + ind, base, v, fs, st); x += w[j];
      });
      if (gantt) {
        const b = box(r), bw = b.b - b.a, my = y + rh / 2, h = rh * .5, red = hot && hot.on.has(r.id), name = tag(r), lb = { ...st, bold: K.own && K.b, halo: true }, lw = wide(name, fs, lb.bold);
        bars += r.sum ? `<path d="M${b.a} ${my - h * .4}H${b.b}V${my + h * .5}L${b.b - Math.min(4, bw / 2)} ${my}H${b.a + Math.min(4, bw / 2)}L${b.a} ${my + h * .5}Z" fill="${K.g || C.deep}"/>`
          : r.mk ? `<path d="M${b.c} ${my - 8 * g}l${8 * g} ${8 * g}l${-8 * g} ${8 * g}l${-8 * g} ${-8 * g}Z" fill="${red ? C.crit : K.g || C.deep}"/>`
          : `<rect x="${b.a}" y="${my - h / 2}" width="${bw}" height="${h}" rx="1.5" fill="${red ? C.critbg : K.g || C.bar}"/><rect x="${b.a}" y="${my - h / 2}" width="${bw * r.pct / 100}" height="${h}" rx="1.5" fill="${red ? C.crit : K.dk || C.fill}"/>` + (o.hol ? d.cal.runs(r.x0, r.x1, q => !d.cal.work(q)).filter(([a, z]) => (z - a) * u > 4).map(([a, z]) => `<rect x="${X(a)}" y="${my - h / 2}" width="${(z - a) * u}" height="${h}" fill="${C.off}"/><path d="M${X(a)} ${my}H${X(z)}" stroke="${red ? C.crit : K.dk || C.fill}" stroke-width="1.2" stroke-dasharray="2.5 2"/>`).join('') : '');
        const va = Math.max(b.a, gx), vb = Math.min(b.b, W), lx = vb + 10;
        if (vb <= va) ; // 整條都在日期區間外
        else if (own && lx + lw >= W && va - 10 - lw <= gx && vb - va > W - lx) { if (o.time || !keys.has('name')) bars += txt(va + 5, base, cut(name, vb - va - 10, fs, lb.bold), fs, lb); } // 兩側都放不下就寫在橫條上
        else if (o.time || !keys.has('name') || lx + lw < W) s += lx + lw < W ? txt(lx, base, name, fs, lb) : va - 10 - lw > gx ? txt(va - 10, base, name, fs, { ...lb, anchor: 'end' }) : txt(lx, base, cut(name, W - lx, fs, lb.bold), fs, lb);
      }
      const l0 = o.lh === false ? TW : 0, l1 = gantt ? (o.row === false ? TW : W) : l0 ? 0 : W; // 表格與甘特圖的橫線分開設定
      if (l1 > l0) s += `<path d="M${l0} ${y + rh}H${l1}" stroke="${C.line}" stroke-width=".6"/>`;
    });
    if (gantt && H) s += clip + bars + '</svg>';
    if (!d.rows.length) s += txt(5, 20, o.part ? '這個範圍沒有可輸出的任務。' : '這個專案還沒有任務。', 11, { fill: C.mut });
    s += '</g>'; x = 0;
    for (const [i, c] of w.entries()) { x += c; s += `<path d="M${x} 0V${o.lv === false && !(gantt && i === w.length - 1) ? hh : hh + H}" stroke="${C.line}" stroke-width=".6"/>`; }
    s += `<rect width="${W}" height="${hh + H}" fill="none" stroke="${C.mut}" stroke-width=".7"/></g>` + txt(W, PH - 2 * M, `${p + 1} / ${n}`, 10, { fill: C.mut, anchor: 'end' });
    out.push({ mw, mh, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}" viewBox="0 0 ${PW} ${PH}" font-family='${FONT}'><defs>${[['a', C.wire], ['ac', C.crit]].map(([i, c]) => `<marker id="${i}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8Z" fill="${c}"/></marker>`).join('')}</defs><rect width="100%" height="100%" fill="#fff"/><g transform="translate(${M} ${M})">${s}</g></svg>` });
  }
  return out;
}
export const svgUrl = p => URL.createObjectURL(new Blob([p.svg], { type: 'image/svg+xml' }));

async function pixels(p) { // 一頁 → 壓縮過的 RGB
  const url = svgUrl(p), img = new Image();
  try { img.src = url; await img.decode(); } finally { URL.revokeObjectURL(url); }
  const c = document.createElement('canvas'), W = c.width = Math.round(p.mw / 25.4 * 200), H = c.height = Math.round(p.mh / 25.4 * 200), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, W, H);
  const a = g.getImageData(0, 0, W, H).data, b = new Uint8Array(W * H * 3);
  for (let i = 0, j = 0; i < a.length; i += 4) { b[j++] = a[i]; b[j++] = a[i + 1]; b[j++] = a[i + 2]; }
  c.width = c.height = 0;
  return { W, H, z: new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()) };
}
export async function toPdf(pages, title, step) {
  const enc = new TextEncoder(), parts = [], pos = []; let len = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (i, head, data) => { pos[i] = len; put(`${i} 0 obj\n${head}\n`); if (data) { put('stream\n'); put(data); put('\nendstream\n'); } put('endobj\n'); };
  put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  const utf16 = 'FEFF' + Array.from({ length: title.length }, (_, i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}]>>`);
  obj(3, `<</Title<${utf16}>>>`);
  for (let i = 0; i < pages.length; i++) {
    step?.(i + 1, pages.length); await new Promise(r => setTimeout(r));
    const p = pages[i], m = await pixels(p), a = 4 + i * 3, w = (p.mw / 25.4 * 72).toFixed(2), h = (p.mh / 25.4 * 72).toFixed(2), body = enc.encode(`q ${w} 0 0 ${h} 0 0 cm /I Do Q`);
    obj(a, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I ${a + 2} 0 R>>>>/Contents ${a + 1} 0 R>>`);
    obj(a + 1, `<</Length ${body.length}>>`, body);
    obj(a + 2, `<</Type/XObject/Subtype/Image/Width ${m.W}/Height ${m.H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/FlateDecode/Length ${m.z.length}>>`, m.z);
  }
  const x = len, N = pos.length;
  put(`xref\n0 ${N}\n0000000000 65535 f \n${pos.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${N}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${x}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
