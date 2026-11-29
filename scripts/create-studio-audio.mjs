// Cinema-grade procedural 48 kHz 16-bit stereo masters for CoCraft's bundled offline studio audio (33 cues).
// Uses deterministic pink noise, time-varying Chamberlin SVF filters, felt-mallet / physical percussion / brass voices,
// and Freeverb stereo hall diffusion — zero harsh raw-sine test tones or external samples.
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const target = fileURLToPath(new URL('../resources/public/studio/', import.meta.url));
const RATE = 48000;
const TAU = 2 * Math.PI;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createPinkNoise(seed) {
  const rand = mulberry32(seed);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return () => {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    const out = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    return out;
  };
}

// Smooth Chamberlin state-variable filter (stable under fast frequency sweeps, zero zipper clicks).
function createSVF() {
  let low = 0;
  let band = 0;
  return (x, freqHz, q = 0.8, mode = 'lp') => {
    const f = 2 * Math.sin((Math.PI * Math.min(Math.max(freqHz, 20), RATE * 0.42)) / RATE);
    const damp = 1 / Math.max(0.5, q);
    low += f * band;
    const high = x - low - damp * band;
    band += f * high;
    if (mode === 'hp') return high;
    if (mode === 'bp') return band;
    return low;
  };
}

// Freeverb-inspired stereo algorithmic hall reverb (4 parallel damped combs + 2 series allpasses per ch).
function applyStereoReverb(left, right, { wet = 0.3, room = 0.82, damp = 0.48 } = {}) {
  const n = left.length;
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  const combBase = [1116, 1188, 1277, 1356];
  const allpassBase = [556, 441];
  const spread = 23;

  const makeChannel = (offset) => ({
    combs: combBase.map((len) => ({
      buf: new Float32Array(len + offset),
      idx: 0,
      store: 0,
    })),
    allpasses: allpassBase.map((len) => ({
      buf: new Float32Array(len + offset),
      idx: 0,
    })),
    hp: createSVF(),
  });

  const chL = makeChannel(0);
  const chR = makeChannel(spread);

  const stepCh = (ch, input) => {
    let acc = 0;
    for (const c of ch.combs) {
      const y = c.buf[c.idx];
      c.store = y * (1 - damp) + c.store * damp;
      c.buf[c.idx] = input + c.store * room;
      c.idx = (c.idx + 1) % c.buf.length;
      acc += y;
    }
    let y = acc * 0.25;
    for (const ap of ch.allpasses) {
      const bufOut = ap.buf[ap.idx];
      ap.buf[ap.idx] = y + bufOut * 0.5;
      ap.idx = (ap.idx + 1) % ap.buf.length;
      y = bufOut - y;
    }
    // Keep reverb return clean below 130 Hz so low-end stays tight.
    return ch.hp(y, 130, 0.72, 'hp');
  };

  for (let i = 0; i < n; i++) {
    const monoIn = (left[i] + right[i]) * 0.5;
    const wL = stepCh(chL, monoIn * 0.6 + left[i] * 0.4);
    const wR = stepCh(chR, monoIn * 0.6 + right[i] * 0.4);
    outL[i] = left[i] * (1 - wet * 0.45) + wL * wet;
    outR[i] = right[i] * (1 - wet * 0.45) + wR * wet;
  }
  return [outL, outR];
}

// Gentle DC blocker + soft analog saturation + target peak normalization + clean edge fades.
function masterStereo(left, right, { targetPeak = 0.72, fadeIn = 0.015, fadeOut = 0.08, drive = 1.15 } = {}) {
  const n = left.length;
  let prevInL = 0, prevOutL = 0;
  let prevInR = 0, prevOutR = 0;
  let peak = 1e-6;
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  const inSamples = Math.max(1, Math.round(fadeIn * RATE));
  const outSamples = Math.max(1, Math.round(fadeOut * RATE));

  for (let i = 0; i < n; i++) {
    // 1-pole DC blocker (~16 Hz)
    const dcL = left[i] - prevInL + 0.9978 * prevOutL;
    prevInL = left[i];
    prevOutL = dcL;
    const dcR = right[i] - prevInR + 0.9978 * prevOutR;
    prevInR = right[i];
    prevOutR = dcR;

    const envIn = i < inSamples ? Math.sin((i / inSamples) * Math.PI * 0.5) : 1;
    const envOut = i >= n - outSamples ? Math.sin(((n - 1 - i) / outSamples) * Math.PI * 0.5) : 1;
    const env = Math.max(0, envIn * envOut);

    const sL = Math.tanh(dcL * drive) * env;
    const sR = Math.tanh(dcR * drive) * env;
    outL[i] = sL;
    outR[i] = sR;
    peak = Math.max(peak, Math.abs(sL), Math.abs(sR));
  }

  const gain = targetPeak / peak;
  for (let i = 0; i < n; i++) {
    outL[i] *= gain;
    outR[i] *= gain;
  }
  return [outL, outR];
}

function addPanned(left, right, i, sample, pan = 0) {
  if (i < 0 || i >= left.length) return;
  const clampedPan = Math.max(-1, Math.min(1, pan));
  const angle = ((clampedPan + 1) * Math.PI) / 4;
  left[i] += sample * Math.cos(angle);
  right[i] += sample * Math.sin(angle);
}

// Soft studio felt-piano / muted Rhodes voice with delicate hammer thump & natural harmonic roll-off.
function renderFeltNote(left, right, { startSec, freq, durSec = 2.6, gain = 0.22, pan = 0, seed = 1, brightness = 1 }) {
  const start = Math.round(startSec * RATE);
  const len = Math.min(left.length - start, Math.round(durSec * RATE));
  if (len <= 0 || start < 0) return;
  const pink = createPinkNoise(seed);
  const lp = createSVF();
  const hammerLp = createSVF();
  for (let k = 0; k < len; k++) {
    const t = k / RATE;
    const atk = 1 - Math.exp(-t / 0.008);
    const bodyEnv = atk * Math.exp(-t * 1.45);
    const sig =
      Math.sin(TAU * freq * t) +
      0.28 * brightness * Math.sin(TAU * freq * 2.0007 * t + 0.2) * Math.exp(-t * 3.8) +
      0.08 * brightness * Math.sin(TAU * freq * 3.002 * t + 0.7) * Math.exp(-t * 7.5) +
      0.03 * brightness * Math.sin(TAU * freq * 4.006 * t) * Math.exp(-t * 11);
    const hammer = hammerLp(pink(), 480, 0.7, 'lp') * Math.exp(-t * 85) * 0.35;
    const warm = lp(sig * bodyEnv + hammer, Math.min(2400, freq * (3.2 + 2.2 * Math.exp(-t * 4))), 0.65, 'lp');
    addPanned(left, right, start + k, warm * gain, pan);
  }
}

// Soft wooden/felt marimba pluck (for crisp documentary pulse bed).
function renderMarimbaPluck(left, right, { startSec, freq, durSec = 0.7, gain = 0.16, pan = 0, seed = 2 }) {
  const start = Math.round(startSec * RATE);
  const len = Math.min(left.length - start, Math.round(durSec * RATE));
  if (len <= 0 || start < 0) return;
  const pink = createPinkNoise(seed);
  const malletLp = createSVF();
  for (let k = 0; k < len; k++) {
    const t = k / RATE;
    const atk = 1 - Math.exp(-t / 0.003);
    const tone =
      atk * Math.exp(-t * 6.8) * Math.sin(TAU * freq * t) +
      atk * Math.exp(-t * 18.0) * 0.22 * Math.sin(TAU * freq * 3.98 * t + 0.4);
    const mallet = malletLp(pink(), 950, 0.85, 'bp') * Math.exp(-t * 110) * 0.45;
    addPanned(left, right, start + k, (tone + mallet) * gain, pan);
  }
}

// Soft warm band-limited triangle/saw pad voice with slow low-pass breathing.
function renderWarmPadChord(left, right, { startSec, durSec, freqs, gain = 0.11, cutoffMin = 360, cutoffMax = 680 }) {
  const start = Math.round(startSec * RATE);
  const len = Math.min(left.length - start, Math.round(durSec * RATE));
  if (len <= 0 || start < 0) return;
  const lpL = createSVF();
  const lpR = createSVF();
  const detunes = [-0.0032, 0.0029];

  for (let k = 0; k < len; k++) {
    const t = k / RATE;
    const u = k / len;
    const env = Math.sin(Math.min(1, t / 0.9) * Math.PI * 0.5) * Math.sin(Math.min(1, (durSec - t) / 1.1) * Math.PI * 0.5);
    let rawL = 0;
    let rawR = 0;
    for (let fIdx = 0; fIdx < freqs.length; fIdx++) {
      const f = freqs[fIdx];
      for (let d = 0; d < 2; d++) {
        const fL = f * (1 + detunes[d]);
        const fR = f * (1 - detunes[d] * 0.92);
        let vL = 0, vR = 0;
        for (let h = 1; h <= 5; h++) {
          const w = 1 / (h * h * 0.85 + 0.15);
          vL += w * Math.sin(TAU * fL * h * t + fIdx * 1.1 + d);
          vR += w * Math.sin(TAU * fR * h * t + fIdx * 1.3 + d * 1.7);
        }
        rawL += vL * 0.22;
        rawR += vR * 0.22;
      }
    }
    const cutoff = cutoffMin + (cutoffMax - cutoffMin) * (0.5 - 0.5 * Math.cos(TAU * u));
    left[start + k] += lpL(rawL, cutoff, 0.68, 'lp') * env * gain;
    right[start + k] += lpR(rawR, cutoff * 1.03, 0.68, 'lp') * env * gain;
  }
}

// ============================================================================
// ORIGINAL 8 STUDIO CUES (preserved verbatim)
// ============================================================================

