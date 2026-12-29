// 只供本機測試：用 localStorage + BroadcastChannel 取代 Firebase。邀請碼：member-code／admin-code
const K='mockdb2',ch=new BroadcastChannel(K),L=new Set(),me=new URLSearchParams(location.search).get('u')||'u1';
const rd=()=>JSON.parse(localStorage.getItem(K)||'{}'),fire=()=>L.forEach(f=>f());ch.onmessage=fire;
const cp=d=>JSON.parse(JSON.stringify(d)),wr=async f=>{const d=rd();f(d);localStorage.setItem(K,JSON.stringify(d));fire();ch.postMessage(1);await new Promise(r=>setTimeout(r,60))};
const mg=(a,d)=>{for(const k in d)a[k]=d[k]&&typeof d[k]=='object'&&!Array.isArray(d[k])?mg(a[k]&&typeof a[k]=='object'?a[k]:{},d[k]):d[k];return a};
const doc=p=>({set:d=>wr(x=>{x[p]=cp(d)}),update:d=>rd()[p]?wr(x=>mg(x[p],cp(d))):Promise.reject({code:'not-found'}),delete:()=>wr(x=>{delete x[p]})});
const col=(p,n=1e9)=>{const snap=()=>({metadata:{fromCache:false},docs:Object.entries(rd()).filter(([k])=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).slice(0,n).map(([k,v])=>({id:k.split('/').pop(),data:()=>v}))});
return{limit:m=>col(p,m),get:async()=>snap(),onSnapshot(f){let last;const g=()=>{const s=snap(),j=JSON.stringify(s.docs.map(d=>[d.id,d.data()]));if(j!==last){last=j;f(s)}};L.add(g);setTimeout(g);return()=>L.delete(g)}}};
let inv={member:'member-code',admin:'admin-code'};
export const Store={db:{doc,collection:p=>col(p)},init:async()=>({uid:me,member:rd()['members/'+me]||null}),
async join(c,name){const role=c==inv.member?'member':c==inv.admin?'admin':null;if(!role)throw{code:'bad_code'};await doc('members/'+me).set({role});await doc('people/'+me).set({name});return{role}},
leave:()=>doc('members/'+me).delete(),invite:async()=>inv,setInvite:async d=>{inv=d},members:async()=>col('members').get().then(s=>s.docs.map(d=>({id:d.id,role:d.data().role}))),kick:i=>doc('members/'+i).delete()};
