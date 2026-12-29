// 與 Firebase 溝通的唯一一層：匿名登入 + 邀請碼 + Firestore 即時同步。
import { firebaseConfig } from './firebase-config.js?v=20261229104757';
const V = 'https://www.gstatic.com/firebasejs/13.5.1/';
let fs, au, auth, dbi, uid;

const flat = (d, pre = []) => Object.entries(d).flatMap(([k, v]) =>
  v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? flat(v, [...pre, k]) : [[[...pre, k], v]]);
const snap = s => ({ metadata: { fromCache: s.metadata.fromCache }, docs: s.docs.map(d => ({ id: d.id, data: () => d.data() })) });
const ref = p => fs.doc(dbi, p);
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
  collection: p => col(fs.collection(dbi, p))
};
const fail = code => Object.assign(new Error(code), { code });

export const Store = {
  db,
  async init() {
    if (!firebaseConfig) throw fail('no_config');
    let app; [app, au, fs] = await Promise.all(['app', 'auth', 'firestore'].map(n => import(`${V}firebase-${n}.js`)));
    const a = app.initializeApp(firebaseConfig);
    auth = au.getAuth(a); dbi = fs.getFirestore(a);
    await auth.authStateReady();
    uid = (auth.currentUser || (await au.signInAnonymously(auth)).user).uid;
    const m = await fs.getDocFromServer(ref('members/' + uid));
    return { uid, member: m.exists() ? { role: m.data().role } : null };
  },
  // 邀請碼由資料庫規則比對，網頁本身讀不到正確答案
  async join(code, name) {
    for (const role of ['member', 'admin']) {
      try { await fs.setDoc(ref('members/' + uid), { code, role }); }
      catch (e) { if (e.code === 'permission-denied') continue; throw e; }
      await fs.setDoc(ref('people/' + uid), { name });
      return { role };
    }
    throw fail('bad_code');
  },
  async leave() { await fs.deleteDoc(ref('members/' + uid)); await au.signOut(auth); },
  invite: async () => (await fs.getDocFromServer(ref('config/invite'))).data(),
  setInvite: d => fs.setDoc(ref('config/invite'), d),
  members: async () => (await fs.getDocsFromServer(fs.collection(dbi, 'members'))).docs.map(d => ({ id: d.id, role: d.data().role })),
  kick: id => fs.deleteDoc(ref('members/' + id))
};