// 1. slipstream.wav — True airy cinema whoosh
function buildSlipstream() {
  const sec = 1.45;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(101);
  const pinkR = createPinkNoise(202);
  const pinkAirL = createPinkNoise(303);
  const pinkAirR = createPinkNoise(404);
  const bpL1 = createSVF(), bpR1 = createSVF();
  const bpL2 = createSVF(), bpR2 = createSVF();
  const lpSub = createSVF();

  let subPhase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const peakAt = 0.56;
    const u = t < peakAt ? t / peakAt : 1 - (t - peakAt) / (sec - peakAt);
    const bell = t < peakAt ? Math.pow(Math.sin(u * Math.PI * 0.5), 1.8) : Math.pow(Math.max(0, u), 2.1);

    const f1 = 170 + 1180 * Math.pow(bell, 1.35);
    const f2 = 460 + 2050 * Math.pow(bell, 1.6);

    const wL = bpL1(pinkL(), f1, 1.35, 'bp') * 0.85 + bpL2(pinkAirL(), f2, 1.55, 'bp') * 0.34;
    const wR = bpR1(pinkR(), f1 * 1.04, 1.35, 'bp') * 0.85 + bpR2(pinkAirR(), f2 * 0.96, 1.55, 'bp') * 0.34;

    const pan = (t / sec - 0.5) * 0.55;
    const gL = Math.cos(((pan + 1) * Math.PI) / 4);
    const gR = Math.sin(((pan + 1) * Math.PI) / 4);

    const subHz = 54 + 34 * bell;
    subPhase += (TAU * subHz) / RATE;
    const sub = lpSub(Math.sin(subPhase) * bell * bell * 0.14, 110, 0.7, 'lp');

    left[i] = wL * bell * gL * 1.15 + sub;
    right[i] = wR * bell * gR * 1.15 + sub;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.24, room: 0.76, damp: 0.62 });
  const airLpL = createSVF(), airLpR = createSVF();
  for (let i = 0; i < n; i++) {
    rL[i] = airLpL(rL[i], 5400, 0.72, 'lp');
    rR[i] = airLpR(rR[i], 5400, 0.72, 'lp');
  }
  return masterStereo(rL, rR, { targetPeak: 0.66, fadeIn: 0.03, fadeOut: 0.14, drive: 1.1 });
}

// 2. soft-impact.wav — Deep cinema sub-boom + muffled felt bass-drum transient + dark hall tail
function buildSoftImpact() {
  const sec = 1.5;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(505);
  const pinkR = createPinkNoise(606);
  const lpL = createSVF(), lpR = createSVF();
  const lpBody = createSVF();

  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const freq = 36 + 56 * Math.exp(-t * 14.5);
    phase += (TAU * freq) / RATE;
    const atk = 1 - Math.exp(-t / 0.005);
    const subEnv = atk * Math.exp(-t * 2.9);
    const sub = lpBody(Math.sin(phase) * subEnv + 0.18 * Math.sin(phase * 2) * Math.exp(-t * 9), 180, 0.7, 'lp');

    const thumpEnv = atk * Math.exp(-t * 36);
    const thumpL = lpL(pinkL(), 340, 0.75, 'lp') * thumpEnv * 0.65;
    const thumpR = lpR(pinkR(), 340, 0.75, 'lp') * thumpEnv * 0.65;

    left[i] = sub * 0.85 + thumpL;
    right[i] = sub * 0.85 + thumpR;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.26, room: 0.82, damp: 0.65 });
  return masterStereo(rL, rR, { targetPeak: 0.76, fadeIn: 0.003, fadeOut: 0.16, drive: 1.25 });
}

// 3. glass-ident.wav — Refined studio celesta / felt-mallet brand sting (Dmaj9)
function buildGlassIdent() {
  const sec = 2.2;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  renderFeltNote(left, right, { startSec: 0.02, freq: 293.66, durSec: 2.0, gain: 0.22, pan: -0.22, seed: 701, brightness: 0.7 });
  renderFeltNote(left, right, { startSec: 0.03, freq: 587.33, durSec: 1.9, gain: 0.28, pan: -0.15, seed: 702, brightness: 1.05 });
  renderFeltNote(left, right, { startSec: 0.15, freq: 880.0, durSec: 1.8, gain: 0.24, pan: 0.14, seed: 703, brightness: 1.0 });
  renderFeltNote(left, right, { startSec: 0.28, freq: 1318.51, durSec: 1.75, gain: 0.16, pan: 0.26, seed: 704, brightness: 0.9 });
  renderFeltNote(left, right, { startSec: 0.29, freq: 739.99, durSec: 1.7, gain: 0.14, pan: 0.0, seed: 705, brightness: 0.8 });

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.42, room: 0.86, damp: 0.42 });
  return masterStereo(rL, rR, { targetPeak: 0.72, fadeIn: 0.006, fadeOut: 0.28, drive: 1.08 });
}

// 4. warm-ambient.wav — 16s cinematic minimalist felt-piano + low-passed warm pad
function buildWarmAmbient() {
  const sec = 16.0;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  const chords = [
    { start: 0.0, dur: 4.5, pad: [174.61, 220.0, 261.63, 329.63], melody: [[0.15, 349.23, -0.2], [1.65, 392.0, 0.18], [2.85, 329.63, -0.1]] },
    { start: 3.9, dur: 4.5, pad: [146.83, 220.0, 261.63, 329.63], melody: [[4.15, 440.0, 0.22], [5.85, 349.23, -0.18], [7.0, 329.63, 0.1]] },
    { start: 7.9, dur: 4.5, pad: [116.54, 174.61, 220.0, 293.66], melody: [[8.2, 349.23, -0.24], [9.9, 293.66, 0.15], [11.1, 329.63, -0.08]] },
    { start: 11.9, dur: 4.1, pad: [130.81, 196.0, 220.0, 293.66], melody: [[12.15, 392.0, 0.2], [13.7, 329.63, -0.15]] },
  ];

  let seed = 1000;
  for (const ch of chords) {
    renderWarmPadChord(left, right, {
      startSec: ch.start,
      durSec: ch.dur,
      freqs: ch.pad,
      gain: 0.14,
      cutoffMin: 340,
      cutoffMax: 620,
    });
    renderFeltNote(left, right, {
      startSec: ch.start + 0.05,
      freq: ch.pad[0] * 0.5,
      durSec: 3.8,
      gain: 0.16,
      pan: 0,
      seed: seed++,
      brightness: 0.45,
    });
    for (const [at, freq, pan] of ch.melody) {
      renderFeltNote(left, right, {
        startSec: at,
        freq,
        durSec: 3.2,
        gain: 0.18,
        pan,
        seed: seed++,
        brightness: 0.72,
      });
    }
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.46, room: 0.88, damp: 0.52 });
  return masterStereo(rL, rR, { targetPeak: 0.58, fadeIn: 0.45, fadeOut: 0.9, drive: 1.06 });
}

// 5. pulse-bed.wav — 12.8s modern documentary pulse @ 75 BPM
function buildPulseBed() {
  const bpm = 75;
  const beat = 60 / bpm;
  const bar = beat * 4;
  const sec = bar * 4;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  const bars = [
    { bass: 110.0, pad: [220.0, 261.63, 329.63, 392.0], arp: [329.63, 392.0, 493.88, 392.0, 329.63, 440.0, 392.0, 329.63] },
    { bass: 87.31, pad: [174.61, 220.0, 261.63, 329.63], arp: [261.63, 329.63, 440.0, 329.63, 261.63, 392.0, 329.63, 261.63] },
    { bass: 130.81, pad: [196.0, 261.63, 329.63, 392.0], arp: [329.63, 392.0, 523.25, 392.0, 329.63, 440.0, 392.0, 329.63] },
    { bass: 82.41, pad: [164.81, 196.0, 246.94, 329.63], arp: [246.94, 329.63, 392.0, 329.63, 246.94, 329.63, 392.0, 293.66] },
  ];

  let seed = 2000;
  for (let b = 0; b < bars.length; b++) {
    const startSec = b * bar;
    const spec = bars[b];
    renderWarmPadChord(left, right, {
      startSec,
      durSec: bar + 0.35,
      freqs: spec.pad,
      gain: 0.085,
      cutoffMin: 360,
      cutoffMax: 580,
    });
    for (let q = 0; q < 4; q++) {
      renderFeltNote(left, right, {
        startSec: startSec + q * beat,
        freq: spec.bass,
        durSec: beat * 1.15,
        gain: q === 0 ? 0.24 : 0.16,
        pan: 0,
        seed: seed++,
        brightness: 0.28,
      });
    }
    for (let e = 0; e < 8; e++) {
      const tNote = startSec + e * (beat * 0.5);
      const pan = e % 2 === 0 ? -0.24 : 0.24;
      const accent = e % 2 === 0 ? 0.14 : 0.095;
      renderMarimbaPluck(left, right, {
        startSec: tNote,
        freq: spec.arp[e],
        durSec: 0.55,
        gain: accent,
        pan,
        seed: seed++,
      });
      const echoAt = tNote + beat * 0.375;
      if (echoAt + 0.3 < sec) {
        renderMarimbaPluck(left, right, {
          startSec: echoAt,
          freq: spec.arp[e],
          durSec: 0.4,
          gain: accent * 0.38,
          pan: -pan * 1.2,
          seed: seed++,
        });
      }
    }
  }

  const pinkL = createPinkNoise(2991);
  const pinkR = createPinkNoise(2992);
  const bpL = createSVF(), bpR = createSVF();
  const lpL = createSVF(), lpR = createSVF();
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const subBeat = (t % (beat * 0.5)) / (beat * 0.5);
    const brushEnv = Math.exp(-subBeat * 13.0) * Math.min(1, subBeat / 0.1);
    const sL = lpL(bpL(pinkL(), 4800, 1.8, 'bp'), 7200, 0.75, 'lp') * brushEnv * 0.022;
    const sR = lpR(bpR(pinkR(), 5100, 1.8, 'bp'), 7200, 0.75, 'lp') * brushEnv * 0.022;
    left[i] += sL;
    right[i] += sR;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.34, room: 0.8, damp: 0.55 });
  return masterStereo(rL, rR, { targetPeak: 0.62, fadeIn: 0.25, fadeOut: 0.65, drive: 1.08 });
}

