// spot-the-ai.html: mark where the AI change is in each photo, and get the game file entry for Spot the AI.
// Everything happens in this browser tab. Nothing is uploaded: the photos are only read to show them here.
import { h, clear, gridLabel, orList } from '../util.js';
import { filesFromInput, filesFromDrop, tidyEntries } from '../tv/gamefile.js';
import { gridShape, cellsForAreas, parseArea } from '../minigames/spot-the-ai.js';

const IMAGE_RE = /\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i;
const AI_RE = /^(.*?)[-_ .]?ai$/i;          // "beach-ai", "beach_AI", "beach ai", "beachAI"
const SAVED_KEY = 'quotegame.spot-the-ai.marks';
const app = document.getElementById('app');

let images = [];        // paths of every photo in the folder, sorted
let files = new Map();  // path → File
let urls = new Map();   // path → object URL
let doc = null;         // the folder's game.json, if it had one
let entry = null;       // its Spot the AI entry, or a new one
let rounds = [];        // { real, ai, areas, caption, aspect, extra }
let folderName = '';

function url(path) {
  if (!path || !files.has(path)) return null;
  if (!urls.has(path)) urls.set(path, URL.createObjectURL(files.get(path)));
  return urls.get(path);
}

// ----- reading the folder ------------------------------------------------------------------------------

async function loadFolder(rawEntries, name) {
  const entries = tidyEntries(rawEntries);
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = new Map();
  files = new Map(entries.filter((e) => IMAGE_RE.test(e.path)).map((e) => [e.path, e.file]));
  images = [...files.keys()].sort((a, b) => a.localeCompare(b));
  folderName = name || '';
  doc = null;
  entry = null;
  const problems = [];
  const json = entries.find((e) => e.path.toLowerCase() === 'game.json');
  if (json) {
    try {
      doc = JSON.parse(await json.file.text());
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) { doc = null; problems.push('game.json isn’t in the usual shape, so it was left alone.'); }
    } catch (err) {
      problems.push(`game.json isn’t valid JSON (${err.message}), so it was left alone.`);
    }
  }
  entry = (Array.isArray(doc?.miniGames) ? doc.miniGames : []).find((m) => m?.type === 'spot-the-ai') || null;

  const saved = loadSaved();
  rounds = [];
  for (const r of Array.isArray(entry?.rounds) ? entry.rounds : []) {
    if (!r || typeof r !== 'object') continue;
    const { real, ai, areas, caption, aspect, ...extra } = r;
    rounds.push({
      real: files.has(real) ? real : '', ai: files.has(ai) ? ai : '',
      areas: (Array.isArray(areas) ? areas : []).map(parseArea).filter(Boolean),
      caption: typeof caption === 'string' ? caption : '', aspect: Number(aspect) || null, extra,
      missing: [real, ai].filter((p) => p && !files.has(p)),
    });
  }
  // New pairs: "beach-ai.jpg" next to "beach.jpg" (or "beach-real.jpg").
  const used = new Set(rounds.map((r) => r.ai));
  for (const path of images) {
    const match = AI_RE.exec(stem(path));
    if (!match || !match[1] || used.has(path)) continue;
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    const real = images.find((p) => p !== path && p.startsWith(dir) && !p.slice(dir.length).includes('/')
      && [match[1], `${match[1]}-real`, `${match[1]}_real`, `${match[1]} real`].some((s) => stem(p).toLowerCase() === s.toLowerCase()));
    const mark = saved[path];
    rounds.push({
      real: real || mark?.real || '', ai: path, areas: (mark?.areas || []).map(parseArea).filter(Boolean),
      caption: mark?.caption || '', aspect: null, extra: {}, missing: [],
    });
  }
  render(problems);
}

function stem(path) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.replace(/\.[^.]+$/, '');
}

/** Marks are also kept in this browser, so a refresh before copying them out doesn't lose them. */
function loadSaved() {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '{}') || {}; } catch { return {}; }
}

function save() {
  const saved = loadSaved();
  for (const r of rounds) if (r.ai) saved[r.ai] = { real: r.real, areas: r.areas, caption: r.caption };
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(saved)); } catch { /* private mode: fine */ }
}

