import type { CaseFile } from '../../data/schema.ts';
import type { GameState, GameView } from './contract.ts';
import { computeGrade, countContradictions } from './grade.ts';
import {
  attemptsLeft,
  canAccuse,
  canAdvance,
  canRequest,
  canVote,
  findSuspect,
  hasMoreBeats,
  isLastStage,
  isOpen,
  pendingAction,
  requestsLeft,
  shownBeats,
  sortedHints,
  visibleKeys,
  votesLeft,
} from './progress.ts';

export function buildView(caseFile: CaseFile, state: GameState): GameView {
  const flags = new Set(state.flags);
  const open = <T extends { requires?: string[] }>(list: T[] = []) => list.filter((x) => isOpen(flags, x));
  const evidence = open(caseFile.evidence);
  const hints = sortedHints(caseFile);
  const { epilogue, failEpilogue } = caseFile.accusation;

  const seen = new Set(state.seen);
  const newKeys = new Set([...visibleKeys(caseFile, state)].filter((k) => !seen.has(k)));
  const countNew = (kind: string) => [...newKeys].filter((k) => k.startsWith(`${kind}:`)).length;

  return {
    has: (flag) => flags.has(flag),

    stage: caseFile.stages[state.stageIndex],
    stageNumber: state.stageIndex + 1,
    stageCount: caseFile.stages.length,
    shownBeats: shownBeats(caseFile, state),
    hasMoreBeats: hasMoreBeats(caseFile, state),
    pendingAction: pendingAction(caseFile, state),
    canAdvance: canAdvance(caseFile, state),
    isLastStage: isLastStage(caseFile, state),
    pastStages: caseFile.stages.slice(0, state.stageIndex).map((stage) => ({ stage, beats: stage.beats })),

    evidence,
    evidenceItems: (id) => open(evidence.find((e) => e.id === id)?.items),
    timeline: open(caseFile.timeline),
    locations: open(caseFile.map.locations),

    statements: (id) =>
      open(findSuspect(caseFile, id)?.statements).map((statement) => ({
        statement,
        retracted: statement.retractedBy !== undefined && flags.has(statement.retractedBy),
      })),
    questions: (id) =>
      open(findSuspect(caseFile, id)?.questions).map((question) => ({
        question,
        asked: flags.has(`asked:${question.id}`),
      })),
    suspectLog: (id) => state.log.filter((e) => e.suspectId === id),
    foundContradictions: countContradictions(caseFile, state),

    secrets: (id) =>
      (findSuspect(caseFile, id)?.secrets ?? []).flatMap((secretId) => {
        const secret = caseFile.secrets.find((s) => s.id === secretId);
        const via = state.revealedSecrets.find((r) => r.secretId === secretId)?.via;
        if (!secret) return [];
        // 화면이 실수로 보여 줘도 새지 않게, 공개 전에는 제목과 결과를 비운다.
        const shown = via ? secret : { ...secret, title: '', result: [] };
        return [{ secret: shown, revealed: via !== undefined, ...(via && { via }) }];
      }),
    votesLeft: votesLeft(caseFile, state),
    requestsLeft: requestsLeft(caseFile, state),
    canVote: canVote(caseFile, state),
    canRequest: canRequest(caseFile, state),

    hintsShown: hints.slice(0, state.hintsUsed),
    hasMoreHints: state.outcome === null && state.hintsUsed < hints.length,

    canAccuse: canAccuse(caseFile, state),
    attemptsLeft: attemptsLeft(caseFile, state),
    lastAttempt: state.accusations.at(-1) ?? null,
    result: state.outcome === null ? null : computeGrade(caseFile, state),
    epilogue: state.outcome === null ? null : state.outcome === 'solved' ? epilogue : failEpilogue,

    isNew: (key) => newKeys.has(key),
    newCount: (screen) =>
      screen === 'board' ? countNew('evidence') : screen === 'interrogation' ? countNew('statement') : 0,
  };
}
