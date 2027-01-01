/**
 * 화면 없이 글자로 게임을 한다. 플레이어가 화면에서 볼 수 있는 것만 출력한다.
 *   node scripts/play-cli.ts <사건.json> <저장파일.json> <명령> [인자...]
 *   node scripts/play-cli.ts help
 *
 * 잠길 수 있는 것(증거, 진술, 질문, 비밀, 결말)은 view에서만 읽는다.
 * 사건 파일에서 직접 읽는 것은 화면도 직접 읽는 것뿐이다:
 * 표지, 인물 소개, 지도 번호, 단계 이름, 지난 문답에 남은 지적 결과, 지목 선택지.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Beat, Block, CaseFile, Evidence, Person } from '../data/schema.ts';
import type { Action, Axis, GameState, GameView, LogEntry } from '../src/game/contract.ts';
import { createInitialState, reduce } from '../src/game/reduce.ts';
import { buildView } from '../src/game/view.ts';

const HELP = `사용법: node scripts/play-cli.ts <사건.json> <저장파일.json> <명령> [인자...]
저장파일이 없으면 새 게임이다. 처음부터 다시 하려면 새 저장파일 이름을 쓴다.

중요: 사건 파일(<사건.json>)을 직접 열지 말 것. 정답과 잠긴 내용이 모두 들어 있다.

  look                      지금 단계, 연 장면, 할 수 있는 일
  next                      다음 장면
  advance                   다음 단계
  past [단계 번호]          지난 단계 다시 보기
  board                     인물, 증거 목록, 시간표, 지도
  evidence <증거 id>        증거 상세와 세부 항목
  suspect <용의자 id>       진술, 할 수 있는 질문, 지난 문답
  ask <용의자 id> <질문 id>
  present <용의자 id> <진술 id> <증거 id> [세부 항목 id]   모순 지적
  secrets                   용의자별 조사 방법과 드러난 비밀
  vote <용의자 id> <비밀 id>
  request <비밀 id>         탐정 의뢰
  hint                      힌트 하나 열기 (등급이 내려간다)
  options                   지목 선택지
  accuse <범인 id> <동기 id> <수법 id>
  status                    남은 투표, 의뢰, 힌트, 시도, 찾은 모순 수
  log                       지금까지 한 명령`;

/** 사용자에게 그대로 보여 줘도 되는 오류 */
class Fail extends Error {}
const fail = (message: string): never => {
  throw new Fail(message);
};

interface Save {
  state: GameState;
  commands: string[];
}

const AXES: Axis[] = ['culprit', 'motive', 'method'];
const AXIS_NAME: Record<Axis, string> = { culprit: '범인', motive: '동기', method: '수법' };

let c: CaseFile;
let state: GameState;
let view: GameView;

const say = (line = '') => console.log(line);
const head = (title: string) => say(`\n## ${title}`);
const indent = (text: string, pad = '  ') => text.replaceAll('\n', `\n${pad}`);

const nameOf = (who: string) => [c.victim, ...c.suspects].find((p) => p.id === who)?.name ?? who;
const ageRole = (p: Person) => (p.age === undefined ? p.role : `${p.age}세 · ${p.role}`);

function blocks(list: Block[], pad = '  ') {
  const out = (line: string) => say(pad + indent(line, pad));
  for (const b of list) {
    switch (b.type) {
      case 'p':
        out(b.text);
        break;
      case 'note':
        out(`(메모) ${b.text}`);
        break;
      case 'quote':
        out(`${nameOf(b.speaker)}: “${b.text}”`);
        break;
      case 'chat':
        if (b.title) out(`[대화] ${b.title}`);
        for (const m of b.messages) out(`  ${nameOf(m.from)}${m.time ? ` (${m.time})` : ''}: ${m.text}`);
        break;
      case 'kv':
        for (const [k, v] of b.rows) out(`${k}: ${v}`);
        break;
      case 'list':
        for (const item of b.items) out(`- ${item}`);
        break;
      case 'table':
        out(`| ${b.head.join(' | ')} |`);
        for (const row of b.rows) out(`| ${row.join(' | ')} |`);
        break;
      case 'image':
        out(`[그림] ${b.alt}${b.caption ? ` — ${b.caption}` : ''}`);
        break;
    }
  }
}

