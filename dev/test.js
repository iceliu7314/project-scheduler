const S=require('../docs/schedule.js'),A=require('assert');
const F={start:'2027-01-04'}; // 週一
const go=(o,f=F)=>{const r=S.run(new Map(Object.entries(o).map(([k,v],i)=>[k,{ord:i,...v}])),f);const g=k=>{const x=r.by.get(k);return [S.toS(x.ds).slice(5),S.toS(x.de).slice(5),x.dur].join(' ')};g.r=r;return g};
const p=(id,type='FS',lag=0)=>({id,type,lag});
let g=go({a:{dur:5},b:{dur:3,preds:[p('a')]},c:{dur:0,preds:[p('a')]},d:{dur:1,preds:[p('c')]},e:{dur:2,preds:[p('a','FS',1)]},f:{dur:2,preds:[p('a','SS',1)]},h:{dur:2,preds:[p('a','FF')]},i:{dur:2,preds:[p('a','FS',-2)]}});
A.equal(g('a'),'01-04 01-08 5');A.equal(g('b'),'01-11 01-13 3');A.equal(g('c'),'01-08 01-08 0');A.equal(g('d'),'01-11 01-11 1');
A.equal(g('e'),'01-12 01-13 2');A.equal(g('f'),'01-05 01-06 2');A.equal(g('h'),'01-07 01-08 2');A.equal(g('i'),'01-07 01-08 2');
// 摘要：彙總、摘要的前置會推動子任務、加權進度
g=go({x:{dur:2},s:{preds:[p('x')]},s1:{parent:'s',dur:1,pct:100},s2:{parent:'s',dur:3,pct:0,preds:[p('s1')]},z:{dur:1,preds:[p('s')]}});
A.equal(g('s'),'01-06 01-11 4');A.equal(g.r.by.get('s').pct,25);A.equal(g('z'),'01-12 01-12 1');A(!g.r.cyc);
// 固定日期、假日、七天工作
g=go({a:{dur:2,start:'2027-01-09'}},{...F,hol:['2027-01-11']});A.equal(g('a'),'01-12 01-13 2');
g=go({a:{dur:7}},{...F,skip:false});A.equal(g('a'),'01-04 01-10 7');
// 循環
A(go({a:{preds:[p('b')]},b:{preds:[p('a')]}}).r.cyc);A(go({a:{},b:{parent:'a',preds:[p('a')]}}).r.cyc);A(go({a:{preds:[p('b')]},b:{parent:'a'}}).r.cyc);
A.equal(go({a:{parent:'b'},b:{parent:'a'}}).r.rows.length,2);
// 開工里程碑
g=go({m:{dur:0},a:{dur:1,preds:[p('m')]}});A.equal(g('a'),'01-04 01-04 1');
const R=g.r;A.deepEqual(S.parsePreds('1ＦＳ＋2天、2ss',R.rows).preds,[p('m','FS',2),p('a','SS')]);A(S.parsePreds('9',R.rows).err);
A.equal(S.parseDate('2027/2/30'),null);A.equal(S.parseDate('2027/2/3'),'2027-02-03');
console.log('排程測試全部通過');
