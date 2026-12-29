// 與 Firebase 溝通的唯一一層：Google 或匿名登入 + 每日邀請碼 + Firestore 即時同步。
// 每個環境的資料都在 spaces/{擁有者 uid}/ 底下；Store.open 選定環境後，db 的路徑都從那裡算起。
import { firebaseConfig } from './firebase-config.js?v=20261229162045';
const V = 'https://www.gstatic.com/firebasejs/13.5.1/';
let app, fs, au, auth, dbi, uid, root = '';

const flat = (d, pre = []) => Object.entries(d).flatMap(([k, v]) =>
  v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? flat(v, [...pre, k]) : [[[...pre, k], v]]);
const snap = s => ({ metadata: { fromCache: s.metadata.fromCache }, docs: s.docs.map(d => ({ id: d.id, data: () => d.data() })) });
const abs = p => fs.doc(dbi, p), ref = p => abs(root + p);
const col = q => ({
  limit: n => col(fs.query(q, fs.limit(n))),
  get: async () => snap(await fs.getDocsFromServer(q)),
  onSnapshot: (ok, bad) => fs.onSnapshot(q, { includeMetadataChanges: true }, s => ok(snap(s)), bad)
});
const db = {
  doc: p => ({
    set: d => fs.setDoc(ref(p), d),
    // 只更新有改的欄位（巢狀欄位也一樣），兩人改同一任務的不同欄位不會互蓋
    update: d => fs.updateDoc(ref(p), ...flat(d).flatMap(([k, v]) => [new fs.FieldPath(...k), v])),
    delete: () => fs.deleteDoc(ref(p))
  }),
  collection: p => col(fs.collection(dbi, root + p))
};
const fail = code => Object.assign(new Error(code), { code });

const read = async p => { const d = await fs.getDocFromServer(abs(p)); return d.exists() ? d.data() : null; };
const denied = e => e.code === 'permission-denied';
const today = () => Math.floor((Date.now() + 288e5) / 864e5); // 台灣時間的日期編號，與 firestore.rules 相同
const random = () => { // 去掉容易看錯的 0 1 i l o；用拒絕取樣避免偏向某些字
  const A = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = '';
  while (s.length < 6) for (const b of crypto.getRandomValues(new Uint8Array(12))) if (b < 248 && s.length < 6) s += A[b % 31];
  return s;
};
const gname = u => (u.displayName || u.providerData[0]?.displayName || '').trim().slice(0, 40);
async function listSpaces() {
  const L = await fs.getDocsFromServer(fs.collection(dbi, `users/${uid}/joined`));
  const R = await Promise.all(L.docs.map(async ({ id }) => {
    try {
      const m = await read(`spaces/${id}/members/${uid}`), s = m && await read('spaces/' + id);
      if (s) return { id, role: m.role, name: s.name };
    } catch (e) { if (!denied(e)) throw e; }
    if (id !== uid) await fs.deleteDoc(abs(`users/${uid}/joined/${id}`)); // 已被移除的環境
  }));
  return R.filter(Boolean).sort((a, b) => (b.id === uid) - (a.id === uid) || a.name.localeCompare(b.name));
}
// 登入後的狀態；Google 帳號第一次登入時建立自己的環境
async function session() {
  const u = auth.currentUser; if (!u) return { uid: null, google: false, name: '', spaces: [] };
  uid = u.uid;
  const google = !u.isAnonymous, name = gname(u) || 'Google 使用者'; let spaces = await listSpaces();
  if (google && !spaces.some(s => s.id === uid)) {
    const own = 'spaces/' + uid;
    if (!await read(`${own}/members/${uid}`)) await fs.setDoc(abs(`${own}/members/${uid}`), { role: 'admin' });
    if (!await read(own)) await fs.setDoc(abs(own), { name, at: Date.now() });
    if (!await read(`${own}/people/${uid}`)) await fs.setDoc(abs(`${own}/people/${uid}`), { name });
    await fs.setDoc(abs(`users/${uid}/joined/${uid}`), { at: Date.now() });
    spaces = await listSpaces();
  }
  return { uid, google, name: google ? name : '', spaces };
}

