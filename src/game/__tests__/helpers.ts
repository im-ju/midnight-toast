import type { CaseFile } from '../../../data/schema.ts';
import devCase from '../../../data/case-dev.json' with { type: 'json' };
import type { Action, GameState } from '../contract.ts';
import { buildView, createInitialState, reduce } from '../index.ts';

export const dev = devCase as unknown as CaseFile;

/** 규칙의 경계를 보기 쉬운 작은 사건. 단계 3개: 심문 / 투표와 의뢰 / 지목 */
export function tinyCase(): CaseFile {
  const p = (text: string) => [{ type: 'p' as const, text }];
  const person = (id: string) => ({ id, name: id, role: '', portrait: '', blurb: '' });
  return {
    caseId: 'tiny',
    title: '',
    subtitle: '',
    fileNo: '',
    rules: { detectiveRequests: 2, voteCount: 1, hintLevels: 2, retryOnWrongAccusation: 1 },
    victim: person('v'),
    suspects: [
      {
        ...person('x'),
        relation: '',
        secrets: ['x1', 'x2'],
        statements: [
          { id: 'st-x', topic: '', text: '', retractedBy: 'contra:c-item' },
          { id: 'st-x-late', topic: '', text: '', requires: ['extra:late'] },
        ],
        questions: [
          { id: 'q-x', text: '', answer: p(''), grants: ['extra:asked'] },
          { id: 'q-x-locked', text: '', answer: p(''), requires: ['contra:c-item'] },
        ],
        missLines: ['a', 'b'],
      },
      {
        ...person('y'),
        relation: '',
        secrets: ['y1', 'y2'],
        statements: [{ id: 'st-y', topic: '', text: '' }],
        questions: [],
        missLines: ['a'],
      },
    ],
    map: { image: '', alt: '', locations: [{ id: 'l', name: '', x: 0, y: 0, description: '', requires: ['stage:two'] }] },
    evidence: [
      {
        id: 'photos',
        name: '',
        kind: 'photo',
        image: '',
        summary: '',
        round: 1,
        detail: [],
        items: [
          { id: 'p1', label: '', detail: [] },
          { id: 'p2', label: '', detail: [] },
          { id: 'p3', label: '', detail: [], requires: ['stage:two'] },
        ],
      },
      { id: 'late', name: '', kind: 'document', image: '', summary: '', round: 2, detail: [], requires: ['stage:two'] },
      { id: 'from-x1', name: '', kind: 'record', image: '', summary: '', round: 2, detail: [], requires: ['secret:x1'] },
    ],
    timeline: [{ id: 't', time: '', label: '', requires: ['extra:asked'] }],
    stages: [
      {
        id: 'one',
        title: '',
        kicker: '',
        objective: '',
        advanceLabel: '',
        beats: [
          { id: 'b1', type: 'narration', blocks: [] },
          { id: 'b2', type: 'interrogation', blocks: [] },
        ],
      },
      {
        id: 'two',
        title: '',
        kicker: '',
        objective: '',
        advanceLabel: '',
        beats: [
          { id: 'b3', type: 'narration', blocks: [] },
          { id: 'b-vote', type: 'vote', blocks: [] },
          { id: 'b-req', type: 'requests', blocks: [] },
        ],
      },
      {
        id: 'three',
        title: '',
        kicker: '',
        objective: '',
        advanceLabel: '',
        beats: [
          { id: 'b4', type: 'narration', blocks: [] },
          { id: 'b-acc', type: 'accusation', blocks: [] },
        ],
      },
    ],
    secrets: ['x1', 'x2', 'y1', 'y2'].map((id) => ({ id, suspectId: id[0], probe: '', title: '', result: [] })),
    contradictions: [
      {
        id: 'c-item',
        suspectId: 'x',
        statementId: 'st-x',
        accepts: [{ evidenceId: 'photos', itemId: 'p2' }],
        result: [],
        grants: ['extra:late'],
      },
      {
        id: 'c-gated',
        suspectId: 'y',
        statementId: 'st-y',
        accepts: [{ evidenceId: 'photos' }],
        requires: ['extra:asked'],
        result: [],
      },
    ],
    hints: [
      { level: 2, text: '둘' },
      { level: 1, text: '하나' },
    ],
    accusation: {
      motives: [
        { id: 'm1', label: '' },
        { id: 'm2', label: '' },
      ],
      methods: [
        { id: 'h1', label: '' },
        { id: 'h2', label: '' },
      ],
      solution: { culprit: 'x', motive: 'm1', method: 'h1' },
      wrongAxis: { culprit: '', motive: '', method: '' },
      epilogue: p('SOLVED-TEXT'),
      failEpilogue: p('FAILED-TEXT'),
    },
    grading: {
      firstTry: 70,
      retry: 45,
      perContradiction: 10,
      contradictionCap: 15,
      perHint: -5,
      ranks: [
        { id: 'S', min: 85, title: '', text: '' },
        { id: 'A', min: 70, title: '', text: '' },
        { id: 'B', min: 40, title: '', text: '' },
      ],
      failRank: { id: 'F', title: '', text: '' },
    },
  };
}

export const run = (caseFile: CaseFile, state: GameState, ...actions: Action[]) =>
  actions.reduce((s, a) => reduce(caseFile, s, a), state);

/** 이 beat를 열 때까지 진행한다. 투표가 필요하면 아직 숨은 첫 비밀에 투표한다. */
export function playTo(caseFile: CaseFile, beatId: string, state = createInitialState(caseFile)): GameState {
  let s = state;
  while (!s.flags.includes(`beat:${beatId}`)) {
    const view = buildView(caseFile, s);
    const hidden = caseFile.secrets.find((x) => !s.flags.includes(`secret:${x.id}`));
    const next = view.hasMoreBeats
      ? run(caseFile, s, { type: 'nextBeat' })
      : view.pendingAction === 'vote' && hidden
        ? run(caseFile, s, { type: 'vote', suspectId: hidden.suspectId, secretId: hidden.id })
        : run(caseFile, s, { type: 'advanceStage' });
    if (next === s) throw new Error(`${beatId}까지 갈 수 없다`);
    s = next;
  }
  return s;
}

export const right: Action = { type: 'accuse', culprit: 'x', motive: 'm1', method: 'h1' };
export const wrong: Action = { type: 'accuse', culprit: 'y', motive: 'm1', method: 'h2' };
