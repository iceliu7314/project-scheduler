// 第一次設定用：建立兩組隨機邀請碼並印在終端機。已經建立過就不會覆蓋。
import { randomInt } from 'node:crypto';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, deleteUser } from 'firebase/auth';
import { getFirestore, doc, setDoc } from 'firebase/firestore';
import { firebaseConfig } from '../docs/firebase-config.js';
const code = n => Array.from({ length: n }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');
const app = initializeApp(firebaseConfig), { user } = await signInAnonymously(getAuth(app));
const v = { member: code(10), admin: code(16) };
try { await setDoc(doc(getFirestore(app), 'config/invite'), v); console.log(`成員邀請碼：${v.member}\n管理者邀請碼：${v.admin}`); }
catch (e) { console.log('沒有建立：邀請碼可能已經存在。', e.code); process.exitCode = 1; }
await deleteUser(user); process.exit();
