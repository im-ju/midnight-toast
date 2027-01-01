import { useSyncExternalStore } from 'react';

export interface SoundSettings {
  effects: boolean;
  music: boolean;
}

/** 진행 저장(case-file:<사건>:…)과 다른 키다. 처음부터 다시 해도 남는다. */
export const SOUND_KEY = 'case-file-sound:v1';

function read(): SoundSettings {
  let saved: Partial<SoundSettings> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(SOUND_KEY) ?? 'null') as Partial<SoundSettings> | null;
  } catch {
    // 저장소를 쓸 수 없거나 값이 깨졌으면 기본값을 쓴다.
  }
  // 꺼 둔 것만 끈다. 기본값은 둘 다 켜짐이다.
  return { effects: saved?.effects !== false, music: saved?.music !== false };
}

let current = read();
const listeners = new Set<() => void>();

function set(next: SoundSettings) {
  current = next;
  for (const listener of listeners) listener();
}

export const getSoundSettings = () => current;

export function changeSoundSettings(change: Partial<SoundSettings>): void {
  set({ ...current, ...change });
  try {
    localStorage.setItem(SOUND_KEY, JSON.stringify(current));
  } catch {
    // 저장하지 못해도 이번 판에는 적용된다.
  }
}

export function subscribeSoundSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 다른 탭에서 바꾼 설정을 받는다. */
export function watchSoundSettings(): () => void {
  const listen = (e: StorageEvent) => {
    if (e.key === SOUND_KEY || e.key === null) set(read());
  };
  window.addEventListener('storage', listen);
  return () => window.removeEventListener('storage', listen);
}

export const useSoundSettings = () => useSyncExternalStore(subscribeSoundSettings, getSoundSettings);
