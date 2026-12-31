// 與 Firebase 溝通的唯一一層：Google 或匿名登入 + 每日邀請碼 + Firestore 即時同步。
// 每個環境的資料都在 spaces/{擁有者 uid}/ 底下；Store.at(環境) 回傳的 db 路徑都從那裡算起，可同時使用多個環境。
import { firebaseConfig } from './firebase-config.js?v=20261231054426';
const V = 'https://www.gstatic.com/firebasejs/13.5.1/';
let app, fs, au, auth, dbi, uid;

const flat = (d, pre = []) => Object.entries(d).flatMap(([k, v]) =>
  v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? flat(v, [...pre, k]) : [[[...pre, k], v]]);
const snap = s => ({ metadata: { fromCache: s.metadata.fromCache }, docs: s.docs.map(d => ({ id: d.id, data: () => d.data() })) });
const abs = p => fs.doc(dbi, p);
const col = q => ({
  limit: n => col(fs.query(q, fs.limit(n))),
  get: async () => snap(await fs.getDocsFromServer(q)),
  onSnapshot: (ok, bad) => fs.onSnapshot(q, { includeMetadataChanges: true }, s => ok(snap(s)), bad)
});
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
const ids = async p => (await fs.getDocsFromServer(fs.collection(dbi, p))).docs;
const maybe = async p => { try { return await read(p); } catch (e) { if (denied(e)) return null; throw e; } };
// 可管理的環境（role: admin），以及別人分享給我的資料夾（role: member，依分享的人合併成一組）
async function listSpaces() {
  const [J, F] = await Promise.all([ids(`users/${uid}/joined`), ids(`users/${uid}/folders`)]);
  const R = (await Promise.all(J.map(async ({ id }) => {
    const m = await maybe(`spaces/${id}/members/${uid}`), s = m?.role === 'admin' && await maybe('spaces/' + id);
    if (s) return { id, role: 'admin', name: s.name };
    if (id !== uid) await fs.deleteDoc(abs(`users/${uid}/joined/${id}`)); // 已失去權限
  }))).filter(Boolean);
  const G = new Map();
  await Promise.all(F.map(async d => {
    const f = d.id, ws = d.data().ws, at = `spaces/${ws}/folders/${f}`;
    if (!await maybe(`${at}/members/${uid}`) || !await maybe(at)) return fs.deleteDoc(d.ref); // 已被移除，或資料夾已刪除
    const o = await maybe(`${at}/people/${ws}`), g = G.get(ws) || { id: ws, role: 'member', name: o?.name || '對方', folders: [] };
    g.folders.push(f); G.set(ws, g);
  }));
  for (const g of G.values()) if (!R.some(s => s.id === g.id)) R.push(g);
  return R.sort((a, b) => (b.id === uid) - (a.id === uid) || a.name.localeCompare(b.name));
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

// 某個環境的資料與管理功能
function space(ws) {
  const root = `spaces/${ws}/`, ref = p => abs(root + p);
  const db = {
    doc: p => ({
      set: d => fs.setDoc(ref(p), d),
      // 只更新有改的欄位（巢狀欄位也一樣），兩人改同一任務的不同欄位不會互蓋
      update: d => fs.updateDoc(ref(p), ...flat(d).flatMap(([k, v]) => [new fs.FieldPath(...k), v])),
      delete: () => fs.deleteDoc(ref(p))
    }),
    collection: p => col(fs.collection(dbi, root + p))
  };
  return {
  db,
  // 開始同步目前環境。成員只能逐一監看自己加入的資料夾，三種資料各自合併後再交給畫面
  watch(sp, on, bad) {
    if (sp.role === 'admin') { for (const k of ['people', 'folders', 'projects']) db.collection(k).onSnapshot(on[k], bad); return; }
    const join = k => {
      const P = new Map();
      return f => s => { P.set(f, s); if (P.size === sp.folders.length) on[k]({ metadata: { fromCache: [...P.values()].some(x => x.metadata.fromCache) }, docs: [...P.values()].flatMap(x => x.docs) }); };
    };
    const people = join('people'), folders = join('folders'), projects = join('projects'), opt = { includeMetadataChanges: true };
    for (const f of sp.folders) {
      db.collection(`folders/${f}/people`).onSnapshot(people(f), bad);
      fs.onSnapshot(ref('folders/' + f), opt, d => folders(f)({ metadata: d.metadata, docs: d.exists() ? [{ id: d.id, data: () => d.data() }] : [] }), bad);
      col(fs.query(fs.collection(dbi, root + 'projects'), fs.where('folder', '==', f))).onSnapshot(projects(f), bad);
    }
  },
  // 某個資料夾今天的邀請碼；今天還沒有，或要求換一組時才產生。兩台裝置同時開啟也只會有一組
  async code(folder, renew) {
    const at = 'folders/' + folder;
    const code = await fs.runTransaction(dbi, async t => {
      const p = ref(at + '/priv/code'), old = (await t.get(p)).data(), day = today();
      if (old && old.day === day && !renew) return old.code;
      const before = old && abs('codes/' + old.code), link = before && (await t.get(before)).data(), code = random();
      t.set(p, { code, day }); t.set(abs('codes/' + code), { ws, folder, day });
      if (link?.ws === ws && link.folder === folder) t.delete(before);
      return code;
    });
    // 成員看不到整個環境的名單，所以把管理者的名字放一份在資料夾裡
    const [A, P] = await Promise.all([ids(root + 'members'), ids(root + 'people')]);
    await Promise.all(A.map(m => { const n = P.find(p => p.id === m.id)?.data().name; return n && fs.setDoc(ref(`${at}/people/${m.id}`), { name: n }); }));
    return code;
  },
  admins: async () => (await ids(root + 'members')).filter(d => d.data().role === 'admin').map(d => d.id),
  dropAdmin: id => fs.deleteDoc(ref('members/' + id)),
  members: async f => (await ids(`${root}folders/${f}/members`)).map(d => d.id),
  kick: (f, id) => fs.deleteDoc(ref(`folders/${f}/members/${id}`)),
  // 刪除資料夾時，先收回邀請碼與成員
  async dropFolder(f) {
    const at = `${root}folders/${f}`; await fs.deleteDoc(abs(at + '/priv/code'));
    for (const k of ['members', 'people']) await Promise.all((await ids(`${at}/${k}`)).map(d => fs.deleteDoc(d.ref)));
    await fs.deleteDoc(abs(at));
  }
  };
}

export const Store = {
  async init() {
    if (!firebaseConfig) throw fail('no_config');
    [app, au, fs] = await Promise.all(['app', 'auth', 'firestore'].map(n => import(`${V}firebase-${n}.js`)));
    const a = app.initializeApp(firebaseConfig);
    auth = au.getAuth(a); dbi = fs.getFirestore(a);
    await auth.authStateReady();
    return session();
  },
  at: space,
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
  // 邀請碼由資料庫規則比對；回傳加入的環境與資料夾
  async join(code, name) {
    if (!/^[a-z0-9]{6}$/.test(code)) throw fail('bad_code');
    if (!auth.currentUser) await au.signInAnonymously(auth);
    uid = auth.currentUser.uid;
    const c = await read('codes/' + code); if (!c?.folder) throw fail('bad_code');
    const { ws, folder } = c, s = 'spaces/' + ws, at = `${s}/folders/${folder}`;
    if ((await read(`${s}/members/${uid}`))?.role === 'admin') return { ws, folder };
    if (!await read(`${at}/members/${uid}`)) {
      try { await fs.setDoc(abs(`${at}/members/${uid}`), { code }); } catch (e) { throw denied(e) ? fail('bad_code') : e; }
    }
    await Promise.all([fs.setDoc(abs(`${at}/people/${uid}`), { name }), fs.setDoc(abs(`${s}/people/${uid}`), { name, folder }), fs.setDoc(abs(`users/${uid}/folders/${folder}`), { ws })]);
    return { ws, folder };
  },
  async rename(name, spaces) {
    for (const s of spaces) {
      const own = `spaces/${s.id}`, F = s.role === 'admin' ? (await ids(own + '/folders')).map(d => d.id) : s.folders;
      await fs.setDoc(abs(`${own}/people/${uid}`), s.role === 'admin' ? { name } : { name, folder: F[0] });
      await Promise.all(F.map(async f => { const p = `${own}/folders/${f}/people/${uid}`; if (await read(p)) await fs.setDoc(abs(p), { name }); }));
    }
    if (spaces.some(s => s.id === uid)) await fs.updateDoc(abs('spaces/' + uid), { name });
  },
  // 離開別人的環境；是資料夾成員時可以只離開其中一個資料夾
  async quit(s, only) {
    if (s.role === 'admin') { await fs.deleteDoc(abs(`spaces/${s.id}/members/${uid}`)); await fs.deleteDoc(abs(`users/${uid}/joined/${s.id}`)); return; }
    for (const f of only ? [only] : s.folders) {
      const at = `spaces/${s.id}/folders/${f}`;
      await fs.deleteDoc(abs(`${at}/people/${uid}`)); await fs.deleteDoc(abs(`${at}/members/${uid}`)); await fs.deleteDoc(abs(`users/${uid}/folders/${f}`));
    }
  },
  leave: () => au.signOut(auth)
};
