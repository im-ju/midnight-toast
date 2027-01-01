import type { Beat, CaseFile, Evidence, Flag, Statement } from '../../data/schema.ts';
import type { Axis, GameState } from './contract.ts';

/** reduce, buildView, loadState가 함께 쓰는 판단. 화면은 이 파일 대신 view를 본다. */

export const isOpen = (flags: ReadonlySet<Flag>, x: { requires?: Flag[] }) =>
  (x.requires ?? []).every((f) => flags.has(f));

export const findSuspect = (caseFile: CaseFile, id: string) => caseFile.suspects.find((s) => s.id === id);

export const shownBeats = (caseFile: CaseFile, state: GameState): Beat[] =>
  caseFile.stages[state.stageIndex].beats.slice(0, state.beatCount);

export const hasMoreBeats = (caseFile: CaseFile, state: GameState) =>
  state.outcome === null && state.beatCount < caseFile.stages[state.stageIndex].beats.length;

/** 지난 단계까지 통틀어, 이 종류의 beat를 몇 개 열었나 */
function openedBeats(caseFile: CaseFile, state: GameState, type: Beat['type']): number {
  const beats = [...caseFile.stages.slice(0, state.stageIndex).flatMap((s) => s.beats), ...shownBeats(caseFile, state)];
  return beats.filter((b) => b.type === type).length;
}

export const isRevealed = (state: GameState, secretId: string) =>
  state.revealedSecrets.some((r) => r.secretId === secretId);

const hasHiddenSecret = (caseFile: CaseFile, state: GameState) =>
  caseFile.secrets.some((s) => !isRevealed(state, s.id));

export const votesLeft = (caseFile: CaseFile, state: GameState) =>
  Math.max(0, caseFile.rules.voteCount - state.votesUsed);

export const requestsLeft = (caseFile: CaseFile, state: GameState) =>
  Math.max(0, caseFile.rules.detectiveRequests - state.requestsUsed);

export const canVote = (caseFile: CaseFile, state: GameState) =>
  state.outcome === null &&
  openedBeats(caseFile, state, 'vote') > 0 &&
  votesLeft(caseFile, state) > 0 &&
  hasHiddenSecret(caseFile, state);

export const canRequest = (caseFile: CaseFile, state: GameState) =>
  state.outcome === null &&
  openedBeats(caseFile, state, 'requests') > 0 &&
  requestsLeft(caseFile, state) > 0 &&
  hasHiddenSecret(caseFile, state);

/** 연 vote beat마다 한 번씩 투표해야 한다. 투표할 수 없게 되면 막지 않는다. */
export const pendingAction = (caseFile: CaseFile, state: GameState): null | 'vote' =>
  canVote(caseFile, state) && state.votesUsed < openedBeats(caseFile, state, 'vote') ? 'vote' : null;

export const isLastStage = (caseFile: CaseFile, state: GameState) => state.stageIndex >= caseFile.stages.length - 1;

export const canAdvance = (caseFile: CaseFile, state: GameState) =>
  state.outcome === null &&
  !isLastStage(caseFile, state) &&
  !hasMoreBeats(caseFile, state) &&
  pendingAction(caseFile, state) === null;

export const sortedHints = (caseFile: CaseFile) =>
  [...caseFile.hints].sort((a, b) => a.level - b.level).slice(0, caseFile.rules.hintLevels);

export const attemptsLeft = (caseFile: CaseFile, state: GameState) =>
  Math.max(0, 1 + caseFile.rules.retryOnWrongAccusation - state.accusations.length);

export const canAccuse = (caseFile: CaseFile, state: GameState) =>
  state.outcome === null && openedBeats(caseFile, state, 'accusation') > 0 && attemptsLeft(caseFile, state) > 0;

export function wrongAxes(caseFile: CaseFile, pick: Record<Axis, string>): Axis[] {
  const { solution } = caseFile.accusation;
  return (['culprit', 'motive', 'method'] as const).filter((axis) => pick[axis] !== solution[axis]);
}

export function outcomeOf(caseFile: CaseFile, accusations: GameState['accusations']): GameState['outcome'] {
  if (accusations.at(-1)?.wrong.length === 0) return 'solved';
  return accusations.length >= 1 + caseFile.rules.retryOnWrongAccusation ? 'failed' : null;
}

/** 지금 플레이어에게 보이는 항목의 seen 키 */
export function visibleKeys(caseFile: CaseFile, state: GameState): Set<string> {
  const flags = new Set(state.flags);
  const key = (kind: string) => (x: Evidence | Statement) => `${kind}:${x.id}`;
  return new Set([
    ...caseFile.evidence.filter((e) => isOpen(flags, e)).map(key('evidence')),
    ...caseFile.suspects.flatMap((s) => s.statements.filter((x) => isOpen(flags, x)).map(key('statement'))),
    ...state.revealedSecrets.map((r) => `secret:${r.secretId}`),
    ...state.flags.filter((f) => f.startsWith('beat:')),
  ]);
}
