// Reads the host's game folder: a game.json and/or quotes.csv, plus photos.
// Nothing here is uploaded; quotes reach Firebase one at a time as they are played, photos never do.
import { parseCsv, csvToObjects } from './csv.js';
import { resolveSettings } from '../settings.js';
import { cleanName, hasHidden, plainQuote } from '../util.js';

const IMAGE_RE = /\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i;
const KEEP_RE = /\.(json|csv|tsv|txt|jpe?g|png|gif|webp|avif|bmp|svg|heic|heif)$/i;

/** Files picked with <input type="file"> (a folder picker gives each file a webkitRelativePath). */
export function filesFromInput(fileList) {
  return [...fileList].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
}

/** Files or whole folders dropped onto the page. */
export async function filesFromDrop(dataTransfer) {
  const entries = [...(dataTransfer.items || [])]
    .map((item) => (item.kind === 'file' && item.webkitGetAsEntry ? item.webkitGetAsEntry() : null))
    .filter(Boolean);
  if (!entries.length) return [...dataTransfer.files].map((file) => ({ path: file.name, file }));
  const out = [];
  async function walk(entry, prefix) {
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      out.push({ path: prefix + entry.name, file });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
      } while (batch.length);
    }
  }
  for (const entry of entries) await walk(entry, '');
  return out;
}

export function normalizePath(path) {
  return String(path).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/').replace(/^\//, '');
}

/** Drops hidden and unrelated files, and the outer folder name, so paths read like "ambient/beach.jpg". */
export function tidyEntries(entries) {
  let list = entries
    .map((e) => ({ path: normalizePath(e.path), file: e.file }))
    .filter((e) => !e.path.split('/').some((part) => part.startsWith('.') || part === '__MACOSX'))
    .filter((e) => KEEP_RE.test(e.path));
  const firstParts = new Set(list.map((e) => e.path.split('/')[0]));
  if (list.length && firstParts.size === 1 && list.every((e) => e.path.includes('/'))) {
    const prefix = `${[...firstParts][0]}/`;
    list = list.map((e) => ({ path: e.path.slice(prefix.length), file: e.file }));
  }
  return list;
}

/**
 * Reads a game from tidied entries ({ path, file }).
 * Returns { game, assets, warnings, errors }. game is null when there's an error that stops the game.
 */
export async function readGame(entries) {
  const warnings = [];
  const errors = [];
  const byPath = new Map(entries.map((e) => [e.path.toLowerCase(), e]));
  const depth = (p) => p.split('/').length;
  const shallowFirst = (re) => entries.filter((e) => re.test(e.path)).sort((a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path));

  const jsonFile = byPath.get('game.json') || shallowFirst(/\.json$/i)[0];
  const csvFile = byPath.get('quotes.csv') || shallowFirst(/\.(csv|tsv)$/i)[0];

  let doc = {};
  let rawQuotes = null;
  let rowLabel = (i) => `Quote ${i + 1}`;

  if (jsonFile) {
    try {
      doc = JSON.parse(await jsonFile.file.text());
    } catch (err) {
      errors.push(`${jsonFile.path} isn't valid JSON: ${err.message}`);
      return { game: null, assets: new Map(), warnings, errors };
    }
    if (Array.isArray(doc)) { rawQuotes = doc; doc = {}; } else if (Array.isArray(doc.quotes)) rawQuotes = doc.quotes;
  }
  if (!rawQuotes) {
    const named = typeof doc.quotesFile === 'string' ? byPath.get(normalizePath(doc.quotesFile).toLowerCase()) : null;
    if (doc.quotesFile && !named) errors.push(`The game file names "${doc.quotesFile}" as its quotes file, but that file isn't in the folder.`);
    const source = named || csvFile;
    if (source) {
      const text = await source.file.text();
      if (/\.json$/i.test(source.path)) {
        try { rawQuotes = JSON.parse(text); } catch (err) { errors.push(`${source.path} isn't valid JSON: ${err.message}`); }
      } else {
        rawQuotes = csvToObjects(parseCsv(text));
        rowLabel = (i) => `Row ${i + 2} of ${source.path}`;
        if (rawQuotes.length && !('text' in rawQuotes[0] && 'speaker' in rawQuotes[0])) {
          errors.push(`${source.path} needs a header row with "text" and "speaker" columns.`);
        }
      }
    }
  }
  if (!rawQuotes && !errors.length) errors.push('No quotes found. Add a quotes.csv (columns: text, speaker, context, date) or a game.json with a "quotes" list.');
  if (errors.length) return { game: null, assets: new Map(), warnings, errors };

  const quotes = normalizeQuotes(rawQuotes, rowLabel, warnings);
  if (!quotes.length) errors.push('The quotes file has no usable quotes: every quote needs text and a speaker.');
  checkSpeakerSpelling(quotes, warnings);

  const [settings, settingWarnings] = resolveSettings(doc.settings);
  warnings.push(...settingWarnings);

  const assets = new Map();
  for (const e of entries) {
    if (IMAGE_RE.test(e.path)) assets.set(e.path.toLowerCase(), e);
    else if (/\.hei[cf]$/i.test(e.path)) warnings.push(`${e.path}: HEIC photos don't show in most browsers. Export it as JPEG.`);
  }

  const ambientDoc = doc.ambient && typeof doc.ambient === 'object' ? doc.ambient : {};
  const folder = normalizePath(ambientDoc.folder || settings.ambientFolder).replace(/\/$/, '').toLowerCase();
  let ambientPhotos = [...assets.values()].filter((e) => e.path.toLowerCase().startsWith(`${folder}/`)).map((e) => e.path);
  if (Array.isArray(ambientDoc.photos)) {
    for (const p of ambientDoc.photos) {
      const found = assets.get(normalizePath(p).toLowerCase());
      if (found) ambientPhotos.push(found.path);
      else warnings.push(`Ambient photo "${p}" isn't in the folder.`);
    }
  }
  ambientPhotos = [...new Set(ambientPhotos)];
  const ambientQuotes = Array.isArray(ambientDoc.quotes)
    ? normalizeQuotes(ambientDoc.quotes, (i) => `Ambient quote ${i + 1}`, warnings)
    : [];

  const miniGames = Array.isArray(doc.miniGames) ? doc.miniGames.filter((m) => m && typeof m === 'object') : [];
  if (doc.miniGames && !Array.isArray(doc.miniGames)) warnings.push('"miniGames" should be a list, so it was ignored.');

  const game = {
    title: typeof doc.title === 'string' && doc.title.trim() ? doc.title.trim().slice(0, 80) : 'The Quote Game',
    settings,
    quotes,
    miniGames,
    ambient: { photos: ambientPhotos, quotes: ambientQuotes },
  };
  return { game: errors.length ? null : game, assets, warnings, errors };
}

