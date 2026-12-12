#!/usr/bin/env node
// gen-sounds.mjs — Synthesize WAV sound effects for Odes for Cave Men.
//
// Tweak the SOUNDS table, partials, envelope, or reverb below — then re-run:
//   node games/odes-for-cave-men/client/scripts/gen-sounds.mjs
//   node games/odes-for-cave-men/client/scripts/gen-sounds.mjs --only=point-1,point-3
//
// Outputs land in ../public/sounds/<name>.wav (mono 16-bit PCM, 44.1kHz).
// Node stdlib only — no install needed.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(__dirname, '..', 'public', 'sounds');

// ─── tweakable globals ───────────────────────────────────────────────────────
const SAMPLE_RATE = 44100;
const MASTER_VOLUME = 0.6;          // final scale 0..1 (clipping safety)
const NOTE_RING_SEC = 1.6;          // each note rings out for this long
const ATTACK_SEC = 0.004;           // chime attack — short, snappy

// Tempo helpers (BPM-based note durations). Tweak BPM to taste.
const BPM = 130;
const BEAT = 60 / BPM;              // one quarter note in seconds
const EIGHTH = BEAT / 2;            // 0.231s @ 130 bpm
const QUARTER = BEAT;               // 0.462s @ 130 bpm

// Note frequencies (equal temperament, A4 = 440Hz).
const NOTE_HZ = {
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00, B5: 987.77,
  C6: 1046.5, D6: 1174.66, E6: 1318.51, F6: 1396.91, G6: 1567.98, A6: 1760.0,
};

// Chime timbre: harmonic partials (with one slightly inharmonic for bell shimmer).
// Tweak amplitudes to brighten / soften. Lower partials = more mellow, higher = more bell-like.
const CHIME_PARTIALS = [
  { mult: 1.0,  amp: 1.00 },  // fundamental
  { mult: 2.0,  amp: 0.45 },  // octave
  { mult: 3.0,  amp: 0.22 },  // perfect 12th
  { mult: 4.1,  amp: 0.12 },  // slight detune for bell character
  { mult: 5.4,  amp: 0.06 },  // faint shimmer
];

// Reverb: simple Schroeder-style — 4 parallel delayed copies, decaying.
// More delays + higher decay = lusher; lower mix = drier.
const REVERB = {
  delays: [0.029, 0.041, 0.053, 0.071, 0.097, 0.131],   // seconds
  decay: 0.55,
  mix: 0.45,
};

// ─── tunes / sounds ──────────────────────────────────────────────────────────
// Edit pitches and durations to test variants. Re-run the script.
// `dur` is when the next note starts (does NOT cut this note short — chimes ring).
const SOUNDS = {
  'point-1': {
    type: 'tune',
    notes: [
      { pitch: 'C5', dur: EIGHTH },     // do (eighth)
      { pitch: 'D5', dur: QUARTER },    // re (held — last note rings out via NOTE_RING_SEC)
    ],
  },
  'point-3': {
    type: 'tune',
    notes: [
      { pitch: 'C5', dur: EIGHTH },     // do (eighth)
      { pitch: 'D5', dur: EIGHTH },     // re (eighth)
      { pitch: 'E5', dur: QUARTER },    // mi (held — last note rings out)
    ],
  },
};

// ─── synth engine ────────────────────────────────────────────────────────────

function synthChimeNote(freq) {
  const totalSamples = Math.floor(NOTE_RING_SEC * SAMPLE_RATE);
  const out = new Float32Array(totalSamples);
  const attackSamples = Math.floor(ATTACK_SEC * SAMPLE_RATE);
  const decayTau = NOTE_RING_SEC * 0.42; // time constant of exponential decay

  // Tiny per-partial decay variance so harmonics fade out at slightly different rates
  // (real chimes lose high partials faster than the fundamental).
  const partialDecayBoost = [1.0, 1.05, 1.15, 1.3, 1.5];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / SAMPLE_RATE;
    let s = 0;
    for (let p = 0; p < CHIME_PARTIALS.length; p++) {
      const { mult, amp } = CHIME_PARTIALS[p];
      const partialEnv = Math.exp(-((t - ATTACK_SEC) * partialDecayBoost[p]) / decayTau);
      s += amp * Math.sin(2 * Math.PI * freq * mult * t) * partialEnv;
    }
    // Linear attack ramp, then partials handle their own decay
    const attackEnv = i < attackSamples ? i / attackSamples : 1;
    out[i] = s * attackEnv;
  }
  return out;
}

