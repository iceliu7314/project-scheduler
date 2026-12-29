// 只供本機測試：用 localStorage + BroadcastChannel 取代 Firebase。?u=xxx 換使用者；按 Google 登入會直接成功。u1 預設已登入，環境 u1 的邀請碼看「分享邀請碼」
const K='mockdb3',ch=new BroadcastChannel(K),L=new Set(),me=new URLSearchParams(location.search).get('u')||'u1';let root='';
const rd=()=>JSON.parse(localStorage.getItem(K)||'{}'),fire=()=>L.forEach(f=>f());ch.onmessage=fire;
const cp=d=>JSON.parse(JSON.stringify(d)),wr=async f=>{const d=rd();f(d);localStorage.setItem(K,JSON.stringify(d));fire();ch.postMessage(1);await new Promise(r=>setTimeout(r,60))};
const mg=(a,d)=>{for(const k in d)a[k]=d[k]&&typeof d[k]=='object'&&!Array.isArray(d[k])?mg(a[k]&&typeof a[k]=='object'?a[k]:{},d[k]):d[k];return a};
const doc=(q,p=root+q)=>({set:d=>wr(x=>{x[p]=cp(d)}),update:d=>rd()[p]?wr(x=>mg(x[p],cp(d))):Promise.reject({code:'not-found'}),delete:()=>wr(x=>{delete x[p]})});
const col=(q,n=1e9,p=root+q)=>{const snap=()=>({metadata:{fromCache:false},docs:Object.entries(rd()).filter(([k])=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).slice(0,n).map(([k,v])=>({id:k.split('/').pop(),data:()=>v}))});
return{limit:m=>col(q,m,p),get:async()=>snap(),onSnapshot(f){let last;const g=()=>{const s=snap(),j=JSON.stringify(s.docs.map(d=>[d.id,d.data()]));if(j!==last){last=j;f(s)}};L.add(g);setTimeout(g);return()=>L.delete(g)}}};
const day=()=>Math.floor((Date.now()+288e5)/864e5),A='auth/'+me;
const session=async()=>{const a=rd()[A]||(me=='u1'?{google:true}:null);if(!a)return{uid:null,google:false,name:'',spaces:[]};
if(a.google&&!rd()['spaces/'+me])await wr(x=>{x[A]={google:true};x['spaces/'+me]={name:'測試'+me};x[`spaces/${me}/members/${me}`]={role:'admin'};x[`spaces/${me}/people/${me}`]??={name:'測試'+me}});
const d=rd();return{uid:me,google:!!a.google,name:a.google?'測試'+me:'',spaces:Object.keys(d).filter(k=>/^spaces\/[^/]+$/.test(k)&&d[`${k}/members/${me}`]).map(k=>({id:k.slice(7),name:d[k].name,role:d[`${k}/members/${me}`].role})).sort((a,b)=>(b.id==me)-(a.id==me))}};
export const Store={db:{doc:p=>doc(p),collection:p=>col(p)},init:session,open(w){root=`spaces/${w}/`},
async google(){await wr(x=>{x[A]={google:true}});return session()},
async join(c,name){const x=rd(),w=x['codes/'+c],p=w&&x[`spaces/${w.ws}/priv/code`];if(!p||p.code!=c||p.day!=day())throw{code:'bad_code'};const s='spaces/'+w.ws;
await wr(x=>{x[A]??={google:false};x[`${s}/members/${me}`]??={role:'member'};x[`${s}/people/${me}`]??={name}});return w.ws},
async code(n){const k=root+'priv/code',o=rd()[k];if(o&&o.day==day()&&!n)return o.code;const c=Array.from({length:6},()=>'abcdefghjkmnpqrstuvwxyz23456789'[Math.random()*31|0]).join(''),w=root.split('/')[1];await wr(x=>{x[k]={code:c,day:day()};x['codes/'+c]={ws:w,day:day()}});return c},
rename:(name,S)=>wr(x=>{S.forEach(s=>x[`spaces/${s.id}/people/${me}`]={name});if(x['spaces/'+me])x['spaces/'+me].name=name}),
quit:w=>wr(x=>{delete x[`spaces/${w}/members/${me}`]}),leave:()=>wr(x=>{delete x[A]}),members:async()=>col('members').get().then(s=>s.docs.map(d=>({id:d.id,role:d.data().role}))),
setRole:(i,role)=>doc('members/'+i).set({role}),kick:i=>doc('members/'+i).delete()};
