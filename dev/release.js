// 每次改完 docs/ 後、提交前執行：換掉版本編號，讓瀏覽器不會用到舊檔案
const f = require('fs'), p = require('path'), D = n => p.join(__dirname, '../docs', n), v = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
for (const n of ['index.html', 'app.js', 'store.js', 'files.js']) f.writeFileSync(D(n), f.readFileSync(D(n), 'utf8').replace(/((?:style\.css|\w[\w-]*\.js))(?:\?v=\d+)?(?=["'])/g, (m, a, i, s) => /https?:[^"']*$/.test(s.slice(0, i)) ? m : `${a}?v=${v}`).replace(/(name="version" content=")\d*/, `$1${v}`));
f.writeFileSync(D('version.txt'), v);
console.log('版本', v);
