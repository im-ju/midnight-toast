import { describe, expect, it } from 'vitest';
import type { GameState } from '../contract.ts';
import { buildView, computeGrade, createInitialState, reduce } from '../index.ts';
import { dev, playTo, run, tinyCase } from './helpers.ts';

const tiny = tinyCase();
const start = createInitialState(tiny);

describe('buildView', () => {
  it('잠긴 항목은 넣지 않는다', () => {
    const view = buildView(tiny, start);
    expect(view.evidence.map((e) => e.id)).toEqual(['photos']);
    expect(view.evidenceItems('photos').map((i) => i.id)).toEqual(['p1', 'p2']);
    expect(view.evidenceItems('late')).toEqual([]);
    expect(view.timeline).toEqual([]);
    expect(view.locations).toEqual([]);
    expect(view.statements('x').map((s) => s.statement.id)).toEqual(['st-x']);
    expect(view.questions('x').map((q) => q.question.id)).toEqual(['q-x']);
    expect(view.shownBeats.map((b) => b.id)).toEqual(['b1']);

    const later = buildView(tiny, playTo(tiny, 'b3'));
    expect(later.evidence.map((e) => e.id)).toEqual(['photos', 'late']);
    expect(later.evidenceItems('photos')).toHaveLength(3);
    expect(later.locations).toHaveLength(1);
  });

  it('공개 전 비밀은 제목과 결과를 비우고, 공개되면 원래 글을 준다', () => {
    const before = playTo(dev, 'b6-req');
    const hidden = dev.suspects.flatMap((s) => buildView(dev, before).secrets(s.id)).filter((x) => !x.revealed);
    expect(hidden).toHaveLength(dev.secrets.length - 1);
    for (const { secret } of hidden) {
      const original = dev.secrets.find((s) => s.id === secret.id)!;
      expect(original.title).not.toBe('');
      expect(secret).toEqual({ ...original, title: '', result: [] });
    }
    const { id, suspectId } = hidden[0].secret;
    const after = buildView(dev, run(dev, before, { type: 'request', secretId: id }));
    expect(after.secrets(suspectId).find((x) => x.secret.id === id)).toEqual({
      secret: dev.secrets.find((s) => s.id === id),
      revealed: true,
      via: 'request',
    });
  });

  it('새 항목은 보이는데 열어 보지 않은 것이다', () => {
    const view = buildView(tiny, start);
    expect(view.isNew('evidence:photos')).toBe(true);
    expect(view.isNew('evidence:late')).toBe(false);
    expect((['board', 'interrogation', 'story', 'final'] as const).map(view.newCount)).toEqual([1, 2, 0, 0]);

    const seen = run(tiny, start, { type: 'markSeen', keys: ['evidence:photos', 'evidence:photos', 'evidence:late', 'x'] });
    expect(seen.seen).toEqual(['evidence:photos']);
    expect(buildView(tiny, seen).newCount('board')).toBe(0);
    expect(reduce(tiny, seen, { type: 'markSeen', keys: ['evidence:photos'] })).toBe(seen);
    expect(buildView(tiny, playTo(tiny, 'b3', seen)).newCount('board')).toBe(1);
  });

  it('결말 전에는 어느 단계에서도 result와 epilogue가 없다', () => {
    for (const beat of dev.stages.flatMap((s) => s.beats)) {
      expect(buildView(dev, playTo(dev, beat.id))).toMatchObject({ result: null, epilogue: null });
    }
  });
});

describe('computeGrade', () => {
  const attempt = { culprit: 'x', motive: 'm1', method: 'h1', wrong: [] };
  const ended = (attempts: number, found: number, hintsUsed: number, outcome: GameState['outcome'] = 'solved') =>
    computeGrade(tiny, {
      ...start,
      outcome,
      hintsUsed,
      accusations: Array.from({ length: attempts }, () => attempt),
      flags: [...start.flags, ...['contra:c-item', 'contra:c-gated'].slice(0, found)],
    });

  it.each([
    // 지목 횟수, 모순, 힌트, 점수, 등급
    [1, 2, 0, 85, 'S'], // 모순 2개 = 20점이지만 상한 15점. S의 경계와 같다
    [1, 1, 0, 80, 'A'],
    [1, 0, 0, 70, 'A'],
    [1, 0, 1, 65, 'B'],
    [2, 2, 0, 60, 'B'],
    [2, 0, 1, 40, 'B'],
    [2, 0, 2, 35, 'B'], // 어느 등급에도 못 미치면 가장 낮은 등급
  ])('지목 %i번, 모순 %i개, 힌트 %i개 → %i점 %s', (attempts, found, hints, score, rankId) => {
    expect(ended(attempts, found, hints)).toMatchObject({ score, rankId });
  });

  it('실패하면 점수와 상관없이 failRank다', () => {
    expect(ended(2, 2, 0, 'failed')).toEqual({
      score: 15,
      rankId: 'F',
      title: '',
      text: '',
      breakdown: { base: 0, contradictions: 15, hints: 0, foundContradictions: 2, hintsUsed: 0, solvedOnAttempt: null },
    });
  });
});
