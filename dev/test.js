const S=require('../docs/schedule.js'),A=require('assert');
const F={start:'2027-01-04'}; // 週一
const go=(o,f=F)=>{const r=S.run(new Map(Object.entries(o).map(([k,v],i)=>[k,{ord:i,...v}])),f);const g=k=>{const x=r.by.get(k);return [S.toS(x.ds).slice(5),S.toS(x.de).slice(5),x.dur].join(' ')};g.r=r;return g};
const p=(id,type='FS',lag=0)=>({id,type,lag});
let g=go({a:{dur:5},b:{dur:3,preds:[p('a')]},c:{dur:0,preds:[p('a')]},d:{dur:1,preds:[p('c')]},e:{dur:2,preds:[p('a','FS',1)]},f:{dur:2,preds:[p('a','SS',1)]},h:{dur:2,preds:[p('a','FF')]},i:{dur:2,preds:[p('a','FS',-2)]}});
A.equal(g('a'),'01-04 01-08 5');A.equal(g('b'),'01-11 01-13 3');A.equal(g('c'),'01-08 01-08 0');A.equal(g('d'),'01-11 01-11 1');
A.equal(g('e'),'01-12 01-13 2');A.equal(g('f'),'01-05 01-06 2');A.equal(g('h'),'01-07 01-08 2');A.equal(g('i'),'01-07 01-08 2');
g=go({a:{dur:4,mile:true},b:{dur:1,preds:[p('a','SS')]},c:{dur:0},s:{},t:{parent:'s',mile:true,dur:1}});A.equal(g('a'),'01-04 01-07 4');A.equal(g('b'),'01-04 01-04 1');A(g.r.by.get('a').mk&&g.r.by.get('c').mk&&!g.r.by.get('b').mk&&!g.r.by.get('s').mk);
// 0 天里程碑接延隔：往後延隔算前一天收工，往前算當天開工（與 MS Project 實測相同）
g=go({a:{dur:4},b:{dur:0,preds:[p('a','SS',2)]},c:{dur:1,preds:[p('b')]},d:{dur:0,preds:[p('a','FS',-1)]},e:{dur:0,preds:[p('a','SS')]}});A.equal(g('b'),'01-05 01-05 0');A.equal(g('c'),'01-06 01-06 1');A.equal(g('d'),'01-07 01-07 0');A.equal(g('e'),'01-04 01-04 0');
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
// 多重要徑：沒有後續的任務各自一條；上層摘要有後續就不算
g=go({a:{dur:2},b:{dur:5,preds:[p('a')]},c:{dur:1},d:{dur:3,preds:[p('c')]},e:{dur:1,preds:[p('c')]},s:{},t:{parent:'s',dur:2},u:{parent:'s',dur:1},v:{dur:1,preds:[p('s')]}});
A.equal([...S.critical(g.r).on].sort().join(''),'ab');A.equal([...S.critical(g.r,true).on].sort().join(''),'abcdetv');A(S.critical(g.r,true).links.has('c>e'));
g=go({a:{dur:2},b:{dur:9,preds:[p('a','SS',1)],start:'2027-01-11'}});A.equal([...S.critical(g.r).on].join(''),'b');A.equal([...S.critical(g.r,true).on].sort().join(''),'ab');
g=go({s:{},a:{parent:'s',dur:2},b:{parent:'s',dur:4},c:{dur:9,preds:[p('s','SS',1)],start:'2027-01-18'}});A.equal([...S.critical(g.r,true).on].sort().join(''),'bc');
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
import('../docs/msproject.js').then(({toProject})=>{
const f={...H,name:'測<試>'},r=S.run(new Map(Object.entries({a:{name:'A&B',ord:1,dur:1.5,pct:50},s:{name:'S',ord:2,preds:[p('a','FF')]},b:{name:'b',ord:1,parent:'s',dur:2,x:{k:'值'}},m:{name:'m',ord:3,dur:0,preds:[p('b','SS',-.5)]},z:{name:'z',ord:4,dur:1,start:'2027-01-08',pm:true}})),f),x=toProject(S,r,f,[{n:'欄',get:r=>r.t.x?.k}]),T=x.split('<Task>').slice(1),has=(s,...l)=>l.forEach(q=>A(s.includes(q),q));
has(x,'<Name>標準</Name>','<Title>測&#60;試&#62;</Title>','<FromDate>2027-01-06T00:00:00</FromDate><ToDate>2027-01-06T23:59:00</ToDate>','<DayWorking>1</DayWorking><WorkingTimes>');
has(T[0],'A&#38;B','<Duration>PT12H0M0S</Duration>','<ActualDuration>PT6H0M0S</ActualDuration><RemainingDuration>PT6H0M0S</RemainingDuration>','<Finish>2027-01-05T12:00:00</Finish>');
A(!T[1].includes('PredecessorLink'));has(T[1],'<Summary>1</Summary>');has(T[2],'<OutlineLevel>2</OutlineLevel>','<FieldID>188743731</FieldID><Value>值</Value>','<ConstraintType>4</ConstraintType>');
has(T[3],'<Milestone>1</Milestone>','<PredecessorUID>3</PredecessorUID><Type>3</Type><CrossProject>0</CrossProject><LinkLag>-2400</LinkLag>');has(T[4],'<ConstraintDate>2027-01-08T13:00:00</ConstraintDate>');
console.log('MS Project 匯出測試全部通過')}).catch(e=>{console.error(e);process.exit(1)});
Promise.all([import('../docs/import.js'),import('../docs/msproject.js')]).then(async([I,{toProject}])=>{
let u=0;const uid=()=>'k'+(++u),F0={start:'2027-01-04',skip:true,hol:['2027-01-20'],mk:['2027-01-09'],name:'往返'},sig=r=>r.rows.map(q=>[q.t.name,q.lv,q.S,q.E,q.dur,q.pct,q.mk].join()).join('|');
// 匯出再匯入，排程要完全一樣
const o={a:{name:'A & <b>',dur:3,pct:50},s:{name:'S',preds:[p('a','SS',2)]},b:{name:'b',parent:'s',dur:2.5},c:{name:'c',parent:'s',dur:4,preds:[p('b','FF',1)],mile:true},m:{name:'m',dur:0,preds:[p('s')]},z:{name:'z',dur:1,start:'2027-01-19',pm:true,x:{k:'值'}}};
const T=new Map(Object.entries(o).map(([k,v],i)=>[k,{ord:i,...v}])),r=S.run(T,F0),M=I.readProject(S,toProject(S,r,F0,[{n:'欄',get:r=>r.t.x?.k}])),B=I.build(S,M,M.F,{uid});
A.equal(sig(B.r),sig(r));A.deepEqual(M.F.hol,F0.hol);A.deepEqual(M.F.mk,F0.mk);A.equal(B.diff.length,0);A.equal(B.pins,0);A.equal(Object.values(B.cols)[0].n,'欄');
A.throws(()=>I.readProject(S,'<Project><Tasks>'));A.throws(()=>I.readProject(S,'<a></a>'));A(I.isMpp(new Uint8Array([0xd0,0xcf,0x11,0xe0]).buffer));
// 六天工作制：週六列成補班日
const six=I.readProject(S,'<Project><StartDate>2027-01-04T08:00:00</StartDate><CalendarUID>1</CalendarUID><Calendars><Calendar><UID>1</UID><WeekDays><WeekDay><DayType>7</DayType><DayWorking>1</DayWorking></WeekDay></WeekDays></Calendar></Calendars><Tasks><Task><UID>1</UID><Name>x</Name><OutlineLevel>1</OutlineLevel><Start>2027-01-04T08:00:00</Start><Finish>2027-01-11T17:00:00</Finish><Duration>PT56H0M0S</Duration></Task></Tasks></Project>');
A(six.F.mk.includes('2027-01-09')&&!six.F.mk.includes('2027-01-10'));A.equal(I.build(S,six,six.F,{uid}).diff.length,0);
// Excel
const X=(t,f={skip:true})=>{const R=I.readTable(t),g=I.guess(R),M=I.tableModel(S,R,g.map,g.head,f,2027);return{g,M,B:I.build(S,M,{...M.F,...f},{uid})}},D=r=>S.toS(r.ds)+'~'+S.toS(r.de)+' '+r.dur;
let x=X('識別碼\t任務名稱\t工期\t開始時間\t完成時間\t前置任務\t完成百分比\n1\t準備\t5 工作日\t2027/1/4 上午 08:00\t2027/1/8 下午 05:00\t\t50%\n5\t"多行\n名"\t1 週\t2027年1月13日\t2027/1/19\t1FS+2 工作日\t0%');
A.deepEqual(x.g.map,['id','name','dur','start','end','preds','pct']);A.deepEqual(x.B.r.rows.map(D),['2027-01-04~2027-01-08 5','2027-01-13~2027-01-19 5']);A.equal(x.B.pins+x.B.diff.length+x.M.bad.length,0);A.equal(x.B.r.rows[1].t.name,'多行 名');
x=X('WBS碼\t工項名稱\t開始\t完成\t金額\n1\t一\t\t\t1,000\n1.1\t甲\t116/1/4\t116/1/6\t200\n1.2\t乙\t116/1/7\t116/1/12\t\n2\t丙\t116/2/30\t\t5');
A.deepEqual(x.B.r.rows.map(r=>r.lv+D(r)),['02027-01-04~2027-01-12 7','12027-01-04~2027-01-06 3','12027-01-07~2027-01-12 4','02027-01-04~2027-01-04 1']);A.equal(x.M.bad.length,1);A.deepEqual(x.M.cols,[{n:'金額',t:'num'}]);
x=X('整地\t3\t1/5\n　挖土\t2\t1/5\n收尾\t2\t1/11');A.deepEqual(x.g.map,['name','dur','start']);A.equal(x.B.r.rows[1].lv,1);
x=X('編號\t名稱\t工期\t前置作業\n1\ta\t2\t2\n2\tb\t2\t1');A(!x.B.r.cyc&&x.B.notes.length);
{let t='名稱\t工期\t開始\t前置作業';for(let i=0;i<1000;i++)t+=`\nt${i}\t2\t${S.toS(S.toN('2027-01-04')+i*7)}\t${i||''}`;const t0=Date.now(),{B}=X(t);A.equal(B.diff.length,0);A.equal(B.pins,999);A(Date.now()-t0<8000)}
// Excel 檔：自己壓一個最小的 .xlsx；PDF：直接給文字座標
const Q=await import('../docs/files.js'),zl=require('zlib');
const zip=L=>{const b=[],c=[];let o=0;for(const [n,t] of L){const N=Buffer.from(n),d=Buffer.from(t),z=zl.deflateRawSync(d),h=Buffer.alloc(30),e=Buffer.alloc(46);h.writeUInt32LE(0x04034b50);h.writeUInt16LE(8,8);h.writeUInt32LE(z.length,18);h.writeUInt32LE(d.length,22);h.writeUInt16LE(N.length,26);e.writeUInt32LE(0x02014b50);e.writeUInt16LE(8,10);e.writeUInt32LE(z.length,20);e.writeUInt32LE(d.length,24);e.writeUInt16LE(N.length,28);e.writeUInt32LE(o,42);b.push(h,N,z);c.push(e,N);o+=30+N.length+z.length}const C=Buffer.concat(c),e=Buffer.alloc(22);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(L.length,10);e.writeUInt32LE(C.length,12);e.writeUInt32LE(o,16);const r=Buffer.concat([...b,C,e]);return r.buffer.slice(r.byteOffset,r.byteOffset+r.length)};
const cell=(r,i,v)=>v===''?'':typeof v==='string'?`<c r="${'ABCDEFG'[i]}${r}" t="inlineStr"${v[0]==='>'?' s="3"':''}><is><t>${v.replace(/^>/,'')}</t></is></c>`:`<c r="${'ABCDEFG'[i]}${r}" s="${v[1]}"><v>${v[0]}</v></c>`;
const book=rows=>zip([['xl/workbook.xml','<workbook><sheets><sheet name="藏" state="hidden" r:id="r2"/><sheet name="排程 &amp; 表" sheetId="1" r:id="r1"/></sheets></workbook>'],['xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>'],['xl/styles.xml','<styleSheet><numFmts><numFmt numFmtId="170" formatCode="[$-404]e/m/d;@"/><numFmt numFmtId="171" formatCode="0&quot; day&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="170"/><xf numFmtId="0"><alignment horizontal="left" indent="1"/></xf><xf numFmtId="9"/><xf numFmtId="171"/></cellXfs></styleSheet>'],['xl/worksheets/sheet1.xml','<worksheet><sheetData>'+rows.map(([r,...L])=>`<row r="${r}">${L.map((v,i)=>cell(r,i,v)).join('')}</row>`).join('')+'</sheetData></worksheet>']]);
const G=(raw,f)=>{const g=I.guess(raw),R=raw.slice(g.at);R.no=raw.no?.slice(g.at);R.lv=raw.lv?.slice(g.at);const M=I.tableModel(S,R,g.map,g.head,f,2027);return{g,M,B:I.build(S,M,{...M.F,...f},{uid})}};
{const W=await Q.readXlsx(book([[1,'工程進度表'],[3,'工作項目','工期','開始日期','完成日期','進度'],[4,'整地','','','',''],[5,'>挖土',[3,5],[46391,1],[46393,2],[.5,4]],[7,'>回填','abc',[46394,1],[46395,1],[0,4]]]));
A.equal(W.length,1);A.equal(W[0].name,'排程 & 表');A.deepEqual(W[0].rows[3],[' 挖土','3','2027/01/04','2027/01/06','50%']);const g=G(W[0].rows,{skip:true});A.deepEqual(g.g.map,['name','dur','start','end','pct']);A.deepEqual(g.M.tasks.map(t=>t.par),[null,0,0]);A(g.M.bad.length===1&&g.M.bad[0].includes('第 7 列'));A.equal(g.B.diff.length,0);
await A.rejects(Q.readXlsx(new ArrayBuffer(50)),e=>!!e.say);A.deepEqual(Q.readCsv(new TextEncoder().encode('名稱,工期\n"a,b",3'))[0].rows,[['名稱','工期'],['a,b','3']])}
{const w=s=>[...s].reduce((n,c)=>n+(c>'\u2e80'?10:5),0),it=(s,x,y)=>({s,x,y,w:w(s),h:10}),R=(s,x,y)=>({s,x:x-w(s),y,w:w(s),h:10}),hd=y=>[it('識別碼',10,y),it('任務名稱',60,y),it('工期',200,y),it('開始時間',240,y),it('完成時間',310,y),it('負責人',380,y),it('一月 2027',440,y)];
const pages=[{items:[it('某某進度表',10,5),...hd(20),R('1',35,35),it('甲工程',60,35),R('30 d',228,35),it('2027/1/1',240,35),it('2027/1/30',310,35),R('2',35,50),it('名稱很長的任',70,50),it('務',70,62),R('10 d',228,50),it('2027/1/1',240,50),it('2027/1/10',310,50),it('李四',380,50),it('張三',460,50),it('第 1 頁',205,300)],edges:[]},{items:[...hd(20),R('3',35,35),it('乙',70,35),R('20 d',228,35),it('2027/1/11',240,35),it('2027/1/30',310,35)],edges:[]}];
const T=Q.pdfTable(pages);A.deepEqual(T.slice(1),[['1','甲工程','30 d','2027/1/1','2027/1/30',''],['2',' 名稱很長的任務','10 d','2027/1/1','2027/1/10','李四'],['3',' 乙','20 d','2027/1/11','2027/1/30','']]);const g=G(T,{skip:false});A.equal(I.workdays(g.M),false);A.deepEqual(g.M.tasks.map(t=>t.par),[null,0,0]);A.equal(g.B.diff.length+g.M.bad.length,0);
A.throws(()=>Q.pdfTable([{items:[],edges:[]}]),e=>/掃描/.test(e.say));A.throws(()=>Q.pdfTable([{items:[it('哈囉',1,1)],edges:[]}]),e=>/找不到/.test(e.say))}
console.log('檔案匯入測試全部通過')}).catch(e=>{console.error(e);process.exit(1)});
