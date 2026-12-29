// 對真的 Firebase 測試安全規則與同步。用法：node dev/live-test.mjs <成員碼> <管理者碼>；結束會清掉測試資料。
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, deleteUser } from 'firebase/auth';
import * as f from 'firebase/firestore';
import { firebaseConfig } from '../docs/firebase-config.js';
const [MC, AC] = process.argv.slice(2);
let bad = 0;
const ok = async (n, p) => { try { const r = await p; console.log('通過', n); return r; } catch (e) { bad++; console.log('失敗', n, e.code || e); } };
const no = async (n, p) => { try { await p; bad++; console.log('失敗（應該被擋）', n); } catch (e) { if (e.code === 'permission-denied') console.log('通過（有擋下）', n); else { bad++; console.log('失敗', n, e.code || e); } } };
const mk = async n => { const a = initializeApp(firebaseConfig, n), { user } = await signInAnonymously(getAuth(a)), db = f.getFirestore(a); return { user, id: user.uid, d: p => f.doc(db, p), c: p => f.collection(db, p) }; };
const [A, B, X] = await Promise.all(['a', 'b', 'x'].map(mk));
const T = 'zz' + Date.now(), F = 'folders/' + T, P = 'projects/' + T, Q = P + 'b';
await Promise.all([
  no('沒加入就讀資料夾', f.getDocs(X.c('folders'))), no('沒加入就讀專案', f.getDocs(X.c('projects'))), no('沒加入就讀邀請碼', f.getDoc(X.d('config/invite'))),
  no('重設邀請碼', f.setDoc(X.d('config/invite'), { member: 'hackhack1', admin: 'hackhack2' })),
  no('亂猜邀請碼', f.setDoc(X.d('members/' + X.id), { code: 'guess-wrong', role: 'member' })), no('用成員碼當管理者', f.setDoc(X.d('members/' + X.id), { code: MC, role: 'admin' })),
  no('沒加入就寫任務', f.setDoc(X.d(P + '/tasks/t'), { name: 'x' })),
  ok('管理者加入', f.setDoc(A.d('members/' + A.id), { code: AC, role: 'admin' })), ok('成員加入', f.setDoc(B.d('members/' + B.id), { code: MC, role: 'member' }))
]);
await Promise.all([ok('管理者名字', f.setDoc(A.d('people/' + A.id), { name: '測試甲' })), ok('成員名字', f.setDoc(B.d('people/' + B.id), { name: '測試乙' }))]);
await ok('建立資料夾', f.setDoc(A.d(F), { name: '測試', by: A.id }));
await ok('成員建立自己的專案', f.setDoc(B.d(Q), { name: '測試乙', by: B.id, folder: T }));
await ok('建立專案', f.setDoc(A.d(P), { name: '測試', by: A.id, folder: T }));
await Promise.all([
  no('成員讀邀請碼', f.getDoc(B.d('config/invite'))), no('成員列出成員文件', f.getDocs(B.c('members'))), no('成員刪別人的專案', f.deleteDoc(B.d(P))), no('成員刪別人的資料夾', f.deleteDoc(B.d(F))),
  no('成員改專案建立者', f.updateDoc(B.d(P), { by: B.id })), no('成員移除管理者', f.deleteDoc(B.d('members/' + A.id))), no('成員改別人的專案設定', f.updateDoc(B.d(P), { skip: false })), no('成員在別人的專案加任務', f.setDoc(B.d(P + '/tasks/z'), { name: 'x' })),
  no('成員改別人的資料夾', f.updateDoc(B.d(F), { name: 'x' })), no('成員把自己的專案轉給別人', f.updateDoc(B.d(Q), { by: A.id })), ok('成員看別人的專案', f.getDocsFromServer(B.c(P + '/tasks'))),
  ok('成員改自己的專案設定', f.updateDoc(B.d(Q), { skip: false })), ok('管理者讀邀請碼', f.getDoc(A.d('config/invite')))
]);
await ok('同步：乙即時收到甲的任務，且同時改不同欄位不互蓋', (async () => {
  const got = pred => new Promise((r, j) => { const t0 = Date.now(), t = setTimeout(() => j(Error('逾時')), 15000), u = f.onSnapshot(B.c(Q + '/tasks'), s => { const d = s.docs[0]?.data(); if (d && !s.metadata.hasPendingWrites && pred(d)) { clearTimeout(t); u(); r(Date.now() - t0); } }, j); });
  const g = got(d => d.dur === 5 && d.pct === 40 && d.x.a === 1);
  await f.setDoc(A.d(Q + '/tasks/t'), { name: '任務', dur: 1, pct: 0, x: { a: 1 } });
  await Promise.all([f.updateDoc(A.d(Q + '/tasks/t'), { dur: 5 }), f.updateDoc(B.d(Q + '/tasks/t'), { pct: 40 })]);
  await g;
})());
await ok('管理者轉移專案擁有者', f.updateDoc(A.d(P), { by: B.id }));
await ok('轉移後新擁有者可編輯', f.setDoc(B.d(P + '/tasks/t'), { name: '乙' }));
await no('成員刪管理者轉出前的資料夾', f.deleteDoc(B.d(F)));
await ok('移除成員', f.deleteDoc(A.d('members/' + B.id)));
await no('被移除後讀資料', f.getDocsFromServer(B.c('projects')));
for (const p of [P + '/tasks/t', Q + '/tasks/t', P, Q, F, 'people/' + B.id, 'people/' + A.id]) await ok('清理 ' + p.split('/')[0], f.deleteDoc(A.d(p)));
await f.deleteDoc(A.d('members/' + A.id));
await Promise.all([A, B, X].map(u => deleteUser(u.user)));
console.log(bad ? `有 ${bad} 項失敗` : '線上測試全部通過'); process.exit(bad ? 1 : 0);
