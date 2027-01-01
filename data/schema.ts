/**
 * 사건 데이터 계약. 엔진은 이 형식의 JSON 하나만 읽어서 게임 전체를 그린다.
 * 사건의 글(대사, 단서, 정답, 결말)은 전부 그 JSON에 있고, 코드에는 화면 틀의 글자만 둔다.
 *
 * 잠금 해제는 전부 "플래그"로 한다. 게임 상태는 플래그 집합을 갖고,
 * 항목의 requires에 적힌 플래그가 모두 있으면 그 항목이 보인다.
 *   stage:<stageId>      그 단계에 들어갔다
 *   beat:<beatId>        그 장면을 봤다
 *   secret:<secretId>    그 비밀이 공개됐다 (투표나 탐정 의뢰)
 *   contra:<id>          그 모순을 지적해 냈다
 *   asked:<questionId>   그 질문을 했다
 */

export type Flag = string;

export interface CaseFile {
  caseId: string;
  title: string;
  subtitle: string;
  fileNo: string;
  rules: {
    detectiveRequests: number;
    voteCount: number;
    hintLevels: number;
    retryOnWrongAccusation: number;
  };
  victim: Person;
  suspects: Suspect[];
  map: CaseMap;
  evidence: Evidence[];
  timeline: TimelineEntry[];
  stages: Stage[];
  secrets: Secret[];
  contradictions: Contradiction[];
  hints: Hint[];
  accusation: Accusation;
  grading: Grading;
}

export interface Person {
  id: string;
  name: string;
  age?: number;
  role: string;
  /** 자산 경로. 파일이 없으면 엔진이 임시 대체물을 그린다. */
  portrait: string;
  /** 보드 카드에 한 줄로 보이는 소개 */
  blurb: string;
}

export interface Suspect extends Person {
  /** 피해자와의 관계 한 줄 */
  relation: string;
  /** 이 인물의 비밀 2개 (Secret.id) */
  secrets: [string, string];
  statements: Statement[];
  questions: Question[];
  /** 모순 지적이 틀렸을 때 이 인물이 하는 말 (돌려 가며 보여 준다) */
  missLines: string[];
}

/** 심문 기록에 쌓이는 진술 한 줄 */
export interface Statement {
  id: string;
  /** 진술 주제 꼬리표 (예: "알리바이") */
  topic: string;
  text: string;
  requires?: Flag[];
  /** 이 플래그가 생기면 이 진술은 "번복됨"으로 표시된다 */
  retractedBy?: Flag;
}

export interface Question {
  id: string;
  text: string;
  requires?: Flag[];
  answer: Block[];
  /** 질문을 하면 asked:<id> 외에 추가로 생기는 플래그 */
  grants?: Flag[];
}

/** 진술 하나와 증거 하나를 맞대어 찾는 모순 */
export interface Contradiction {
  id: string;
  suspectId: string;
  statementId: string;
  /** 정답으로 인정하는 증거. itemId가 있으면 그 세부 항목까지 맞아야 한다. */
  accepts: { evidenceId: string; itemId?: string }[];
  requires?: Flag[];
  /** 지적에 성공했을 때 보여 주는 장면 */
  result: Block[];
  grants?: Flag[];
}

export type EvidenceKind =
  | 'document'
  | 'photo'
  | 'object'
  | 'messages'
  | 'record'
  | 'article';

export interface Evidence {
  id: string;
  name: string;
  kind: EvidenceKind;
  image: string;
  /** 카드에 보이는 한 줄 */
  summary: string;
  requires?: Flag[];
  /** 처음 공개되는 단계 번호 (보드에서 묶어 보여 주는 용도) */
  round: number;
  detail: Block[];
  /** 사진 한 장, 문자 한 묶음처럼 따로 집어서 제시할 수 있는 세부 항목 */
  items?: EvidenceItem[];
  locationId?: string;
}

