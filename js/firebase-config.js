// Firebase settings for your project.
//
// Firebase console → Project settings → General → "Your apps" → Web app → SDK setup and configuration → Config.
// Copy the values in here. These keys are not secrets: every Firebase web app ships them to the browser,
// and the database rules in database.rules.json are what keep the game safe.
//
// databaseURL is easy to miss: it is on the Realtime Database page, at the top of the "Data" tab.
export const firebaseConfig = {
  apiKey: 'PASTE_YOUR_API_KEY',
  authDomain: 'your-project-id.firebaseapp.com',
  databaseURL: 'https://your-project-id-default-rtdb.firebaseio.com',
  projectId: 'your-project-id',
  appId: 'PASTE_YOUR_APP_ID',
};

// Local testing with the Firebase emulators: open tv.html?emu=1 on localhost.
// The phone link the TV shows carries emu=1 along with it.
export const emulator = {
  host: location.hostname || '127.0.0.1',
  authPort: 9099,
  databasePort: 9000,
  projectId: 'demo-quotegame',
};
