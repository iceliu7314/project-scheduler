// 對真的 Firebase 測試安全規則與同步。用法：node dev/live-test.mjs <環境 id> <該環境今天的邀請碼>
// 會以「成員」身分加入那個環境，測完離開並清掉測試資料；管理者功能需要 Google 登入，請在網站上測
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, deleteUser } from 'firebase/auth';
import * as f from 'firebase/firestore';
import { firebaseConfig } from '../docs/firebase-config.js';
const [WS, CODE] = process.argv.slice(2), S = 'spaces/' + WS;
let bad = 0;
const ok = async (n, p) => { try { const r = await p; console.log('通過', n); return r; } catch (e) { bad++; console.log('失敗', n, e.code || e); } };
const no = async (n, p) => { try { await p; bad++; console.log('失敗（應該被擋）', n); } catch (e) { if (e.code === 'permission-denied') console.log('通過（有擋下）', n); else { bad++; console.log('失敗', n, e.code || e); } } };
const mk = async n => { const a = initializeApp(firebaseConfig, n), { user } = await signInAnonymously(getAuth(a)), db = f.getFirestore(a); return { user, id: user.uid, d: p => f.doc(db, p), c: p => f.collection(db, p) }; };
const [B, X, Y] = await Promise.all(['b', 'x', 'y'].map(mk)), day = Math.floor((Date.now() + 288e5) / 864e5);
const T = 'zz' + Date.now(), F = `${S}/folders/${T}`, Q = `${S}/projects/${T}`;
await Promise.all([
  ...['folders', 'projects', 'people', 'members'].map(c => no('外人讀 ' + c, f.getDocs(X.c(`${S}/${c}`)))),
  no('外人讀環境', f.getDoc(X.d(S))), no('外人讀邀請碼', f.getDoc(X.d(S + '/priv/code'))), no('外人列出所有邀請碼', f.getDocs(X.c('codes'))), no('外人列出所有環境', f.getDocs(X.c('spaces'))),
  no('外人改邀請碼', f.setDoc(X.d(S + '/priv/code'), { code: 'hack22', day })), no('外人建立對照碼', f.setDoc(X.d('codes/hack22'), { ws: WS, day })),
  no('亂猜邀請碼', f.setDoc(X.d(`${S}/members/${X.id}`), { role: 'member', code: 'aaaaaa' })), no('不給邀請碼', f.setDoc(X.d(`${S}/members/${X.id}`), { role: 'member' })),
  no('用邀請碼當管理者', f.setDoc(X.d(`${S}/members/${X.id}`), { role: 'admin', code: CODE })), no('用邀請碼加別人', f.setDoc(X.d(`${S}/members/${Y.id}`), { role: 'member', code: CODE })),
  no('匿名者建立自己的環境', f.setDoc(X.d('spaces/' + X.id), { name: 'x', at: 1 })), no('匿名者自任環境管理者', f.setDoc(X.d(`spaces/${X.id}/members/${X.id}`), { role: 'admin' })),
  no('冒充擁有者', f.setDoc(X.d(`${S}/members/${WS}`), { role: 'admin' })), no('讀別人的環境清單', f.getDocs(X.c(`users/${WS}/joined`))), no('舊的資料夾路徑', f.getDocs(X.c('folders'))), no('舊的邀請碼路徑', f.getDoc(X.d('config/invite')))
]);
const link = await ok('用邀請碼查環境', f.getDocFromServer(B.d('codes/' + CODE))); if (link?.data()?.ws !== WS) { bad++; console.log('失敗 對照不符'); }
for (const U of [B, Y]) { await ok('成員加入', f.setDoc(U.d(`${S}/members/${U.id}`), { role: 'member', code: CODE })); await ok('設定名字', f.setDoc(U.d(`${S}/people/${U.id}`), { name: '測試' })); }
await ok('成員建立資料夾', f.setDoc(B.d(F), { name: '測試', by: B.id })); await ok('成員建立專案', f.setDoc(B.d(Q), { name: '測試', by: B.id, folder: T }));
await Promise.all([
  no('成員讀邀請碼', f.getDoc(B.d(S + '/priv/code'))), no('成員列出成員', f.getDocs(B.c(S + '/members'))), no('成員自升管理者', f.setDoc(B.d(`${S}/members/${B.id}`), { role: 'admin' })), no('成員移除擁有者', f.deleteDoc(B.d(`${S}/members/${WS}`))),
  no('成員改環境名稱', f.updateDoc(B.d(S), { name: 'x' })), no('成員改別人的專案', f.updateDoc(Y.d(Q), { skip: false })), no('成員刪別人的專案', f.deleteDoc(Y.d(Q))), no('成員在別人的專案加任務', f.setDoc(Y.d(Q + '/tasks/z'), { name: 'x' })),
  no('成員改別人的資料夾', f.updateDoc(Y.d(F), { name: 'x' })), no('成員把專案轉給別人', f.updateDoc(B.d(Q), { by: Y.id })), ok('成員看別人的專案', f.getDocsFromServer(Y.c(Q + '/tasks'))), ok('成員改自己的專案', f.updateDoc(B.d(Q), { skip: false }))
]);
await ok('同步：另一位成員即時看到，不同欄位不互蓋', (async () => {
  const g = new Promise((r, j) => { const t = setTimeout(() => j(Error('逾時')), 15000), u = f.onSnapshot(Y.c(Q + '/tasks'), s => { const d = s.docs[0]?.data(); if (d?.dur === 5 && d.pct === 40 && d.x.a === 1) { clearTimeout(t); u(); r(); } }, j); });
  await f.setDoc(B.d(Q + '/tasks/t'), { name: '任務', dur: 1, pct: 0, x: { a: 1 } });
  await Promise.all([f.updateDoc(B.d(Q + '/tasks/t'), { dur: 5 }), f.updateDoc(B.d(Q + '/tasks/t'), { pct: 40 })]); await g;
})());
for (const p of [Q + '/tasks/t', Q, F]) await ok('清理', f.deleteDoc(B.d(p)));
for (const U of [B, Y]) { await ok('清理名字', f.deleteDoc(U.d(`${S}/people/${U.id}`))); await ok('成員離開', f.deleteDoc(U.d(`${S}/members/${U.id}`))); }
await no('離開後讀資料', f.getDocsFromServer(B.c(S + '/projects')));
await Promise.all([B, X, Y].map(u => deleteUser(u.user)));
console.log(bad ? `有 ${bad} 項失敗` : '線上測試全部通過'); process.exit(bad ? 1 : 0);
