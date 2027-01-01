import type { CaseFile } from '../../data/schema.ts';
import type { AccusationAttempt, GameState, LogEntry, ScreenId } from './contract.ts';
import { findSuspect, outcomeOf, wrongAxes } from './progress.ts';
import { createInitialState, SAVE_VERSION } from './reduce.ts';

const screens: ScreenId[] = ['story', 'board', 'interrogation', 'final'];

export const storageKey = (caseFile: CaseFile) => `case-file:${caseFile.caseId}:v${SAVE_VERSION}`;

/** 저장된 값이 지금 사건 데이터와 맞는가. 형식이 깨진 값은 여기서 예외가 날 수 있고, loadState가 받는다. */
function isUsable(caseFile: CaseFile, s: GameState): boolean {
  if (s.v !== SAVE_VERSION || s.caseId !== caseFile.caseId) return false;

  const count = (n: number, max = Infinity) => Number.isInteger(n) && n >= 0 && n <= max;
  const has = (list: { id: string }[] | undefined, id: string) => list?.some((x) => x.id === id) ?? false;
  const unique = (list: string[]) => new Set(list).size === list.length;

  const stage = count(s.stageIndex) ? caseFile.stages[s.stageIndex] : undefined;
  if (!stage || !count(s.beatCount, stage.beats.length) || s.beatCount < Math.min(1, stage.beats.length)) return false;
  if (![s.votesUsed, s.requestsUsed, s.missCount].every((n) => count(n))) return false;
  if (!count(s.hintsUsed, caseFile.hints.length)) return false;
  if (!screens.includes(s.screen)) return false;
  if (s.selectedSuspectId !== null && !findSuspect(caseFile, s.selectedSuspectId)) return false;

  // 플래그: 모두 지금 사건에 있어야 하고, 지나온 단계와 장면의 것은 빠짐없이 있어야 한다.
  const questions = caseFile.suspects.flatMap((x) => x.questions);
  const beats = caseFile.stages.flatMap((x) => x.beats);
  const flagsOf = (kind: string, list: { id: string }[]) => list.map((x) => `${kind}:${x.id}`);
  const known = new Set([
    ...flagsOf('stage', caseFile.stages),
    ...flagsOf('beat', beats),
    ...flagsOf('secret', caseFile.secrets),
    ...flagsOf('contra', caseFile.contradictions),
    ...flagsOf('asked', questions),
    ...[...questions, ...caseFile.contradictions].flatMap((x) => x.grants ?? []),
  ]);
  const past = caseFile.stages.slice(0, s.stageIndex);
  const passed = [
    ...flagsOf('stage', [...past, stage]),
    ...flagsOf('beat', [...past.flatMap((x) => x.beats), ...stage.beats.slice(0, s.beatCount)]),
  ];
  if (!unique(s.flags) || !s.flags.every((f) => known.has(f)) || !passed.every((f) => s.flags.includes(f))) return false;

  const seeable = new Set([
    ...flagsOf('evidence', caseFile.evidence),
    ...flagsOf('statement', caseFile.suspects.flatMap((x) => x.statements)),
    ...flagsOf('secret', caseFile.secrets),
    ...flagsOf('beat', beats),
  ]);
  if (!Array.isArray(s.seen) || !s.seen.every((k) => seeable.has(k))) return false;

  if (!unique(s.revealedSecrets.map((r) => r.secretId))) return false;
  if (!s.revealedSecrets.every((r) => s.flags.includes(`secret:${r.secretId}`))) return false;
  const via = (kind: string) => s.revealedSecrets.filter((r) => r.via === kind).length;
  if (via('vote') !== s.votesUsed || via('request') !== s.requestsUsed) return false;
  if (s.revealedSecrets.length !== s.votesUsed + s.requestsUsed) return false;

  const isLogEntry = (e: LogEntry) => {
    const suspect = findSuspect(caseFile, e.suspectId);
    if (!suspect) return false;
    if (e.kind === 'question') return has(suspect.questions, e.questionId);
    if (!has(suspect.statements, e.statementId)) return false;
    if (e.kind === 'contradiction') return has(caseFile.contradictions, e.contradictionId);
    const evidence = caseFile.evidence.find((x) => x.id === e.evidenceId);
    return (
      e.kind === 'miss' &&
      evidence !== undefined &&
      (e.itemId === undefined || has(evidence.items, e.itemId)) &&
      count(e.lineIndex, Math.max(0, suspect.missLines.length - 1))
    );
  };
  if (!Array.isArray(s.log) || !s.log.every(isLogEntry)) return false;

  // 지목: 정답 데이터가 바뀌었으면 예전 판정도 믿을 수 없다.
  const { motives, methods } = caseFile.accusation;
  const isAttempt = (a: AccusationAttempt) =>
    findSuspect(caseFile, a.culprit) !== undefined &&
    has(motives, a.motive) &&
    has(methods, a.method) &&
    a.wrong.join() === wrongAxes(caseFile, a).join();
  return (
    Array.isArray(s.accusations) && s.accusations.every(isAttempt) && s.outcome === outcomeOf(caseFile, s.accusations)
  );
}

/** 이어서 할 수 있는 저장. 없거나, 깨졌거나, 저장소를 쓸 수 없으면 null이다. */
function readState(caseFile: CaseFile): GameState | null {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(caseFile)) ?? 'null') as GameState | null;
    return saved && isUsable(caseFile, saved) ? saved : null;
  } catch {
    return null;
  }
}

export const hasSave = (caseFile: CaseFile) => readState(caseFile) !== null;

export const loadState = (caseFile: CaseFile): GameState => readState(caseFile) ?? createInitialState(caseFile);

/** 다른 탭의 진행을 받되, 이 탭에서 보고 있는 화면과 고른 용의자는 남긴다. */
export const adoptProgress = (current: GameState, next: GameState): GameState => ({
  ...next,
  screen: current.screen,
  selectedSuspectId: current.selectedSuspectId,
});

/**
 * 다른 탭이 저장을 바꾸면 그 상태를 알려 준다 (storage 이벤트는 바꾼 탭에는 오지 않는다).
 * 저장이 지워졌거나 쓸 수 없는 값이면 이 탭의 진행을 지키려고 알리지 않는다.
 */
export function watchState(caseFile: CaseFile, onChange: (state: GameState) => void): () => void {
  const listen = (e: StorageEvent) => {
    if (e.key !== storageKey(caseFile)) return;
    const next = readState(caseFile);
    if (next) onChange(next);
  };
  window.addEventListener('storage', listen);
  return () => window.removeEventListener('storage', listen);
}

export function saveState(caseFile: CaseFile, state: GameState): void {
  try {
    localStorage.setItem(storageKey(caseFile), JSON.stringify(state));
  } catch {
    // 저장하지 못해도 이번 판은 계속할 수 있다.
  }
}
