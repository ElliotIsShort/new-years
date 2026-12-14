// Firebase setup shared by the TV and phone pages.
import { initializeApp } from 'firebase/app';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence,
  signInAnonymously, onAuthStateChanged, connectAuthEmulator,
} from 'firebase/auth';
import {
  getDatabase, connectDatabaseEmulator, ref, onValue, get, set, update, remove,
  serverTimestamp, onDisconnect,
} from 'firebase/database';
import { firebaseConfig, emulator } from './firebase-config.js';

export { ref, onValue, get, set, update, remove, serverTimestamp, onDisconnect };

const params = new URLSearchParams(location.search);
export const usingEmulator = params.get('emu') === '1';
// preview.html runs the TV and several players in one browser. "?as=p1" gives a page its own sign-in;
// without it, every tab in a browser is the same player.
const signInName = params.get('as') || undefined;

export function isConfigured() {
  if (usingEmulator) return true;
  const c = firebaseConfig;
  return Boolean(c.apiKey && !c.apiKey.startsWith('PASTE') && c.databaseURL && !c.databaseURL.includes('your-project-id'));
}

let app;
// Only anonymous sign-in is used, so the popup/redirect helpers (an extra Google iframe) are left out.
const PERSISTENCE = [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence];
export let auth;
export let db;
let offset = 0;
let connected = false;
const connectionListeners = new Set();

function init() {
  if (app) return;
  if (usingEmulator) {
    const id = emulator.projectId;
    app = initializeApp({
      apiKey: 'demo-key',
      projectId: id,
      authDomain: `${id}.firebaseapp.com`,
      // The emulator loads database.rules.json into the project's default instance, "<project>-default-rtdb".
      databaseURL: `http://${emulator.host}:${emulator.databasePort}?ns=${id}-default-rtdb`,
    }, signInName);
    auth = initializeAuth(app, { persistence: PERSISTENCE });
    connectAuthEmulator(auth, `http://${emulator.host}:${emulator.authPort}`, { disableWarnings: true });
    db = getDatabase(app);
    connectDatabaseEmulator(db, emulator.host, emulator.databasePort);
  } else {
    app = initializeApp(firebaseConfig, signInName);
    auth = initializeAuth(app, { persistence: PERSISTENCE });
    db = getDatabase(app);
  }
  onValue(ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() || 0; });
  onValue(ref(db, '.info/connected'), (s) => {
    connected = s.val() === true;
    connectionListeners.forEach((fn) => fn(connected));
  });
}

/** Signs in anonymously (the ID survives refreshes) and resolves with the user's ID. */
export async function connect() {
  init();
  const existing = await new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (user) => { stop(); resolve(user); });
  });
  if (existing) return existing.uid;
  const cred = await signInAnonymously(auth);
  return cred.user.uid;
}

/** Firebase server time in ms, estimated from this device's clock and the measured offset. */
export function serverNow() {
  return Date.now() + offset;
}

export function onConnectionChange(fn) {
  connectionListeners.add(fn);
  fn(connected);
  return () => connectionListeners.delete(fn);
}

export function roomRef(room, path = '') {
  return ref(db, `rooms/${room}${path ? `/${path}` : ''}`);
}

/** Keeps the emulator flag on links between pages. */
export function withEmuParam(url) {
  if (usingEmulator) url.searchParams.set('emu', '1');
  return url;
}
