import { useEffect, useRef } from 'react';
import { useGame } from '../../game';
import { cuesBetween } from './cues';
import { attachPlayer, play } from './player';

/** 소리를 켜 두고, 게임이 바뀔 때마다 맞는 효과음을 낸다. 앱에서 한 번만 부른다. */
export function useGameSounds(): void {
  const { state, view } = useGame();
  const evidenceCount = view.evidence.length;
  const before = useRef({ state, evidenceCount });

  useEffect(attachPlayer, []);
  useEffect(() => {
    const after = { state, evidenceCount };
    const cues = cuesBetween(before.current, after);
    before.current = after;
    // 다른 탭에서 한 행동은 이 탭에서 소리 내지 않는다.
    if (document.hasFocus()) play(...cues);
  }, [state, evidenceCount]);
}
