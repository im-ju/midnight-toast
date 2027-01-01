import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CaseFile } from '../../../data/schema.ts';
import type { GameState } from '../contract.ts';
import { createInitialState, GameProvider, hasSave, loadState, saveState, storageKey, useGame } from '../index.ts';
import { adoptProgress, watchState } from '../storage.ts';
import { dev, playTo, right, run, tinyCase, wrong } from './helpers.ts';

const tiny = tinyCase();
const fresh = createInitialState(tiny);
let disk: Map<string, string>;

beforeEach(() => {
  disk = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => void disk.set(k, v),
  });
});
afterEach(() => vi.unstubAllGlobals());

/** 온갖 기록이 든 상태 */
const busy = run(
  tiny,
  playTo(tiny, 'b-acc'),
  { type: 'ask', suspectId: 'x', questionId: 'q-x' },
  { type: 'present', suspectId: 'x', statementId: 'st-x', evidenceId: 'photos', itemId: 'p1' },
  { type: 'present', suspectId: 'x', statementId: 'st-x', evidenceId: 'photos', itemId: 'p2' },
  { type: 'request', secretId: 'y2' },
  { type: 'useHint' },
  { type: 'markSeen', keys: ['evidence:photos', 'statement:st-x', 'secret:y2', 'beat:b1'] },
  { type: 'selectSuspect', suspectId: 'y' },
  { type: 'setScreen', screen: 'final' },
  wrong,
);

describe('저장과 불러오기', () => {
  it('저장한 상태를 그대로 불러온다', () => {
    for (const state of [fresh, busy, run(tiny, busy, right), run(tiny, busy, wrong)]) {
      saveState(tiny, state);
      expect(loadState(tiny)).toEqual(state);
    }
  });

  it('키에 사건 id와 저장 형식 버전이 들어간다', () => {
    expect(storageKey(tiny)).toContain('tiny');
    expect(storageKey(tiny)).toContain(`v${fresh.v}`);
    expect(storageKey(tiny)).not.toBe(storageKey(dev));
  });

  it.each(['', '{', 'null', '1', '[]', '{}', '"x"'])('깨진 저장 값 %j은 버린다', (raw) => {
    disk.set(storageKey(tiny), raw);
    expect(loadState(tiny)).toEqual(fresh);
  });

  it.each<[string, object]>([
    ['버전', { v: 0 }],
    ['사건', { caseId: 'other' }],
    ['단계', { stageIndex: 9 }],
    ['장면 수', { beatCount: 9 }],
    ['플래그', { flags: [...busy.flags, 'beat:gone'] }],
    ['빠진 플래그', { flags: [] }],
    ['플래그 형식', { flags: null }],
    ['기록', { log: [{ kind: 'question', suspectId: 'x', questionId: 'gone' }] }],
    ['기록 형식', { log: [null] }],
    ['비밀', { revealedSecrets: [{ secretId: 'gone', via: 'vote' }] }],
    ['투표 수', { votesUsed: 0 }],
    ['힌트 수', { hintsUsed: '1' }],
    ['지목', { accusations: [{ culprit: 'gone', motive: 'm1', method: 'h1', wrong: ['culprit'] }] }],
    ['결말', { outcome: 'solved' }],
    ['본 항목', { seen: ['evidence:gone'] }],
    ['화면', { screen: 'gone' }],
    ['고른 용의자', { selectedSuspectId: 'gone' }],
  ])('%s이(가) 사건과 맞지 않는 저장은 버린다', (_, patch) => {
    disk.set(storageKey(tiny), JSON.stringify({ ...busy, ...patch }));
    expect(loadState(tiny)).toEqual(fresh);
  });

  it('사건 데이터에서 저장된 항목이 사라지면 새로 시작한다', () => {
    saveState(tiny, busy);
    const changed: CaseFile = tinyCase();
    changed.suspects[0].questions = [];
    expect(loadState(changed)).toEqual(createInitialState(changed));
  });

  it('localStorage가 막혀도 죽지 않는다', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    expect(loadState(tiny)).toEqual(fresh);
    expect(() => saveState(tiny, busy)).not.toThrow();
    vi.stubGlobal('localStorage', undefined);
    expect(loadState(tiny)).toEqual(fresh);
    expect(() => saveState(tiny, busy)).not.toThrow();
  });

  it('정답을 맞히기 전의 저장에는 정답 조합도 결말 글도 없다', () => {
    const { culprit, motive, method } = tiny.accusation.solution;
    const check = (state: GameState) => {
      saveState(tiny, state);
      const raw = disk.get(storageKey(tiny))!;
      expect(raw).not.toMatch(/solution|epilogue|SOLVED-TEXT|FAILED-TEXT/i);
      const saved = JSON.parse(raw) as GameState;
      for (const a of saved.accusations) {
        expect([a.culprit, a.motive, a.method]).not.toEqual([culprit, motive, method]);
      }
    };
    check(fresh);
    check(busy);
    check(run(tiny, busy, wrong));
  });
});