export interface EvidenceItem {
  id: string;
  label: string;
  image?: string;
  time?: string;
  detail: Block[];
  requires?: Flag[];
}

export type Block =
  | { type: 'p'; text: string }
  | { type: 'note'; text: string }
  | { type: 'quote'; speaker: string; text: string }
  | { type: 'chat'; title?: string; messages: { from: string; text: string; time?: string }[] }
  | { type: 'kv'; rows: [string, string][] }
  | { type: 'list'; items: string[] }
  | { type: 'table'; head: string[]; rows: string[][] }
  | { type: 'image'; src: string; alt: string; caption?: string };

export interface CaseMap {
  image: string;
  alt: string;
  locations: MapLocation[];
}

export interface MapLocation {
  id: string;
  name: string;
  /** 지도 이미지 위의 위치, 0~100 퍼센트 */
  x: number;
  y: number;
  description: string;
  requires?: Flag[];
}

export interface TimelineEntry {
  id: string;
  time: string;
  label: string;
  detail?: string;
  requires?: Flag[];
  /** 진술에만 근거해 확정되지 않은 시각 */
  uncertain?: boolean;
  locationId?: string;
}

export interface Stage {
  id: string;
  title: string;
  /** 단계 이름 위의 작은 글자 (예: "1차 추리") */
  kicker: string;
  objective: string;
  beats: Beat[];
  /** 다음 단계로 넘어가는 버튼의 글자 */
  advanceLabel: string;
}

export type Beat =
  | { id: string; type: 'narration'; title?: string; blocks: Block[] }
  | { id: string; type: 'call'; title?: string; caller: string; blocks: Block[] }
  | { id: string; type: 'intro'; suspectId: string; blocks: Block[] }
  | { id: string; type: 'evidence'; title?: string; blocks: Block[]; evidenceIds: string[] }
  | { id: string; type: 'confession'; suspectId: string; title?: string; blocks: Block[]; evidenceIds?: string[] }
  | { id: string; type: 'vote'; title?: string; blocks: Block[] }
  | { id: string; type: 'requests'; title?: string; blocks: Block[] }
  | { id: string; type: 'interrogation'; title?: string; blocks: Block[] }
  | { id: string; type: 'accusation'; title?: string; blocks: Block[] };

/** 용의자의 숨은 비밀. 투표나 탐정 의뢰로 공개된다. */
export interface Secret {
  id: string;
  suspectId: string;
  /** 공개 전에 보이는 조사 방법 이름. 내용을 누설하지 않게 쓴다. (예: "금융 거래 조회") */
  probe: string;
  /** 공개 후 제목 */
  title: string;
  result: Block[];
  /** 공개되면 증거 보드에 추가되는 증거 (Evidence.requires에 secret:<id>를 건다) */
  evidenceId?: string;
}

export interface Hint {
  level: number;
  text: string;
}

export interface Option {
  id: string;
  label: string;
}

export interface Accusation {
  motives: Option[];
  methods: Option[];
  solution: { culprit: string; motive: string; method: string };
  /** 틀린 축만 알려 주는 문장 */
  wrongAxis: { culprit: string; motive: string; method: string };
  /** 정답을 맞힌 뒤의 결말 */
  epilogue: Block[];
  /** 재시도까지 틀린 뒤의 결말. 여기서도 진상은 밝히지 않는다. */
  failEpilogue: Block[];
}

export interface Grading {
  /** 첫 지목에 세 축을 모두 맞혔을 때 점수 */
  firstTry: number;
  /** 재시도에서 맞혔을 때 점수 */
  retry: number;
  perContradiction: number;
  contradictionCap: number;
  /** 힌트 하나당 감점 (음수) */
  perHint: number;
  /** 점수가 min 이상이면 그 등급. 높은 등급부터 적는다. */
  ranks: { id: string; min: number; title: string; text: string }[];
  /** 끝내 못 맞혔을 때의 등급 */
  failRank: { id: string; title: string; text: string };
}
