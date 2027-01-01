import { getSoundSettings, subscribeSoundSettings, watchSoundSettings } from './settings';
import { type Effect, effectFiles, music, volume } from './sounds';

/** 이어서 내는 소리 사이의 간격(초). 도장 뒤에 결말, 서랍 뒤에 새 증거 */
const FOLLOW = 0.8;
/** 이보다 늦게 준비된 효과음은 내지 않는다(초). 누른 순간과 어긋난 소리는 방해가 된다. */
const TOO_LATE = 1.5;
/** 결말 소리가 나는 동안 배경음에 곱하는 값 */
const DUCKED = 0.3;

interface Output {
  context: AudioContext;
  effects: GainNode;
  music: GainNode;
}
interface Playing {
  stop(): void;
}

/** 브라우저는 사용자가 누르기 전에는 소리를 막는다. 첫 클릭 때 만든다. */
let output: Output | undefined;
let playingMusic: Playing | undefined;
let playingEffects: Playing[] = [];
/** play를 부른 횟수. 준비하는 동안 다음 소리가 불렸는지 안다. */
let turn = 0;

function createOutput(): Output | undefined {
  try {
    const context = new AudioContext();
    const bus = (level: number) => {
      const gain = context.createGain();
      gain.gain.value = level;
      gain.connect(context.destination);
      return gain;
    };
    return { context, effects: bus(volume.effects), music: bus(volume.music) };
  } catch {
    return undefined;
  }
}

const downloads = new Map<string, Promise<ArrayBuffer | null>>();
const sounds = new Map<string, Promise<AudioBuffer | null>>();

function once<T>(cache: Map<string, Promise<T | null>>, file: string, get: () => Promise<T | null>) {
  let result = cache.get(file);
  if (!result) {
    // 없는 파일이나 깨진 파일은 소리 없이 넘어간다.
    result = get().catch(() => null);
    cache.set(file, result);
  }
  return result;
}

const download = (file: string) =>
  once(downloads, file, async () => {
    const response = await fetch(file);
    return response.ok ? response.arrayBuffer() : null;
  });

const load = (context: AudioContext, file: string) =>
  once(sounds, file, async () => {
    const data = await download(file);
    return data && context.decodeAudioData(data);
  });

/** 뚝 끊기지 않게 줄이고 멈춘다. */
function fadeOut(context: AudioContext, source: AudioBufferSourceNode, gain: GainNode, seconds: number) {
  const now = context.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setTargetAtTime(0, now, seconds / 4);
  source.stop(now + seconds);
}

function startMusic({ context, music: bus }: Output): Playing {
  let stopped = false;
  let fade: (() => void) | undefined;
  void load(context, music.file).then((buffer) => {
    if (!buffer || stopped) return;
    const source = context.createBufferSource();
    const gain = context.createGain();
    const { length, start, end } = music.loop;
    source.buffer = buffer;
    source.loop = true;
    const known = Math.abs(buffer.duration - length) < start;
    if (known) {
      source.loopStart = start;
      source.loopEnd = end;
    }
    gain.gain.setValueAtTime(0, context.currentTime);
    gain.gain.linearRampToValueAtTime(1, context.currentTime + 3);
    source.connect(gain).connect(bus);
    source.start(0, known ? start : 0);
    fade = () => fadeOut(context, source, gain, 0.4);
  });
  return {
    stop() {
      stopped = true;
      fade?.();
    },
  };
}

function stopEffects() {
  turn++;
  for (const effect of playingEffects) effect.stop();
  playingEffects = [];
}

/** 설정과 화면 상태에 맞춘다. 탭이 가려지면 모든 소리를 멈추고, 돌아오면 그 자리에서 잇는다. */
function sync() {
  if (!output) return;
  const { context } = output;
  if (document.hidden) void context.suspend().catch(() => {});
  else if (context.state !== 'running') void context.resume().catch(() => {});

  const settings = getSoundSettings();
  if (!settings.effects) stopEffects();
  if (settings.music) playingMusic ??= startMusic(output);
  else {
    playingMusic?.stop();
    playingMusic = undefined;
  }
}

function unlock() {
  output ??= createOutput();
  sync();
}

/**
 * 효과음을 낸다. 여러 개면 간격을 두고 차례로 낸다.
 * 앞의 효과음이 남아 있으면 줄여서 멈춘다. 겹쳐 시끄러워지지 않게 한다.
 */
export function play(...effects: Effect[]): void {
  if (!output || effects.length === 0 || !getSoundSettings().effects) return;
  const { context, effects: bus, music: musicBus } = output;
  stopEffects();
  const mine = turn;
  const asked = performance.now();
  void Promise.all(effects.map((name) => load(context, effectFiles[name]))).then((buffers) => {
    if (mine !== turn || performance.now() - asked > TOO_LATE * 1000) return;
    const begin = context.currentTime;
    buffers.forEach((buffer, i) => {
      if (!buffer) return;
      const at = begin + i * FOLLOW;
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      source.connect(gain).connect(bus);
      source.start(at);
      playingEffects.push({ stop: () => fadeOut(context, source, gain, 0.12) });
      if (effects[i] === 'endingSolved' || effects[i] === 'endingFailed') {
        musicBus.gain.cancelScheduledValues(begin);
        musicBus.gain.setTargetAtTime(volume.music * DUCKED, begin, 0.25);
        musicBus.gain.setTargetAtTime(volume.music, at + buffer.duration - 1, 1);
      }
    });
  });
}

/** 앱이 떠 있는 동안 켜 둔다. 돌려주는 함수를 부르면 멈춘다. */
export function attachPlayer(): () => void {
  // 첫 클릭의 소리가 늦지 않게 효과음은 미리 받아 둔다.
  if (getSoundSettings().effects) for (const file of Object.values(effectFiles)) void download(file);

  // 버튼의 onClick보다 먼저 불리도록 캡처 단계에서 듣는다. 키보드로 버튼을 눌러도 click이 온다.
  window.addEventListener('click', unlock, true);
  document.addEventListener('visibilitychange', sync);
  const stopListening = [subscribeSoundSettings(sync), watchSoundSettings()];
  return () => {
    window.removeEventListener('click', unlock, true);
    document.removeEventListener('visibilitychange', sync);
    for (const stop of stopListening) stop();
    stopEffects();
    playingMusic?.stop();
    playingMusic = undefined;
  };
}