describe('이어하기', () => {
  it('이어서 할 수 있는 저장이 있을 때만 참이다', () => {
    expect(hasSave(tiny)).toBe(false);
    saveState(tiny, fresh);
    expect(hasSave(tiny)).toBe(true);
    disk.set(storageKey(tiny), JSON.stringify({ ...busy, stageIndex: 9 }));
    expect(hasSave(tiny)).toBe(false);
    vi.stubGlobal('localStorage', undefined);
    expect(hasSave(tiny)).toBe(false);
  });

  it('불러오기만 해서는 저장이 생기지 않는다', () => {
    loadState(tiny);
    expect(disk.size).toBe(0);
  });
});

describe('다른 탭의 저장', () => {
  const setUp = () => {
    vi.stubGlobal('window', new EventTarget());
    const seen: GameState[] = [];
    const stop = watchState(tiny, (s) => seen.push(s));
    const fire = (key: string | null) => window.dispatchEvent(Object.assign(new Event('storage'), { key }));
    return { seen, stop, fire };
  };

  it('이 사건의 저장이 바뀌면 그 상태를 알려 준다', () => {
    const { seen, fire } = setUp();
    saveState(tiny, busy);
    fire(storageKey(tiny));
    expect(seen).toEqual([busy]);
  });

  it('다른 키가 바뀌면 알리지 않는다', () => {
    const { seen, fire } = setUp();
    saveState(tiny, busy);
    fire(storageKey(dev));
    fire('other');
    expect(seen).toEqual([]);
  });

  it('저장이 지워지거나 깨지면 알리지 않는다', () => {
    const { seen, fire } = setUp();
    fire(null);
    fire(storageKey(tiny));
    disk.set(storageKey(tiny), '{');
    fire(storageKey(tiny));
    expect(seen).toEqual([]);
  });

  it('진행은 따르고, 보고 있는 화면과 고른 용의자는 남긴다', () => {
    const here = run(tiny, fresh, { type: 'setScreen', screen: 'board' }, { type: 'selectSuspect', suspectId: 'x' });
    expect(adoptProgress(here, busy)).toEqual({ ...busy, screen: 'board', selectedSuspectId: 'x' });
  });

  it('그만 보기로 하면 더 알리지 않는다', () => {
    const { seen, stop, fire } = setUp();
    saveState(tiny, busy);
    stop();
    fire(storageKey(tiny));
    expect(seen).toEqual([]);
  });
});

describe('GameProvider', () => {
  const Probe = () => {
    const { state, view } = useGame();
    return `${state.stageIndex}/${view.stageNumber}/${view.attemptsLeft}`;
  };

  it('저장된 상태에서 시작해 view를 준다', () => {
    saveState(tiny, busy);
    expect(renderToString(createElement(GameProvider, { caseFile: tiny, children: createElement(Probe) }))).toBe('2/3/1');
  });

  it('밖에서 useGame을 부르면 알려 준다', () => {
    expect(() => renderToString(createElement(Probe))).toThrow('GameProvider');
  });
});