function normalizeQuotes(list, rowLabel, warnings) {
  const quotes = [];
  if (!Array.isArray(list)) {
    warnings.push('The quotes should be a list.');
    return quotes;
  }
  list.forEach((row, i) => {
    if (!row || typeof row !== 'object') return;
    const text = String(row.text ?? row.quote ?? '').trim();
    const speaker = cleanName(row.speaker ?? row.who ?? '');
    if (!text && !speaker) return;
    if (!text || !speaker) {
      warnings.push(`${rowLabel(i)} has no ${text ? 'speaker' : 'text'}, so it was left out.`);
      return;
    }
    const { text: _t, quote: _q, speaker: _s, who: _w, context, date, ...extra } = row;
    // [Square brackets] hide a giveaway word until the reveal. `text` is always the plain quote;
    // `marked` keeps the brackets, and is only there when something is hidden.
    const raw = text.slice(0, 600);
    const marked = hasHidden(raw) ? raw : null;
    const plain = marked ? plainQuote(marked) : raw;
    if (/[[\]]/.test(plain)) warnings.push(`${rowLabel(i)} has a [ or ] without its partner, which shows as typed. Put [brackets] round each word to hide.`);
    quotes.push({
      ...extra,
      text: plain,
      ...(marked ? { marked } : {}),
      speaker: speaker.slice(0, 60),
      context: context ? String(context).trim().slice(0, 200) : '',
      date: date ? String(date).trim() : '',
    });
  });
  return quotes;
}

function checkSpeakerSpelling(quotes, warnings) {
  const byLower = new Map();
  for (const q of quotes) {
    const key = q.speaker.toLowerCase();
    if (!byLower.has(key)) byLower.set(key, new Set());
    byLower.get(key).add(q.speaker);
  }
  for (const spellings of byLower.values()) {
    if (spellings.size > 1) {
      warnings.push(`${[...spellings].map((s) => `"${s}"`).join(' and ')} count as different speakers. Use one spelling if they're the same person.`);
    }
  }
}

/** Returns a function mapping a path in the folder to an object URL (or null), creating URLs only when needed. */
export function assetResolver(assets) {
  const urls = new Map();
  return (path) => {
    if (!path) return null;
    const key = normalizePath(path).toLowerCase();
    const entry = assets.get(key);
    if (!entry) return null;
    if (!urls.has(key)) urls.set(key, URL.createObjectURL(entry.file));
    return urls.get(key);
  };
}