// 6. ui-click.wav — Tactile acoustic trackpad / studio switch micro-click
function buildUiClick() {
  const sec = 0.14;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(3101);
  const pinkR = createPinkNoise(3102);
  const bpL = createSVF(), bpR = createSVF();

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const atk = Math.min(1, t / 0.0008);
    const click = atk * Math.exp(-t * 165);
    const wood = atk * Math.exp(-t * 95) * Math.sin(TAU * 1120 * t) * 0.32;
    const rel = t > 0.038 ? Math.min(1, (t - 0.038) / 0.001) * Math.exp(-(t - 0.038) * 190) * 0.34 : 0;
    left[i] = bpL(pinkL(), 2450, 1.4, 'bp') * (click + rel) + wood;
    right[i] = bpR(pinkR(), 2580, 1.4, 'bp') * (click + rel) + wood;
  }
  return masterStereo(left, right, { targetPeak: 0.72, fadeIn: 0.0005, fadeOut: 0.02, drive: 1.1 });
}

// 7. card-pop.wav — Soft organic wooden/air pop
function buildCardPop() {
  const sec = 0.24;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pink = createPinkNoise(3201);
  const bp = createSVF();
  let phase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const freq = 210 + 270 * (1 - Math.exp(-t * 42));
    phase += (TAU * freq) / RATE;
    const atk = 1 - Math.exp(-t / 0.0025);
    const body = atk * Math.exp(-t * 24) * Math.sin(phase);
    const puff = bp(pink(), 1150, 1.1, 'bp') * atk * Math.exp(-t * 65) * 0.35;
    left[i] = body * 0.78 + puff;
    right[i] = body * 0.78 + puff * 0.94;
  }
  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.14, room: 0.55, damp: 0.6 });
  return masterStereo(rL, rR, { targetPeak: 0.7, fadeIn: 0.002, fadeOut: 0.03, drive: 1.08 });
}

// 8. data-tick.wav — 5 delicate watch-escapement / wooden counter ticks
function buildDataTick() {
  const sec = 0.52;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pink = createPinkNoise(3301);
  const bp = createSVF();

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let sL = 0, sR = 0;
    for (let k = 0; k < 5; k++) {
      const dt = t - k * 0.092;
      if (dt < 0 || dt > 0.05) continue;
      const env = Math.min(1, dt / 0.0008) * Math.exp(-dt * 125);
      const tone = Math.sin(TAU * (1480 + k * 110) * dt) * 0.45 + bp(pink(), 2600 + k * 140, 1.6, 'bp') * 0.75;
      const pan = -0.22 + k * 0.11;
      const angle = ((pan + 1) * Math.PI) / 4;
      sL += tone * env * Math.cos(angle);
      sR += tone * env * Math.sin(angle);
    }
    left[i] = sL;
    right[i] = sR;
  }
  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.12, room: 0.5, damp: 0.65 });
  return masterStereo(rL, rR, { targetPeak: 0.68, fadeIn: 0.001, fadeOut: 0.04, drive: 1.05 });
}

// ============================================================================
// NEW CINEMA TRANSITIONS & WHOOSHES (5 cues)
// ============================================================================

// 9. whoosh-fast.wav — Tight high-velocity cut whoosh with Doppler stereo sweep
function buildWhooshFast() {
  const sec = 0.58;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(4101);
  const pinkR = createPinkNoise(4102);
  const bpL1 = createSVF(), bpR1 = createSVF();
  const bpL2 = createSVF(), bpR2 = createSVF();
  let subPhase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const peakAt = 0.21;
    const u = t < peakAt ? t / peakAt : 1 - (t - peakAt) / (sec - peakAt);
    const env = t < peakAt ? Math.pow(Math.sin(u * Math.PI * 0.5), 1.5) : Math.pow(Math.max(0, u), 2.4);

    const fLow = 260 + 2100 * Math.pow(env, 1.2);
    const fAir = 900 + 3600 * Math.pow(env, 1.45);

    const sL = bpL1(pinkL(), fLow, 1.45, 'bp') * 0.9 + bpL2(pinkL(), fAir, 1.7, 'bp') * 0.45;
    const sR = bpR1(pinkR(), fLow * 1.05, 1.45, 'bp') * 0.9 + bpR2(pinkR(), fAir * 0.95, 1.7, 'bp') * 0.45;

    const pan = (t / sec - 0.5) * 1.25;
    const gL = Math.cos(((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4);
    const gR = Math.sin(((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4);

    const subFreq = 65 + 75 * env;
    subPhase += (TAU * subFreq) / RATE;
    const punch = Math.sin(subPhase) * Math.pow(env, 2.2) * 0.24;

    left[i] = sL * env * gL * 1.2 + punch;
    right[i] = sR * env * gR * 1.2 + punch;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.18, room: 0.65, damp: 0.58 });
  return masterStereo(rL, rR, { targetPeak: 0.76, fadeIn: 0.008, fadeOut: 0.06, drive: 1.18 });
}

// 10. whip-pan.wav — Razor-sharp camera whip-pan air snap (hard L -> R swing)
function buildWhipPan() {
  const sec = 0.36;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(4201);
  const pinkR = createPinkNoise(4202);
  const bpL = createSVF(), bpR = createSVF();
  const hiL = createSVF(), hiR = createSVF();
  let phase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const center = 0.13;
    const width = t < center ? 0.065 : 0.095;
    const gauss = Math.exp(-0.5 * Math.pow((t - center) / width, 2));

    const freq = 240 + 3200 * gauss;
    const airFreq = 1400 + 3800 * gauss;
    const nL = bpL(pinkL(), freq, 1.85, 'bp') + hiL(pinkL(), airFreq, 1.4, 'bp') * 0.42;
    const nR = bpR(pinkR(), freq * 1.03, 1.85, 'bp') + hiR(pinkR(), airFreq * 0.97, 1.4, 'bp') * 0.42;

    const pan = Math.max(-0.92, Math.min(0.92, ((t - center) / 0.14) * 0.92));
    const angle = ((pan + 1) * Math.PI) / 4;

    phase += (TAU * (95 + 140 * gauss)) / RATE;
    const core = Math.sin(phase) * gauss * gauss * 0.2;

    left[i] = nL * gauss * Math.cos(angle) * 1.35 + core;
    right[i] = nR * gauss * Math.sin(angle) * 1.35 + core;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.14, room: 0.52, damp: 0.6 });
  return masterStereo(rL, rR, { targetPeak: 0.78, fadeIn: 0.005, fadeOut: 0.045, drive: 1.2 });
}

// 11. riser-tension.wav — 3.2s cinematic suspense riser building cleanly to apex cut
function buildRiserTension() {
  const sec = 3.2;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(4301);
  const pinkR = createPinkNoise(4302);
  const lpL = createSVF(), lpR = createSVF();
  const bpAirL = createSVF(), bpAirR = createSVF();

  const p = [0, 0, 0, 0];
  let subP = 0;

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const u = Math.min(1, t / (sec - 0.12));
    const curve = Math.pow(u, 2.35);
    // Clean dramatic breath stop right near end
    const cutEnv = t > sec - 0.12 ? Math.max(0, 1 - (t - (sec - 0.12)) / 0.12) : 1;
    const amp = (0.08 + 0.92 * curve) * cutEnv;

    const baseHz = 55 * Math.pow(2, curve * 2.15); // A1 -> ~C#4 climb
    const detunes = [-0.008, -0.0025, 0.003, 0.0095];
    let synL = 0, synR = 0;
    for (let v = 0; v < 4; v++) {
      const f = baseHz * (1 + detunes[v]) * (v === 3 ? 1.5 : 1);
      p[v] += (TAU * f) / RATE;
      // Band-limited warm saw (7 harmonics)
      let s = 0;
      for (let h = 1; h <= 7; h++) s += Math.sin(p[v] * h) / h;
      if (v % 2 === 0) synL += s * 0.22;
      else synR += s * 0.22;
    }

    // Accelerating tension pulse tremor
    const pulseRate = 2.5 + 11.5 * curve;
    const tremor = 0.82 + 0.18 * Math.sin(TAU * pulseRate * t * (0.5 + 0.5 * u));

    const cutoff = 180 + 3800 * Math.pow(curve, 1.5);
    const filteredL = lpL(synL * 0.8 + synR * 0.2, cutoff, 1.6, 'lp');
    const filteredR = lpR(synR * 0.8 + synL * 0.2, cutoff * 1.04, 1.6, 'lp');

    const airCut = 420 + 4600 * Math.pow(curve, 1.4);
    const airL = bpAirL(pinkL(), airCut, 1.4, 'bp') * Math.pow(u, 1.8) * 0.55;
    const airR = bpAirR(pinkR(), airCut * 0.96, 1.4, 'bp') * Math.pow(u, 1.8) * 0.55;

    subP += (TAU * (38 + 26 * curve)) / RATE;
    const sub = Math.sin(subP) * Math.pow(u, 1.5) * 0.35;

    left[i] = (filteredL * tremor + airL + sub) * amp;
    right[i] = (filteredR * tremor + airR + sub) * amp;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.34, room: 0.84, damp: 0.45 });
  return masterStereo(rL, rR, { targetPeak: 0.78, fadeIn: 0.08, fadeOut: 0.055, drive: 1.22 });
}

// 12. reverse-swell.wav — Reversed cymbal / metallic air suck-in transition
function buildReverseSwell() {
  const sec = 1.65;
  const n = Math.ceil(sec * RATE);
  const fwdL = new Float32Array(n);
  const fwdR = new Float32Array(n);
  const pinkL = createPinkNoise(4401);
  const pinkR = createPinkNoise(4402);
  const hpL = createSVF(), hpR = createSVF();
  const bpL = createSVF(), bpR = createSVF();
  const modes = [587, 862, 1293, 1845, 2510, 3420, 4680];

  // Synthesize forward crash/shimmer decay first, then time-reverse for authentic reverse swell!
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const atk = 1 - Math.exp(-t / 0.008);
    const decay = Math.exp(-t * 2.55);
    const airDecay = Math.exp(-t * 2.1);

    let metalL = 0, metalR = 0;
    for (let m = 0; m < modes.length; m++) {
      const f = modes[m];
      const w = 1 / (1 + m * 0.42);
      const md = Math.exp(-t * (2.2 + m * 0.65));
      metalL += Math.sin(TAU * f * t + m * 0.7) * w * md;
      metalR += Math.sin(TAU * (f * 1.003) * t + m * 1.3) * w * md;
    }

    const noiseL = hpL(pinkL(), 1200 + 2600 * decay, 0.9, 'hp') * 0.65 + bpL(pinkL(), 2400, 1.2, 'bp') * 0.45;
    const noiseR = hpR(pinkR(), 1250 + 2600 * decay, 0.9, 'hp') * 0.65 + bpR(pinkR(), 2520, 1.2, 'bp') * 0.45;

    fwdL[i] = atk * (metalL * 0.24 + noiseL * airDecay * 0.85);
    fwdR[i] = atk * (metalR * 0.24 + noiseR * airDecay * 0.85);
  }

  const [revFwdL, revFwdR] = applyStereoReverb(fwdL, fwdR, { wet: 0.42, room: 0.86, damp: 0.38 });

  // Time-reverse with crisp tail cut
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    outL[i] = revFwdL[n - 1 - i];
    outR[i] = revFwdR[n - 1 - i];
  }
  return masterStereo(outL, outR, { targetPeak: 0.72, fadeIn: 0.12, fadeOut: 0.018, drive: 1.12 });
}