function applyReverb(samples, params = REVERB) {
  const { delays, decay, mix } = params;
  const out = new Float32Array(samples.length);
  // Direct (dry) signal
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * (1 - mix);
  // Sum delayed (wet) copies
  for (let d = 0; d < delays.length; d++) {
    const delaySamples = Math.floor(delays[d] * SAMPLE_RATE);
    // Each tap decays a bit more than the previous one (like reverb tail thinning)
    const tapAmp = decay * mix * Math.pow(0.85, d);
    for (let i = delaySamples; i < samples.length; i++) {
      out[i] += samples[i - delaySamples] * tapAmp;
    }
  }
  return out;
}

function mixTune(tune) {
  // Compute start time for each note (cumulative dur of previous notes)
  const noteStarts = [];
  let cursor = 0;
  for (const n of tune.notes) {
    noteStarts.push(cursor);
    cursor += n.dur;
  }
  // Total length = start of last note + full ring tail (so it rings out)
  const lastIdx = tune.notes.length - 1;
  const totalSec = noteStarts[lastIdx] + NOTE_RING_SEC;
  const totalSamples = Math.ceil(totalSec * SAMPLE_RATE);
  const mix = new Float32Array(totalSamples);

  for (let i = 0; i < tune.notes.length; i++) {
    const note = tune.notes[i];
    const freq = NOTE_HZ[note.pitch];
    if (freq == null) throw new Error(`Unknown pitch: ${note.pitch}`);
    const noteSamples = synthChimeNote(freq);
    const startSample = Math.floor(noteStarts[i] * SAMPLE_RATE);
    // Each note is allowed to ring on past where the next note begins (chimes overlap)
    for (let j = 0; j < noteSamples.length && startSample + j < totalSamples; j++) {
      mix[startSample + j] += noteSamples[j];
    }
  }
  return mix;
}

function normalize(samples, peak = 0.95) {
  let max = 0;
  for (const s of samples) {
    const a = Math.abs(s);
    if (a > max) max = a;
  }
  if (max === 0) return samples;
  const scale = peak / max;
  for (let i = 0; i < samples.length; i++) samples[i] *= scale;
  return samples;
}

function writeWav(path, samples, sampleRate) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2; // 16-bit mono
  const buf = Buffer.alloc(44 + dataSize);

  // RIFF header
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  // fmt subchunk
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);            // PCM
  buf.writeUInt16LE(1, 22);            // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32);            // block align
  buf.writeUInt16LE(16, 34);           // bits per sample
  // data subchunk
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const clipped = Math.max(-1, Math.min(1, samples[i] * MASTER_VOLUME));
    buf.writeInt16LE(Math.floor(clipped * 32767), 44 + i * 2);
  }
  writeFileSync(path, buf);
}

// ─── main ────────────────────────────────────────────────────────────────────

function parseOnly() {
  const a = process.argv.find(x => x.startsWith('--only='));
  return a ? a.slice('--only='.length).split(',').map(s => s.trim()).filter(Boolean) : null;
}

function renderTune(name, tune) {
  const dry = mixTune(tune);
  const wet = applyReverb(dry);
  const out = normalize(wet, 0.95);
  const lengthSec = (out.length / SAMPLE_RATE).toFixed(2);
  const path = join(OUT_DIR, `${name}.wav`);
  writeWav(path, out, SAMPLE_RATE);
  console.log(`✓ ${name}.wav  ${lengthSec}s  ${tune.notes.map(n => n.pitch).join('-')}`);
}

function main() {
  const only = parseOnly();
  mkdirSync(OUT_DIR, { recursive: true });

  for (const [name, def] of Object.entries(SOUNDS)) {
    if (only && !only.includes(name)) continue;
    if (def.type === 'tune') {
      renderTune(name, def);
    } else {
      console.warn(`Skip ${name}: unknown type "${def.type}"`);
    }
  }
}

main();
