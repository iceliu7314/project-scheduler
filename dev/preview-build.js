// 產生「測試版」成品頁：docs/ 目前的內容 + 假資料庫，輸出到 .preview/（不提交）。用法：node dev/preview-build.js
const f = require('fs'), p = require('path'), R = p.join(__dirname, '..'), O = p.join(R, '.preview'), rd = n => f.readFileSync(p.join(R, n), 'utf8').replace(/\r\n/g, '\n').replace(/\?v=\d+/g, '');
const sub = (s, a, b) => { if (s.split(a).length !== 2) throw Error('找不到要替換的內容：' + a); return s.replace(a, () => b); };
(async () => {
  f.mkdirSync(O, { recursive: true });
  let h = rd('docs/index.html'), a = rd('docs/app.js');
  h = sub(h, '<title>專案進度管理系統</title>', '<title>專案進度管理系統（測試版）</title>\n<meta name="claude:search" content="專案排程工具的測試版，用假資料試操作任務表格、前置作業、自訂欄位與甘特圖，資料只存在自己的瀏覽器。Test build of a project scheduler with a task grid and Gantt chart.">');
  h = h.replace(/<link rel="(icon|apple-touch-icon)" href="icon\.png"[^>]*>\n/g, '');
  h = h.replace(/<meta name="(robots|description)"[^>]*>\n/g, '');
  h = sub(h, '<span id="sync"', '<span style="flex:none;padding:2px 8px;border-radius:3px;background:#8a4b00;color:#fff;font-size:13px">測試版</span>\n  <span id="sync"');
  // 成品頁不能連外，國定假日改讀一起放上去的檔案；下載要透過 Claude
  a = sub(a, 'https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${y}.json', 'cal-${y}.json');
  a = sub(a, 'if (r.status === 404) return null;', 'if (r.status === 404 || !/json/.test(r.headers.get("content-type"))) return null;');
  a = a.replace(/async function saveFile\(f, name\) \{\n[\s\S]*?\n\}\n/, () => `async function saveFile(f, name) {
  const dl = await window.claude?.use('downloads'), x = name.endsWith('.xml'); if (!dl) return '這裡無法下載，請到正式網站試。';
  try { await dl.save({ filename: x ? name + '.txt' : name, data: f }); return x ? '已下載。測試版只能存成 .txt，請把檔名最後的 .txt 刪掉再用 Project 開啟；正式網站會直接是 .xml。' : '已下載 ' + name; } catch (e) { console.error(e); return '沒有下載，可以再按一次。'; }
}\n`);
  if (!a.includes("use('downloads')")) throw Error('下載沒有替換到');
  a = sub(a, 'setInterval(check, 300000);\ncheck(true);\n', ''); a = sub(a, "document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });\n", '');
  // 測試版放一個別人分享的專案，才能試「與我共享」
  const seed = `{const d=JSON.parse(localStorage.getItem('mockdb4')||'{}'),s='spaces/demo';if(!d[s]){const t=(i,name,ord,parent,dur,preds=[])=>{d[s+'/projects/demop/tasks/'+i]={name,ord,parent,dur,start:null,pct:0,preds:preds.map(id=>({id,type:'FS',lag:0})),x:{}}};
Object.assign(d,{[s]:{name:'小華（範例）'},[s+'/members/demo']:{role:'admin'},[s+'/people/demo']:{name:'小華（範例）'},[s+'/people/u1']:{name:'測試u1'},[s+'/folders/demof']:{name:'小華的資料夾',at:1},[s+'/folders/demof/members/u1']:{code:'x'},[s+'/projects/demop']:{name:'機房建置（範例）',folder:'demof',by:'demo',at:1,start:'2027-01-04'}});
t('a','採購',1,null,1);t('b','詢價',1,'a',3);t('c','下單',2,'a',5,['b']);t('e','安裝',2,null,4,['c']);t('g','驗收',3,null,1,['e']);localStorage.setItem('mockdb4',JSON.stringify(d))}}\n`;
  const W = (n, s) => f.writeFileSync(p.join(O, n), s);
  W('index.html', h); W('app.js', a); W('store.js', seed + f.readFileSync(p.join(R, 'dev/store.mock.js'), 'utf8'));
  for (const n of ['style.css', 'schedule.js', 'export.js', 'link.js', 'msproject.js', 'import.js', 'files.js']) W(n, rd('docs/' + n));
  const y0 = new Date().getFullYear();
  await Promise.all([y0, y0 + 1, y0 + 2].map(async y => { const r = await fetch(`https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${y}.json`); if (r.ok) W(`cal-${y}.json`, await r.text()); }));
  console.log(f.readdirSync(O).join(' '));
})();
