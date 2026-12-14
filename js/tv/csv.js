// A small CSV reader: quoted fields, doubled quotes, commas and line breaks inside quotes, CRLF, BOM.
// Also reads semicolon- or tab-separated files, as some spreadsheet apps save those.

export function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"' && field === '') {
      inQuotes = true;
    } else if (c === delimiter) {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (const c of firstLine) {
    if (c === '"') inQuotes = !inQuotes;
    else if (!inQuotes && c in counts) counts[c]++;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0
    ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
    : ',';
}

const ALIASES = {
  text: ['text', 'quote', 'message', 'line'],
  speaker: ['speaker', 'who', 'author', 'name', 'said by', 'person'],
  context: ['context', 'where', 'note', 'notes'],
  date: ['date', 'when', 'day'],
};

/** Turns CSV rows into objects using the header row. Known columns get standard names; others are kept as-is. */
export function csvToObjects(rows) {
  if (!rows.length) return [];
  const header = rows[0].map((cell) => cell.trim());
  const keys = header.map((cell) => {
    const lower = cell.toLowerCase();
    for (const [key, names] of Object.entries(ALIASES)) if (names.includes(lower)) return key;
    return cell;
  });
  return rows.slice(1).map((cells) => {
    const obj = {};
    keys.forEach((key, i) => {
      if (key) obj[key] = (cells[i] ?? '').trim();
    });
    return obj;
  });
}