export const Store = {
  db,
  async init() {
    if (!firebaseConfig) throw fail('no_config');
    [app, au, fs] = await Promise.all(['app', 'auth', 'firestore'].map(n => import(`${V}firebase-${n}.js`)));
    const a = app.initializeApp(firebaseConfig);
    auth = au.getAuth(a); dbi = fs.getFirestore(a);
    await auth.authStateReady();
    return session();
  },
  open(ws) { root = `spaces/${ws}/`; },
  // spaces：目前身分已加入的環境。用邀請碼進來的人改連結 Google 時，要保留原本的身分與資料
  async google(spaces) {
    const p = new au.GoogleAuthProvider(), u = auth.currentUser; p.setCustomParameters({ prompt: 'select_account' });
    if (!u || !u.isAnonymous || !spaces.length) await au.signInWithPopup(auth, p);
    else try { await au.linkWithPopup(u, p); await u.getIdToken(true); }
    catch (e) {
      if (e.code !== 'auth/credential-already-in-use') throw e;
      // 這個 Google 帳號在別台裝置用過：管理者把自己的環境交給它；一般成員換身分會失去自己專案的編輯權，所以不換
      if (spaces.some(s => s.role !== 'admin')) throw fail('google_used');
      const b = app.initializeApp(firebaseConfig, 'link' + Date.now()), g = (await au.signInWithCredential(au.getAuth(b), au.GoogleAuthProvider.credentialFromError(e))).user;
      for (const s of spaces) {
        if (!await read(`spaces/${s.id}/members/${g.uid}`)) await fs.setDoc(abs(`spaces/${s.id}/members/${g.uid}`), { role: 'admin' });
        await fs.setDoc(abs(`spaces/${s.id}/people/${g.uid}`), { name: gname(g) || s.name });
      }
      await au.updateCurrentUser(auth, g);
      for (const s of spaces) await fs.setDoc(abs(`users/${g.uid}/joined/${s.id}`), { at: Date.now() });
    }
    return session();
  },
  // 邀請碼由資料庫規則比對；回傳加入的環境 id
  async join(code, name) {
    if (!/^[a-z0-9]{6}$/.test(code)) throw fail('bad_code');
    if (!auth.currentUser) await au.signInAnonymously(auth);
    uid = auth.currentUser.uid;
    const c = await read('codes/' + code); if (!c) throw fail('bad_code');
    const s = 'spaces/' + c.ws;
    if (!await read(`${s}/members/${uid}`)) {
      try { await fs.setDoc(abs(`${s}/members/${uid}`), { role: 'member', code }); } catch (e) { throw denied(e) ? fail('bad_code') : e; }
      await fs.setDoc(abs(`${s}/people/${uid}`), { name });
    }
    await fs.setDoc(abs(`users/${uid}/joined/${c.ws}`), { at: Date.now() });
    return c.ws;
  },
  // 今天的邀請碼；今天還沒有，或要求換一組時才產生。兩台裝置同時開啟也只會有一組
  code: renew => fs.runTransaction(dbi, async t => {
    const p = ref('priv/code'), old = (await t.get(p)).data(), day = today();
    if (old && old.day === day && !renew) return old.code;
    const ws = root.split('/')[1], before = old && abs('codes/' + old.code), link = before && (await t.get(before)).data(), code = random();
    t.set(p, { code, day }); t.set(abs('codes/' + code), { ws, day });
    if (link?.ws === ws) t.delete(before);
    return code;
  }),
  async rename(name, spaces) {
    await Promise.all(spaces.map(s => fs.setDoc(abs(`spaces/${s.id}/people/${uid}`), { name })));
    if (spaces.some(s => s.id === uid)) await fs.updateDoc(abs('spaces/' + uid), { name });
  },
  async quit(ws) { await fs.deleteDoc(abs(`spaces/${ws}/members/${uid}`)); await fs.deleteDoc(abs(`users/${uid}/joined/${ws}`)); },
  leave: () => au.signOut(auth),
  members: async () => (await fs.getDocsFromServer(fs.collection(dbi, root + 'members'))).docs.map(d => ({ id: d.id, role: d.data().role })),
  setRole: (id, role) => fs.setDoc(ref('members/' + id), { role }),
  kick: id => fs.deleteDoc(ref('members/' + id))
};
