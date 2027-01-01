/**
 * 게임의 소리 파일을 계산해서 만든다. 받아 온 소리는 쓰지 않는다.
 *   node scripts/make-audio.mjs           assets/audio/ 아래 파일을 모두 만들고 잰다
 *   node scripts/make-audio.mjs --check   지금 있는 파일을 재기만 한다
 * ffmpeg(libmp3lame)와 ffprobe가 있어야 한다. 난수의 씨앗이 고정이라 같은 ffmpeg로 다시 돌리면 같은 파일이 나온다.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const RATE = 44100;
const OUT = join(resolve(import.meta.dirname, '..'), 'assets/audio');
const TAU = Math.PI * 2;

/**
 * 배경음은 LOOP초마다 똑같이 되풀이되는 소리이고, 파일에는 앞뒤로 PAD초씩 더 들어 있다.
 * 재생기(src/ui/sound/sounds.ts)는 PAD/2 지점부터 LOOP초를 반복한다.
 * mp3를 푸는 프로그램마다 앞에 붙는 빈 구간이 달라도, 그 차이가 PAD/2보다 작으면 이음매가 맞는다.
 */
const LOOP = 64;
const PAD = 0.25;

// ── 기본 도구 ──────────────────────────────────────────────

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const samples = (sec) => Math.round(sec * RATE);
const silence = (sec) => new Float64Array(samples(sec));
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9));
const fromDb = (x) => 10 ** (x / 20);
const smooth = (x) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};
/** a초에 걸쳐 커지고 끝의 r초 동안 줄어드는 모양 */
const swell = (t, dur, a, r) => smooth(t / a) * smooth((dur - t) / r);

/** 상태 변수 필터. freq는 숫자이거나 초를 받는 함수다. */
function filter(x, kind, freq, q = 0.707) {
  const out = new Float64Array(x.length);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < x.length; i++) {
    const f = typeof freq === 'function' ? freq(i / RATE) : freq;
    const g = Math.tan((Math.PI * Math.min(f, RATE * 0.45)) / RATE);
    const k = 1 / q;
    const a = 1 / (1 + g * (g + k));
    const v1 = a * (s1 + g * (x[i] - s2));
    const v2 = s2 + g * v1;
    s1 = 2 * v1 - s1;
    s2 = 2 * v2 - s2;
    out[i] = kind === 'low' ? v2 : kind === 'band' ? k * v1 : x[i] - k * v1 - v2;
  }
  return out;
}

/** target의 at초부터 더한다. wrap이면 끝을 넘은 소리를 처음으로 돌린다. */
function mix(target, source, at = 0, gain = 1, wrap = false) {
  const start = samples(at);
  for (let i = 0; i < source.length; i++) {
    const j = start + i;
    if (wrap) target[j % target.length] += source[i] * gain;
    else if (j < target.length) target[j] += source[i] * gain;
  }
  return target;
}

/** 여덟 갈래의 되먹임 지연으로 만든 잔향. 홀의 크기와 어두움을 정한다. */
function reverb(left, right, { seconds, damp, size = 1 }) {
  const lines = [1423, 1777, 2081, 2399, 2713, 3089, 3433, 3863].map((n) => new Float64Array(Math.round(n * size)));
  const gains = lines.map((l) => 10 ** ((-3 * l.length) / RATE / seconds));
  const at = lines.map(() => 0);
  const low = lines.map(() => 0);
  const outL = new Float64Array(left.length);
  const outR = new Float64Array(left.length);
  const v = new Float64Array(8);
  const c = 1 - Math.exp((-TAU * damp) / RATE);
  for (let i = 0; i < left.length; i++) {
    let sum = 0;
    for (let k = 0; k < 8; k++) {
      low[k] += c * (lines[k][at[k]] - low[k]);
      v[k] = low[k] * gains[k];
      sum += v[k];
    }
    outL[i] = (v[0] - v[2] + v[4] - v[6]) * 0.5;
    outR[i] = (v[1] - v[3] + v[5] - v[7]) * 0.5;
    for (let k = 0; k < 8; k++) {
      lines[k][at[k]] = v[k] - sum / 4 + (k % 2 ? right[i] : left[i]);
      at[k] = (at[k] + 1) % lines[k].length;
    }
  }
  return [outL, outR];
}

// ── 사건 파일의 물건 소리 ──────────────────────────────────

