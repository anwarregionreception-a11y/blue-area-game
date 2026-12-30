// Player profiles and optional Firebase Realtime Database presence for Social Plaza.
const PROFILE_KEY = 'blue-area-nights-player-profile-v1';
const AVATARS = new Set(['blue','green','gold','red']);
const DEFAULT_PROFILE = { name: 'Capital Rider', avatar: 'blue' };
function readProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
    return { name: String(saved?.name || DEFAULT_PROFILE.name).slice(0,20), avatar: AVATARS.has(saved?.avatar) ? saved.avatar : 'blue' };
  } catch { return { ...DEFAULT_PROFILE }; }
}
export function createSocial(onPlayers = () => {}) {
  let profile = readProfile(), database = null, userId = null, playerRef = null, playersRef = null;
  let dbApi = null, lastSent = 0, connected = false, wasInPlaza = false;
  const saveProfile = next => {
    profile = { name: String(next.name || DEFAULT_PROFILE.name).trim().slice(0,20) || DEFAULT_PROFILE.name, avatar: AVATARS.has(next.avatar) ? next.avatar : 'blue' };
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    if (connected) publish({ online: wasInPlaza });
    return profile;
  };
  async function connect() {
    if (connected) return { ok: true, message: 'Already connected.' };
    try {
      const response = await fetch('assets/data/firebase-config.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('Firebase config file missing.');
      const config = await response.json();
      if (!config.apiKey || !config.projectId || !config.databaseURL || !config.appId)
        throw new Error('Firebase setup required: add your Firebase Web config in assets/data/firebase-config.json.');
      const [appSdk, authSdk, dbSdk] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),
        import('https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js')
      ]);
      const appName = 'BlueAreaNightsSocial';
      const app = appSdk.getApps().find(item => item.name === appName) || appSdk.initializeApp(config, appName);
      const auth = authSdk.getAuth(app);
      const credential = await authSdk.signInAnonymously(auth);
      userId = credential.user.uid;
      database = dbSdk.getDatabase(app);
      dbApi = dbSdk;
      playerRef = dbSdk.ref(database, 'rooms/social-plaza/players/' + userId);
      playersRef = dbSdk.ref(database, 'rooms/social-plaza/players');
      await dbSdk.set(playerRef, { uid: userId, name: profile.name, avatar: profile.avatar, x: 300, z: 330, rotation: 0, online: false, lastSeen: dbSdk.serverTimestamp() });
      await dbSdk.onDisconnect(playerRef).remove();
      dbSdk.onValue(playersRef, snapshot => {
        const all = snapshot.val() || {};
        const list = Object.values(all).filter(p => p && p.uid !== userId && p.online !== false);
        onPlayers(list);
      });
      connected = true;
      return { ok: true, message: 'Firebase online presence connected.' };
    } catch (error) {
      console.warn('Social Plaza online connection unavailable:', error);
      return { ok: false, message: error?.message || 'Online connection failed.' };
    }
  }
  function publish(extra = {}) {
    if (!connected || !playerRef) return;
    dbApi.update(playerRef, { name: profile.name, avatar: profile.avatar, ...extra, online: true, lastSeen: dbApi.serverTimestamp() }).catch(e => console.warn('Presence update failed', e));
  }
  function updatePosition(position, inPlaza, now = Date.now()) {
    if (!connected) return;
    if (!inPlaza) {
      if (wasInPlaza) publish({ online: false });
      wasInPlaza = false;
      return;
    }
    if (now - lastSent < 900) return;
    lastSent = now;
    wasInPlaza = true;
    publish({ x: Number(position.x) || 300, z: Number(position.z) || 330, rotation: Number(position.rotation) || 0, online: true });
  }
  return { getProfile: () => ({ ...profile }), saveProfile, connect, updatePosition, get connected() { return connected; } };
}