// 13. shimmer-wipe.wav — Crystalline airy sparkle wipe
function buildShimmerWipe() {
  const sec = 1.15;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(4501);
  const pinkR = createPinkNoise(4502);
  const bpL = createSVF(), bpR = createSVF();

  // Gentle airy silk sweep
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const u = t / sec;
    const env = Math.sin(Math.min(1, u / 0.38) * Math.PI * 0.5) * Math.pow(Math.max(0, 1 - u), 1.45);
    const f = 1400 + 3600 * Math.sin(u * Math.PI);
    left[i] = bpL(pinkL(), f, 1.6, 'bp') * env * 0.34;
    right[i] = bpR(pinkR(), f * 1.05, 1.6, 'bp') * env * 0.34;
  }

  // Sparkling ascending pentatonic bell chimes (E5, F#5, A5, B5, E6, F#6)
  const notes = [659.25, 739.99, 880.0, 987.77, 1318.51, 1479.98];
  notes.forEach((freq, idx) => {
    const startSec = 0.03 + idx * 0.068;
    const start = Math.round(startSec * RATE);
    const dur = Math.min(n - start, Math.round(0.75 * RATE));
    const pan = -0.55 + (idx / (notes.length - 1)) * 1.1;
    for (let k = 0; k < dur; k++) {
      const t = k / RATE;
      const env = (1 - Math.exp(-t / 0.004)) * Math.exp(-t * 5.8);
      const tone =
        Math.sin(TAU * freq * t) * 0.72 +
        Math.sin(TAU * freq * 2.0 * t + 0.5) * 0.22 * Math.exp(-t * 9) +
        Math.sin(TAU * freq * 3.01 * t) * 0.08 * Math.exp(-t * 14);
      addPanned(left, right, start + k, tone * env * 0.18, pan);
    }
  });

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.44, room: 0.85, damp: 0.35 });
  return masterStereo(rL, rR, { targetPeak: 0.7, fadeIn: 0.015, fadeOut: 0.16, drive: 1.06 });
}

// ============================================================================
// NEW IMPACTS & HITS (4 cues)
// ============================================================================

// 14. sub-boom.wav — Theatrical sub-bass drop boom
function buildSubBoom() {
  const sec = 2.2;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(5101);
  const pinkR = createPinkNoise(5102);
  const lpBody = createSVF();
  const lpImpactL = createSVF(), lpImpactR = createSVF();
  let phase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const freq = 29 + 68 * Math.exp(-t * 9.5);
    phase += (TAU * freq) / RATE;
    const atk = 1 - Math.exp(-t / 0.004);
    const subEnv = atk * Math.exp(-t * 1.65);
    const sub = lpBody(
      Math.sin(phase) * subEnv +
        0.25 * Math.sin(phase * 2) * Math.exp(-t * 5.5) +
        0.09 * Math.sin(phase * 3) * Math.exp(-t * 11),
      200,
      0.75,
      'lp',
    );

    const crackEnv = atk * Math.exp(-t * 28);
    const impL = lpImpactL(pinkL(), 520 * Math.exp(-t * 8) + 120, 0.85, 'lp') * crackEnv * 0.72;
    const impR = lpImpactR(pinkR(), 540 * Math.exp(-t * 8) + 120, 0.85, 'lp') * crackEnv * 0.72;

    left[i] = sub * 0.95 + impL;
    right[i] = sub * 0.95 + impR;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.28, room: 0.86, damp: 0.72 });
  return masterStereo(rL, rR, { targetPeak: 0.82, fadeIn: 0.003, fadeOut: 0.24, drive: 1.32 });
}

// 15. cinematic-hit.wav — Orchestral drum slam + warm brass fifth stab + huge hall tail
function buildCinematicHit() {
  const sec = 2.4;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(5201);
  const pinkR = createPinkNoise(5202);
  const drumLpL = createSVF(), drumLpR = createSVF();
  const brassLpL = createSVF(), brassLpR = createSVF();
  let drumP = 0;

  const brassFreqs = [73.42, 110.0, 146.83, 220.0]; // D2, A2, D3, A3 power fifth
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const atk = 1 - Math.exp(-t / 0.003);

    // Taiko/bass drum transient
    const dFreq = 42 + 88 * Math.exp(-t * 18);
    drumP += (TAU * dFreq) / RATE;
    const drumCore = Math.sin(drumP) * atk * Math.exp(-t * 3.2) * 0.75;
    const skinL = drumLpL(pinkL(), 900 * Math.exp(-t * 14) + 180, 0.8, 'lp') * atk * Math.exp(-t * 20) * 0.9;
    const skinR = drumLpR(pinkR(), 940 * Math.exp(-t * 14) + 180, 0.8, 'lp') * atk * Math.exp(-t * 20) * 0.9;

    // Brass orchestral stab
    const brassEnv = (1 - Math.exp(-t / 0.018)) * Math.exp(-t * 1.9);
    let bL = 0, bR = 0;
    for (let fIdx = 0; fIdx < brassFreqs.length; fIdx++) {
      const f = brassFreqs[fIdx];
      for (let h = 1; h <= 8; h++) {
        const w = 1 / Math.pow(h, 0.85);
        bL += Math.sin(TAU * f * (1 - 0.0025) * h * t + fIdx) * w;
        bR += Math.sin(TAU * f * (1 + 0.0028) * h * t + fIdx * 1.4) * w;
      }
    }
    const brassCut = 280 + 1800 * Math.exp(-t * 3.4);
    const outBrassL = brassLpL(bL * 0.11, brassCut, 1.15, 'lp') * brassEnv;
    const outBrassR = brassLpR(bR * 0.11, brassCut * 1.03, 1.15, 'lp') * brassEnv;

    left[i] = drumCore + skinL + outBrassL;
    right[i] = drumCore + skinR + outBrassR;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.44, room: 0.9, damp: 0.48 });
  return masterStereo(rL, rR, { targetPeak: 0.82, fadeIn: 0.002, fadeOut: 0.32, drive: 1.3 });
}

// 16. braam-low.wav — Epic trailer low-brass BRAAM
function buildBraamLow() {
  const sec = 3.0;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const lpL = createSVF(), lpR = createSVF();
  const pinkL = createPinkNoise(5301);
  const pinkR = createPinkNoise(5302);
  const gritBpL = createSVF(), gritBpR = createSVF();

  // Deep D1 (36.71Hz) + D2 (73.42Hz) + A2 (110Hz) brass stack with slow pitch bend settling in
  const voices = [
    { f: 36.71, pan: 0, gain: 0.55 },
    { f: 73.42 * 0.994, pan: -0.45, gain: 0.34 },
    { f: 73.42 * 1.006, pan: 0.45, gain: 0.34 },
    { f: 110.0 * 0.997, pan: -0.25, gain: 0.22 },
    { f: 110.0 * 1.004, pan: 0.25, gain: 0.22 },
  ];
  const phases = voices.map(() => 0);

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const atk = 1 - Math.exp(-t / 0.075);
    const sus = t < 1.35 ? 1 : Math.exp(-(t - 1.35) * 1.75);
    const env = atk * sus;
    const pitchBend = 1 - 0.025 * Math.exp(-t * 14);

    let rawL = 0, rawR = 0;
    for (let v = 0; v < voices.length; v++) {
      const f = voices[v].f * pitchBend;
      phases[v] += (TAU * f) / RATE;
      let saw = 0;
      for (let h = 1; h <= 11; h++) {
        saw += Math.sin(phases[v] * h) / Math.pow(h, 0.78);
      }
      // Subtle brass drive before filter
      const driven = Math.tanh(saw * 0.85) * voices[v].gain;
      const angle = ((voices[v].pan + 1) * Math.PI) / 4;
      rawL += driven * Math.cos(angle);
      rawR += driven * Math.sin(angle);
    }

    // Dynamic resonant horn flare opening up during attack, then darkening
    const flare = 210 + 1350 * (1 - Math.exp(-t / 0.14)) * Math.exp(-Math.max(0, t - 0.2) * 1.15);
    const hornL = lpL(rawL, flare, 1.55, 'lp');
    const hornR = lpR(rawR, flare * 1.04, 1.55, 'lp');

    const breathL = gritBpL(pinkL(), 650, 1.2, 'bp') * Math.exp(-t * 2.5) * 0.12;
    const breathR = gritBpR(pinkR(), 680, 1.2, 'bp') * Math.exp(-t * 2.5) * 0.12;

    left[i] = (hornL + breathL) * env;
    right[i] = (hornR + breathR) * env;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.38, room: 0.88, damp: 0.5 });
  return masterStereo(rL, rR, { targetPeak: 0.82, fadeIn: 0.012, fadeOut: 0.38, drive: 1.35 });
}