const noise = (rng, sec) => silence(sec).map(() => rng() * 2 - 1);

/** 종이가 스치고 구겨지는 소리. shape는 0~1 시간을 받는 크기, from→to는 밝기가 옮겨 가는 주파수다. */
function paper(rng, dur, { from, to, shape, crackle = 0.5, density = 260 }) {
  const glide = (t) => from * (to / from) ** Math.min(1, t / dur);
  const hiss = filter(noise(rng, dur), 'band', glide, 0.8);
  // 손의 움직임이 고르지 않아 생기는 떨림
  const flutter = filter(noise(rng, dur), 'low', 38);
  const sparks = silence(dur).map(() => (rng() < density / RATE ? (rng() * 2 - 1) * rng() ** 2 * 9 : 0));
  const snap = filter(sparks, 'band', (t) => glide(t) * 1.4, 1.6);
  return hiss.map((x, i) => {
    const grain = Math.max(0.15, 1 + flutter[i] * 14);
    return (x * grain * (1 - crackle) + snap[i] * crackle * 2) * shape(i / hiss.length);
  });
}

/** 둔탁하게 닿는 소리. 도장, 서랍, 책상 */
function thud(rng, { freq, decay, knock = 0.5, dur = 0.5 }) {
  const out = silence(dur);
  const slap = filter(noise(rng, dur), 'low', 900);
  const modes = [2.7, 4.3, 7.1].map((m) => ({ f: freq * m * (0.97 + rng() * 0.06), d: decay * (0.55 / Math.sqrt(m)) }));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    phase += (TAU * freq * (1 + 0.9 * Math.exp(-t / 0.012))) / RATE;
    let x = Math.sin(phase) * Math.exp(-t / decay);
    for (const m of modes) x += knock * 0.45 * Math.sin(TAU * m.f * t) * Math.exp(-t / m.d);
    x += knock * 2.4 * slap[i] * Math.exp(-t / 0.011);
    out[i] = x * Math.min(1, t / 0.0008);
  }
  return out;
}

/** 나무 서랍이 레일을 미끄러지는 소리 */
function drawer(rng, dur) {
  const wood = filter(noise(rng, dur), 'band', (t) => 260 + 160 * Math.sin((Math.PI * t) / dur), 1.1);
  const rail = filter(noise(rng, dur), 'band', 1500, 0.7);
  const judder = filter(noise(rng, dur), 'low', 24);
  return wood.map((x, i) => {
    const u = i / wood.length;
    return (x * 1.5 + rail[i] * 0.22) * Math.max(0.2, 1 + judder[i] * 20) * swell(u, 1, 0.3, 0.35);
  });
}

/** 연필로 적는 소리. 획마다 짧게 긁힌다. */
function pencil(rng, strokes) {
  const out = silence(strokes.at(-1).at + strokes.at(-1).dur + 0.05);
  for (const { at, dur } of strokes) {
    const tone = 2400 + rng() * 900;
    const scratch = filter(noise(rng, dur), 'band', (t) => tone * (1 + 0.25 * Math.sin((Math.PI * t) / dur)), 1.3);
    const tooth = filter(noise(rng, dur), 'low', 160);
    mix(out, scratch.map((x, i) => x * Math.max(0.1, 1 + tooth[i] * 9) * swell(i / scratch.length, 1, 0.2, 0.4)), at);
    mix(out, thud(rng, { freq: 210, decay: 0.012, knock: 0.3, dur: 0.05 }), at, 0.12);
  }
  return out;
}

/** 펠트를 덧댄 피아노 느낌. 배음이 조금씩 어긋나고 높은 배음이 먼저 사라진다. */
function piano(rng, midi, velocity, dur) {
  const out = silence(dur);
  const f0 = hz(midi);
  const ring = 3.4 * 2 ** ((60 - midi) / 18);
  for (let n = 1; n <= 14; n++) {
    const f = n * f0 * Math.sqrt(1 + 0.00035 * n * n);
    if (f > 7000) break;
    const level = (velocity * Math.abs(Math.sin(n * Math.PI * 0.13)) * Math.exp(-f / (900 + 1900 * velocity))) / n ** 0.7;
    const decay = ring / (1 + 0.45 * (n - 1));
    for (const cents of [-0.7, 0.8]) {
      const w = (TAU * f * 2 ** (cents / 1200)) / RATE;
      const start = rng() * 0.5;
      for (let i = 0; i < out.length; i++) {
        const t = i / RATE;
        out[i] += level * Math.sin(w * i + start) * (0.65 * Math.exp((-t * 3) / decay) + 0.35 * Math.exp(-t / decay));
      }
    }
  }
  const felt = filter(noise(rng, 0.08), 'low', 420);
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    if (i < felt.length) out[i] += felt[i] * velocity * 0.35 * Math.exp(-t / 0.012);
    out[i] *= smooth(t / 0.004) * smooth((dur - t) / Math.min(0.5, dur / 3));
  }
  return out;
}

