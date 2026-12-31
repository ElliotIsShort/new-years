// Sound effects for the TV. They are all made in the browser from short notes, so there are no audio files.
// Phones stay silent.
//
// Browsers only allow sound after a click or a key press on the page. "Create room" counts, so on the night it
// just works; after a refresh the TV is silent until the next key press.
const MUTE_KEY = 'quotegame.tv.muted';
const LATE_MS = 300; // a sound that had to wait longer than this for the browser is dropped, not played late

// ----- the sounds, as lists of notes ---------------------------------------------------------------------
// A note: { at, dur, freq, gain } in seconds, seconds, Hz and 0 to 1, plus:
//   to: slide to this frequency · type: wave shape, or 'noise' (freq is then the middle of the hiss)
//   hold: stay loud until the end instead of dying away · cutoff: take the edge off above this frequency

const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const SCALE = [0, 2, 4, 7, 9]; // pentatonic: any run of these sounds cheerful

const bell = (n, at, dur = 0.7, gain = 0.2) => [
  { at, dur, freq: midi(n), gain, type: 'triangle' },
  { at, dur: dur * 0.5, freq: midi(n + 12), gain: gain * 0.35, type: 'sine' },
];
const brass = (n, at, dur, gain = 0.13) => ({ at, dur, freq: midi(n), gain, type: 'sawtooth', cutoff: 1900, hold: true });
const chord = (notes, at, dur, gain) => notes.map((n) => brass(n, at, dur, gain));
const crash = (at, dur = 1.2, gain = 0.16) => ({ at, dur, freq: 6500, gain, type: 'noise' });

export const SOUNDS = {
  /** Someone joins in the lobby. */
  join: () => [
    { at: 0, dur: 0.14, freq: midi(76), gain: 0.22, type: 'triangle' },
    { at: 0.09, dur: 0.25, freq: midi(83), gain: 0.22, type: 'triangle' },
  ],
  /** A new question. */
  question: () => [
    { at: 0, dur: 0.3, freq: 500, to: 3500, gain: 0.14, type: 'noise' },
    ...bell(67, 0.12, 0.35), ...bell(72, 0.22, 0.35), ...bell(76, 0.32, 0.6),
  ],
  /** An answer or vote locks in. Each one is a step higher than the last. */
  lock: ({ count = 1 } = {}) => {
    const i = Math.max(0, count - 1) % 15;
    const freq = midi(67 + 12 * Math.floor(i / SCALE.length) + SCALE[i % SCALE.length]);
    return [{ at: 0, dur: 0.2, freq: freq * 0.7, to: freq, gain: 0.3, type: 'triangle' }];
  },
  /** The last five seconds, one a second. */
  tick: ({ left = 5 } = {}) => [
    { at: 0, dur: 0.14, freq: left <= 1 ? 1320 : 880, gain: 0.3, type: 'square', cutoff: 2600 },
  ],
  /** Drum roll, getting louder for `seconds` after waiting for `delay`. */
  roll: ({ seconds = 1.4, delay = 0 } = {}) => {
    const hits = Math.max(1, Math.floor(seconds / 0.05));
    return Array.from({ length: hits }, (_, i) => {
      const loud = 0.35 + 0.65 * (i / hits);
      const at = delay + i * 0.05;
      return [
        { at, dur: 0.08, freq: 1900, gain: 0.2 * loud * (i % 2 ? 0.8 : 1), type: 'noise' },
        { at, dur: 0.07, freq: 190, to: 140, gain: 0.16 * loud, type: 'triangle' },
      ];
    }).flat();
  },
  /** The answer, when somebody got it. */
  correct: () => [
    crash(0, 0.8, 0.1),
    ...bell(72, 0), ...bell(76, 0.08), ...bell(79, 0.16), ...bell(84, 0.24, 1.1, 0.24),
  ],
  /** The answer, when nobody got it: a sad trombone. */
  wrong: () => [
    brass(58, 0, 0.28, 0.2), brass(57, 0.32, 0.28, 0.2), brass(56, 0.64, 0.28, 0.2),
    { ...brass(55, 0.96, 0.9, 0.22), to: midi(52.5) },
  ],
  /** The answer, when there's no right or wrong. */
  reveal: () => [crash(0, 0.8, 0.12), ...chord([60, 64, 67], 0, 0.45)],
  leaderboard: () => [
    { at: 0, dur: 0.55, freq: 400, to: 4500, gain: 0.14, type: 'noise' },
    ...[60, 64, 67, 72].flatMap((n, i) => bell(n, 0.1 + i * 0.09, 0.45, 0.15)),
  ],
  /** A mini-game, or the Quote of the Year vote, is about to start. */
  intro: () => [
    ...chord([60, 64], 0, 0.12), ...chord([60, 64], 0.18, 0.12), ...chord([62, 67], 0.36, 0.12),
    ...chord([64, 67, 72], 0.54, 0.6), crash(0.54, 0.9, 0.1),
  ],
  /** Spot the AI: the grid appears. */
  grid: () => [72, 76, 79, 84].map((n, i) => ({ at: i * 0.06, dur: 0.12, freq: midi(n), gain: 0.13, type: 'square', cutoff: 2600 })),
  /** Spot the AI: the real photo fades in. */
  shimmer: () => Array.from({ length: 12 }, (_, i) =>
    ({ at: i * 0.09, dur: 0.6, freq: midi(72 + 12 * Math.floor(i / SCALE.length) + SCALE[i % SCALE.length]), gain: 0.1, type: 'sine' })),
  /** 3rd or 2nd place. */
  place: () => [crash(0, 1, 0.14), ...chord([55, 59, 62, 67], 0, 0.7)],
  /** 1st place. */
  fanfare: () => [
    ...chord([60, 64, 67], 0, 0.13), ...chord([60, 64, 67], 0.17, 0.13), ...chord([60, 64, 67], 0.34, 0.13),
    ...chord([65, 69, 72], 0.51, 0.3), ...chord([62, 67, 71], 0.85, 0.3),
    ...chord([60, 67, 72, 76], 1.2, 1.5), crash(1.2, 2, 0.2),
    ...[84, 88, 91, 96].flatMap((n, i) => bell(n, 1.3 + i * 0.1, 0.9, 0.1)),
  ],
  /** The very end. */
  finale: () => [
    ...[72, 76, 79, 84, 79, 84, 88].flatMap((n, i) => bell(n, i * 0.14, 0.9, 0.17)),
    ...[60, 67, 72, 76].flatMap((n) => bell(n, 1.05, 2.2, 0.13)), crash(1.05, 1.6, 0.1),
  ],
};

