import type { CaseFile, Flag } from '../../data/schema.ts';
import type { Action, GameState, Reducer } from './contract.ts';
import {
  canAccuse,
  canAdvance,
  canRequest,
  canVote,
  findSuspect,
  hasMoreBeats,
  isOpen,
  isRevealed,
  outcomeOf,
  sortedHints,
  visibleKeys,
  wrongAxes,
} from './progress.ts';

/** 저장 형식이 바뀌면 올린다. 예전 저장은 버리고 새로 시작한다. */
export const SAVE_VERSION = 1;

const addFlags = (state: GameState, flags: Flag[]): GameState => ({
  ...state,
  flags: [...new Set([...state.flags, ...flags])],
});

function enterStage(caseFile: CaseFile, state: GameState, stageIndex: number): GameState {
  const stage = caseFile.stages[stageIndex];
  const first = stage.beats.slice(0, 1);
  return addFlags({ ...state, stageIndex, beatCount: first.length }, [
    `stage:${stage.id}`,
    ...first.map((b) => `beat:${b.id}`),
  ]);
}

export function createInitialState(caseFile: CaseFile): GameState {
  const empty: GameState = {
    v: SAVE_VERSION,
    caseId: caseFile.caseId,
    stageIndex: 0,
    beatCount: 0,
    flags: [],
    log: [],
    votesUsed: 0,
    requestsUsed: 0,
    revealedSecrets: [],
    hintsUsed: 0,
    missCount: 0,
    accusations: [],
    outcome: null,
    seen: [],
    screen: 'story',
    selectedSuspectId: null,
  };
  return enterStage(caseFile, empty, 0);
}

function reveal(state: GameState, secretId: string, via: 'vote' | 'request'): GameState {
  return addFlags({ ...state, revealedSecrets: [...state.revealedSecrets, { secretId, via }] }, [`secret:${secretId}`]);
}

function present(caseFile: CaseFile, state: GameState, action: Extract<Action, { type: 'present' }>): GameState {
  const { suspectId, statementId, evidenceId, itemId } = action;
  const flags = new Set(state.flags);
  const suspect = findSuspect(caseFile, suspectId);
  const statement = suspect?.statements.find((s) => s.id === statementId);
  const evidence = caseFile.evidence.find((e) => e.id === evidenceId);
  if (!suspect || !statement || !evidence || !isOpen(flags, statement) || !isOpen(flags, evidence)) return state;
  if (itemId !== undefined) {
    const item = evidence.items?.find((i) => i.id === itemId);
    if (!item || !isOpen(flags, item)) return state;
  }

  const matches = caseFile.contradictions.filter(
    (c) =>
      c.suspectId === suspectId &&
      c.statementId === statementId &&
      c.accepts.some((a) => a.evidenceId === evidenceId && (a.itemId === undefined || a.itemId === itemId)),
  );
  const isFound = (id: string) => flags.has(`contra:${id}`);
  const hit = matches.find((c) => !isFound(c.id) && isOpen(flags, c));
  if (hit) {
    return addFlags(
      { ...state, log: [...state.log, { kind: 'contradiction', suspectId, statementId, contradictionId: hit.id }] },
      [`contra:${hit.id}`, ...(hit.grants ?? [])],
    );
  }
  if (matches.some((c) => isFound(c.id))) return state;

  const misses = state.log.filter((e) => e.kind === 'miss' && e.suspectId === suspectId).length;
  const lineIndex = misses % Math.max(1, suspect.missLines.length);
  return {
    ...state,
    missCount: state.missCount + 1,
    log: [
      ...state.log,
      { kind: 'miss', suspectId, statementId, evidenceId, ...(itemId !== undefined && { itemId }), lineIndex },
    ],
  };
}

export const reduce: Reducer = (caseFile, state, action) => {
  // 결말 뒤에도 할 수 있는 행동
  switch (action.type) {
    case 'reset':
      return createInitialState(caseFile);
    case 'setScreen':
      return action.screen === state.screen ? state : { ...state, screen: action.screen };
    case 'selectSuspect':
      if (action.suspectId === state.selectedSuspectId || !findSuspect(caseFile, action.suspectId)) return state;
      return { ...state, selectedSuspectId: action.suspectId };
    case 'markSeen': {
      const visible = visibleKeys(caseFile, state);
      const fresh = new Set(action.keys.filter((k) => visible.has(k) && !state.seen.includes(k)));
      return fresh.size === 0 ? state : { ...state, seen: [...state.seen, ...fresh] };
    }
  }
  if (state.outcome !== null) return state;

  switch (action.type) {
    case 'nextBeat': {
      if (!hasMoreBeats(caseFile, state)) return state;
      const beat = caseFile.stages[state.stageIndex].beats[state.beatCount];
      return addFlags({ ...state, beatCount: state.beatCount + 1 }, [`beat:${beat.id}`]);
    }
    case 'advanceStage':
      return canAdvance(caseFile, state) ? enterStage(caseFile, state, state.stageIndex + 1) : state;
    case 'ask': {
      const { suspectId, questionId } = action;
      const question = findSuspect(caseFile, suspectId)?.questions.find((q) => q.id === questionId);
      const flags = new Set(state.flags);
      if (!question || !isOpen(flags, question) || flags.has(`asked:${questionId}`)) return state;
      return addFlags({ ...state, log: [...state.log, { kind: 'question', suspectId, questionId }] }, [
        `asked:${questionId}`,
        ...(question.grants ?? []),
      ]);
    }
    case 'present':
      return present(caseFile, state, action);
    case 'vote': {
      const suspect = findSuspect(caseFile, action.suspectId);
      if (!canVote(caseFile, state) || !suspect?.secrets.includes(action.secretId)) return state;
      if (isRevealed(state, action.secretId)) return state;
      return reveal({ ...state, votesUsed: state.votesUsed + 1 }, action.secretId, 'vote');
    }
    case 'request': {
      const exists = caseFile.secrets.some((s) => s.id === action.secretId);
      if (!canRequest(caseFile, state) || !exists || isRevealed(state, action.secretId)) return state;
      return reveal({ ...state, requestsUsed: state.requestsUsed + 1 }, action.secretId, 'request');
    }
    case 'useHint':
      return state.hintsUsed < sortedHints(caseFile).length ? { ...state, hintsUsed: state.hintsUsed + 1 } : state;
    case 'accuse': {
      const { culprit, motive, method } = action;
      const { motives, methods } = caseFile.accusation;
      const isChoice =
        findSuspect(caseFile, culprit) && motives.some((m) => m.id === motive) && methods.some((m) => m.id === method);
      if (!canAccuse(caseFile, state) || !isChoice) return state;
      const pick = { culprit, motive, method };
      const accusations = [...state.accusations, { ...pick, wrong: wrongAxes(caseFile, pick) }];
      return { ...state, accusations, outcome: outcomeOf(caseFile, accusations) };
    }
  }
};
