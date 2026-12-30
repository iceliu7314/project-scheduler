const S=require('../docs/schedule.js'),A=require('assert');
const F={start:'2027-01-04'}; // 週一
const go=(o,f=F)=>{const r=S.run(new Map(Object.entries(o).map(([k,v],i)=>[k,{ord:i,...v}])),f);const g=k=>{const x=r.by.get(k);return [S.toS(x.ds).slice(5),S.toS(x.de).slice(5),x.dur].join(' ')};g.r=r;return g};
const p=(id,type='FS',lag=0)=>({id,type,lag});
let g=go({a:{dur:5},b:{dur:3,preds:[p('a')]},c:{dur:0,preds:[p('a')]},d:{dur:1,preds:[p('c')]},e:{dur:2,preds:[p('a','FS',1)]},f:{dur:2,preds:[p('a','SS',1)]},h:{dur:2,preds:[p('a','FF')]},i:{dur:2,preds:[p('a','FS',-2)]}});
A.equal(g('a'),'01-04 01-08 5');A.equal(g('b'),'01-11 01-13 3');A.equal(g('c'),'01-08 01-08 0');A.equal(g('d'),'01-11 01-11 1');
A.equal(g('e'),'01-12 01-13 2');A.equal(g('f'),'01-05 01-06 2');A.equal(g('h'),'01-07 01-08 2');A.equal(g('i'),'01-07 01-08 2');
g=go({a:{dur:4,mile:true},b:{dur:1,preds:[p('a','SS')]},c:{dur:0},s:{},t:{parent:'s',mile:true,dur:1}});A.equal(g('a'),'01-04 01-07 4');A.equal(g('b'),'01-04 01-04 1');A(g.r.by.get('a').mk&&g.r.by.get('c').mk&&!g.r.by.get('b').mk&&!g.r.by.get('s').mk);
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
// 半天：上午做完，下一個從同一天下午開始；跨週末；固定從下午開始
g=go({a:{dur:.5},b:{dur:1,preds:[p('a')]},c:{dur:.5,preds:[p('b')]},m:{dur:0,preds:[p('a')]},k:{dur:1,start:'2027-01-08',pm:true},f:{dur:1.5,preds:[p('k','FF')]}});
A.equal(g('a'),'01-04 01-04 0.5');A.equal(g('b'),'01-04 01-05 1');A.equal(g('c'),'01-05 01-05 0.5');A.equal(g('m'),'01-04 01-04 0');A.equal(g('k'),'01-08 01-11 1');A.equal(g('f'),'01-08 01-11 1.5');
const h=k=>g.r.by.get(k).sp+g.r.by.get(k).ep;A.equal(h('a'),'上午上午');A.equal(h('b'),'下午上午');A.equal(h('c'),'下午下午');A.equal(h('m'),'上午上午');A.equal(h('k'),'下午上午');A.equal(h('f'),'上午上午');
A.deepEqual(S.parseWhen('2027/1/5 下午'),{s:'2027-01-05',pm:true});A.deepEqual(S.parseWhen('2027/1/5'),{s:'2027-01-05',pm:null});
// 工作天／日曆天 × 遇假日延長；1/6（三）放假、1/9（六）補班
const H={...F,gov:{on:true,y2027:['2027-01-06 測試假日','+2027-01-09']}};
A.equal(go({a:{dur:5}},H)('a'),'01-04 01-09 5');A.equal(go({a:{dur:5}},{...H,ext:false})('a'),'01-04 01-08 5');
A.equal(go({a:{dur:7}},{...H,skip:false,hol:['2027-01-07']})('a'),'01-04 01-11 7');A.equal(go({a:{dur:7}},{...H,skip:false,ext:false})('a'),'01-04 01-10 7');
A.equal(go({a:{dur:5}},{...H,gov:{...H.gov,on:false}})('a'),'01-04 01-08 5');A.equal(go({a:{dur:5}},{...F,gov:null,ext:null,hol:null})('a'),'01-04 01-08 5');
A.deepEqual(S.calendar(H).runs(S.toN('2027-01-04'),S.toN('2027-01-12'),S.calendar(H).off).map(q=>q.map(S.toS)),[['2027-01-06','2027-01-07'],['2027-01-10','2027-01-11']]);
// 要徑：與逐一延後每個任務的結果比對
const ends=r=>Math.max(...r.rows.filter(x=>!x.sum).map(x=>x.E));
let seed=7;const rnd=n=>(seed=seed*48271%2147483647)%n;
for(let z=0;z<300;z++){const o={},n=9;for(let i=0;i<n;i++){const l=[];for(let q=0;q<2;q++)if(i&&rnd(3))l.push(p('t'+rnd(i)));o['t'+i]={dur:1+rnd(8)/2,parent:i>5?'s':null,preds:[...new Map(l.map(x=>[x.id,x])).values()]}}
o.s={dur:1,preds:rnd(2)?[p('t'+rnd(3))]:[]};const r=go(o,H).r,c=S.critical(r).on,e=ends(r);
for(let i=0;i<n;i++){const k='t'+i,x=ends(go({...o,[k]:{...o[k],dur:o[k].dur+.5}},H).r)>e;A.equal(c.has(k),x,z+k)}}
// WBS 碼
g=go({a:{},b:{parent:'a'},c:{parent:'a'},d:{parent:'c'},e:{parent:'c'},f:{},h:{parent:'f'}});A.equal(g.r.rows.map(r=>r.id+r.wbs).join(' '),'a1 b1.1 c1.2 d1.2.1 e1.2.2 f2 h2.1');
console.log('排程測試全部通過');
{const P=S.parseHol,ok=t=>P(t).days,h=ok('116/1/1~116/1/10');A.equal(h.length,10);A.equal(h[0]+h[9],'2027-01-012027-01-10');A.equal(S.fmtHol(h),'116/1/1~116/1/10');
A.deepEqual(ok('１１６／１／１ ～ 116/1/2\r\n\n2027/1/2\n116/2/28'),['2027-01-01','2027-01-02','2027-02-28']);A.equal(S.fmtHol(['2027-02-28','2027-01-01']),'116/1/1\n116/2/28');A.deepEqual(ok(''),[]);A.equal(ok('117/2/29').length,1);
for(const t of ['1/1','16/1/1','116/1/1-116/1/10','116/2/29','116/13/1','116/1/10~116/1/1','116/1/1~','~116/1/1','116/1/1~1/10','116/1/1~116/1/2~116/1/3','116/1/1,116/1/2','116/1/1~119/1/1','abc','20270101'])A(P(t).err,t);
A(P('116/1/1\n116/2/30').err.startsWith('第 2 行'));A.equal(go({a:{dur:7}},{...H,skip:false,ext:false,hol:ok('116/1/5~116/1/14')})('a'),'01-04 01-20 7')}
{const c=S.calendar({...H,skip:false});A(!c.off(S.toN('2027-01-06'))&&!c.name(S.toN('2027-01-06'))&&c.work(S.toN('2027-01-09')))}
// 匯入另一個專案
import('../docs/link.js').then(({copyTasks,uses})=>{
const src=new Map(Object.entries({s:{name:'s',ord:1},a:{name:'a',ord:1,parent:'s',dur:3,x:{c1:'甲',c2:5}},b:{name:'b',ord:2,parent:'s',dur:2,preds:[p('a')]},m:{name:'m',ord:3,dur:0,preds:[p('b')]},h:{name:'h',ord:4,dur:.5,start:'2027-01-06',pm:true},z:{name:'z',ord:5,src:{p:'R'}}}));
const sf={...F,skip:false,cols:{c1:{n:'負責人',t:'text'},c2:{n:'數',t:'num'}}},df={...F,start:'2027-03-01',cols:{q:{n:'負責人',t:'text'},r:{n:'數',t:'text'}}};
const v=(r,i)=>['S','E','ds','de','ms','sp','ep'].map(k=>r.by.get(i)[k]).join();
let O=S.run(src,sf),L=copyTasks(S,src,sf,df,'K',true),N=S.run(new Map([['K',{name:'K',ord:1}],...L]),df);
for(const i of src.keys())A.equal(v(N,'K-'+i),v(O,i),i); // 工期型態不同，日期仍相同
A.equal(N.by.get('K-s').dur,O.by.get('s').dur);A.deepEqual(L.get('K-a').x,{q:'甲'});A.equal(L.get('K-z').via,'R');A(uses(L,'R')&&uses(src,'R')&&!uses(L,'P'));A(!N.cyc);
// 只匯入一次；以及停止自動更新後：同樣的行事曆，日期不變
let n=0;const C=copyTasks(S,src,F,df,'K',false,()=>'n'+n++),O2=S.run(src,F),N2=S.run(new Map([['K',{ord:1}],...C]),df);
for(const r of O2.rows)A.equal([...N2.rows].find(q=>q.t.name===r.t.name).ds,r.ds,r.id);A([...C.values()].every(t=>!t.k&&!t.at&&!t.via));
const U=new Map([...copyTasks(S,src,F,df,'K',true)].map(([k,t])=>[k,{...t,k:null,at:null,sd:null}])),N3=S.run(new Map([['K',{ord:1}],...U]),df);for(const r of O2.rows)A.equal(N3.by.get('K-'+r.id).ds,r.ds);
console.log('匯入測試全部通過')});