const fresh = (key: string) => (view.isNew(key) ? ' [새]' : '');
const evidenceLine = (e: Evidence) => say(`  ${e.id}  ${e.name}${fresh(`evidence:${e.id}`)} — ${e.summary}`);

const suspectOf = (id: string | undefined) =>
  c.suspects.find((s) => s.id === id) ??
  fail(`용의자 id를 확인하세요: ${c.suspects.map((s) => `${s.id}(${s.name})`).join(', ')}`);

const evidenceOf = (id: string | undefined) =>
  view.evidence.find((e) => e.id === id) ?? fail(`보이는 증거에 없는 id입니다: ${id ?? '(없음)'} (board로 목록 확인)`);

/** 규칙대로 상태를 바꾼다. 허용되지 않는 행동이면 false. */
function act(action: Action): boolean {
  const next = reduce(c, state, action);
  if (next === state) return false;
  state = next;
  view = buildView(c, state);
  return true;
}

/** 행동 전후를 견주어, 화면에 '새' 표시가 붙을 것을 알린다. */
function announce(run: () => void) {
  const evidenceIds = () => view.evidence.map((e) => e.id);
  const statementIds = () => c.suspects.flatMap((s) => view.statements(s.id).map((x) => `${s.id} ${x.statement.id}`));
  const before = { e: new Set(evidenceIds()), s: new Set(statementIds()) };
  run();
  const newEvidence = view.evidence.filter((e) => !before.e.has(e.id));
  const newStatements = statementIds().filter((x) => !before.s.has(x));
  if (newEvidence.length) {
    head('새 증거');
    newEvidence.forEach(evidenceLine);
  }
  if (newStatements.length) {
    head('새 진술 (suspect <용의자 id>로 확인)');
    for (const x of newStatements) say(`  ${nameOf(x.split(' ')[0])}: 진술 ${x.split(' ')[1]}`);
  }
}

function showSecret(suspectId: string, x: ReturnType<GameView['secrets']>[number]) {
  if (!x.revealed) {
    say(`  ${x.secret.id}  ${x.secret.probe} (아직 모름)`);
    return;
  }
  say(`  ${x.secret.id}  ${x.secret.probe} — ${x.via === 'vote' ? '투표' : '의뢰'}로 공개: ${x.secret.title}`);
  blocks(x.secret.result, '      ');
  const added = view.evidence.find((e) => e.id === x.secret.evidenceId);
  if (added) say(`      (추가된 증거: ${added.id} ${added.name} / ${nameOf(suspectId)})`);
}

const secretsVia = (via: 'vote' | 'request') =>
  c.suspects.forEach((s) =>
    view
      .secrets(s.id)
      .filter((x) => x.revealed && x.via === via)
      .forEach((x) => showSecret(s.id, x)),
  );

function showBeat(beat: Beat, past: boolean) {
  const title = 'title' in beat && beat.title ? ` — ${beat.title}` : '';
  const kind: Record<Beat['type'], string> = {
    narration: '이야기',
    call: '전화',
    intro: '자기소개',
    evidence: '증거 공개',
    confession: '고백',
    vote: '투표',
    requests: '탐정 의뢰',
    interrogation: '심문',
    accusation: '지목',
  };
  say(`\n[${kind[beat.type]}]${title}`);
  if (beat.type === 'call') say(`  ${beat.caller}에게서 걸려 온 전화`);
  if (beat.type === 'intro' || beat.type === 'confession') {
    const s = c.suspects.find((x) => x.id === beat.suspectId);
    if (s) say(`  ${s.name} (${s.id}) · ${ageRole(s)} · ${s.relation}`);
  }
  blocks(beat.blocks);
  if (beat.type === 'evidence' || beat.type === 'confession') {
    for (const id of beat.evidenceIds ?? []) {
      const e = view.evidence.find((x) => x.id === id);
      if (e) evidenceLine(e);
    }
  }
  if (beat.type === 'vote') secretsVia('vote');
  if (beat.type === 'requests' && past) secretsVia('request');
}