// ── 낮은 현 ────────────────────────────────────────────────

const stringCycle = Float64Array.from({ length: 2048 }, (_, i) => {
  let x = 0;
  for (let n = 1; n <= 10; n++) x += Math.sin((TAU * n * i) / 2048 + n * n) / n ** 1.7;
  return x;
});

/** 여러 대가 조금씩 다른 음높이로 켜는 현. 왼쪽과 오른쪽에 나눠 더한다. */
function strings(rng, [left, right], midi, at, dur, gain, wrap, attack = 3, release = 3.5) {
  for (const [cents, pan] of [[-5, 0.2], [0.5, 0.5], [5.5, 0.8]]) {
    const voice = silence(dur);
    const base = (hz(midi) * 2 ** (cents / 1200) * 2048) / RATE;
    const wobble = 0.11 + rng() * 0.12;
    const offset = rng() * TAU;
    let phase = rng() * 2048;
    for (let i = 0; i < voice.length; i++) {
      const t = i / RATE;
      phase = (phase + base * (1 + 0.0011 * Math.sin(TAU * 4.6 * t + offset))) % 2048;
      const k = Math.floor(phase);
      const x = stringCycle[k] + (stringCycle[(k + 1) % 2048] - stringCycle[k]) * (phase - k);
      voice[i] = x * swell(t, dur, attack, release) * (0.82 + 0.18 * Math.sin(TAU * wobble * t + offset));
    }
    mix(left, voice, at, gain * Math.cos((pan * Math.PI) / 2), wrap);
    mix(right, voice, at, gain * Math.sin((pan * Math.PI) / 2), wrap);
  }
}

// ── 크기 재기와 맞추기 ─────────────────────────────────────

