// preview.html: try the whole game on one phone. Phones freeze background tabs, so the TV and the players
// can't be separate tabs; here they are iframes on one page, each with its own sign-in (?as=…).
const MAX_PLAYERS = 4;
const tv = document.getElementById('tv');
const keys = document.getElementById('keys');
const tabs = document.getElementById('tabs');
const phones = document.getElementById('phones');
const emulator = new URLSearchParams(location.search).get('emu') === '1';

let room = null;
let players = [];
let active = 0;

function pageUrl(page, params) {
  const url = new URL(page, location.href);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  if (emulator) url.searchParams.set('emu', '1');
  return url.toString();
}

function loadTv(extra = {}) {
  tv.src = pageUrl('tv.html', { sample: 1, as: 'tv', ...extra });
}

/** The TV is driven from the laptop's keyboard, so the buttons press its keys. */
function press(key, times = 1) {
  const doc = tv.contentDocument;
  if (!doc) return;
  for (let i = 0; i < times; i++) doc.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}

function button(label, onclick, props = {}) {
  const el = Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick });
  for (const [name, value] of Object.entries(props)) el.setAttribute(name, value);
  return el;
}

function addPlayer() {
  const frame = document.createElement('iframe');
  frame.title = `Player ${players.length + 1}`;
  frame.src = pageUrl('./', { room, as: `p${players.length + 1}` });
  phones.append(frame);
  players.push(frame);
  show(players.length - 1);
}

function show(index) {
  active = index;
  players.forEach((frame, i) => frame.classList.toggle('is-active', i === index));
  drawTabs();
}

function drawTabs() {
  tabs.replaceChildren(...players.map((_, i) => button(`Player ${i + 1}`, () => show(i), { 'aria-pressed': i === active })));
  if (room && players.length < MAX_PLAYERS) tabs.append(button('+ Player', addPlayer));
}

keys.append(
  button('Next', () => press(' '), { class: 'is-main' }),
  button('Pause', () => press('p')),
  button('End quiz', () => press('e', 2)),
  button('Ambient', () => press('a')),
  button('Sound', () => press('m')),
  button('Restart', () => loadTv({ fresh: 1 })),
);

// The TV page says which room it opened, at the start and after a restart.
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== tv.contentWindow || e.data?.type !== 'quotegame:room') return;
  if (e.data.room === room) return;
  room = e.data.room;
  const count = Math.max(1, players.length);
  players = [];
  phones.replaceChildren();
  for (let i = 0; i < count; i++) addPlayer();
  show(0);
});

new ResizeObserver(([entry]) => {
  tv.style.setProperty('--tv-scale', entry.contentRect.width / 1280);
}).observe(tv.parentElement);

loadTv();
