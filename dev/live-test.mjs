// 對真的 Firebase 測試安全規則與同步。用法：node dev/live-test.mjs <環境 id> <有分享的資料夾> <它今天的邀請碼> <沒分享的資料夾> <沒分享資料夾裡的專案>
// 請用測試用的資料夾。會以「成員」身分加入，測完離開並清掉測試資料；管理者功能需要登入，請在網站上測
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, deleteUser } from 'firebase/auth';
import * as f from 'firebase/firestore';
import { firebaseConfig } from '../docs/firebase-config.js';
const [WS, F1, CODE, F2, P2] = process.argv.slice(2), S = 'spaces/' + WS;
let bad = 0;
const ok = async (n, p) => { try { const r = await p; console.log('通過', n); return r; } catch (e) { bad++; console.log('失敗', n, e.code || e); } };
const no = async (n, p) => { try { await p; bad++; console.log('失敗（應該被擋）', n); } catch (e) { if (e.code === 'permission-denied') console.log('通過（有擋下）', n); else { bad++; console.log('失敗', n, e.code || e); } } };
const mk = async n => { const a = initializeApp(firebaseConfig, n), { user } = await signInAnonymously(getAuth(a)), db = f.getFirestore(a); return { user, id: user.uid, d: p => f.doc(db, p), c: p => f.collection(db, p) }; };
const [B, X, Y] = await Promise.all(['b', 'x', 'y'].map(mk)), day = Math.floor((Date.now() + 288e5) / 864e5);
const T = 'zz' + Date.now(), F = `${S}/folders/${F1}`, G = `${S}/folders/${F2}`, Q = `${S}/projects/${T}`, H = `${S}/projects/${P2}`;
const inF = (U, id) => f.query(U.c(S + '/projects'), f.where('folder', '==', id));
const secret = (who, U) => [
  no(who + '讀沒分享的資料夾', f.getDoc(U.d(G))), no(who + '讀沒分享的專案', f.getDoc(U.d(H))), no(who + '列出沒分享資料夾的專案', f.getDocsFromServer(inF(U, F2))), no(who + '讀沒分享的任務', f.getDocsFromServer(U.c(H + '/tasks'))),
  no(who + '讀沒分享資料夾的名單', f.getDocs(U.c(G + '/people'))), no(who + '讀沒分享資料夾的邀請碼', f.getDoc(U.d(G + '/priv/code'))), no(who + '在沒分享的資料夾開專案', f.setDoc(U.d(Q + 'x'), { name: 'x', by: U.id, folder: F2 })),
  ...['folders', 'projects', 'people', 'members'].map(c => no(who + '列出全部 ' + c, f.getDocsFromServer(U.c(`${S}/${c}`)))),
  no(who + '讀環境', f.getDoc(U.d(S))), no(who + '讀邀請碼', f.getDoc(U.d(F + '/priv/code'))), no(who + '列出資料夾成員', f.getDocs(U.c(F + '/members'))), no(who + '列出所有邀請碼', f.getDocs(U.c('codes'))), no(who + '改邀請碼', f.setDoc(U.d(F + '/priv/code'), { code: 'hack22', day })),
  no(who + '用這組碼進另一個資料夾', f.setDoc(U.d(`${G}/members/${U.id}`), { code: CODE })), no(who + '把對照碼指到這裡', f.setDoc(U.d('codes/hack22'), { ws: WS, folder: F1, day })), no(who + '自任管理者', f.setDoc(U.d(`${S}/members/${U.id}`), { role: 'admin' })),
  no(who + '讀別人的清單', f.getDocs(U.c(`users/${WS}/folders`))), no(who + '建立資料夾', f.setDoc(U.d(`${S}/folders/${T}`), { name: 'x', by: U.id }))
];
await Promise.all([...secret('外人', X), no('外人讀分享的資料夾', f.getDoc(X.d(F))), no('外人列出分享資料夾的專案', f.getDocsFromServer(inF(X, F1))), no('外人亂猜邀請碼', f.setDoc(X.d(`${F}/members/${X.id}`), { code: 'aaaaaa' })), no('外人不給邀請碼', f.setDoc(X.d(`${F}/members/${X.id}`), {})),
  no('外人幫別人加入', f.setDoc(X.d(`${F}/members/${Y.id}`), { code: CODE })), no('匿名者建立自己的環境', f.setDoc(X.d('spaces/' + X.id), { name: 'x', at: 1 })), no('匿名者自任自己環境的管理者', f.setDoc(X.d(`spaces/${X.id}/members/${X.id}`), { role: 'admin' }))]);
