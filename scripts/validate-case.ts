/**
 * 사건 JSON 검사.
 *   pnpm validate                     엔진이 읽는 사건 (src/case/index.ts)
 *   pnpm validate data/other.json     지정한 파일
 *
 * 1) 형식: JSON을 CaseFile 형의 값으로 놓고 tsc로 검사한다. 계약이 바뀌어도 이 파일은 그대로 둔다.
 * 2) 내용: id 참조, 플래그, 도달 가능 여부처럼 형으로는 알 수 없는 것을 검사한다.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Block, CaseFile, Flag } from '../data/schema.ts';
import { caseFile } from '../src/case/index.ts';
import { canAccuse, canAdvance, hasMoreBeats, isLastStage, isOpen, isRevealed, pendingAction } from '../src/game/progress.ts';
import { createInitialState, reduce } from '../src/game/reduce.ts';

const root = resolve(import.meta.dirname, '..');

function checkShape(json: string): string[] {
  const dir = join(root, 'node_modules/.cache/validate-case');
  const file = join(dir, `case-${process.pid}.ts`);
  mkdirSync(dir, { recursive: true });
  // JSON이 첫 줄에서 시작하므로 오류의 줄 번호가 JSON의 줄 번호와 같다.
  writeFileSync(file, `import type { CaseFile } from '../../../data/schema.ts'; export const c: CaseFile = ${json}`);
  try {
    const run = spawnSync(
      process.execPath,
      [
        join(root, 'node_modules/typescript/bin/tsc'),
        ...['--ignoreConfig', '--noEmit', '--strict', '--allowImportingTsExtensions'],
        ...['--module', 'esnext', '--moduleResolution', 'bundler', '--types', '', '--pretty', 'false', file],
      ],
      { encoding: 'utf8' },
    );
    if (run.error) throw run.error;
    if (run.status === 0) return [];
    const lines = `${run.stdout}${run.stderr}`.split('\n').filter(Boolean);
    return lines.map((line) => line.replace(/^.*case-\d+\.ts\((\d+),\d+\): error /, '$1번째 줄: '));
  } finally {
    rmSync(file, { force: true });
  }
}

/** 의뢰 없이, 투표는 막힐 때만 하면서 실제 게임 규칙으로 끝까지 넘겨 본다. */
function reachesAccusation(c: CaseFile): boolean {
  let state = createInitialState(c);
  for (;;) {
    const before = state;
    if (hasMoreBeats(c, state)) state = reduce(c, state, { type: 'nextBeat' });
    else if (pendingAction(c, state) === 'vote') {
      const secret = c.secrets.find((s) => !isRevealed(state, s.id))!;
      state = reduce(c, state, { type: 'vote', suspectId: secret.suspectId, secretId: secret.id });
    } else if (canAdvance(c, state)) state = reduce(c, state, { type: 'advanceStage' });
    if (state === before) return isLastStage(c, state) && canAccuse(c, state);
  }
}

/** 주어진 플래그에서 시작해 할 수 있는 질문과 모순 지적을 모두 했을 때의 플래그 */
function playOut(c: CaseFile, start: Flag[]): Set<Flag> {
  const flags = new Set(start);
  const statements = c.suspects.flatMap((s) => s.statements);
  for (let before = -1; before !== flags.size; ) {
    before = flags.size;
    for (const x of c.suspects.flatMap((s) => s.questions)) {
      if (isOpen(flags, x)) for (const f of [`asked:${x.id}`, ...(x.grants ?? [])]) flags.add(f);
    }
    for (const x of c.contradictions) {
      const provable = x.accepts.some((a) => {
        const evidence = c.evidence.find((e) => e.id === a.evidenceId)!;
        const item = evidence.items?.find((i) => i.id === a.itemId);
        return isOpen(flags, evidence) && (!item || isOpen(flags, item));
      });
      if (isOpen(flags, x) && provable && isOpen(flags, statements.find((s) => s.id === x.statementId)!)) {
        for (const f of [`contra:${x.id}`, ...(x.grants ?? [])]) flags.add(f);
      }
    }
  }
  return flags;
}