/** ITU-R BS.1770의 K 가중. 귀가 느끼는 크기에 가깝게 잰다. */
function weighted(x) {
  const pass = (input, [b0, b1, b2, a1, a2]) => {
    const out = new Float64Array(input.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < input.length; i++) {
      const y = b0 * input[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      [x2, x1, y2, y1] = [x1, input[i], y1, y];
      out[i] = y;
    }
    return out;
  };
  // 44.1kHz용 계수
  const shelf = [1.5308412300498355, -2.6509799951536985, 1.1690790799210682, -1.6636551132560204, 0.7125954280732254];
  const high = [1, -2, 1, -1.9891696736297957, 0.9891990357870394];
  return pass(pass(x, shelf), high);
}

/** 가장 큰 0.4초의 크기(LUFS). 배경음은 전체 평균도 본다. 0.4초보다 짧은 소리는 뒤를 무음으로 친다. */
function loudness(channels) {
  const k = channels.map(weighted);
  const window = samples(0.4);
  const hop = samples(0.1);
  const length = k[0].length;
  const lufs = (from, to) => {
    let sum = 0;
    for (const c of k) for (let i = from; i < Math.min(to, length); i++) sum += c[i] * c[i];
    return -0.691 + 10 * Math.log10(sum / (to - from) + 1e-12);
  };
  let max = -Infinity;
  for (let from = 0; from === 0 || from + window <= length; from += hop) max = Math.max(max, lufs(from, from + window));
  return { max, mean: lufs(0, length) };
}

const peakOf = (channels) => channels.reduce((m, c) => c.reduce((n, x) => Math.max(n, Math.abs(x)), m), 0);

/** 정한 크기로 맞춘다. 최대 음량이 -3dB를 넘으면 그만큼 덜 키운다. */
function level(channels, target, key = 'max') {
  const gain = Math.min(fromDb(target - loudness(channels)[key]), fromDb(-3) / peakOf(channels));
  return channels.map((c) => c.map((x) => x * gain));
}

/** 물건 소리에 방의 울림을 조금 더하고, 처음과 끝을 0으로 맺는다. */
function room(dry, wet, seconds, damp = 3200) {
  const [l, r] = reverb(dry, dry, { seconds, damp });
  return [l, r].map((w) => {
    const c = dry.map((x, i) => x + w[i] * wet);
    const cleaned = filter(c, 'high', 35);
    const n = cleaned.length;
    return cleaned.map((x, i) => x * Math.min(1, i / 44) * smooth((n - i) / RATE / Math.min(1.2, n / RATE / 4)));
  });
}
const mono = ([l, r]) => [l.map((x, i) => (x + r[i]) / 2)];

// ── 효과음 ─────────────────────────────────────────────────

/** 이름: { 크기(LUFS), 만드는 함수 }. 파일 이름은 이름.mp3다. */
const effects = {
  /** 파일 철을 펼치고 낮은 음 하나 */
  start: {
    target: -22,
    make(rng) {
      const out = silence(2.6);
      mix(out, paper(rng, 0.5, { from: 900, to: 2600, crackle: 0.35, shape: (u) => swell(u, 1, 0.55, 0.4) }), 0, 0.9);
      mix(out, thud(rng, { freq: 92, decay: 0.07, knock: 0.5 }), 0.42, 0.55);
      mix(out, piano(rng, 50, 0.55, 2.1), 0.45, 0.5);
      mix(out, piano(rng, 57, 0.4, 2.1), 0.47, 0.4);
      mix(out, piano(rng, 65, 0.3, 2), 0.62, 0.35);
      return mono(room(out, 0.35, 1.8));
    },
  },
  /** 종이 한 장을 넘긴다: 들리고, 내려앉는다 */
  page: {
    target: -27,
    make(rng) {
      const out = silence(0.62);
      mix(out, paper(rng, 0.3, { from: 1700, to: 4200, shape: (u) => swell(u, 1, 0.7, 0.25) }), 0, 0.8);
      mix(out, paper(rng, 0.2, { from: 2600, to: 1100, crackle: 0.4, shape: (u) => swell(u, 1, 0.12, 0.8) }), 0.25);
      mix(out, thud(rng, { freq: 130, decay: 0.02, knock: 0.4, dur: 0.15 }), 0.29, 0.13);
      return mono(room(out, 0.12, 0.5));
    },
  },
  /** 서류를 판에 놓고 핀을 꽂는다 */
  evidence: {
    target: -24,
    make(rng) {
      const out = silence(1.3);
      mix(out, paper(rng, 0.2, { from: 3200, to: 1300, crackle: 0.45, shape: (u) => swell(u, 1, 0.25, 0.7) }), 0, 0.8);
      mix(out, thud(rng, { freq: 150, decay: 0.03, knock: 0.9, dur: 0.2 }), 0.19, 0.5);
      mix(out, piano(rng, 62, 0.4, 1), 0.2, 0.35);
      mix(out, piano(rng, 69, 0.35, 1), 0.31, 0.32);
      return mono(room(out, 0.3, 1.1));
    },
  },
  /** 카드 한 장을 파일에서 뽑는다 */
  card: {
    target: -30,
    make(rng) {
      const out = silence(0.32);
      mix(out, paper(rng, 0.13, { from: 2200, to: 4800, crackle: 0.3, shape: (u) => swell(u, 1, 0.6, 0.3) }));
      mix(out, thud(rng, { freq: 240, decay: 0.012, knock: 0.7, dur: 0.1 }), 0.12, 0.28);
      return mono(room(out, 0.1, 0.4));
    },
  },
  /** 진술을 연필로 받아 적는다 */
  question: {
    target: -30,
    make(rng) {
      const out = silence(0.8);
      const strokes = [[0, 0.09], [0.12, 0.06], [0.21, 0.13], [0.39, 0.07], [0.49, 0.16]].map(([at, dur]) => ({ at, dur }));
      mix(out, pencil(rng, strokes));
      return mono(room(out, 0.08, 0.4));
    },
  },
  /** 모순을 찾았다: 도장, 그리고 열리는 두 음 */
  success: {
    target: -21,
    make(rng) {
      const out = silence(2.4);
      mix(out, thud(rng, { freq: 98, decay: 0.075, knock: 0.8 }), 0, 0.9);
      mix(out, piano(rng, 57, 0.55, 2), 0.16, 0.45);
      mix(out, piano(rng, 62, 0.55, 2), 0.18, 0.42);
      mix(out, piano(rng, 69, 0.55, 1.9), 0.4, 0.5);
      return mono(room(out, 0.35, 1.6));
    },
  },
  /** 맞지 않는다: 덮인 파일과 눌린 낮은 음 */
  miss: {
    target: -25,
    make(rng) {
      const out = silence(1.1);
      mix(out, thud(rng, { freq: 82, decay: 0.055, knock: 0.3 }), 0, 0.7);
      mix(out, piano(rng, 45, 0.4, 0.65), 0.03, 0.5);
      mix(out, piano(rng, 46, 0.35, 0.6), 0.03, 0.35);
      return mono(room(filter(out, 'low', 1500), 0.2, 0.8));
    },
  },
  /** 투표와 의뢰: 서류에 도장을 찍고 뗀다 */
  seal: {
    target: -22,
    make(rng) {
      const out = silence(0.85);
      mix(out, thud(rng, { freq: 112, decay: 0.06, knock: 0.9 }));
      mix(out, paper(rng, 0.11, { from: 1500, to: 3000, crackle: 0.6, shape: (u) => swell(u, 1, 0.3, 0.6) }), 0.2, 0.28);
      return mono(room(out, 0.2, 0.7));
    },
  },
  /** 접힌 쪽지를 편다 */
  hint: {
    target: -26,
    make(rng) {
      const out = silence(1.9);
      mix(out, paper(rng, 0.17, { from: 2000, to: 3600, crackle: 0.4, shape: (u) => swell(u, 1, 0.3, 0.5) }), 0, 0.6);
      mix(out, paper(rng, 0.15, { from: 2600, to: 4200, crackle: 0.4, shape: (u) => swell(u, 1, 0.3, 0.5) }), 0.2, 0.5);
      mix(out, piano(rng, 74, 0.35, 1.5), 0.32, 0.5);
      mix(out, piano(rng, 77, 0.25, 1.4), 0.46, 0.35);
      return mono(room(out, 0.4, 1.5));
    },
  },
  /** 단계가 넘어간다: 서랍을 열고 다음 파일을 꺼낸다 */
  stage: {
    target: -22,
    make(rng) {
      const out = silence(2.8);
      mix(out, drawer(rng, 0.55), 0, 0.8);
      mix(out, thud(rng, { freq: 86, decay: 0.08, knock: 0.7 }), 0.5, 0.7);
      mix(out, piano(rng, 38, 0.6, 2.2), 0.52, 0.5);
      mix(out, piano(rng, 53, 0.4, 2.1), 0.55, 0.4);
      mix(out, piano(rng, 57, 0.35, 2), 0.72, 0.35);
      return mono(room(out, 0.4, 2));
    },
  },
  /** 지목 확정: 크고 무거운 도장. 뒤에 결말 소리가 이어진다 */
  accuse: {
    target: -20,
    make(rng) {
      const out = silence(1.5);
      mix(out, thud(rng, { freq: 70, decay: 0.12, knock: 0.9, dur: 0.8 }));
      mix(out, thud(rng, { freq: 104, decay: 0.05, knock: 1 }), 0.012, 0.5);
      return mono(room(out, 0.6, 1.4, 2200));
    },
  },
  /** 해결: 단조에서 장조로 풀린다 */
  'ending-solved': {
    target: -21,
    make(rng) {
      const out = silence(7.5);
      const play = (at, notes, velocity) =>
        notes.forEach((n, i) => mix(out, piano(rng, n, velocity, Math.min(4.5, 7.5 - at)), at + i * 0.05, 0.4));
      play(0.05, [38, 53, 57, 62], 0.45);
      play(1.5, [43, 55, 58, 64], 0.45);
      play(3, [38, 54, 57, 62, 66], 0.5);
      play(4.1, [69], 0.4);
      play(4.7, [74], 0.35);
      const pad = [silence(7.5), silence(7.5)];
      for (const n of [50, 57, 66]) strings(rng, pad, n, 2.8, 4.7, 0.05, false, 1.2, 2.4);
      const wet = room(out, 0.55, 2.6);
      return wet.map((c, i) => mix(c, filter(pad[i], 'low', 1400)));
    },
  },
  /** 미제: 서랍이 닫히고 풀리지 않은 음이 남는다 */
  'ending-failed': {
    target: -22,
    make(rng) {
      const out = silence(6.5);
      mix(out, drawer(rng, 0.8), 0.05, 0.6);
      mix(out, thud(rng, { freq: 64, decay: 0.13, knock: 0.6, dur: 0.8 }), 0.82, 0.9);
      const play = (at, notes, velocity) =>
        notes.forEach((n, i) => mix(out, piano(rng, n, velocity, Math.min(4.5, 6.5 - at)), at + i * 0.07, 0.4));
      play(1.4, [38, 53, 56], 0.45);
      play(3, [37, 52, 55], 0.38);
      return room(out, 0.6, 2.8, 2000);
    },
  },
};

// ── 배경음 ─────────────────────────────────────────────────

/** 8초마다 화음이 바뀐다. [낮은 음, 현의 음들, 피아노 [초, 음, 세기]들] */
const bars = [
  [38, [50, 57, 65], [[1, 74, 0.3], [2.6, 69, 0.24], [4.4, 65, 0.22]]],
  [46, [53, 57, 62], [[0.8, 74, 0.26], [3.6, 72, 0.22], [5.4, 69, 0.2]]],
  [43, [50, 58, 62], [[1.2, 70, 0.28], [4.2, 67, 0.22]]],
  [45, [52, 55, 62], [[1.6, 64, 0.26], [4.8, 62, 0.2]]],
  [41, [50, 57, 65], [[1, 69, 0.26], [2.6, 74, 0.28], [5.6, 77, 0.2]]],
  [39, [46, 55, 62], [[1.1, 75, 0.28], [4.3, 74, 0.22]]],
  [43, [50, 58, 64], [[1, 70, 0.26], [3.2, 76, 0.2], [5.7, 74, 0.2]]],
  [45, [52, 57, 64], [[1.7, 73, 0.22], [4.9, 69, 0.2]]],
];

function music(rng) {
  const [padL, padR, keyL, keyR] = Array.from({ length: 4 }, () => silence(LOOP));
  bars.forEach(([bass, chord, melody], bar) => {
    const at = bar * 8;
    strings(rng, [padL, padR], bass, at, 11, 0.085, true);
    for (const n of chord) strings(rng, [padL, padR], n, at, 11, 0.05, true);
    const notes = [[0, bass, 0.32], ...melody];
    for (const [when, midi, velocity] of notes) {
      const note = piano(rng, midi, velocity, 7);
      // 낮은 음은 왼쪽, 높은 음은 오른쪽으로 조금
      const pan = 0.5 + (midi - 62) / 90;
      mix(keyL, note, at + when, 0.62 * Math.cos((pan * Math.PI) / 2), true);
      mix(keyR, note, at + when, 0.62 * Math.sin((pan * Math.PI) / 2), true);
    }
  });
  // 같은 입력을 두 번 흘려 둘째 바퀴를 쓴다. 필터와 잔향의 꼬리까지 처음으로 이어진다.
  const twice = (x) => {
    const out = new Float64Array(x.length * 2);
    out.set(x);
    out.set(x, x.length);
    return out;
  };
  const second = (x) => x.slice(x.length / 2);
  const dry = [padL, padR].map((x) => filter(twice(x), 'low', 950));
  const keys = [keyL, keyR].map((x) => filter(twice(x), 'low', 2600));
  const air = [0, 1].map(() => filter(filter(twice(noise(rng, LOOP)), 'low', 500), 'high', 120));
  const send = dry.map((x, i) => x.map((v, j) => v * 0.5 + keys[i][j]));
  const wet = reverb(send[0], send[1], { seconds: 3.6, damp: 2300, size: 1.25 });
  const loop = dry.map((x, i) =>
    second(filter(x.map((v, j) => v + keys[i][j] * 0.7 + wet[i][j] * 0.5 + air[i][j] * 0.006), 'high', 38)),
  );
  return level(loop, -23, 'mean').map((x) => {
    const pad = samples(PAD);
    const out = new Float64Array(x.length + pad * 2);
    for (let i = 0; i < out.length; i++) out[i] = x[(i - pad + x.length) % x.length];
    return out;
  });
}

// ── 파일로 쓰고 재기 ───────────────────────────────────────

const pathOf = (name) => join(OUT, `${name}.mp3`);

function write(name, channels) {
  const pcm = new Float32Array(channels[0].length * channels.length);
  channels.forEach((c, k) => c.forEach((x, i) => (pcm[i * channels.length + k] = x)));
  execFileSync(
    'ffmpeg',
    ['-v', 'error', '-y', '-f', 'f32le', '-ar', RATE, '-ac', channels.length, '-i', 'pipe:0']
      .concat(['-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact'])
      .concat(['-c:a', 'libmp3lame', '-b:a', '96k', pathOf(name)])
      .map(String),
    { input: Buffer.from(pcm.buffer) },
  );
}

function read(name) {
  const count = Number(
    execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=channels', '-of', 'csv=p=0', pathOf(name)]).toString(),
  );
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', pathOf(name), '-f', 'f32le', '-ar', String(RATE), 'pipe:1'], {
    maxBuffer: 2 ** 28,
  });
  const pcm = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  return Array.from({ length: count }, (_, k) => Float64Array.from({ length: pcm.length / count }, (_, i) => pcm[i * count + k]));
}