// 17. glitch-burst.wav — Crisp digital interference & micro-stutter burst
function buildGlitchBurst() {
  const sec = 0.48;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rand = mulberry32(5401);
  const pinkL = createPinkNoise(5402);
  const pinkR = createPinkNoise(5403);
  const bpL = createSVF(), bpR = createSVF();

  // Micro-slice rhythm pattern
  const slices = [
    { start: 0.0, dur: 0.055, hold: 14, freq: 1850, pan: -0.5, gain: 0.85 },
    { start: 0.075, dur: 0.032, hold: 8, freq: 3400, pan: 0.6, gain: 0.7 },
    { start: 0.125, dur: 0.095, hold: 24, freq: 920, pan: -0.25, gain: 0.95 },
    { start: 0.24, dur: 0.048, hold: 11, freq: 4200, pan: 0.45, gain: 0.75 },
    { start: 0.31, dur: 0.07, hold: 18, freq: 1420, pan: -0.35, gain: 0.65 },
    { start: 0.40, dur: 0.045, hold: 6, freq: 2950, pan: 0.2, gain: 0.45 },
  ];

  let heldL = 0, heldR = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const active = slices.find((s) => t >= s.start && t < s.start + s.dur);
    if (!active) continue;
    const localT = t - active.start;
    const edge = Math.min(1, localT / 0.0015) * Math.min(1, (active.dur - localT) / 0.002);

    if (i % active.hold === 0) {
      const chirp = Math.sin(TAU * active.freq * t + rand() * 0.4) * 0.55;
      const quant = Math.round((chirp + (rand() * 2 - 1) * 0.5) * 6) / 6;
      heldL = quant;
      heldR = Math.round((chirp * 0.9 + (rand() * 2 - 1) * 0.55) * 6) / 6;
    }

    const staticL = bpL(pinkL(), active.freq, 1.5, 'bp') * 0.75;
    const staticR = bpR(pinkR(), active.freq * 1.07, 1.5, 'bp') * 0.75;
    const angle = ((active.pan + 1) * Math.PI) / 4;

    left[i] = (heldL * 0.5 + staticL) * edge * active.gain * Math.cos(angle);
    right[i] = (heldR * 0.5 + staticR) * edge * active.gain * Math.sin(angle);
  }

  return masterStereo(left, right, { targetPeak: 0.72, fadeIn: 0.001, fadeOut: 0.025, drive: 1.2 });
}

// ============================================================================
// NEW INTERACTIVE UI / TYPOGRAPHY / MOTION CUES (9 cues)
// ============================================================================

// 18. pop-bubble.wav — Juicy rounded sticker bubble pop
function buildPopBubble() {
  const sec = 0.26;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pink = createPinkNoise(6101);
  const bp = createSVF();
  let phase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    // Playful rapid upward pitch chirp like an air bubble bursting
    const freq = 270 + 780 * Math.pow(1 - Math.exp(-t * 36), 1.3);
    phase += (TAU * freq) / RATE;
    const env = (1 - Math.exp(-t / 0.003)) * Math.exp(-t * 25);
    const tone = Math.sin(phase) * env + 0.16 * Math.sin(phase * 2) * Math.exp(-t * 55);
    const lip = bp(pink(), 1900, 1.4, 'bp') * Math.exp(-t * 95) * 0.26;
    left[i] = tone * 0.85 + lip;
    right[i] = tone * 0.85 + lip * 0.92;
  }
  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.16, room: 0.52, damp: 0.55 });
  return masterStereo(rL, rR, { targetPeak: 0.72, fadeIn: 0.002, fadeOut: 0.03, drive: 1.06 });
}

// 19. camera-shutter.wav — Authentic mechanical DSLR mirror slap + shutter curtain snap
function buildCameraShutter() {
  const sec = 0.34;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(6201);
  const pinkR = createPinkNoise(6202);
  const bp1L = createSVF(), bp1R = createSVF();
  const bp2L = createSVF(), bp2R = createSVF();
  const lpBody = createSVF();

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let sL = 0, sR = 0;

    // Stage 1: Mirror flip up (t = 0.004s)
    const dt1 = t - 0.004;
    if (dt1 >= 0 && dt1 < 0.05) {
      const e1 = Math.min(1, dt1 / 0.0006) * Math.exp(-dt1 * 135);
      const metal = Math.sin(TAU * 1820 * dt1) * 0.28 + Math.sin(TAU * 3150 * dt1) * 0.18;
      const body = lpBody(pinkL(), 520, 0.9, 'lp') * 0.75;
      sL += (bp1L(pinkL(), 2400, 1.4, 'bp') * 0.8 + metal + body) * e1;
      sR += (bp1R(pinkR(), 2550, 1.4, 'bp') * 0.8 + metal + body) * e1;
    }

    // Stage 2: Shutter curtain close snap (t = 0.062s)
    const dt2 = t - 0.062;
    if (dt2 >= 0 && dt2 < 0.07) {
      const e2 = Math.min(1, dt2 / 0.0005) * Math.exp(-dt2 * 105);
      const click = Math.sin(TAU * 2380 * dt2) * 0.32 + Math.sin(TAU * 4120 * dt2) * 0.15;
      sL += (bp2L(pinkL(), 3300, 1.6, 'bp') * 1.1 + click) * e2 * 1.15;
      sR += (bp2R(pinkR(), 3420, 1.6, 'bp') * 1.1 + click) * e2 * 1.15;
    }

    // Stage 3: Soft mechanical spring return (t = 0.145s)
    const dt3 = t - 0.145;
    if (dt3 >= 0 && dt3 < 0.06) {
      const e3 = Math.min(1, dt3 / 0.001) * Math.exp(-dt3 * 120) * 0.36;
      const spring = Math.sin(TAU * 1240 * dt3) * 0.22 + bp1L(pinkL(), 1700, 1.3, 'bp') * 0.55;
      sL += spring * e3;
      sR += spring * e3 * 0.95;
    }

    left[i] = sL;
    right[i] = sR;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.12, room: 0.45, damp: 0.65 });
  return masterStereo(rL, rR, { targetPeak: 0.76, fadeIn: 0.0005, fadeOut: 0.035, drive: 1.15 });
}

// 20. typewriter-key.wav — Crisp vintage mechanical typewriter strike
function buildTypewriterKey() {
  const sec = 0.22;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(6301);
  const pinkR = createPinkNoise(6302);
  const bpL = createSVF(), bpR = createSVF();
  const lpPlaten = createSVF();

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const atk = Math.min(1, t / 0.0005);
    // Hard hammer-on-platen impact
    const strikeEnv = atk * Math.exp(-t * 145);
    const platen = lpPlaten(Math.sin(TAU * 360 * t) + pinkL() * 0.6, 780, 0.9, 'lp') * strikeEnv * 0.7;
    const metal =
      (Math.sin(TAU * 2840 * t) * 0.35 + Math.sin(TAU * 4620 * t) * 0.2) * atk * Math.exp(-t * 180);
    const clackL = bpL(pinkL(), 3450, 1.6, 'bp') * strikeEnv * 0.95;
    const clackR = bpR(pinkR(), 3600, 1.6, 'bp') * strikeEnv * 0.95;

    // Tiny keybar spring bounce at t = 0.048s
    const dt = t - 0.048;
    const bounce =
      dt > 0 ? Math.min(1, dt / 0.001) * Math.exp(-dt * 160) * (Math.sin(TAU * 2100 * dt) * 0.2 + pinkL() * 0.28) * 0.35 : 0;

    left[i] = platen + metal + clackL + bounce;
    right[i] = platen + metal + clackR + bounce * 0.92;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.1, room: 0.42, damp: 0.68 });
  return masterStereo(rL, rR, { targetPeak: 0.74, fadeIn: 0.0005, fadeOut: 0.025, drive: 1.14 });
}

// 21. pencil-sketch.wav — Organic graphite-on-paper multi-stroke sketch
function buildPencilSketch() {
  const sec = 1.35;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(6401);
  const pinkR = createPinkNoise(6402);
  const bp1L = createSVF(), bp1R = createSVF();
  const bp2L = createSVF(), bp2R = createSVF();

  const strokes = [
    { start: 0.04, dur: 0.26, fBase: 2300, pan: -0.25, gain: 0.9 },
    { start: 0.35, dur: 0.22, fBase: 2850, pan: 0.18, gain: 0.8 },
    { start: 0.62, dur: 0.34, fBase: 2150, pan: -0.1, gain: 1.0 },
    { start: 1.02, dur: 0.24, fBase: 3100, pan: 0.22, gain: 0.78 },
  ];

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let outL = 0, outR = 0;
    for (const s of strokes) {
      if (t < s.start || t > s.start + s.dur) continue;
      const u = (t - s.start) / s.dur;
      // Natural hand-pressure envelope + paper grain micro-roughness (42–75 Hz amplitude modulation)
      const pressure = Math.sin(u * Math.PI);
      const grain = 0.65 + 0.35 * Math.sin(TAU * (52 + 18 * u) * t + s.fBase * 0.01);
      const freq = s.fBase + 850 * Math.sin(u * Math.PI);
      const f2 = freq * 1.9;
      const sigL = bp1L(pinkL(), freq, 1.5, 'bp') * 0.8 + bp2L(pinkL(), f2, 1.8, 'bp') * 0.45;
      const sigR = bp1R(pinkR(), freq * 1.04, 1.5, 'bp') * 0.8 + bp2R(pinkR(), f2 * 0.96, 1.8, 'bp') * 0.45;
      const angle = ((s.pan + 1) * Math.PI) / 4;
      const env = pressure * grain * s.gain;
      outL += sigL * env * Math.cos(angle);
      outR += sigR * env * Math.sin(angle);
    }
    left[i] = outL;
    right[i] = outR;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.12, room: 0.48, damp: 0.62 });
  return masterStereo(rL, rR, { targetPeak: 0.66, fadeIn: 0.01, fadeOut: 0.07, drive: 1.08 });
}

// 22. bell-ding.wav — Clear bright studio desk bell / key-point highlight ding
function buildBellDing() {
  const sec = 1.65;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pink = createPinkNoise(6501);
  const bp = createSVF();

  // Authentic metallic bell modal ratios around A5 (880 Hz)
  const f0 = 1046.5; // C6 crisp clarity
  const partials = [
    { ratio: 1.0, amp: 1.0, decay: 2.3 },
    { ratio: 2.004, amp: 0.38, decay: 4.1 },
    { ratio: 2.756, amp: 0.24, decay: 6.2 },
    { ratio: 4.07, amp: 0.14, decay: 9.5 },
    { ratio: 5.404, amp: 0.08, decay: 14.0 },
  ];

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const atk = 1 - Math.exp(-t / 0.0012);
    let sL = 0, sR = 0;
    for (let p = 0; p < partials.length; p++) {
      const part = partials[p];
      const e = atk * Math.exp(-t * part.decay);
      sL += Math.sin(TAU * f0 * part.ratio * t + p * 0.4) * part.amp * e;
      sR += Math.sin(TAU * f0 * (part.ratio * 1.0008) * t + p * 0.8) * part.amp * e;
    }
    const strike = bp(pink(), 4200, 1.8, 'bp') * atk * Math.exp(-t * 190) * 0.35;
    left[i] = sL * 0.48 + strike;
    right[i] = sR * 0.48 + strike * 0.94;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.34, room: 0.8, damp: 0.38 });
  return masterStereo(rL, rR, { targetPeak: 0.72, fadeIn: 0.001, fadeOut: 0.22, drive: 1.05 });
}

