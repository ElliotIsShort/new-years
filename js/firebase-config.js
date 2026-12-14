// Firebase settings for your project.
//
// Firebase console → Project settings → General → "Your apps" → Web app → SDK setup and configuration → Config.
// Copy the values in here. These keys are not secrets: every Firebase web app ships them to the browser,
// and the database rules in database.rules.json are what keep the game safe.
//
// databaseURL is easy to miss: it is on the Realtime Database page, at the top of the "Data" tab.
export const firebaseConfig = {
  apiKey: 'AIzaSyDwPy_ZdzBYo2bSJw-D47kJNRAGiqGUDG0',
  authDomain: 'new-years-23d20.firebaseapp.com',
  databaseURL: 'https://new-years-23d20-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'new-years-23d20',
  storageBucket: 'new-years-23d20.firebasestorage.app',
  messagingSenderId: '234340552556',
  appId: '1:234340552556:web:98eb41b0c3df8a69376d49',
};

// Local testing with the Firebase emulators: open tv.html?emu=1 on localhost.
// The phone link the TV shows carries emu=1 along with it.
export const emulator = {
  host: location.hostname || '127.0.0.1',
  authPort: 9099,
  databasePort: 9000,
  projectId: 'demo-quotegame',
};