function todo(): string[] {
  if (view.result) return ['결말이 났습니다. status, past, board로 다시 볼 수 있습니다.'];
  const list: string[] = [];
  if (view.hasMoreBeats) list.push('next — 다음 장면');
  if (view.canVote) list.push(`vote <용의자 id> <비밀 id> — 남은 투표 ${view.votesLeft}회 (secrets로 확인)`);
  if (view.canRequest) list.push(`request <비밀 id> — 남은 의뢰 ${view.requestsLeft}회 (secrets로 확인)`);
  if (view.canAdvance) list.push(`advance — ${view.stage.advanceLabel}`);
  if (!view.hasMoreBeats && view.pendingAction === 'vote') list.push('다음 단계로 가려면 먼저 투표해야 합니다.');
  if (view.canAccuse) list.push(`options, accuse — 남은 시도 ${view.attemptsLeft}번`);
  list.push('board, suspect <id> — 증거를 살피고 심문');
  if (view.hasMoreHints) list.push('hint — 힌트 열기');
  return list;
}

function showResult() {
  const { result, epilogue } = view;
  if (!result || !epilogue) return;
  head(state.outcome === 'solved' ? '사건 해결' : '사건 미해결');
  blocks(epilogue);
  head(`수사 등급 ${result.rankId} — ${result.title}`);
  say(`  ${result.text}`);
  const b = result.breakdown;
  say(`  지목 점수 ${b.base}점 (${b.solvedOnAttempt === null ? '성공하지 못함' : `${b.solvedOnAttempt}번째 지목에서 성공`})`);
  say(`  찾은 모순 ${b.foundContradictions}개 ${b.contradictions}점 / 사용한 힌트 ${b.hintsUsed}개 ${b.hints}점 / 합계 ${result.score}점`);
}

function look() {
  say(`# ${c.title} — ${c.subtitle} (사건 파일 ${c.fileNo})`);
  head(`${view.stageNumber} / ${view.stageCount} 단계 · ${view.stage.kicker} · ${view.stage.title}`);
  say(`  목표: ${view.stage.objective}`);
  view.shownBeats.forEach((b) => showBeat(b, false));
  if (view.hintsShown.length) {
    head('연 힌트');
    for (const h of view.hintsShown) say(`  ${h.level}. ${h.text}`);
  }
  showResult();
  head('할 수 있는 일');
  for (const x of todo()) say(`  ${x}`);
}

function past(n: string | undefined) {
  if (view.pastStages.length === 0) return say('지난 단계가 없습니다.');
  if (n === undefined) {
    view.pastStages.forEach((p, i) => say(`  ${i + 1}. ${p.stage.kicker} · ${p.stage.title}`));
    return say('past <번호>로 다시 봅니다.');
  }
  const found = view.pastStages[Number(n) - 1] ?? fail(`지난 단계 번호는 1~${view.pastStages.length}입니다.`);
  say(`# ${found.stage.kicker} · ${found.stage.title}`);
  found.beats.forEach((b) => showBeat(b, true));
}

function board() {
  head('인물');
  for (const s of c.suspects) {
    const retracted = view.statements(s.id).filter((x) => x.retracted).length;
    const revealed = view.secrets(s.id).filter((x) => x.revealed).length;
    say(
      `  ${s.id}  ${s.name} · ${ageRole(s)} — ${s.blurb}` +
        (retracted ? ` [번복된 진술 ${retracted}]` : '') +
        (revealed ? ` [드러난 비밀 ${revealed}]` : ''),
    );
  }
  say(`  (피해자) ${c.victim.name} · ${ageRole(c.victim)} — ${c.victim.blurb}`);

  head('증거 (evidence <id>로 상세)');
  if (view.evidence.length === 0) say('  아직 모은 증거가 없습니다.');
  for (const e of [...view.evidence].sort((a, b) => a.round - b.round)) {
    say(`  ${e.id}  [${c.stages[e.round - 1]?.kicker ?? ''}] ${e.name}${fresh(`evidence:${e.id}`)} — ${e.summary}`);
  }

  head('시간표');
  if (view.timeline.length === 0) say('  아직 확인된 시각이 없습니다.');
  for (const t of view.timeline) {
    const place = view.locations.find((l) => l.id === t.locationId)?.name;
    say(`  ${t.time}  ${t.label}${t.uncertain ? ' (미확정)' : ''}${place ? ` @ ${place}` : ''}`);
    if (t.detail) say(`      ${indent(t.detail, '      ')}`);
  }

  head(`현장 지도 — ${c.map.alt}`);
  for (const l of view.locations) {
    const number = c.map.locations.findIndex((x) => x.id === l.id) + 1;
    say(`  ${number}. ${l.name} (가로 ${l.x}%, 세로 ${l.y}%) — ${l.description}`);
    const here = view.evidence.filter((e) => e.locationId === l.id);
    if (here.length) say(`      이 위치의 증거: ${here.map((e) => `${e.id} ${e.name}`).join(', ')}`);
  }
}

