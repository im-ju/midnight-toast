import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Action, GameState } from '../../../game/contract.ts';
import { playTo, right, run, tinyCase, wrong } from '../../../game/__tests__/helpers.ts';
import { buildView, createInitialState } from '../../../game/index.ts';
import { cuesBetween } from '../cues.ts';
import { effectFiles, music } from '../sounds.ts';

const tiny = tinyCase();
const start = createInitialState(tiny);
const moment = (state: GameState) => ({ state, evidenceCount: buildView(tiny, state).evidence.length });
const cues = (from: GameState, ...actions: Action[]) => cuesBetween(moment(from), moment(run(tiny, from, ...actions)));

describe('cuesBetween', () => {
  it('장면, 단계, 새 증거', () => {
    expect(cues(start, { type: 'nextBeat' })).toEqual(['page']);
    expect(cues(playTo(tiny, 'b2'), { type: 'advanceStage' })).toEqual(['stage', 'evidence']);
    const before = moment(start);
    const after = { state: run(tiny, start, { type: 'nextBeat' }), evidenceCount: before.evidenceCount + 1 };
    expect(cuesBetween(before, after)).toEqual(['evidence']);
  });

  it('질문과 모순 지적', () => {
    const present = { type: 'present', suspectId: 'x', statementId: 'st-x', evidenceId: 'photos' } as const;
    expect(cues(start, { type: 'ask', suspectId: 'x', questionId: 'q-x' })).toEqual(['question']);
    expect(cues(start, { ...present, itemId: 'p2' })).toEqual(['success']);
    expect(cues(start, { ...present, itemId: 'p1' })).toEqual(['miss']);
  });

  it('투표, 의뢰, 힌트', () => {
    expect(cues(playTo(tiny, 'b-vote'), { type: 'vote', suspectId: 'x', secretId: 'x1' })).toEqual(['seal', 'evidence']);
    expect(cues(playTo(tiny, 'b-req'), { type: 'request', secretId: 'y2' })).toEqual(['seal']);
    expect(cues(start, { type: 'useHint' })).toEqual(['hint']);
  });

  it('지목과 결말', () => {
    const ready = playTo(tiny, 'b-acc');
    expect(cues(ready, right)).toEqual(['accuse', 'endingSolved']);
    expect(cues(ready, wrong)).toEqual(['accuse', 'miss']);
    expect(cues(run(tiny, ready, wrong), wrong)).toEqual(['accuse', 'endingFailed']);
  });

  it('화면 이동, 읽음 표시, 허용되지 않은 행동, 처음부터 다시는 소리가 없다', () => {
    expect(cues(start, { type: 'setScreen', screen: 'board' })).toEqual([]);
    expect(cues(start, { type: 'markSeen', keys: ['evidence:photos'] })).toEqual([]);
    expect(cues(start, right)).toEqual([]);
    expect(cues(run(tiny, playTo(tiny, 'b-acc'), wrong, wrong), { type: 'reset' })).toEqual([]);
  });
});

it('표에 적은 소리 파일이 모두 있다', () => {
  for (const file of [...Object.values(effectFiles), music.file]) expect(existsSync(resolve(file)), file).toBe(true);
});
