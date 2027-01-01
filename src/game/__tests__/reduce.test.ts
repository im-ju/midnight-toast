import { describe, expect, it } from 'vitest';
import type { Action } from '../contract.ts';
import { buildView, createInitialState, reduce } from '../index.ts';
import { dev, playTo, right, run, tinyCase, wrong } from './helpers.ts';

const tiny = tinyCase();
const start = createInitialState(tiny);

describe('진행', () => {
  it('첫 단계의 첫 beat가 열린 채 시작한다', () => {
    expect(start).toMatchObject({ stageIndex: 0, beatCount: 1, flags: ['stage:one', 'beat:b1'], outcome: null });
  });

  it('beat를 다 열어야 다음 단계로 간다', () => {
    expect(reduce(tiny, start, { type: 'advanceStage' })).toBe(start);
    const opened = run(tiny, start, { type: 'nextBeat' });
    expect(opened.flags).toContain('beat:b2');
    expect(reduce(tiny, opened, { type: 'nextBeat' })).toBe(opened);
    const next = run(tiny, opened, { type: 'advanceStage' });
    expect(next).toMatchObject({ stageIndex: 1, beatCount: 1 });
    expect(next.flags.slice(-2)).toEqual(['stage:two', 'beat:b3']);
  });

  it('더미 사건을 처음부터 마지막 단계까지 진행해 정답을 맞힌다', () => {
    const last = playTo(dev, 'b7-acc');
    const view = buildView(dev, last);
    expect(view).toMatchObject({ stageNumber: dev.stages.length, isLastStage: true, canAdvance: false, canAccuse: true });
    expect(view.pastStages).toHaveLength(dev.stages.length - 1);
    expect(reduce(dev, last, { type: 'advanceStage' })).toBe(last);
    for (const beat of dev.stages.flatMap((s) => s.beats)) expect(last.flags).toContain(`beat:${beat.id}`);
    const end = run(dev, last, { type: 'accuse', ...dev.accusation.solution });
    expect(end.outcome).toBe('solved');
    expect(buildView(dev, end).epilogue).toBe(dev.accusation.epilogue);
  });

  it('투표를 마쳐야 다음 단계로 간다', () => {
    const before = playTo(tiny, 'b-req');
    expect(buildView(tiny, before)).toMatchObject({ pendingAction: 'vote', canAdvance: false, canVote: true });
    expect(reduce(tiny, before, { type: 'advanceStage' })).toBe(before);
    const voted = run(tiny, before, { type: 'vote', suspectId: 'x', secretId: 'x1' });
    expect(buildView(tiny, voted)).toMatchObject({ pendingAction: null, canAdvance: true, canVote: false });
    expect(run(tiny, voted, { type: 'advanceStage' }).stageIndex).toBe(2);
  });

  it('의뢰로 모든 비밀이 이미 공개됐으면 투표가 진행을 막지 않는다', () => {
    const c = tinyCase();
    c.rules.detectiveRequests = 4;
    const s = run(
      c,
      playTo(c, 'b-req'),
      ...c.secrets.map((x): Action => ({ type: 'request', secretId: x.id })),
    );
    expect(buildView(c, s)).toMatchObject({ canVote: false, pendingAction: null, canAdvance: true });
  });
});