// 23. chime-success.wav — Uplifting warm completion / reveal major-9th arpeggio
function buildChimeSuccess() {
  const sec = 1.9;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  renderFeltNote(left, right, { startSec: 0.02, freq: 523.25, durSec: 1.65, gain: 0.24, pan: -0.26, seed: 6601, brightness: 1.0 }); // C5
  renderFeltNote(left, right, { startSec: 0.11, freq: 659.25, durSec: 1.6, gain: 0.25, pan: -0.08, seed: 6602, brightness: 1.05 }); // E5
  renderFeltNote(left, right, { startSec: 0.20, freq: 783.99, durSec: 1.55, gain: 0.26, pan: 0.12, seed: 6603, brightness: 1.1 }); // G5
  renderFeltNote(left, right, { startSec: 0.30, freq: 1046.5, durSec: 1.5, gain: 0.22, pan: 0.28, seed: 6604, brightness: 1.15 }); // C6
  renderFeltNote(left, right, { startSec: 0.31, freq: 1174.66, durSec: 1.45, gain: 0.14, pan: 0.04, seed: 6605, brightness: 0.95 }); // D6 warm add9

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.38, room: 0.82, damp: 0.4 });
  return masterStereo(rL, rR, { targetPeak: 0.72, fadeIn: 0.005, fadeOut: 0.24, drive: 1.06 });
}

// 24. alert-beep.wav — Restrained minimalist dual-pulse tech ping
function buildAlertBeep() {
  const sec = 0.46;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const lp = createSVF();

  const pulses = [
    { start: 0.015, dur: 0.11, f1: 880.0, f2: 1318.51, gain: 0.75, pan: -0.1 },
    { start: 0.165, dur: 0.15, f1: 1174.66, f2: 1760.0, gain: 0.92, pan: 0.1 },
  ];

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let mono = 0, panAcc = 0;
    for (const p of pulses) {
      const dt = t - p.start;
      if (dt < 0 || dt > p.dur + 0.12) continue;
      const env = (1 - Math.exp(-dt / 0.004)) * Math.exp(-Math.max(0, dt - 0.025) * 24);
      const tone = Math.sin(TAU * p.f1 * dt) * 0.78 + Math.sin(TAU * p.f2 * dt) * 0.22 * Math.exp(-dt * 18);
      mono += tone * env * p.gain;
      panAcc = p.pan;
    }
    const clean = lp(mono, 3200, 0.7, 'lp');
    addPanned(left, right, i, clean, panAcc);
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.18, room: 0.58, damp: 0.55 });
  return masterStereo(rL, rR, { targetPeak: 0.68, fadeIn: 0.002, fadeOut: 0.05, drive: 1.04 });
}

// 25. page-flip.wav — Crisp natural paper page turn & settle
function buildPageFlip() {
  const sec = 0.56;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(6801);
  const pinkR = createPinkNoise(6802);
  const bp1L = createSVF(), bp1R = createSVF();
  const bp2L = createSVF(), bp2R = createSVF();
  const lpSettle = createSVF();

  for (let i = 0; i < n; i++) {
    const t = i / RATE;

    // Phase 1: Paper lift & flutter swipe (0.01s - 0.34s)
    const u1 = Math.max(0, Math.min(1, (t - 0.01) / 0.33));
    const liftEnv = t >= 0.01 && t <= 0.36 ? Math.pow(Math.sin(u1 * Math.PI), 1.2) : 0;
    const flutter = 0.72 + 0.28 * Math.sin(TAU * (24 + 14 * u1) * t);
    const f1 = 1100 + 2400 * Math.sin(u1 * Math.PI);
    const f2 = 3400 + 1800 * u1;

    const pL = (bp1L(pinkL(), f1, 1.35, 'bp') * 0.85 + bp2L(pinkL(), f2, 1.5, 'bp') * 0.45) * liftEnv * flutter;
    const pR = (bp1R(pinkR(), f1 * 1.05, 1.35, 'bp') * 0.85 + bp2R(pinkR(), f2 * 0.95, 1.5, 'bp') * 0.45) * liftEnv * flutter;

    // Pan subtly left -> right as page turns
    const pan = (u1 - 0.5) * 0.7;
    const angle = ((pan + 1) * Math.PI) / 4;

    // Phase 2: Soft paper settle onto stack (t = 0.31s)
    const dt2 = t - 0.31;
    const settle =
      dt2 > 0 && dt2 < 0.18
        ? lpSettle(pinkL(), 680, 0.8, 'lp') * Math.min(1, dt2 / 0.008) * Math.exp(-dt2 * 26) * 0.55
        : 0;

    left[i] = pL * Math.cos(angle) * 1.2 + settle;
    right[i] = pR * Math.sin(angle) * 1.2 + settle * 0.9;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.14, room: 0.5, damp: 0.62 });
  return masterStereo(rL, rR, { targetPeak: 0.68, fadeIn: 0.005, fadeOut: 0.06, drive: 1.08 });
}

// 26. swoosh-subtle.wav — Delicate velvety micro-swoosh for lower-thirds & badges
function buildSwooshSubtle() {
  const sec = 0.42;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(6901);
  const pinkR = createPinkNoise(6902);
  const bpL = createSVF(), bpR = createSVF();
  const lpL = createSVF(), lpR = createSVF();

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const peakAt = 0.16;
    const u = t < peakAt ? t / peakAt : 1 - (t - peakAt) / (sec - peakAt);
    const bell = t < peakAt ? Math.pow(Math.sin(u * Math.PI * 0.5), 1.7) : Math.pow(Math.max(0, u), 2.2);

    const f = 460 + 1650 * bell;
    const sL = lpL(bpL(pinkL(), f, 1.25, 'bp'), 4200, 0.7, 'lp') * bell;
    const sR = lpR(bpR(pinkR(), f * 1.04, 1.25, 'bp'), 4200, 0.7, 'lp') * bell;

    const pan = (t / sec - 0.5) * 0.42;
    const angle = ((pan + 1) * Math.PI) / 4;
    left[i] = sL * Math.cos(angle);
    right[i] = sR * Math.sin(angle);
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.2, room: 0.6, damp: 0.6 });
  return masterStereo(rL, rR, { targetPeak: 0.62, fadeIn: 0.012, fadeOut: 0.06, drive: 1.05 });
}

// ============================================================================
// NEW AMBIENCE & BACKGROUND BEDS (7 cues)
// ============================================================================

// 27. rain-night.wav — 12s cozy rain outside windowpane with stochastic water droplets
function buildRainNight() {
  const sec = 12.0;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(7101);
  const pinkR = createPinkNoise(7102);
  const pinkSub = createPinkNoise(7103);
  const lpL = createSVF(), lpR = createSVF();
  const hpL = createSVF(), hpR = createSVF();
  const subLp = createSVF();
  const rand = mulberry32(7109);

  // Continuous gentle rain curtain with slow breeze intensity breathing
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const swell = 0.84 + 0.16 * Math.sin(TAU * 0.14 * t + 0.4) + 0.08 * Math.sin(TAU * 0.31 * t);
    const bedL = lpL(hpL(pinkL(), 380, 0.65, 'hp'), 4600, 0.7, 'lp') * swell * 0.45;
    const bedR = lpR(hpR(pinkR(), 410, 0.65, 'hp'), 4800, 0.7, 'lp') * swell * 0.45;
    // Cozy muffled indoor rain rumble
    const warm = subLp(pinkSub(), 240, 0.65, 'lp') * 0.28;
    left[i] = bedL + warm;
    right[i] = bedR + warm;
  }

  // Layer delicate individual window/leaf raindrop pings (~240 droplets across 12s)
  const dropCount = 240;
  for (let d = 0; d < dropCount; d++) {
    const startSec = rand() * (sec - 0.15);
    const start = Math.round(startSec * RATE);
    const dur = Math.round((0.025 + rand() * 0.035) * RATE);
    const f0 = 900 + rand() * 2400;
    const pan = (rand() * 2 - 1) * 0.88;
    const gain = 0.025 + rand() * 0.06;
    const isPlink = rand() < 0.38;
    const dPink = createPinkNoise(7200 + d);
    const dBp = createSVF();

    for (let k = 0; k < dur && start + k < n; k++) {
      const t = k / RATE;
      const env = Math.min(1, t / 0.0012) * Math.exp(-t * (85 + (d % 45)));
      const sig = isPlink
        ? Math.sin(TAU * (f0 + 420 * t * 18) * t) * 0.55 + dBp(dPink(), f0 * 1.4, 2.0, 'bp') * 0.45
        : dBp(dPink(), f0 * 1.3, 1.8, 'bp');
      addPanned(left, right, start + k, sig * env * gain, pan);
    }
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.22, room: 0.74, damp: 0.62 });
  return masterStereo(rL, rR, { targetPeak: 0.52, fadeIn: 0.6, fadeOut: 0.8, drive: 1.04 });
}

