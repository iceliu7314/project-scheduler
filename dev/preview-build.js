// 產生「測試版」成品頁：docs/ 目前的內容 + 假資料庫，輸出到 .preview/（不提交）。用法：node dev/preview-build.js
const f = require('fs'), p = require('path'), R = p.join(__dirname, '..'), O = p.join(R, '.preview'), rd = n => f.readFileSync(p.join(R, n), 'utf8').replace(/\r\n/g, '\n').replace(/\?v=\d+/g, '');
const sub = (s, a, b) => { if (s.split(a).length !== 2) throw Error('找不到要替換的內容：' + a); return s.replace(a, () => b); };
(async () => {
  f.mkdirSync(O, { recursive: true });
  let h = rd('docs/index.html'), a = rd('docs/app.js');
  h = sub(h, '<title>專案管理總覽</title>', '<title>專案管理總覽（測試版）</title>\n<meta name="claude:search" content="專案排程工具的測試版，用假資料試操作任務表格、前置作業、自訂欄位與甘特圖，資料只存在自己的瀏覽器。Test build of a project scheduler with a task grid and Gantt chart.">');
  h = h.replace(/<meta name="(robots|description)"[^>]*>\n/g, '');
  h = sub(h, '<span id="sync"', '<span style="flex:none;padding:2px 8px;border-radius:3px;background:#8a4b00;color:#fff;font-size:13px">測試版</span>\n  <span id="sync"');
  // 成品頁不能連外，國定假日改讀一起放上去的檔案；下載要透過 Claude
  a = sub(a, 'https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${y}.json', 'cal-${y}.json');
  a = sub(a, 'if (r.status === 404) return null;', 'if (r.status === 404 || !/json/.test(r.headers.get("content-type"))) return null;');
  a = a.replace(/const a = document\.createElement\('a'\), u = URL\.createObjectURL\(f\);\n\s*a\.href = u; a\.download = (.+?); a\.click\(\); setTimeout\(.+?60000\);\n(\s*)\$\('pm'\)\.textContent = `已下載 \$\{a\.download\}`;/, (m, n) => `const dl = await window.claude?.use('downloads'), fn = ${n};
      if (!dl) throw Error('no downloads');
      try { await dl.save({ filename: fn, data: f }); $('pm').textContent = '已下載 ' + fn; } catch (x) { console.error(x); $('pm').textContent = '沒有下載，可以再按一次。'; }`);
  if (!a.includes("use('downloads')")) throw Error('PDF 下載沒有替換到');
  a = sub(a, 'setInterval(check, 300000);\ncheck(true);\n', ''); a = sub(a, "document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });\n", '');
  const W = (n, s) => f.writeFileSync(p.join(O, n), s);
  W('index.html', h); W('app.js', a); W('store.js', f.readFileSync(p.join(R, 'dev/store.mock.js')));
  for (const n of ['style.css', 'schedule.js', 'export.js']) W(n, rd('docs/' + n));
  const y0 = new Date().getFullYear();
  await Promise.all([y0, y0 + 1, y0 + 2].map(async y => { const r = await fetch(`https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${y}.json`); if (r.ok) W(`cal-${y}.json`, await r.text()); }));
  console.log(f.readdirSync(O).join(' '));
})();
