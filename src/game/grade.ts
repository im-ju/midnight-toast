import type { CaseFile } from '../../data/schema.ts';
import type { GameState, GradeResult } from './contract.ts';

export const countContradictions = (caseFile: CaseFile, state: GameState) =>
  caseFile.contradictions.filter((c) => state.flags.includes(`contra:${c.id}`)).length;

export function computeGrade(caseFile: CaseFile, state: GameState): GradeResult {
  const { grading } = caseFile;
  const solvedOnAttempt = state.outcome === 'solved' ? state.accusations.length : null;
  const foundContradictions = countContradictions(caseFile, state);

  const base = solvedOnAttempt === null ? 0 : solvedOnAttempt === 1 ? grading.firstTry : grading.retry;
  const contradictions = Math.min(foundContradictions * grading.perContradiction, grading.contradictionCap);
  // 0 × 음수는 -0이라서 0으로 바꾼다.
  const hints = state.hintsUsed * grading.perHint || 0;
  const score = base + contradictions + hints;

  const earned = grading.ranks.find((r) => score >= r.min) ?? grading.ranks.at(-1);
  const rank = solvedOnAttempt === null || !earned ? grading.failRank : earned;
  return {
    score,
    rankId: rank.id,
    title: rank.title,
    text: rank.text,
    breakdown: { base, contradictions, hints, foundContradictions, hintsUsed: state.hintsUsed, solvedOnAttempt },
  };
}