// ----- the game file entry -----------------------------------------------------------------------------

const round1 = (n) => Math.round(n * 10) / 10;

function entryJson() {
  const { rounds: _old, ...rest } = entry || { type: 'spot-the-ai' };
  return {
    ...rest,
    type: 'spot-the-ai',
    rounds: rounds.filter((r) => r.ai).map((r) => {
      const out = { real: r.real || undefined, ai: r.ai, aspect: r.aspect || undefined, areas: r.areas.map((a) => a.map(round1)) };
      if (r.caption.trim()) out.caption = r.caption.trim();
      return { ...out, ...r.extra };
    }),
  };
}

function gameJson() {
  const base = doc ? structuredClone(doc) : {};
  const list = Array.isArray(base.miniGames) ? base.miniGames : [];
  const at = list.findIndex((m) => m?.type === 'spot-the-ai');
  if (at >= 0) list[at] = entryJson();
  else list.push(entryJson());
  base.miniGames = list;
  return base;
}

/** Compact JSON: one round per line, so it reads well and pastes neatly. */
function pretty(value) {
  return JSON.stringify(value, null, 2).replace(/\[\s+([-\d.,\s]+?)\s+\]/g, (_, inner) => `[${inner.split(/,\s*/).join(', ')}]`);
}

// ----- page --------------------------------------------------------------------------------------------

function render(problems = []) {
  const folderInput = h('input', { type: 'file', hidden: true, multiple: true });
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.addEventListener('change', () => folderInput.files.length
    && loadFolder(filesFromInput(folderInput.files), (folderInput.files[0].webkitRelativePath || '').split('/')[0]));

  const intro = h('section.setup-card', null,
    h('h2', null, images.length ? `Photos from ${folderName || 'your folder'}` : '1. Choose your game folder'),
    h('p', null, 'Put each real photo and its AI version in the game folder, named like ',
      h('b', null, 'photos/beach.jpg'), ' and ', h('b', null, 'photos/beach-ai.jpg'),
      '. This page pairs them up. The photos stay on this laptop: nothing is uploaded.'),
    h('div.btn-row', null,
      h('button.btn.btn-primary', { type: 'button', onclick: () => folderInput.click() }, images.length ? 'Choose a different folder' : 'Choose folder'),
      h('span.muted', null, 'or drag the folder onto this page')),
    folderInput,
    problems.length ? h('ul.issues', null, problems.map((p) => h('li', null, p))) : null);

  const roundsEl = h('div.mk-rounds');
  const output = outputCard();
  const refreshOutput = () => output.refresh();
  rounds.forEach((r, i) => roundsEl.append(roundCard(r, i, refreshOutput, () => { rounds.splice(i, 1); save(); render(); })));

  const root = h('div.setup', null,
    h('header.setup-head', null,
      h('div.kicker', null, 'Spot the AI'),
      h('h1.wordmark', null, 'Mark the changes'),
      h('p.muted', null, 'For each photo, drag a box round what the AI changed. Then copy the result into your game file.')),
    intro,
    images.length ? roundsEl : null,
    images.length ? h('div.btn-row.mk-add', null,
      h('button.btn', { type: 'button', onclick: () => { rounds.push({ real: '', ai: '', areas: [], caption: '', aspect: null, extra: {}, missing: [] }); render(); } }, '+ Add a round'),
      rounds.length ? null : h('span.muted', null, 'No “-ai” photos found, so pick the photos for each round yourself.')) : null,
    images.length ? output.el : null);

  root.addEventListener('dragover', (e) => { e.preventDefault(); root.classList.add('is-dragging'); });
  root.addEventListener('dragleave', (e) => { if (e.target === root) root.classList.remove('is-dragging'); });
  root.addEventListener('drop', async (e) => {
    e.preventDefault();
    root.classList.remove('is-dragging');
    const dropped = await filesFromDrop(e.dataTransfer);
    if (dropped.length) loadFolder(dropped, dropped[0].path.split('/')[0]);
  });
  clear(app).appendChild(root);
  refreshOutput();
}

function photoSelect(value, onChange, label) {
  return h('label.mk-field', null, h('span.mk-field-label', null, label),
    h('select.mk-select', { onchange: (e) => onChange(e.target.value) },
      h('option', { value: '' }, '—'),
      images.map((p) => h('option', { value: p, selected: p === value }, p))));
}