const link = await ok('用邀請碼查資料夾', f.getDocFromServer(B.d('codes/' + CODE))); if (link?.data()?.folder !== F1) { bad++; console.log('失敗 對照不符'); }
await Promise.all([B, Y].map(async U => { await ok('成員加入', f.setDoc(U.d(`${F}/members/${U.id}`), { code: CODE })); await ok('設定名字', f.setDoc(U.d(`${F}/people/${U.id}`), { name: '測試' })); await ok('登記名字', f.setDoc(U.d(`${S}/people/${U.id}`), { name: '測試', folder: F1 })); }));
await ok('成員開立專案', f.setDoc(B.d(Q), { name: '測試', by: B.id, folder: F1 }));
await ok('成員列出分享資料夾的專案', f.getDocsFromServer(inF(Y, F1)).then(s => { if (!s.docs.some(d => d.id === T)) throw Error('少了專案'); })); // 要在下面那些會被擋的寫入之前，否則本機會暫時把專案藏起來
await Promise.all([...secret('成員', B), ok('成員讀分享的資料夾', f.getDocFromServer(B.d(F))), ok('成員讀資料夾名單', f.getDocsFromServer(B.c(F + '/people'))),
  no('成員改資料夾', f.updateDoc(B.d(F), { name: 'x' })), no('成員移除別人', f.deleteDoc(B.d(`${F}/members/${Y.id}`))), no('成員移除擁有者', f.deleteDoc(B.d(`${S}/members/${WS}`))),
  no('成員改別人的專案', f.updateDoc(Y.d(Q), { skip: false })), no('成員刪別人的專案', f.deleteDoc(Y.d(Q))), no('成員在別人的專案加任務', f.setDoc(Y.d(Q + '/tasks/z'), { name: 'x' })), no('成員把專案轉給別人', f.updateDoc(B.d(Q), { by: Y.id })), no('成員把專案搬到沒分享的資料夾', f.updateDoc(B.d(Q), { folder: F2 })),
  ok('成員看別人的任務', f.getDocsFromServer(Y.c(Q + '/tasks'))), ok('成員改自己的專案', f.updateDoc(B.d(Q), { skip: false }))
]);
await ok('同步：另一位成員即時看到，不同欄位不互蓋', (async () => {
  const g = new Promise((r, j) => { const t = setTimeout(() => j(Error('逾時')), 15000), u = f.onSnapshot(Y.c(Q + '/tasks'), s => { const d = s.docs[0]?.data(); if (d?.dur === 5 && d.pct === 40 && d.x.a === 1) { clearTimeout(t); u(); r(); } }, j); });
  await f.setDoc(B.d(Q + '/tasks/t'), { name: '任務', dur: 1, pct: 0, x: { a: 1 } });
  await Promise.all([f.updateDoc(B.d(Q + '/tasks/t'), { dur: 5 }), f.updateDoc(B.d(Q + '/tasks/t'), { pct: 40 })]); await g;
})());
for (const p of [Q + '/tasks/t', Q]) await ok('清理', f.deleteDoc(B.d(p)));
await Promise.all([B, Y].map(async U => { await ok('清理名字', f.deleteDoc(U.d(`${F}/people/${U.id}`))); await ok('成員離開', f.deleteDoc(U.d(`${F}/members/${U.id}`))); }));
await no('離開後讀專案', f.getDocsFromServer(inF(B, F1)));
console.log('NAMES', B.id, Y.id); // 環境名單裡的測試名字要由管理者刪除
await Promise.all([B, X, Y].map(u => deleteUser(u.user)));
console.log(bad ? `有 ${bad} 項失敗` : '線上測試全部通過'); process.exit(bad ? 1 : 0);