// 28. wind-breeze.wav — 12s natural mountain/meadow open-air breeze
function buildWindBreeze() {
  const sec = 12.0;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL1 = createPinkNoise(7301), pinkR1 = createPinkNoise(7302);
  const pinkL2 = createPinkNoise(7303), pinkR2 = createPinkNoise(7304);
  const bpL1 = createSVF(), bpR1 = createSVF();
  const bpL2 = createSVF(), bpR2 = createSVF();
  const lpMasterL = createSVF(), lpMasterR = createSVF();

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    // Two independent slow gust curves so left & right feel wide and organic
    const gustL = 0.5 + 0.5 * Math.sin(TAU * 0.11 * t + 0.2) * Math.cos(TAU * 0.045 * t);
    const gustR = 0.5 + 0.5 * Math.sin(TAU * 0.095 * t + 1.6) * Math.cos(TAU * 0.052 * t + 0.7);

    const fL1 = 210 + 480 * gustL;
    const fR1 = 230 + 490 * gustR;
    const fL2 = 620 + 920 * Math.pow(gustL, 1.4);
    const fR2 = 650 + 900 * Math.pow(gustR, 1.4);

    const wL =
      bpL1(pinkL1(), fL1, 1.85, 'bp') * (0.45 + 0.55 * gustL) +
      bpL2(pinkL2(), fL2, 1.5, 'bp') * (0.18 + 0.35 * gustL);
    const wR =
      bpR1(pinkR1(), fR1, 1.85, 'bp') * (0.45 + 0.55 * gustR) +
      bpR2(pinkR2(), fR2, 1.5, 'bp') * (0.18 + 0.35 * gustR);

    left[i] = lpMasterL(wL * 0.75 + wR * 0.25, 2400, 0.7, 'lp');
    right[i] = lpMasterR(wR * 0.75 + wL * 0.25, 2400, 0.7, 'lp');
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.28, room: 0.82, damp: 0.65 });
  return masterStereo(rL, rR, { targetPeak: 0.5, fadeIn: 0.75, fadeOut: 0.9, drive: 1.03 });
}

// 29. vinyl-crackle.wav — 12s warm vintage vinyl & film surface dust noise
function buildVinylCrackle() {
  const sec = 12.0;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(7401);
  const pinkR = createPinkNoise(7402);
  const bpHissL = createSVF(), bpHissR = createSVF();
  const lpWarm = createSVF();
  const rand = mulberry32(7409);

  // Subtle warm turntable floor + 33.3 RPM (0.555 Hz) tiny surface wow
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const rev = 0.88 + 0.12 * Math.sin(TAU * 0.555 * t);
    const hissL = bpHissL(pinkL(), 2600, 0.75, 'bp') * 0.14 * rev;
    const hissR = bpHissR(pinkR(), 2720, 0.75, 'bp') * 0.14 * rev;
    const motor = (Math.sin(TAU * 55 * t) * 0.025 + lpWarm(pinkL(), 130, 0.7, 'lp') * 0.12);
    left[i] = hissL + motor;
    right[i] = hissR + motor;
  }

  // Stochastic micro-crackles and occasional warm dust pops
  const crackleCount = 190;
  for (let c = 0; c < crackleCount; c++) {
    const start = Math.floor(rand() * (n - 400));
    const isPop = rand() < 0.18;
    const len = isPop ? Math.round(0.006 * RATE) : Math.round(0.0022 * RATE);
    const pan = (rand() * 2 - 1) * 0.65;
    const amp = isPop ? 0.16 + rand() * 0.22 : 0.05 + rand() * 0.12;
    const cPink = createPinkNoise(7500 + c);
    const cBp = createSVF();
    const freq = isPop ? 1800 + rand() * 1400 : 3400 + rand() * 2800;

    for (let k = 0; k < len && start + k < n; k++) {
      const t = k / RATE;
      const env = Math.exp(-t * (isPop ? 420 : 950));
      const sig = cBp(cPink(), freq, 1.3, 'bp') * env * amp;
      addPanned(left, right, start + k, sig, pan);
    }
  }

  return masterStereo(left, right, { targetPeak: 0.48, fadeIn: 0.35, fadeOut: 0.45, drive: 1.06 });
}

// 30. film-projector.wav — 10s vintage 16mm mechanical projector clatter & reel whirr
function buildFilmProjector() {
  const sec = 10.0;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(7601);
  const pinkR = createPinkNoise(7602);
  const motorLp = createSVF();
  const gateBpL = createSVF(), gateBpR = createSVF();
  const clickBp = createSVF();
  const rand = mulberry32(7609);

  const fps = 18; // classic vintage 18 fps film gate cadence
  const framePeriod = 1 / fps;
  // Slight organic flutter per frame
  const jitter = Array.from({ length: Math.ceil(sec * fps) + 4 }, () => 0.85 + rand() * 0.3);

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const frameIdx = Math.floor(t * fps);
    const dt = t - frameIdx * framePeriod;
    const j = jitter[frameIdx] || 1;

    // Mechanical intermittent claw strike + shutter blade whirr
    const clawEnv = Math.min(1, dt / 0.0008) * Math.exp(-dt * 155);
    const reelEnv = dt > 0.018 ? Math.min(1, (dt - 0.018) / 0.001) * Math.exp(-(dt - 0.018) * 190) * 0.45 : 0;

    const pL = pinkL();
    const pR = pinkR();
    const clackL = gateBpL(pL, 1950 + j * 220, 1.6, 'bp') * clawEnv * j * 0.85;
    const clackR = gateBpR(pR, 2120 + j * 200, 1.6, 'bp') * clawEnv * j * 0.85;
    const sprocket = clickBp(pL, 3850, 1.9, 'bp') * reelEnv * 0.65;

    // Warm electric motor hum & sprocket chassis body
    const motor =
      (Math.sin(TAU * 72 * t) * 0.08 +
        Math.sin(TAU * 144 * t) * 0.05 +
        motorLp(pR, 340, 0.8, 'lp') * 0.16) *
      (0.92 + 0.08 * Math.sin(TAU * 3.1 * t));

    left[i] = clackL + sprocket + motor;
    right[i] = clackR + sprocket * 0.92 + motor;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.16, room: 0.56, damp: 0.62 });
  return masterStereo(rL, rR, { targetPeak: 0.56, fadeIn: 0.35, fadeOut: 0.45, drive: 1.12 });
}

// 31. heartbeat-pulse.wav — 10s tense low cinematic lub-dub heartbeat (~66 BPM)
function buildHeartbeatPulse() {
  const sec = 10.0;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(7701);
  const pinkR = createPinkNoise(7702);
  const lpAirL = createSVF(), lpAirR = createSVF();

  const cycle = 60 / 66; // ~0.909s per beat

  // Render lub-dub impulses
  for (let beatStart = 0.25; beatStart < sec - 0.5; beatStart += cycle) {
    const pulses = [
      { offset: 0.0, fStart: 62, fEnd: 33, dur: 0.22, gain: 0.95, decay: 13.5 }, // LUB
      { offset: 0.24, fStart: 78, fEnd: 40, dur: 0.18, gain: 0.68, decay: 18.0 }, // DUB
    ];
    for (const p of pulses) {
      const start = Math.round((beatStart + p.offset) * RATE);
      const len = Math.min(n - start, Math.round(p.dur * RATE));
      let phase = 0;
      const thumpLp = createSVF();
      const thumpPink = createPinkNoise(7800 + Math.round(beatStart * 100));
      for (let k = 0; k < len; k++) {
        const t = k / RATE;
        const freq = p.fEnd + (p.fStart - p.fEnd) * Math.exp(-t * 16);
        phase += (TAU * freq) / RATE;
        const env = (1 - Math.exp(-t / 0.012)) * Math.exp(-t * p.decay);
        const body = Math.sin(phase) * env + 0.14 * Math.sin(phase * 2) * Math.exp(-t * (p.decay * 1.6));
        const chest = thumpLp(thumpPink(), 145, 0.75, 'lp') * env * 0.4;
        left[start + k] += (body + chest) * p.gain;
        right[start + k] += (body + chest) * p.gain;
      }
    }
  }

  // Subtle dark suspense room tone beneath heartbeat
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const breath = 0.7 + 0.3 * Math.sin(TAU * 0.18 * t);
    left[i] += lpAirL(pinkL(), 190, 0.7, 'lp') * 0.08 * breath;
    right[i] += lpAirR(pinkR(), 200, 0.7, 'lp') * 0.08 * breath;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.22, room: 0.76, damp: 0.74 });
  return masterStereo(rL, rR, { targetPeak: 0.72, fadeIn: 0.25, fadeOut: 0.5, drive: 1.2 });
}

