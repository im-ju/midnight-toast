import type { GameState } from '../../game/contract.ts';
import type { Effect } from './sounds.ts';

export interface Moment {
  state: GameState;
  /** 지금 볼 수 있는 증거 수 */
  evidenceCount: number;
}

/**
 * 게임 상태가 바뀐 순간에 낼 효과음. 앞의 것부터 차례로 난다.
 * 한 번의 행동에는 그 행동의 소리 하나를 내고, 새 증거가 함께 나왔으면 뒤에 붙인다.
 * 처음부터 다시 하면 값이 줄기만 하므로 소리가 없다.
 */
export function cuesBetween(before: Moment, after: Moment): Effect[] {
  const [a, b] = [before.state, after.state];
  const evidence: Effect[] = after.evidenceCount > before.evidenceCount ? ['evidence'] : [];

  if (b.accusations.length > a.accusations.length) {
    if (b.outcome === 'solved') return ['accuse', 'endingSolved'];
    return ['accuse', b.outcome === 'failed' ? 'endingFailed' : 'miss'];
  }
  if (b.stageIndex > a.stageIndex) return ['stage', ...evidence];
  if (b.votesUsed > a.votesUsed || b.requestsUsed > a.requestsUsed) return ['seal', ...evidence];
  if (b.hintsUsed > a.hintsUsed) return ['hint'];
  if (b.log.length > a.log.length) {
    const kind = b.log[b.log.length - 1].kind;
    return [kind === 'contradiction' ? 'success' : kind, ...evidence];
  }
  // 장면을 넘길 때는 종이 소리와 증거 소리를 함께 내지 않는다.
  if (b.stageIndex === a.stageIndex && b.beatCount > a.beatCount) return evidence.length ? evidence : ['page'];
  return [];
}