function checkContent(c: CaseFile): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const need = (ok: unknown, message: string) => void (ok || errors.push(message));

  const ids = (what: string, list: { id: string }[]) => {
    const seen = new Set<string>();
    for (const { id } of list) {
      need(id, `${what}: 빈 id가 있다`);
      need(!seen.has(id), `${what}: id가 겹친다 (${id})`);
      seen.add(id);
    }
    return seen;
  };

  const statements = c.suspects.flatMap((s) => s.statements);
  const questions = c.suspects.flatMap((s) => s.questions);
  const beats = c.stages.flatMap((s) => s.beats);

  const suspectIds = ids('인물', [...c.suspects, c.victim]);
  suspectIds.delete(c.victim.id);
  ids('진술', statements);
  const questionIds = ids('질문', questions);
  const evidenceIds = ids('증거', c.evidence);
  const locationIds = ids('위치', c.map.locations);
  ids('시간표', c.timeline);
  const stageIds = ids('단계', c.stages);
  const beatIds = ids('장면', beats);
  const secretIds = ids('비밀', c.secrets);
  const contraIds = ids('모순', c.contradictions);
  const motiveIds = ids('동기', c.accusation.motives);
  const methodIds = ids('수법', c.accusation.methods);
  ids('등급', [...c.grading.ranks, c.grading.failRank]);

  // 플래그
  const grants = [...questions, ...c.contradictions].flatMap((x) => (x.grants ?? []).map((flag) => ({ from: x.id, flag })));
  const reserved: Record<string, Set<string>> = {
    stage: stageIds,
    beat: beatIds,
    secret: secretIds,
    contra: contraIds,
    asked: questionIds,
  };
  const granted = new Set(grants.map((g) => g.flag));
  const isKnown = (flag: Flag) => {
    const at = flag.indexOf(':');
    const set = reserved[flag.slice(0, at)];
    return set ? set.has(flag.slice(at + 1)) : granted.has(flag);
  };
  const checkFlags = (where: string, flags: Flag[] = []) => {
    for (const flag of flags) need(isKnown(flag), `${where}: 없는 플래그 (${flag})`);
  };
  for (const g of grants) {
    const prefix = g.flag.split(':')[0];
    need(!(prefix in reserved), `${g.from}의 grants: ${prefix}: 플래그는 엔진만 만든다 (${g.flag})`);
  }
  const gated: { id: string; requires?: Flag[] }[] = [
    ...statements,
    ...questions,
    ...c.contradictions,
    ...c.evidence,
    ...c.evidence.flatMap((e) => (e.items ?? []).map((i) => ({ id: `${e.id}/${i.id}`, requires: i.requires }))),
    ...c.map.locations,
    ...c.timeline,
  ];
  for (const x of gated) checkFlags(x.id, x.requires);
  for (const s of statements) if (s.retractedBy) checkFlags(`${s.id}의 retractedBy`, [s.retractedBy]);

  // 용의자와 비밀
  need(c.suspects.length > 0, '용의자가 없다');
  for (const s of c.suspects) {
    need(s.secrets.length === 2 && new Set(s.secrets).size === 2, `${s.id}: 비밀은 서로 다른 2개여야 한다`);
    for (const id of s.secrets) {
      const secret = c.secrets.find((x) => x.id === id);
      need(secret, `${s.id}: 없는 비밀 (${id})`);
      need(!secret || secret.suspectId === s.id, `${s.id}: 비밀 ${id}의 suspectId가 다르다`);
    }
    need(s.statements.length > 0, `${s.id}: 진술이 없다`);
    need(s.missLines.length > 0, `${s.id}: missLines가 비었다`);
  }
  for (const secret of c.secrets) {
    need(c.suspects.some((s) => s.secrets.includes(secret.id)), `${secret.id}: 어느 용의자의 secrets에도 없다`);
    if (!secret.evidenceId) continue;
    const evidence = c.evidence.find((e) => e.id === secret.evidenceId);
    need(evidence, `${secret.id}: 없는 증거 (${secret.evidenceId})`);
    need(!evidence || evidence.requires?.includes(`secret:${secret.id}`), `${secret.evidenceId}: requires에 secret:${secret.id}가 없다`);
  }

  // 증거, 지도, 시간표
  for (const e of c.evidence) {
    ids(`${e.id}의 세부 항목`, e.items ?? []);
    need(Number.isInteger(e.round) && e.round >= 1 && e.round <= c.stages.length, `${e.id}: round가 단계 범위를 벗어난다 (${e.round})`);
  }
  for (const x of [...c.evidence, ...c.timeline]) {
    need(!x.locationId || locationIds.has(x.locationId), `${x.id}: 없는 위치 (${x.locationId})`);
  }
  for (const l of c.map.locations) {
    need(l.x >= 0 && l.x <= 100 && l.y >= 0 && l.y <= 100, `${l.id}: 좌표는 0~100이어야 한다`);
  }

  // 모순
  for (const x of c.contradictions) {
    const suspect = c.suspects.find((s) => s.id === x.suspectId);
    const statement = suspect?.statements.find((s) => s.id === x.statementId);
    need(suspect, `${x.id}: 없는 용의자 (${x.suspectId})`);
    need(!suspect || statement, `${x.id}: ${x.suspectId}에게 없는 진술 (${x.statementId})`);
    if (statement && statement.retractedBy !== `contra:${x.id}`) {
      warnings.push(`${x.id}: 지적에 성공해도 진술 ${statement.id}가 번복되지 않는다 (retractedBy 확인)`);
    }
    need(x.accepts.length > 0, `${x.id}: accepts가 비었다`);
    for (const a of x.accepts) {
      const evidence = c.evidence.find((e) => e.id === a.evidenceId);
      need(evidence, `${x.id}: 없는 증거 (${a.evidenceId})`);
      need(!evidence || !a.itemId || evidence.items?.some((i) => i.id === a.itemId), `${x.id}: ${a.evidenceId}에 없는 세부 항목 (${a.itemId})`);
      // 진술과 증거가 다 보이는데 모순만 잠겨 있으면, 맞는 짝을 제시해도 틀렸다고 나온다.
      const item = evidence?.items?.find((i) => i.id === a.itemId);
      const visibleBy = [statement, evidence, item].flatMap((y) => y?.requires ?? []);
      for (const flag of x.requires ?? []) {
        need(
          visibleBy.includes(flag),
          `${x.id}: requires의 ${flag}가 진술 ${x.statementId}나 증거 ${[a.evidenceId, a.itemId].filter(Boolean).join('/')}의 requires에 없다`,
        );
      }
    }
  }

  // 규칙 숫자
  for (const [key, value] of Object.entries(c.rules)) {
    need(Number.isInteger(value) && value >= 0, `rules.${key}는 0 이상의 정수여야 한다 (${value})`);
  }

  // 단계와 장면
  need(c.stages.length > 0, '단계가 없다');
  for (const b of beats) {
    if ('suspectId' in b) need(suspectIds.has(b.suspectId), `${b.id}: 없는 용의자 (${b.suspectId})`);
    if ('evidenceIds' in b) for (const id of b.evidenceIds ?? []) need(evidenceIds.has(id), `${b.id}: 없는 증거 (${id})`);
  }
  const count = (type: string) => beats.filter((b) => b.type === type).length;
  need(count('vote') === c.rules.voteCount, `vote 장면 수(${count('vote')})가 rules.voteCount(${c.rules.voteCount})와 다르다`);
  need(count('accusation') === 1, `accusation 장면은 1개여야 한다 (${count('accusation')}개)`);
  for (const stage of c.stages.slice(0, -1)) {
    for (const b of stage.beats) need(b.type !== 'accusation', `${b.id}: accusation 장면은 마지막 단계에만 둔다 (${stage.id})`);
  }
  need(!(c.rules.detectiveRequests > 0) || count('requests') > 0, '의뢰권이 있는데 requests 장면이 없다');

  // 힌트, 정답, 등급
  need(
    c.hints.length === c.rules.hintLevels && c.hints.every((h, i) => h.level === i + 1),
    `힌트는 1단계부터 ${c.rules.hintLevels}단계까지 차례로 있어야 한다`,
  );
  const { solution } = c.accusation;
  need(suspectIds.has(solution.culprit), '정답: 범인 id가 용의자에 없다');
  need(motiveIds.has(solution.motive), '정답: 동기 id가 선택지에 없다');
  need(methodIds.has(solution.method), '정답: 수법 id가 선택지에 없다');
  const { ranks, retry, firstTry, perHint } = c.grading;
  need(perHint <= 0, 'grading.perHint는 0 이하여야 한다');
  need(ranks.every((r, i) => i === 0 || r.min < ranks[i - 1].min), 'grading.ranks는 min이 높은 등급부터 적어야 한다');
  const lowest = Math.min(firstTry, retry) + c.hints.length * perHint;
  need(ranks.length > 0 && ranks[ranks.length - 1].min <= lowest, `가장 낮은 정답 점수(${lowest})에 맞는 등급이 없다`);

  // 본문과 자산 경로
  const missing = new Set<string>();
  JSON.stringify(c, (key, value) => {
    if (typeof value === 'string' && ['portrait', 'image', 'src'].includes(key)) {
      const ok = /^assets\/[^\\]+$/.test(value) && !value.includes('..');
      need(ok, `자산 경로는 assets/로 시작해야 한다 (${value})`);
      if (ok && !existsSync(join(root, value))) missing.add(value);
    }
    if (value?.type === 'table') {
      const table = value as Extract<Block, { type: 'table' }>;
      need(table.rows.every((r) => r.length === table.head.length), `표의 칸 수가 머리글과 다르다 (${table.head.join(', ')})`);
    }
    return value;
  });
  if (missing.size) warnings.push(`아직 없는 자산 ${missing.size}개 (임시 대체물로 그린다): ${[...missing].join(', ')}`);

  if (c.stages.length > 0) need(reachesAccusation(c), '마지막 단계의 지목까지 갈 수 없다');

  // 아래 검사는 참조가 모두 맞아야 돌릴 수 있다.
  if (errors.length === 0) {
    const secretFlags = [...secretIds].map((id) => `secret:${id}`);

    // 모든 단계와 장면을 본 뒤, 비밀 없이 한 번, 비밀을 다 열고 한 번 끝까지 해 본다.
    const progress = [...[...stageIds].map((id) => `stage:${id}`), ...beats.map((b) => `beat:${b.id}`)];
    const without = playOut(c, progress);
    const withSecrets = playOut(c, [...progress, ...secretFlags]);
    const { voteCount, detectiveRequests } = c.rules;
    const canReveal = (voteCount > 0 && count('vote') > 0) || (detectiveRequests > 0 && count('requests') > 0);
    const reach = (what: string, isReached: (flags: Set<Flag>) => boolean, never: string) => {
      if (isReached(without)) return;
      if (!isReached(withSecrets)) errors.push(`${what}: ${never}`);
      else if (!canReveal) errors.push(`${what}: 비밀이 필요한데 비밀을 열 투표나 의뢰가 없다`);
    };
    for (const x of gated) reach(x.id, (flags) => isOpen(flags, x), '끝까지 플레이해도 열리지 않는다');
    for (const x of c.contradictions) reach(x.id, (flags) => flags.has(`contra:${x.id}`), '지적할 방법이 없다');

    // 장면에서 처음 공개한다는 증거가 그 장면을 열기 전에 이미 보이는지 본다.
    const past: Flag[] = [];
    const introduced = new Set<string>();
    for (const stage of c.stages) {
      stage.beats.forEach((beat, i) => {
        // 단계에 들어가면 첫 장면이 함께 열리므로, 단계 플래그는 두 번째 장면부터 앞선 것이 된다.
        if (i === 1) past.push(`stage:${stage.id}`);
        const early = playOut(c, past);
        for (const id of ('evidenceIds' in beat && beat.evidenceIds) || []) {
          if (introduced.has(id)) continue;
          introduced.add(id);
          if (isOpen(early, c.evidence.find((e) => e.id === id)!)) {
            warnings.push(`${id}: 장면 ${beat.id}에서 공개하는데 그 전에 이미 보인다 (requires에 beat:${beat.id}를 건다)`);
          }
        }
        past.push(`beat:${beat.id}`);
        if (beat.type === 'vote' || beat.type === 'requests') past.push(...secretFlags);
      });
      past.push(`stage:${stage.id}`);
    }
  }

  return { errors, warnings };
}

const files = process.argv.slice(2);
const targets = files.length
  ? files.map((f) => ({ name: f, json: readFileSync(resolve(f), 'utf8') }))
  : [{ name: `엔진이 읽는 사건 (${caseFile.caseId})`, json: JSON.stringify(caseFile, null, 2) }];

for (const { name, json } of targets) {
  let errors: string[];
  let warnings: string[] = [];
  try {
    const parsed = JSON.parse(json) as CaseFile;
    errors = checkShape(json);
    if (errors.length === 0) ({ errors, warnings } = checkContent(parsed));
  } catch (e) {
    errors = [e instanceof Error ? e.message : String(e)];
  }
  for (const w of warnings) console.warn(`  주의  ${w}`);
  for (const e of errors) console.error(`  오류  ${e}`);
  console.log(`${errors.length ? '실패' : '통과'}: ${name} (오류 ${errors.length}, 주의 ${warnings.length})`);
  if (errors.length) process.exitCode = 1;
}
