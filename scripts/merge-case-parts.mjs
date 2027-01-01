/**
 * 나눠 쓴 사건 조각을 CaseFile 하나로 합친다.
 *   node scripts/merge-case-parts.mjs <조각 폴더> <결과.json>
 * 조각: core.json, evidence.json, story.json, interro.json
 * 문제가 있으면 모두 알려 주고 종료 코드 1로 끝낸다. 결과 파일은 쓰지 않는다.
 * 내용 검사는 합친 뒤 node scripts/validate-case.ts <결과.json> 으로 한다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) {
  console.error('사용법: node scripts/merge-case-parts.mjs <조각 폴더> <결과.json>');
  process.exit(1);
}

const errors = [];
const stop = () => {
  for (const e of errors) console.error(`  오류  ${e}`);
  console.error(`실패: 오류 ${errors.length}개`);
  process.exit(1);
};

const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

const CORE = ['caseId', 'title', 'subtitle', 'fileNo', 'rules', 'victim', 'suspects', 'map', 'timeline', 'secrets', 'hints', 'accusation', 'grading'];
const KEYS = {
  'core.json': CORE,
  'evidence.json': ['evidence'],
  'story.json': ['stages'],
  'interro.json': ['statements', 'questions', 'contradictions'],
};

const parts = {};
for (const [file, keys] of Object.entries(KEYS)) {
  let text;
  try {
    text = readFileSync(join(dir, file), 'utf8');
  } catch {
    errors.push(`${file}: 조각이 없다`);
    continue;
  }
  try {
    parts[file] = JSON.parse(text);
  } catch (e) {
    // 오류 글에 붙는 본문 인용은 뺀다 (스포일러).
    const where = /position \d+( \(line \d+ column \d+\))?/.exec(e.message)?.[0];
    errors.push(`${file}: JSON이 깨졌다${where ? ` (${where})` : ''}`);
    continue;
  }
  if (!isObject(parts[file])) {
    errors.push(`${file}: 객체가 아니다`);
    continue;
  }
  for (const key of keys) if (!(key in parts[file])) errors.push(`${file}: ${key}가 없다`);
  for (const key of Object.keys(parts[file])) if (!keys.includes(key)) errors.push(`${file}: 모르는 항목 ${key}`);
}
if (errors.length) stop();

const core = parts['core.json'];
const { evidence } = parts['evidence.json'];
const { stages } = parts['story.json'];
const { statements, questions, contradictions } = parts['interro.json'];

/** 배열이고 원소가 모두 객체인지 본다. 아니면 이어서 검사할 수 없다. */
function list(where, value) {
  if (Array.isArray(value) && value.every(isObject)) return value;
  errors.push(`${where}: 객체의 배열이어야 한다`);
  return [];
}

/** 같은 종류 안에서 id가 겹치는지 본다. entries는 [어디, 항목] */
function unique(kind, entries) {
  const seen = new Map();
  for (const [where, { id }] of entries) {
    if (typeof id !== 'string' || !id) errors.push(`${where}: ${kind}에 id가 없다`);
    else if (seen.has(id)) errors.push(`${where}: ${kind} id가 겹친다 (${id}, 앞선 곳 ${seen.get(id)})`);
    else seen.set(id, where);
  }
}
const at = (where, value) => list(where, value).map((x) => [where, x]);

const suspects = list('core.json suspects', core.suspects);
unique('인물', [...suspects.map((s) => ['core.json suspects', s]), ['core.json victim', core.victim ?? {}]]);
const suspectIds = new Set(suspects.map((s) => s.id));
const known = (where, id) => suspectIds.has(id) || errors.push(`${where}: 모르는 용의자 id (${id})`);

for (const s of suspects) {
  for (const key of ['statements', 'questions']) {
    if (!Array.isArray(s[key]) || s[key].length) errors.push(`core.json suspects ${s.id}: ${key}는 빈 배열이어야 한다 (interro.json에 쓴다)`);
  }
}

const bySuspect = {};
for (const [key, map] of Object.entries({ statements, questions })) {
  bySuspect[key] = [];
  if (!isObject(map)) {
    errors.push(`interro.json ${key}: 용의자 id를 키로 하는 객체여야 한다`);
    continue;
  }
  for (const [id, value] of Object.entries(map)) {
    known(`interro.json ${key}`, id);
    bySuspect[key].push(...at(`interro.json ${key}.${id}`, value));
  }
  for (const id of suspectIds) if (!(id in map)) errors.push(`interro.json ${key}: 용의자 ${id}의 것이 없다`);
}
unique('진술', bySuspect.statements);
unique('질문', bySuspect.questions);

const contra = at('interro.json contradictions', contradictions);
unique('모순', contra);
for (const [where, x] of contra) known(`${where} ${x.id}`, x.suspectId);

const evidenceList = at('evidence.json evidence', evidence);
unique('증거', evidenceList);
for (const [where, e] of evidenceList) {
  if (e.items !== undefined) unique('세부 항목', at(`${where} ${e.id} items`, e.items));
}

const stageList = at('story.json stages', stages);
unique('단계', stageList);
const beats = stageList.flatMap(([where, s]) => at(`${where} ${s.id} beats`, s.beats));
unique('장면', beats);
for (const [where, b] of beats) if ('suspectId' in b) known(`${where} ${b.id}`, b.suspectId);

unique('위치', at('core.json map.locations', core.map?.locations));
unique('시간표', at('core.json timeline', core.timeline));
const secrets = at('core.json secrets', core.secrets);
unique('비밀', secrets);
for (const [where, x] of secrets) known(`${where} ${x.id}`, x.suspectId);
unique('동기', at('core.json accusation.motives', core.accusation?.motives));
unique('수법', at('core.json accusation.methods', core.accusation?.methods));

if (errors.length) stop();

const merged = {
  caseId: core.caseId,
  title: core.title,
  subtitle: core.subtitle,
  fileNo: core.fileNo,
  rules: core.rules,
  victim: core.victim,
  suspects: suspects.map((s) => ({ ...s, statements: statements[s.id], questions: questions[s.id] })),
  map: core.map,
  evidence,
  timeline: core.timeline,
  stages,
  secrets: core.secrets,
  contradictions,
  hints: core.hints,
  accusation: core.accusation,
  grading: core.grading,
};

if (Object.keys(KEYS).some((file) => resolve(dir, file) === resolve(out))) {
  errors.push('결과 파일이 조각 파일을 덮어쓴다');
  stop();
}
writeFileSync(out, `${JSON.stringify(merged, null, 2)}\n`);
console.log(`합침: ${out} (용의자 ${suspects.length}, 증거 ${evidence.length}, 단계 ${stages.length}, 모순 ${contradictions.length})`);