// ----- playing them --------------------------------------------------------------------------------------

let ctx = null;
let master = null;
let bus = null;       // everything playing now; hushSounds() swaps it for a new one
let hiss = null;
let muted = false;

/** Call once per page: gets sound ready on the first click or key press. */
export function setUpSounds() {
  const unlock = () => {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    try {
      if (!ctx) {
        ctx = new Context();
        // Evens out the volume when several sounds overlap.
        const limiter = ctx.createDynamicsCompressor();
        limiter.connect(ctx.destination);
        master = ctx.createGain();
        master.gain.value = 0.9;
        master.connect(limiter);
      }
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch (err) {
      console.warn('Sound effects are not available', err);
    }
  };
  for (const type of ['click', 'keydown']) document.addEventListener(type, unlock, { capture: true });
}

/** The game file's setting decides, unless the host has pressed M in this tab. */
export function useSoundSetting(on) {
  const saved = sessionStorage.getItem(MUTE_KEY);
  muted = saved ? saved === '1' : !on;
}

export function soundsOn() { return !muted; }

/** Turns the sounds on or off, and says which. Remembered in this tab, so it survives a refresh. */
export function toggleSounds() {
  muted = !muted;
  sessionStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  if (muted) hushSounds();
  else playSound('join');
  return !muted;
}

/** Plays a sound from the list above. Never throws: the game matters more than its sound effects. */
export function playSound(name, options) {
  // Ambient mode is for the background of the party, so it stays quiet.
  if (muted || !ctx || document.body.classList.contains('ambient-on')) return;
  if (ctx.state === 'running') {
    schedule(name, options);
    return;
  }
  const asked = performance.now();
  ctx.resume().then(() => {
    if (!muted && performance.now() - asked < LATE_MS) schedule(name, options);
  }).catch(() => {});
}

/** Fades out whatever is playing or still to come, like a drum roll when the host skips ahead. */
export function hushSounds() {
  if (!bus) return;
  const old = bus;
  bus = null;
  old.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
  setTimeout(() => old.disconnect(), 300);
}

function schedule(name, options) {
  try {
    const notes = SOUNDS[name]?.(options);
    if (!notes) {
      console.warn(`There is no sound called "${name}"`);
      return;
    }
    if (!bus) {
      bus = ctx.createGain();
      bus.connect(master);
    }
    playNotes(ctx, bus, notes, ctx.currentTime + 0.02);
  } catch (err) {
    console.warn(`Couldn't play the sound "${name}"`, err);
  }
}

/** Queues notes on any audio context, starting at `start`. */
export function playNotes(context, output, notes, start) {
  for (const note of notes) {
    const from = start + note.at;
    const end = from + note.dur;
    const source = note.type === 'noise' ? noiseSource(context) : context.createOscillator();
    const volume = context.createGain();
    let last = source;
    let pitch = source.frequency;
    if (note.type === 'noise') {
      last = context.createBiquadFilter();
      last.type = 'bandpass';
      last.Q.value = 0.7;
      pitch = last.frequency;
      source.connect(last);
    } else {
      source.type = note.type;
    }
    pitch.setValueAtTime(note.freq, from);
    if (note.to) pitch.exponentialRampToValueAtTime(note.to, end);
    if (note.cutoff) {
      const soften = context.createBiquadFilter();
      soften.type = 'lowpass';
      soften.frequency.value = note.cutoff;
      last.connect(soften);
      last = soften;
    }
    // Start and stop from silence, or the speakers click.
    const attack = Math.min(note.hold ? 0.025 : 0.006, note.dur / 4);
    volume.gain.setValueAtTime(0, from);
    volume.gain.linearRampToValueAtTime(note.gain, from + attack);
    if (note.hold) volume.gain.setValueAtTime(note.gain, Math.max(from + attack, end - 0.12));
    volume.gain.exponentialRampToValueAtTime(0.0001, end);
    last.connect(volume).connect(output);
    source.start(from);
    source.stop(end + 0.02);
  }
}

function noiseSource(context) {
  if (!hiss || hiss.sampleRate !== context.sampleRate) {
    hiss = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const source = context.createBufferSource();
  source.buffer = hiss;
  source.loop = true;
  return source;
}