function roundCard(r, index, onChange, onRemove) {
  const card = h('section.setup-card.mk-round');
  const status = h('p.mk-status');
  const stage = h('div.mk-stage');
  const img = h('img.mk-img', { alt: '', draggable: 'false' });
  const heat = h('canvas.mk-heat');
  const gridEl = h('div.mk-grid');
  const boxesEl = h('div.mk-boxes');
  // The drawing layer sits under the boxes, which let drags through except on their × buttons.
  const frame = h('div.mk-frame', null, img, heat, gridEl, stage, boxesEl);
  let showHeat = true;
  let showGrid = false;
  let diff = null;
  let aiImg = null;
  let realImg = null;

  const heatBtn = h('button.btn.btn-small', { type: 'button', 'aria-pressed': 'true', onclick: () => { showHeat = !showHeat; draw(); } }, 'Show differences');
  const gridBtn = h('button.btn.btn-small', { type: 'button', 'aria-pressed': 'false', onclick: () => { showGrid = !showGrid; draw(); } }, 'Show the grid');
  const findBtn = h('button.btn.btn-small', { type: 'button', onclick: () => suggest(true) }, 'Find the change');
  const clearBtn = h('button.btn.btn-small', { type: 'button', onclick: () => { r.areas = []; changed(); } }, 'Clear boxes');
  const peekBtn = h('button.btn.btn-small', { type: 'button' }, 'Hold to see the real photo');
  const peek = (on) => { if (r.real) img.src = url(on ? r.real : r.ai); };
  peekBtn.addEventListener('pointerdown', () => peek(true));
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) peekBtn.addEventListener(ev, () => peek(false));

  const caption = h('input.mk-input', {
    type: 'text', maxlength: '120', value: r.caption, placeholder: 'Optional: shown at the reveal, e.g. “Sam never had a moustache”',
    oninput: (e) => { r.caption = e.target.value; save(); onChange(); },
  });

  function changed() {
    save();
    draw();
    onChange();
  }

  function draw() {
    heatBtn.setAttribute('aria-pressed', String(showHeat));
    gridBtn.setAttribute('aria-pressed', String(showGrid));
    heat.hidden = !showHeat || !diff;
    clear(boxesEl);
    r.areas.forEach(([x, y, w, hgt], i) => boxesEl.append(h('div.mk-box', { style: { left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${hgt}%` } },
      h('button.mk-box-x', { type: 'button', title: 'Remove this box', onclick: () => { r.areas.splice(i, 1); changed(); } }, '×'))));
    const aspect = r.aspect || 4 / 3;
    const { cols, rows } = gridShape(aspect);
    const right = new Set(r.areas.length ? cellsForAreas(r.areas, cols, rows) : []);
    clear(gridEl);
    gridEl.hidden = !showGrid;
    gridEl.style.setProperty('--cols', cols);
    gridEl.style.setProperty('--rows', rows);
    for (let i = 0; i < cols * rows; i++) gridEl.append(h('div.mk-cell', { class: right.has(i) ? 'is-right' : '' }, gridLabel(cols, i)));
    const notes = [];
    if (!r.ai) notes.push('Pick the AI photo.');
    else if (!r.areas.length) notes.push('Drag a box round the change.');
    else notes.push(`Right answer on the night: square ${orList([...right].sort((a, b) => a - b).map((c) => gridLabel(cols, c)))}, on a ${cols} × ${rows} grid.`);
    if (r.ai && !r.real) notes.push('No real photo picked, so the reveal will show only the AI one.');
    if (r.missing.length) notes.push(`Not in this folder: ${r.missing.join(', ')}.`);
    if (diff?.note) notes.push(diff.note);
    status.textContent = notes.join(' ');
    status.classList.toggle('is-done', Boolean(r.ai && r.areas.length));
  }

  async function load() {
    diff = null;
    aiImg = null;
    realImg = null;
    frame.hidden = !r.ai;
    if (!r.ai) return draw();
    img.src = url(r.ai);
    try {
      aiImg = await loadImage(url(r.ai));
      r.aspect = Math.round((aiImg.naturalWidth / aiImg.naturalHeight) * 1000) / 1000;
      frame.style.setProperty('--aspect', String(aiImg.naturalWidth / aiImg.naturalHeight));
      if (r.real) realImg = await loadImage(url(r.real));
    } catch {
      status.textContent = 'This browser can’t open one of these photos. iPhone HEIC photos need exporting as JPEG first.';
      return null;
    }
    if (realImg) {
      diff = differences(realImg, aiImg);
      paintHeat(heat, diff);
    }
    onChange();
    if (!r.areas.length) suggest(false);
    return draw();
  }

  function suggest(manual) {
    if (!diff) {
      if (manual) status.textContent = 'Pick the real photo too, then it can compare them.';
      return;
    }
    const box = biggestChange(diff);
    if (!box) {
      if (manual) status.textContent = 'Couldn’t find a clear change. Drag a box by hand.';
      return;
    }
    r.areas = [box];
    changed();
  }

  // Drag to draw a box. Pointer events cover mouse, pen and touch.
  let start = null;
  let ghost = null;
  const pointAt = (e) => {
    const rect = stage.getBoundingClientRect();
    return [Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100)), Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100))];
  };
  const boxFrom = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])];
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    start = pointAt(e);
    stage.setPointerCapture(e.pointerId);
    ghost = h('div.mk-box.is-drawing');
    boxesEl.append(ghost);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!start || !ghost) return;
    const [x, y, w, hgt] = boxFrom(start, pointAt(e));
    Object.assign(ghost.style, { left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${hgt}%` });
  });
  const finish = (e) => {
    if (!start) return;
    const box = boxFrom(start, pointAt(e));
    start = null;
    ghost?.remove();
    ghost = null;
    if (box[2] >= 1 && box[3] >= 1) {
      r.areas.push(box);
      changed();
    }
  };
  stage.addEventListener('pointerup', finish);
  stage.addEventListener('pointercancel', () => { start = null; ghost?.remove(); ghost = null; });

  card.append(
    h('div.mk-round-head', null,
      h('h2', null, `Round ${index + 1}`),
      h('button.btn.btn-small', { type: 'button', onclick: onRemove }, 'Remove round')),
    h('div.mk-pickers', null,
      photoSelect(r.real, (v) => { r.real = v; save(); load(); }, 'Real photo'),
      photoSelect(r.ai, (v) => { r.ai = v; r.aspect = null; save(); load(); }, 'AI photo')),
    h('div.btn-row.mk-tools', null, heatBtn, findBtn, gridBtn, peekBtn, clearBtn),
    frame,
    status,
    h('label.mk-field', null, h('span.mk-field-label', null, 'Caption'), caption));
  load();
  return card;
}

function outputCard() {
  const text = h('textarea.mk-output', { readonly: true, rows: '10', spellcheck: 'false' });
  const note = h('p.muted.small');
  const copyBtn = h('button.btn.btn-primary', { type: 'button', onclick: async () => {
    try {
      await navigator.clipboard.writeText(text.value);
      note.textContent = 'Copied. Paste it into the "miniGames" list in game.json, in place of any old Spot the AI entry.';
    } catch {
      text.select();
      note.textContent = 'Select the text above and copy it.';
    }
  } }, 'Copy');
  const downloadBtn = h('button.btn', { type: 'button', onclick: () => {
    const blob = new Blob([`${pretty(gameJson())}\n`], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'game.json' });
    document.body.append(a);
    a.click();
    a.remove();
    note.textContent = 'Downloaded. Put it in the game folder in place of the old game.json, then load the folder on the TV again.';
  } }, 'Download game.json');
  const el = h('section.setup-card', null,
    h('h2', null, '2. Put it in the game file'),
    h('p', null, 'This is the Spot the AI entry for the "miniGames" list in game.json. Add ', h('b', null, '"after": 10'),
      ' to say which quote it follows. Or download a whole game.json with it already in.'),
    text,
    h('div.btn-row', null, copyBtn, downloadBtn),
    note);
  return {
    el,
    refresh() {
      text.value = pretty(entryJson());
      const unmarked = rounds.filter((r) => r.ai && !r.areas.length).length;
      if (unmarked) note.textContent = `${unmarked === 1 ? 'One round has' : `${unmarked} rounds have`} no box yet, so ${unmarked === 1 ? 'it' : 'they'} won’t be played.`;
      else if (!/Copied|Downloaded/.test(note.textContent)) note.textContent = '';
    },
  };
}