function showEvidence(id: string | undefined) {
  const e = evidenceOf(id);
  say(`# ${e.id}  ${e.name}${fresh(`evidence:${e.id}`)}`);
  say(`  ${e.summary}`);
  blocks(e.detail);
  const items = view.evidenceItems(e.id);
  if (items.length) {
    head(`세부 항목 ${items.length}개 (present에는 세부 항목 id까지 적는다)`);
    for (const item of items) {
      say(`  ${item.id}  ${item.label}${item.time ? ` (${item.time})` : ''}`);
      blocks(item.detail, '      ');
    }
  }
  act({ type: 'markSeen', keys: [`evidence:${e.id}`] });
}

function showLog(suspectId: string, entry: LogEntry) {
  if (entry.kind === 'question') {
    const q = view.questions(suspectId).find((x) => x.question.id === entry.questionId)?.question;
    if (!q) return;
    say(`\n  Q. ${q.text}`);
    blocks(q.answer, '     ');
    return;
  }
  const statement = view.statements(suspectId).find((x) => x.statement.id === entry.statementId)?.statement;
  say(`\n  ${entry.kind === 'miss' ? '통하지 않았습니다' : '모순을 지적했습니다'}`);
  if (statement) say(`     진술: “${statement.text}”`);
  if (entry.kind === 'miss') {
    const e = view.evidence.find((x) => x.id === entry.evidenceId);
    const item = view.evidenceItems(entry.evidenceId).find((x) => x.id === entry.itemId);
    if (e) say(`     제시한 증거: ${e.name}${item ? ` · ${item.label}` : ''}`);
    const suspect = suspectOf(suspectId);
    blocks([{ type: 'quote', speaker: suspect.id, text: suspect.missLines[entry.lineIndex] }], '     ');
  } else {
    blocks(c.contradictions.find((x) => x.id === entry.contradictionId)?.result ?? [], '     ');
  }
}

function showSuspect(id: string | undefined) {
  const s = suspectOf(id);
  act({ type: 'selectSuspect', suspectId: s.id });
  say(`# ${s.id}  ${s.name} · ${ageRole(s)} · ${s.relation}`);
  say(`  ${s.blurb}`);

  head('진술');
  const statements = view.statements(s.id);
  if (statements.length === 0) say('  아직 들은 진술이 없습니다.');
  for (const { statement, retracted } of statements) {
    const mark = retracted ? ' [번복됨]' : fresh(`statement:${statement.id}`);
    say(`  ${statement.id}  [${statement.topic}]${mark} ${statement.text}`);
  }

  head('질문');
  const questions = view.questions(s.id);
  if (questions.length === 0) say('  지금 할 수 있는 질문이 없습니다.');
  for (const { question, asked } of questions) {
    say(`  ${question.id}  ${question.text}${asked ? ' (물어봄)' : ''}`);
  }

  head('지난 문답');
  const log = view.suspectLog(s.id);
  if (log.length === 0) say('  없음');
  for (const entry of log) showLog(s.id, entry);
  act({ type: 'markSeen', keys: statements.map((x) => `statement:${x.statement.id}`) });
}

function ask(suspectId: string | undefined, questionId: string | undefined) {
  const s = suspectOf(suspectId);
  const found = view.questions(s.id).find((x) => x.question.id === questionId);
  if (!found) fail(`지금 할 수 있는 질문이 아닙니다: ${questionId ?? '(없음)'} (suspect ${s.id}로 확인)`);
  if (found!.asked) return showLog(s.id, { kind: 'question', suspectId: s.id, questionId: questionId! });
  announce(() => {
    if (!act({ type: 'ask', suspectId: s.id, questionId: questionId! })) fail('지금은 질문할 수 없습니다.');
    showLog(s.id, state.log.at(-1)!);
  });
}

