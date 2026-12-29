// 只供本機測試：用 localStorage + BroadcastChannel 取代 Firebase。?u=xxx 換使用者；按 Google 登入會直接成功。u1 預設已登入，資料夾的邀請碼按「分享」取得
const K='mockdb4',ch=new BroadcastChannel(K),L=new Set(),me=new URLSearchParams(location.search).get('u')||'u1';
const rd=()=>JSON.parse(localStorage.getItem(K)||'{}'),fire=()=>L.forEach(f=>f());ch.onmessage=fire;
const cp=d=>JSON.parse(JSON.stringify(d)),wr=async f=>{const d=rd();f(d);localStorage.setItem(K,JSON.stringify(d));fire();ch.postMessage(1);await new Promise(r=>setTimeout(r,60))};
const mg=(a,d)=>{for(const k in d)a[k]=d[k]&&typeof d[k]=='object'&&!Array.isArray(d[k])?mg(a[k]&&typeof a[k]=='object'?a[k]:{},d[k]):d[k];return a};
const doc=p=>({set:d=>wr(x=>{x[p]=cp(d)}),update:d=>rd()[p]?wr(x=>mg(x[p],cp(d))):Promise.reject({code:'not-found'}),delete:()=>wr(x=>{delete x[p]})});
const col=(p,n=1e9)=>{const snap=()=>({metadata:{fromCache:false},docs:Object.entries(rd()).filter(([k])=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).slice(0,n).map(([k,v])=>({id:k.split('/').pop(),data:()=>v}))});
return{limit:m=>col(p,m),get:async()=>snap(),onSnapshot(f){let last;const g=()=>{const s=snap(),j=JSON.stringify(s.docs.map(d=>[d.id,d.data()]));if(j!==last){last=j;f(s)}};L.add(g);setTimeout(g);return()=>L.delete(g)}}};
const day=()=>Math.floor((Date.now()+288e5)/864e5),A='auth/'+me;
const session=async()=>{const a=rd()[A]||(me=='u1'?{google:true}:null);if(!a)return{uid:null,google:false,name:'',spaces:[]};
if(a.google&&!rd()['spaces/'+me])await wr(x=>{x[A]={google:true};x['spaces/'+me]={name:'測試'+me};x[`spaces/${me}/members/${me}`]={role:'admin'};x[`spaces/${me}/people/${me}`]??={name:'測試'+me}});
const d=rd(),S=[],G={};for(const k in d){let m;if((m=/^spaces\/([^/]+)\/members\/([^/]+)$/.exec(k))&&m[2]==me)S.push({id:m[1],name:d['spaces/'+m[1]].name,role:'admin'});
if((m=/^spaces\/([^/]+)\/folders\/([^/]+)\/members\/([^/]+)$/.exec(k))&&m[3]==me&&d[`spaces/${m[1]}/folders/${m[2]}`])(G[m[1]]??={id:m[1],name:d['spaces/'+m[1]].name,role:'member',folders:[]}).folders.push(m[2])}
for(const g of Object.values(G))if(!S.some(s=>s.id==g.id))S.push(g);
return{uid:me,google:!!a.google,name:a.google?'測試'+me:'',spaces:S.sort((a,b)=>(b.id==me)-(a.id==me))}};
const under=p=>Object.keys(rd()).filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).map(k=>k.split('/').pop());
const at=w=>{const root=`spaces/${w}/`;return{db:{doc:p=>doc(root+p),collection:p=>col(root+p)},
watch(sp,on,bad){let gone=0;L.add(()=>{const d=rd();if(!gone&&!(sp.role=='admin'?d[`${root}members/${me}`]:sp.folders.every(f=>d[`${root}folders/${f}/members/${me}`]))){gone=1;bad();bad();bad()}});for(const k of['people','folders','projects'])col(root+k).onSnapshot(s=>on[k](sp.role=='admin'?s:{...s,docs:s.docs.filter(d=>k=='people'||sp.folders.includes(k=='folders'?d.id:d.data().folder))}))},
async code(f,n){const k=`${root}folders/${f}/priv/code`,o=rd()[k];if(o&&o.day==day()&&!n)return o.code;const c=Array.from({length:6},()=>'abcdefghjkmnpqrstuvwxyz23456789'[Math.random()*31|0]).join('');await wr(x=>{x[k]={code:c,day:day()};x['codes/'+c]={ws:w,folder:f,day:day()}});return c},
admins:async()=>under(root+'members'),dropAdmin:i=>doc(root+'members/'+i).delete(),members:async f=>under(`${root}folders/${f}/members`),kick:(f,i)=>doc(`${root}folders/${f}/members/${i}`).delete(),
dropFolder:f=>wr(x=>{for(const k in x)if(k==root+'folders/'+f||k.startsWith(root+'folders/'+f+'/'))delete x[k]})}};
export const Store={init:session,at,
async google(){await wr(x=>{x[A]={google:true}});return session()},
async join(c,name){const x=rd(),w=x['codes/'+c],s=w&&'spaces/'+w.ws,at=w&&`${s}/folders/${w.folder}`,p=w&&x[at+'/priv/code'];if(!p||p.code!=c||p.day!=day())throw{code:'bad_code'};
if(!x[`${s}/members/${me}`])await wr(x=>{x[A]??={google:false};x[`${at}/members/${me}`]??={code:c};x[`${s}/people/${me}`]={name}});return{ws:w.ws,folder:w.folder}},
rename:(name,S)=>wr(x=>{S.forEach(s=>x[`spaces/${s.id}/people/${me}`]={name});if(x['spaces/'+me])x['spaces/'+me].name=name}),
quit:(s,only)=>wr(x=>{delete x[`spaces/${s.id}/members/${me}`];(only?[only]:s.folders||[]).forEach(f=>delete x[`spaces/${s.id}/folders/${f}/members/${me}`])}),leave:()=>wr(x=>{delete x[A]})};