describe('심문', () => {
  it('질문은 한 번만 기록하고 grants를 준다', () => {
    const ask: Action = { type: 'ask', suspectId: 'x', questionId: 'q-x' };
    const asked = run(tiny, start, ask);
    expect(asked.flags.slice(-2)).toEqual(['asked:q-x', 'extra:asked']);
    expect(asked.log).toEqual([{ kind: 'question', suspectId: 'x', questionId: 'q-x' }]);
    expect(reduce(tiny, asked, ask)).toBe(asked);
  });

  it('잠긴 질문이나 다른 사람의 질문은 할 수 없다', () => {
    expect(reduce(tiny, start, { type: 'ask', suspectId: 'x', questionId: 'q-x-locked' })).toBe(start);
    expect(reduce(tiny, start, { type: 'ask', suspectId: 'y', questionId: 'q-x' })).toBe(start);
  });

  const present = (evidenceId: string, itemId?: string): Action => ({
    type: 'present',
    suspectId: 'x',
    statementId: 'st-x',
    evidenceId,
    itemId,
  });

  it('모순을 찾으면 진술이 번복되고, 다시 제시하면 아무 일도 없다', () => {
    const hit = run(tiny, start, present('photos', 'p2'));
    expect(hit.flags.slice(-2)).toEqual(['contra:c-item', 'extra:late']);
    expect(hit.log.at(-1)).toEqual({ kind: 'contradiction', suspectId: 'x', statementId: 'st-x', contradictionId: 'c-item' });
    expect(hit.missCount).toBe(0);
    const view = buildView(tiny, hit);
    expect(view.foundContradictions).toBe(1);
    expect(view.statements('x').map((s) => [s.statement.id, s.retracted])).toEqual([
      ['st-x', true],
      ['st-x-late', false],
    ]);
    expect(reduce(tiny, hit, present('photos', 'p2'))).toBe(hit);
  });

  it('틀리면 missCount가 늘고 missLines가 인물별로 차례로 돈다', () => {
    const other: Action = { type: 'present', suspectId: 'y', statementId: 'st-y', evidenceId: 'photos' };
    const s = run(tiny, start, present('photos', 'p1'), other, present('photos'), present('photos', 'p1'));
    expect(s.missCount).toBe(4);
    expect(s.log.map((e) => e.kind === 'miss' && [e.suspectId, e.lineIndex])).toEqual([
      ['x', 0],
      ['y', 0],
      ['x', 1],
      ['x', 0],
    ]);
    expect(s.flags).toEqual(start.flags);
  });

  it('requires가 차기 전에는 틀린 것으로 치고, 차면 찾는다', () => {
    const gated: Action = { type: 'present', suspectId: 'y', statementId: 'st-y', evidenceId: 'photos', itemId: 'p1' };
    const early = run(tiny, start, gated);
    expect(early.missCount).toBe(1);
    const later = run(tiny, early, { type: 'ask', suspectId: 'x', questionId: 'q-x' }, gated);
    expect(later.flags).toContain('contra:c-gated');
    expect(later.missCount).toBe(1);
  });

  it('보이지 않는 진술, 증거, 세부 항목으로는 제시할 수 없다', () => {
    expect(reduce(tiny, start, present('late'))).toBe(start);
    expect(reduce(tiny, start, present('photos', 'p3'))).toBe(start);
    expect(reduce(tiny, start, present('photos', 'none'))).toBe(start);
    expect(reduce(tiny, start, { ...present('photos'), statementId: 'st-x-late' } as Action)).toBe(start);
    expect(reduce(tiny, start, { ...present('photos', 'p2'), suspectId: 'y' } as Action)).toBe(start);
  });
});

describe('투표와 의뢰', () => {
  it('beat를 열기 전에는 할 수 없다', () => {
    const s = playTo(tiny, 'b3');
    expect(reduce(tiny, s, { type: 'vote', suspectId: 'x', secretId: 'x1' })).toBe(s);
    expect(reduce(tiny, s, { type: 'request', secretId: 'x1' })).toBe(s);
  });

  it('투표는 그 용의자의 비밀에만, 정한 횟수만큼 한다', () => {
    const s = playTo(tiny, 'b-vote');
    expect(reduce(tiny, s, { type: 'vote', suspectId: 'x', secretId: 'y1' })).toBe(s);
    const voted = run(tiny, s, { type: 'vote', suspectId: 'x', secretId: 'x1' });
    expect(voted.revealedSecrets).toEqual([{ secretId: 'x1', via: 'vote' }]);
    expect(buildView(tiny, voted).evidence.map((e) => e.id)).toContain('from-x1');
    expect(reduce(tiny, voted, { type: 'vote', suspectId: 'y', secretId: 'y1' })).toBe(voted);
  });

  it('의뢰는 공개되지 않은 비밀에만, 정한 횟수만큼 한다', () => {
    const s = run(tiny, playTo(tiny, 'b-req'), { type: 'vote', suspectId: 'x', secretId: 'x1' });
    expect(reduce(tiny, s, { type: 'request', secretId: 'x1' })).toBe(s);
    const used = run(tiny, s, { type: 'request', secretId: 'x2' }, { type: 'request', secretId: 'y1' });
    expect(buildView(tiny, used)).toMatchObject({ requestsLeft: 0, canRequest: false });
    expect(reduce(tiny, used, { type: 'request', secretId: 'y2' })).toBe(used);
    expect(buildView(tiny, used).secrets('x').map((x) => [x.secret.id, x.revealed, x.via])).toEqual([
      ['x1', true, 'vote'],
      ['x2', true, 'request'],
    ]);
  });
});