function present([suspectId, statementId, evidenceId, itemId]: string[]) {
  const s = suspectOf(suspectId);
  if (view.result) fail('결말이 난 뒤에는 지적할 수 없습니다.');
  const found = view.statements(s.id).find((x) => x.statement.id === statementId);
  if (!found) fail(`보이는 진술에 없는 id입니다: ${statementId ?? '(없음)'} (suspect ${s.id}로 확인)`);
  if (found!.retracted) fail('이미 번복된 진술에는 지적할 수 없습니다.');
  const e = evidenceOf(evidenceId);
  const items = view.evidenceItems(e.id);
  if (items.length && !items.some((i) => i.id === itemId)) {
    fail(`이 증거는 세부 항목까지 골라야 합니다: ${items.map((i) => `${i.id}(${i.label})`).join(', ')}`);
  }
  if (!items.length && itemId !== undefined) fail('이 증거에는 고를 세부 항목이 없습니다.');
  announce(() => {
    if (!act({ type: 'present', suspectId: s.id, statementId: statementId!, evidenceId: e.id, itemId })) {
      return say('이미 지적한 모순입니다.');
    }
    showLog(s.id, state.log.at(-1)!);
  });
}

function secrets() {
  for (const s of c.suspects) {
    head(`${s.name} (${s.id})`);
    for (const x of view.secrets(s.id)) showSecret(s.id, x);
  }
  say(`\n남은 투표 ${view.votesLeft}회${view.canVote ? '' : ' (지금은 할 수 없음)'}, 남은 의뢰 ${view.requestsLeft}회${view.canRequest ? '' : ' (지금은 할 수 없음)'}`);
}

function reveal(action: Extract<Action, { type: 'vote' | 'request' }>) {
  announce(() => {
    if (!act(action)) {
      fail(
        action.type === 'vote'
          ? '투표할 수 없습니다. 지금 투표할 때인지, 용의자와 비밀 id가 맞는지, 이미 공개된 비밀인지 secrets로 확인하세요.'
          : '의뢰할 수 없습니다. 지금 의뢰할 때인지, 비밀 id가 맞는지, 이미 공개된 비밀인지 secrets로 확인하세요.',
      );
    }
    const owner = c.suspects.find((s) => view.secrets(s.id).some((x) => x.secret.id === action.secretId))!;
    head(`${owner.name}의 비밀`);
    showSecret(owner.id, view.secrets(owner.id).find((x) => x.secret.id === action.secretId)!);
  });
}

function hint() {
  if (!view.hasMoreHints || !act({ type: 'useHint' })) return fail('더 열 수 있는 힌트가 없습니다.');
  const h = view.hintsShown.at(-1)!;
  say(`힌트 ${h.level}: ${h.text}`);
}

const choices = (): Record<Axis, { id: string; label: string }[]> => ({
  culprit: c.suspects.map((s) => ({ id: s.id, label: s.name })),
  motive: c.accusation.motives,
  method: c.accusation.methods,
});

function options() {
  if (!view.canAccuse) fail(view.result ? '이미 결말이 났습니다.' : '아직 지목할 수 없습니다.');
  const all = choices();
  for (const axis of AXES) {
    head(AXIS_NAME[axis]);
    for (const o of all[axis]) say(`  ${o.id}  ${o.label}`);
  }
  say(`\n남은 시도 ${view.attemptsLeft}번`);
}

function accuse([culprit, motive, method]: string[]) {
  if (!view.canAccuse) fail(view.result ? '이미 결말이 났습니다.' : '아직 지목할 수 없습니다.');
  if (!act({ type: 'accuse', culprit, motive, method })) fail('선택지에 없는 id입니다. options로 확인하세요.');
  const last = view.lastAttempt!;
  if (last.wrong.length) {
    head('지목이 빗나갔습니다');
    for (const axis of AXES) {
      say(`  ${AXIS_NAME[axis]}: ${last.wrong.includes(axis) ? `틀림 — ${c.accusation.wrongAxis[axis]}` : '맞음'}`);
    }
  }
  if (view.result) showResult();
  else say(`\n남은 시도 ${view.attemptsLeft}번`);
}