/** 반복 지점의 앞뒤가 얼마나 이어지는지. 값은 mp3로 바꾼 뒤의 파일에서 잰다. */
function seam(channels) {
  const from = samples(PAD / 2);
  const to = from + samples(LOOP);
  let jump = 0;
  let usual = 0;
  let gap = 0;
  let signal = 0;
  for (const c of channels) {
    // 끝에서 처음으로 뛸 때의 차이와, 평소에 이웃한 두 값의 차이
    jump = Math.max(jump, Math.abs(c[from] - c[to - 1]));
    for (let i = 1; i < c.length; i++) usual = Math.max(usual, Math.abs(c[i] - c[i - 1]));
    // 반복 지점 앞뒤 0.1초에서 두 구간이 같은 소리인가
    for (let i = -samples(0.1); i < samples(0.1); i++) {
      gap += (c[from + i] - c[to + i]) ** 2;
      signal += c[from + i] ** 2;
    }
  }
  return { jump, usual, difference: 10 * Math.log10(gap / signal) };
}

function measure() {
  const problems = [];
  const names = [...Object.keys(effects), 'music'];
  console.log('파일                  길이(초)  용량(KB)  최대(dB)  가장 큰 0.4초(LUFS)  평균(LUFS)');
  for (const name of names) {
    if (!existsSync(pathOf(name))) {
      problems.push(`${name}: 파일이 없다`);
      continue;
    }
    const channels = read(name);
    const size = statSync(pathOf(name)).size / 1000;
    const peak = db(peakOf(channels));
    const { max, mean } = loudness(channels);
    const cells = [(channels[0].length / RATE).toFixed(2), size.toFixed(1), peak.toFixed(1), max.toFixed(1), mean.toFixed(1)];
    console.log(`${`${name}.mp3`.padEnd(20)}${cells.map((c, i) => c.padStart([10, 10, 10, 21, 12][i])).join('')}`);
    if (peak > -1) problems.push(`${name}: 최대 음량이 -1dB를 넘는다`);
    if (max < -45) problems.push(`${name}: 거의 무음이다`);
    if (channels.some((c) => c.some((x) => !Number.isFinite(x)))) problems.push(`${name}: 값이 깨졌다`);
    if (size > (name === 'music' ? 1000 : 100)) problems.push(`${name}: 파일이 너무 크다`);
    if (name !== 'music') continue;
    const { jump, usual, difference } = seam(channels);
    console.log(`배경음 이음매: 끝→처음 차이 ${jump.toFixed(5)} (이웃한 값의 가장 큰 차이 ${usual.toFixed(5)}), 두 구간의 어긋남 ${difference.toFixed(1)}dB`);
    if (jump > usual) problems.push('music: 이음매가 튄다');
    if (difference > -20) problems.push('music: 반복 지점의 앞뒤가 다른 소리다');
  }
  for (const p of problems) console.error(`실패  ${p}`);
  if (problems.length) process.exitCode = 1;
  else console.log('통과');
}

if (!process.argv.includes('--check')) {
  mkdirSync(OUT, { recursive: true });
  let seed = 1;
  for (const [name, { target, make }] of Object.entries(effects)) write(name, level(make(random(seed++)), target));
  write('music', music(random(100)));
}
measure();