describe('힌트', () => {
  it('낮은 단계부터 하나씩 열고, 다 열면 멈춘다', () => {
    const one = run(tiny, start, { type: 'useHint' });
    expect(buildView(tiny, one).hintsShown.map((h) => h.level)).toEqual([1]);
    const two = run(tiny, one, { type: 'useHint' });
    expect(buildView(tiny, two).hintsShown.map((h) => h.level)).toEqual([1, 2]);
    expect(buildView(tiny, two).hasMoreHints).toBe(false);
    expect(reduce(tiny, two, { type: 'useHint' })).toBe(two);
  });
});

describe('지목', () => {
  const ready = playTo(tiny, 'b-acc');

  it('accusation beat를 열기 전이나 없는 선택지로는 지목할 수 없다', () => {
    const early = playTo(tiny, 'b4');
    expect(reduce(tiny, early, right)).toBe(early);
    expect(reduce(tiny, ready, { type: 'accuse', culprit: 'v', motive: 'm1', method: 'h1' })).toBe(ready);
    expect(reduce(tiny, ready, { type: 'accuse', culprit: 'x', motive: '', method: 'h1' })).toBe(ready);
  });

  it('첫 지목에 맞힌다', () => {
    const s = run(tiny, ready, right);
    expect(s.outcome).toBe('solved');
    expect(buildView(tiny, s).result?.breakdown).toMatchObject({ base: 70, solvedOnAttempt: 1 });
  });

  it('틀리면 틀린 축만 알리고, 재시도에서 맞힌다', () => {
    const missed = run(tiny, ready, wrong);
    expect(missed.outcome).toBeNull();
    const view = buildView(tiny, missed);
    expect(view).toMatchObject({ attemptsLeft: 1, canAccuse: true, result: null, epilogue: null });
    expect(view.lastAttempt?.wrong).toEqual(['culprit', 'method']);
    const s = run(tiny, missed, right);
    expect(s.outcome).toBe('solved');
    expect(buildView(tiny, s).result?.breakdown).toMatchObject({ base: 45, solvedOnAttempt: 2 });
  });

  it('두 번 틀리면 실패하고 실패 결말만 준다', () => {
    const s = run(tiny, ready, wrong, wrong);
    expect(s.outcome).toBe('failed');
    const view = buildView(tiny, s);
    expect(view).toMatchObject({ attemptsLeft: 0, canAccuse: false });
    expect(view.epilogue).toBe(tiny.accusation.failEpilogue);
    expect(view.result?.rankId).toBe('F');
  });

  it('결말 뒤에는 보기와 처음부터 다시 하기만 된다', () => {
    const end = run(tiny, ready, right);
    const blocked: Action[] = [
      { type: 'nextBeat' },
      { type: 'advanceStage' },
      { type: 'ask', suspectId: 'x', questionId: 'q-x' },
      { type: 'present', suspectId: 'x', statementId: 'st-x', evidenceId: 'photos', itemId: 'p2' },
      { type: 'vote', suspectId: 'y', secretId: 'y1' },
      { type: 'request', secretId: 'y1' },
      { type: 'useHint' },
      wrong,
    ];
    for (const action of blocked) expect(reduce(tiny, end, action), action.type).toBe(end);
    expect(buildView(tiny, end)).toMatchObject({ canRequest: false, canVote: false, canAccuse: false, hasMoreHints: false });
    expect(run(tiny, end, { type: 'setScreen', screen: 'board' }).screen).toBe('board');
    expect(run(tiny, end, { type: 'selectSuspect', suspectId: 'y' }).selectedSuspectId).toBe('y');
    expect(run(tiny, end, { type: 'reset' })).toEqual(start);
  });
});
