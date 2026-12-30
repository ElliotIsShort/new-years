// Small helpers shared by both pages. No Firebase in here, so scoring and planning can be tested in Node.

/** Creates a DOM element. h('div.card', { onclick }, 'text', child). Text is always inserted as text. */
export function h(tag, props, ...children) {
  if (props != null && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'class') el.className = [el.className, value].filter(Boolean).join(' ');
      else if (key === 'style' && typeof value === 'object') {
        for (const [prop, v] of Object.entries(value)) {
          if (v == null) continue;
          if (prop.startsWith('--')) el.style.setProperty(prop, v);
          else el.style[prop] = v;
        }
      } else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (['value', 'checked', 'disabled', 'selected', 'textContent'].includes(key)) el[key] = value;
      else el.setAttribute(key, value === true ? '' : String(value));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) append(el, child);
    else if (child instanceof Node) el.appendChild(child);
    else el.appendChild(document.createTextNode(String(child)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Small, fast seeded random generator (mulberry32). Returns numbers in [0, 1). */
export function seededRandom(seed) {
  let a = hashString(String(seed)) || 1;
  return function random() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let hsh = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hsh ^= str.charCodeAt(i);
    hsh = Math.imul(hsh, 16777619);
  }
  return hsh >>> 0;
}

export function shuffle(list, random = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** "Sam" and " sam " give the same key; also safe as a Firebase key. */
export function nameKey(name) {
  return encodeURIComponent(String(name).trim().replace(/\s+/g, ' ').toLowerCase()).replace(/\./g, '%2E');
}

export function cleanName(name) {
  return String(name || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
}

export function initials(name) {
  const parts = cleanName(name).split(' ').filter(Boolean);
  if (!parts.length) return '?';
  const first = Array.from(parts[0])[0] || '';
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] || '' : '';
  return (first + last).toUpperCase();
}

const AVATAR_COLORS = ['#f2b84b', '#ef6f6c', '#4cc9b0', '#8f7cf6', '#5aa9e6', '#e778b4', '#9bd65c', '#f08a4b'];
export function colorFor(id) {
  return AVATAR_COLORS[hashString(String(id)) % AVATAR_COLORS.length];
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeRoomCode(random = Math.random) {
  let code = '';
  for (let i = 0; i < 4; i++) code += ROOM_ALPHABET[Math.floor(random() * ROOM_ALPHABET.length)];
  return code;
}

export function normalizeRoomCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/** A square of a grid answer, battleship style: rows are letters, columns numbers. Cell 0 is A1, cell cols is B1. */
export function gridLabel(cols, index) {
  return `${OPTION_LETTERS[Math.floor(index / cols)] ?? '?'}${(index % cols) + 1}`;
}

/** "A1", "A1 or B2", "A1, A2 or B2". */
export function orList(items) {
  const list = items.map(String);
  return list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} or ${list.at(-1)}`;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function randomId(length = 10) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('');
}

// ----- hidden words ------------------------------------------------------------------------------------
// Words in [square brackets] in a quote stay hidden until the reveal: "[Rosa] doesn't need to know".
// Phones and the TV only ever get the blanked version while the question is open.

const HIDDEN_RE = /\[([^[\]]*\S[^[\]]*)\]/g;
/** What a hidden word becomes in the published prompt. Both pages draw it as a black bar. */
export const BLANK = '_____';

export function hasHidden(text) {
  return new RegExp(HIDDEN_RE.source).test(String(text ?? ''));
}

/** The quote with the brackets taken off: "Rosa doesn't need to know". */
export function plainQuote(text) {
  return String(text ?? '').replace(HIDDEN_RE, (_, word) => word.trim());
}

/** The quote with each hidden part blanked: "_____ doesn't need to know". */
export function maskedQuote(text) {
  return String(text ?? '').replace(HIDDEN_RE, BLANK);
}

/** The quote in pieces, for highlighting the hidden words at the reveal: [{ text, hidden }]. */
export function quoteParts(text) {
  const str = String(text ?? '');
  const parts = [];
  let last = 0;
  for (const m of str.matchAll(HIDDEN_RE)) {
    if (m.index > last) parts.push({ text: str.slice(last, m.index), hidden: false });
    parts.push({ text: m[1].trim(), hidden: true });
    last = m.index + m[0].length;
  }
  if (last < str.length) parts.push({ text: str.slice(last), hidden: false });
  return parts;
}

/** A published prompt, with each blank drawn as a black bar. */
export function withBlanks(prompt) {
  return String(prompt ?? '').split(BLANK)
    .flatMap((part, i) => (i ? [h('span.blank', { role: 'img', 'aria-label': 'hidden' }), part] : [part]));
}