// ----- finding what changed ----------------------------------------------------------------------------

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image failed to load'));
    img.src = src;
  });
}

/**
 * Compares the photos in small blocks. AI tools often re-colour or re-sharpen the whole picture a little, so
 * this looks for blocks that differ much more than most of the picture does.
 */
function differences(realImg, aiImg) {
  const W = 200;
  const aspect = aiImg.naturalWidth / aiImg.naturalHeight;
  const H = Math.max(1, Math.round(W / aspect));
  const pixels = (image) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.filter = 'blur(1px)';
    ctx.drawImage(image, 0, 0, W, H);
    return ctx.getImageData(0, 0, W, H).data;
  };
  const a = pixels(realImg);
  const b = pixels(aiImg);
  const B = 4;
  const bw = Math.ceil(W / B);
  const bh = Math.ceil(H / B);
  const values = new Float32Array(bw * bh);
  const counts = new Uint16Array(bw * bh);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const d = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
      const k = Math.floor(y / B) * bw + Math.floor(x / B);
      values[k] += d;
      counts[k] += 1;
    }
  }
  for (let k = 0; k < values.length; k++) values[k] /= counts[k] || 1;
  const sorted = [...values].sort((p, q) => p - q);
  const base = sorted[Math.floor(sorted.length * 0.8)];
  const max = sorted[sorted.length - 1];
  const realAspect = realImg.naturalWidth / realImg.naturalHeight;
  let note = '';
  if (Math.abs(realAspect - aspect) / aspect > 0.03) note = 'The two photos are different shapes (AI tools sometimes crop), so the differences may be off: check the box by eye.';
  else if (max - base < 12) note = 'These two photos look almost the same, so check the box by eye.';
  return { bw, bh, values, base, max, note };
}