function status() {
  say(`단계 ${view.stageNumber} / ${view.stageCount} · ${view.stage.title}`);
  say(`남은 투표 ${view.votesLeft}회, 남은 의뢰 ${view.requestsLeft}회`);
  say(`연 힌트 ${view.hintsShown.length}개${view.hasMoreHints ? ' (더 열 수 있음)' : ''}`);
  say(`남은 지목 시도 ${view.attemptsLeft}번`);
  say(`찾은 모순 ${view.foundContradictions}개`);
  if (view.result) say(state.outcome === 'solved' ? '결말: 사건 해결' : '결말: 사건 미해결');
}

const commands: Record<string, (args: string[]) => void> = {
  look,
  next: () => {
    announce(() => {
      if (!act({ type: 'nextBeat' })) fail('이 단계에서 더 열 장면이 없습니다.');
      showBeat(view.shownBeats.at(-1)!, false);
    });
    head('할 수 있는 일');
    for (const x of todo()) say(`  ${x}`);
  },
  advance: () => {
    const unused = view.stage.beats.some((b) => b.type === 'requests') ? view.requestsLeft : 0;
    announce(() => {
      if (!act({ type: 'advanceStage' })) {
        fail(
          view.pendingAction === 'vote' && !view.hasMoreBeats
            ? '다음 단계로 가려면 먼저 투표해야 합니다.'
            : view.hasMoreBeats
              ? '아직 볼 장면이 남았습니다 (next).'
              : '다음 단계가 없습니다.',
        );
      }
      if (unused) say(`(남은 탐정 의뢰 ${unused}회는 최종 지목 전까지 쓸 수 있습니다.)`);
      look();
    });
  },
  past: ([n]) => past(n),
  board,
  evidence: ([id]) => showEvidence(id),
  suspect: ([id]) => showSuspect(id),
  ask: ([s, q]) => ask(s, q),
  present,
  secrets,
  vote: ([suspectId, secretId]) => reveal({ type: 'vote', suspectId, secretId }),
  request: ([secretId]) => reveal({ type: 'request', secretId }),
  hint,
  options,
  accuse,
  status,
};

function readSave(path: string): Save {
  if (!existsSync(path)) return { state: createInitialState(c), commands: [] };
  let save: Save | undefined;
  try {
    save = JSON.parse(readFileSync(path, 'utf8')) as Save;
  } catch {
    // 아래에서 같이 거른다.
  }
  const fresh = createInitialState(c);
  if (!save?.state || !Array.isArray(save.commands) || save.state.v !== fresh.v || save.state.caseId !== fresh.caseId) {
    fail('이 사건의 저장파일이 아닙니다. 새 저장파일 이름을 쓰세요.');
  }
  return save!;
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('help') || args.includes('--help')) return say(HELP);
  const [casePath, savePath, name, ...rest] = args;
  if (!name) fail(HELP);
  if (name !== 'log' && !Object.hasOwn(commands, name)) fail(`모르는 명령입니다: ${name}\n\n${HELP}`);
  if (resolve(casePath) === resolve(savePath)) fail('저장파일은 사건 파일과 달라야 합니다.');

  c = JSON.parse(readFileSync(resolve(casePath), 'utf8')) as CaseFile;
  const save = readSave(resolve(savePath));
  state = save.state;
  view = buildView(c, state);

  if (name === 'log') {
    if (save.commands.length === 0) return say('아직 한 명령이 없습니다.');
    return save.commands.forEach((line, i) => say(`${i + 1}. ${line}`));
  }

  // 실패한 명령은 상태를 남기지 않고 기록만 남긴다.
  let line = [name, ...rest].join(' ');
  try {
    commands[name](rest);
    save.state = state;
  } catch (e) {
    line += ' (실패)';
    throw e;
  } finally {
    save.commands.push(line);
    const temp = `${resolve(savePath)}.tmp`;
    writeFileSync(temp, JSON.stringify(save, null, 2));
    renameSync(temp, resolve(savePath));
  }
}

try {
  main();
} catch (e) {
  // 다른 오류의 글에는 사건 파일의 내용이 섞일 수 있어 보여 주지 않는다.
  console.error(e instanceof Fail ? e.message : '실행하지 못했습니다. 파일 경로와 형식을 확인하세요 (node scripts/validate-case.ts <사건.json>).');
  process.exitCode = 1;
}