// 32. lofi-chill-bed.wav — 16s warm 80 BPM Lo-Fi Rhodes + dusty beat chill bed
function buildLofiChillBed() {
  const bpm = 80;
  const beat = 60 / bpm; // 0.75s
  const bar = beat * 4; // 3.0s -> 5 bars? Wait: 16s exact at 75 BPM = 5 bars, or 60 BPM = 4 bars (16s), or 90 BPM = 6 bars (16s)!
  // Let's use exact 75 BPM? No, 90 BPM: beat = 0.6667s, bar = 2.6667s, 6 bars = 16.0s; even smoother: 60 BPM (120 half-time feel) -> 4 bars = 16.0s!
  // Actually 80 BPM is 3.0s/bar; let's use 120 BPM half-time (effective 60 BPM groove) or 90 BPM? Let's use exact 60 BPM laid-back chill (4 bars = 16.0s) or 75 BPM (5 bars) — wait: 4-bar chord loop @ 60 BPM = 16.0s exact, with 16th-note swing!
  const grooveBeat = 0.5; // 120 BPM eighth-feel / 60 BPM half-time -> 4 bars of 8 half-beats = 16.0s exact!
  const grooveBar = 4.0;
  const sec = 16.0;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  // Jazzy Lo-Fi chord progression: Ebmaj9 -> Cm9 -> Fm9 -> Bb13
  const bars = [
    { bass: 77.78, chord: [155.56, 196.0, 233.08, 293.66, 349.23], melody: [[0.5, 466.16, -0.22], [2.25, 392.0, 0.2], [3.25, 349.23, -0.1]] },
    { bass: 65.41, chord: [130.81, 155.56, 196.0, 233.08, 293.66], melody: [[4.75, 392.0, 0.18], [6.5, 349.23, -0.2], [7.25, 311.13, 0.12]] },
    { bass: 87.31, chord: [174.61, 207.65, 261.63, 311.13, 392.0], melody: [[8.5, 523.25, -0.25], [10.25, 466.16, 0.15], [11.5, 392.0, -0.14]] },
    { bass: 58.27, chord: [174.61, 207.65, 233.08, 293.66, 392.0], melody: [[12.5, 466.16, 0.22], [14.25, 349.23, -0.16]] },
  ];

  let seed = 8100;
  for (let b = 0; b < bars.length; b++) {
    const startSec = b * grooveBar;
    const spec = bars[b];

    // Warm Rhodes chord strum on beat 1 & gentle re-voicing on beat 3.5
    spec.chord.forEach((f, idx) => {
      renderFeltNote(left, right, {
        startSec: startSec + idx * 0.028,
        freq: f,
        durSec: 3.6,
        gain: 0.11,
        pan: -0.3 + idx * 0.15,
        seed: seed++,
        brightness: 0.62,
      });
    });
    // Soft warm pad cushion
    renderWarmPadChord(left, right, {
      startSec,
      durSec: grooveBar + 0.25,
      freqs: spec.chord.slice(0, 4),
      gain: 0.065,
      cutoffMin: 300,
      cutoffMax: 480,
    });
    // Deep cozy sub bass
    renderFeltNote(left, right, {
      startSec: startSec + 0.02,
      freq: spec.bass,
      durSec: 2.1,
      gain: 0.24,
      pan: 0,
      seed: seed++,
      brightness: 0.22,
    });
    renderFeltNote(left, right, {
      startSec: startSec + 2.5,
      freq: spec.bass,
      durSec: 1.4,
      gain: 0.18,
      pan: 0,
      seed: seed++,
      brightness: 0.22,
    });
    // Sparse dusty melody sparks
    for (const [at, freq, pan] of spec.melody) {
      renderFeltNote(left, right, {
        startSec: at,
        freq,
        durSec: 1.9,
        gain: 0.125,
        pan,
        seed: seed++,
        brightness: 0.78,
      });
    }

    // Laid-back dusty Lo-Fi beat (kick on 0, 1.75, 2.0; soft brush snare/rim on 1.0, 3.0)
    const kicks = [0.0, 1.75, 2.0];
    for (const kOff of kicks) {
      const kStart = Math.round((startSec + kOff) * RATE);
      const kLen = Math.min(n - kStart, Math.round(0.22 * RATE));
      let kp = 0;
      for (let k = 0; k < kLen; k++) {
        const t = k / RATE;
        const kf = 46 + 68 * Math.exp(-t * 28);
        kp += (TAU * kf) / RATE;
        const env = (1 - Math.exp(-t / 0.003)) * Math.exp(-t * 15);
        const s = Math.sin(kp) * env * 0.26;
        left[kStart + k] += s;
        right[kStart + k] += s;
      }
    }
    const snares = [1.0, 3.0];
    for (const sOff of snares) {
      const sStart = Math.round((startSec + sOff) * RATE);
      const sLen = Math.min(n - sStart, Math.round(0.14 * RATE));
      const sPink = createPinkNoise(seed++);
      const sBp = createSVF();
      for (let k = 0; k < sLen; k++) {
        const t = k / RATE;
        const env = (1 - Math.exp(-t / 0.0015)) * Math.exp(-t * 28);
        const sig = (sBp(sPink(), 1450, 1.1, 'bp') * 0.65 + Math.sin(TAU * 220 * t) * Math.exp(-t * 45) * 0.35) * env * 0.16;
        addPanned(left, right, sStart + k, sig, sOff < 2 ? -0.12 : 0.12);
      }
    }
  }

  // Subtle cozy tape hiss + gentle vinyl dust + swung brushed hi-hats
  const pinkL = createPinkNoise(8501);
  const pinkR = createPinkNoise(8502);
  const hatBpL = createSVF(), hatBpR = createSVF();
  const hissBp = createSVF();
  const lpTapeL = createSVF(), lpTapeR = createSVF();

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const hatPhase = (t % grooveBeat) / grooveBeat;
    const hatEnv = Math.exp(-hatPhase * 22) * Math.min(1, hatPhase / 0.04);
    const hatL = hatBpL(pinkL(), 5400, 1.9, 'bp') * hatEnv * 0.025;
    const hatR = hatBpR(pinkR(), 5650, 1.9, 'bp') * hatEnv * 0.025;
    const dust = hissBp(pinkL(), 2600, 0.8, 'bp') * 0.015;
    // Warm Lo-Fi tape roll-off above 4.8 kHz
    left[i] = lpTapeL(left[i] + hatL + dust, 4800, 0.72, 'lp');
    right[i] = lpTapeR(right[i] + hatR + dust, 4800, 0.72, 'lp');
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.32, room: 0.78, damp: 0.58 });
  return masterStereo(rL, rR, { targetPeak: 0.6, fadeIn: 0.35, fadeOut: 0.75, drive: 1.12 });
}

// 33. tension-drone.wav — 14s dark sci-fi / tech suspense low drone
function buildTensionDrone() {
  const sec = 14.0;
  const n = Math.ceil(sec * RATE);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const pinkL = createPinkNoise(8901);
  const pinkR = createPinkNoise(8902);
  const lpL = createSVF(), lpR = createSVF();
  const airBpL = createSVF(), airBpR = createSVF();

  // Dark D1 + A1 + Eb2/F2 brooding cluster with slow phasing beats
  const droneVoices = [
    { f: 36.71, detune: 0.001, gain: 0.42, pan: 0 },
    { f: 73.42, detune: -0.004, gain: 0.24, pan: -0.45 },
    { f: 73.42, detune: 0.0045, gain: 0.24, pan: 0.45 },
    { f: 110.0, detune: -0.003, gain: 0.15, pan: -0.6 },
    { f: 116.54, detune: 0.0035, gain: 0.1, pan: 0.6 }, // subtle ominous minor-6th/b6 tension
    { f: 146.83, detune: 0.002, gain: 0.11, pan: 0.15 },
  ];

  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const slowMod = 0.5 - 0.5 * Math.cos(TAU * (t / sec));
    const pulse = 0.86 + 0.14 * Math.sin(TAU * 0.28 * t);

    let rawL = 0, rawR = 0;
    for (let v = 0; v < droneVoices.length; v++) {
      const dv = droneVoices[v];
      const f = dv.f * (1 + dv.detune + 0.0015 * Math.sin(TAU * (0.07 + v * 0.02) * t));
      let s = Math.sin(TAU * f * t + v * 1.1) + 0.35 * Math.sin(TAU * f * 2 * t + v) + 0.14 * Math.sin(TAU * f * 3 * t);
      if (v >= 4) s *= 0.35 + 0.65 * slowMod;
      const angle = ((dv.pan + 1) * Math.PI) / 4;
      rawL += s * dv.gain * Math.cos(angle);
      rawR += s * dv.gain * Math.sin(angle);
    }

    const cut = 170 + 460 * slowMod + 90 * Math.sin(TAU * 0.19 * t);
    const bodyL = lpL(rawL * pulse, cut, 1.25, 'lp');
    const bodyR = lpR(rawR * pulse, cut * 1.05, 1.25, 'lp');

    // Eerie metallic high-band air drift
    const airCut = 750 + 1350 * slowMod;
    const airL = airBpL(pinkL(), airCut, 2.2, 'bp') * (0.06 + 0.12 * slowMod);
    const airR = airBpR(pinkR(), airCut * 0.94, 2.2, 'bp') * (0.06 + 0.12 * slowMod);

    left[i] = bodyL + airL;
    right[i] = bodyR + airR;
  }

  const [rL, rR] = applyStereoReverb(left, right, { wet: 0.44, room: 0.9, damp: 0.52 });
  return masterStereo(rL, rR, { targetPeak: 0.58, fadeIn: 0.8, fadeOut: 1.1, drive: 1.15 });
}

function encodeStereoWav(left, right) {
  const samples = left.length;
  const wav = Buffer.alloc(44 + samples * 4);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 4, 40);
  for (let i = 0; i < samples; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    wav.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    wav.writeInt16LE(Math.round(r * 32767), 44 + i * 4 + 2);
  }
  return wav;
}

await mkdir(target, { recursive: true });

const cues = [
  // Original 8
  ['glass-ident', buildGlassIdent],
  ['soft-impact', buildSoftImpact],
  ['slipstream', buildSlipstream],
  ['pulse-bed', buildPulseBed],
  ['ui-click', buildUiClick],
  ['card-pop', buildCardPop],
  ['data-tick', buildDataTick],
  ['warm-ambient', buildWarmAmbient],
  // Transitions & Whooshes (5)
  ['whoosh-fast', buildWhooshFast],
  ['whip-pan', buildWhipPan],
  ['riser-tension', buildRiserTension],
  ['reverse-swell', buildReverseSwell],
  ['shimmer-wipe', buildShimmerWipe],
  // Impacts & Hits (4)
  ['sub-boom', buildSubBoom],
  ['cinematic-hit', buildCinematicHit],
  ['braam-low', buildBraamLow],
  ['glitch-burst', buildGlitchBurst],
  // UI / Typography / Motion (9)
  ['pop-bubble', buildPopBubble],
  ['camera-shutter', buildCameraShutter],
  ['typewriter-key', buildTypewriterKey],
  ['pencil-sketch', buildPencilSketch],
  ['bell-ding', buildBellDing],
  ['chime-success', buildChimeSuccess],
  ['alert-beep', buildAlertBeep],
  ['page-flip', buildPageFlip],
  ['swoosh-subtle', buildSwooshSubtle],
  // Ambience & BGM (7)
  ['rain-night', buildRainNight],
  ['wind-breeze', buildWindBreeze],
  ['vinyl-crackle', buildVinylCrackle],
  ['film-projector', buildFilmProjector],
  ['heartbeat-pulse', buildHeartbeatPulse],
  ['lofi-chill-bed', buildLofiChillBed],
  ['tension-drone', buildTensionDrone],
];

let totalBytes = 0;
for (const [name, builder] of cues) {
  const [l, r] = builder();
  const wav = encodeStereoWav(l, r);
  totalBytes += wav.length;
  await writeFile(join(target, `${name}.wav`), wav);
  console.log(`Generated ${name}.wav (${(l.length / RATE).toFixed(2)}s, ${(wav.length / 1024).toFixed(0)} KB)`);
}
console.log(`Done: ${cues.length} cues, ${(totalBytes / 1048576).toFixed(2)} MB total`);