function paintHeat(canvas, diff) {
  const { bw, bh, values, base, max } = diff;
  canvas.width = bw;
  canvas.height = bh;
  const ctx = canvas.getContext('2d');
  const out = ctx.createImageData(bw, bh);
  const span = Math.max(1, max - base);
  for (let k = 0; k < values.length; k++) {
    const t = Math.max(0, Math.min(1, (values[k] - base) / span));
    out.data[k * 4] = 255;
    out.data[k * 4 + 1] = 0;
    out.data[k * 4 + 2] = 40;
    out.data[k * 4 + 3] = Math.round(Math.pow(t, 0.7) * 200);
  }
  ctx.putImageData(out, 0, 0);
}

/** The largest patch of blocks that changed a lot, as a box in percent with a little room round it. */
function biggestChange(diff) {
  const { bw, bh, values, base, max } = diff;
  if (max - base < 12) return null;
  const threshold = base + (max - base) * 0.3;
  const seen = new Uint8Array(values.length);
  let best = null;
  for (let k = 0; k < values.length; k++) {
    if (seen[k] || values[k] < threshold) continue;
    const queue = [k];
    seen[k] = 1;
    let score = 0;
    let x0 = bw;
    let y0 = bh;
    let x1 = 0;
    let y1 = 0;
    while (queue.length) {
      const j = queue.pop();
      const x = j % bw;
      const y = Math.floor(j / bw);
      score += values[j] - base;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
          const n = ny * bw + nx;
          if (!seen[n] && values[n] >= threshold) { seen[n] = 1; queue.push(n); }
        }
      }
    }
    if (!best || score > best.score) best = { score, x0, y0, x1, y1 };
  }
  if (!best) return null;
  const pad = 1;
  const x = Math.max(0, best.x0 - pad) / bw * 100;
  const y = Math.max(0, best.y0 - pad) / bh * 100;
  const x1 = Math.min(bw, best.x1 + 1 + pad) / bw * 100;
  const y1 = Math.min(bh, best.y1 + 1 + pad) / bh * 100;
  return [x, y, x1 - x, y1 - y].map(round1);
}

render();
