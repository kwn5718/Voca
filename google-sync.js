// Configure only after deploying the owner-only rules to the academy project.
const firebaseConfig = null;

async function connectGoogle(config) {
  const base = 'https://www.gstatic.com/firebasejs/13.5.1/';
  const [core, authApi, store] = await Promise.all([
    import(base + 'firebase-app.js'),
    import(base + 'firebase-auth.js'),
    import(base + 'firebase-firestore.js')
  ]);
  const app = core.initializeApp(config, 'voca-student');
  const auth = authApi.initializeAuth(app, {
    persistence: authApi.inMemoryPersistence,
    popupRedirectResolver: authApi.browserPopupRedirectResolver
  });
  const provider = new authApi.GoogleAuthProvider();
  provider.setCustomParameters({prompt: 'select_account'});
  const database = store.getFirestore(app);
  const reference = uid => store.doc(database, 'vocaStudents', uid);

  return {
    async login() {
      const {user} = await authApi.signInWithPopup(auth, provider);
      return {uid: user.uid, email: user.email};
    },
    logout: () => authApi.signOut(auth),
    async read(uid) {
      const snap = await store.getDocFromServer(reference(uid));
      if (!snap.exists()) return null;
      const {version, payload, format} = snap.data();
      const bytes = payload.toUint8Array();
      let stream = new Blob([bytes]).stream();
      if (format === 'gzip') stream = stream.pipeThrough(new DecompressionStream('gzip'));
      const value = await new Response(stream).json();
      if (!Number.isSafeInteger(version) || version < 1 || !value.profile?.id ||
          !value.profile.records || !Array.isArray(value.profile.history)) {
        throw new Error('Invalid saved profile');
      }
      return {version, value};
    },
    async write(uid, version, json) {
      const format = typeof CompressionStream === 'function' &&
        typeof DecompressionStream === 'function' ? 'gzip' : 'json';
      let stream = new Blob([json]).stream();
      if (format === 'gzip') stream = stream.pipeThrough(new CompressionStream('gzip'));
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      if (bytes.length > 980000) throw new Error('size');
      const payload = store.Bytes.fromUint8Array(bytes);
      const ref = reference(uid);
      await store.runTransaction(database, async transaction => {
        const snap = await transaction.get(ref);
        const current = snap.exists() ? snap.data().version : 0;
        if (current !== version) throw new Error('conflict');
        transaction.set(ref, {version: version + 1, format, payload});
      });
    }
  };
}

if (firebaseConfig) window.vocaGoogle = connectGoogle(firebaseConfig);
