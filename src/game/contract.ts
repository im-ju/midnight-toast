/**
 * 게임 상태 계약. 조율자가 정했다.
 * 구현은 logic 작업자가 src/game/ 아래에 하고, 화면 작업자들은 이 파일의 형식만 보고 쓴다.
 * 고쳐야 하면 조율자(t29)에게 먼저 알린다. 혼자 고치면 다른 작업자의 코드가 깨진다.
 */
import type {
  Beat,
  Block,
  CaseFile,
  Evidence,
  EvidenceItem,
  Flag,
  Hint,
  MapLocation,
  Question,
  Secret,
  Stage,
  Statement,
  TimelineEntry,
} from '../../data/schema';

export type ScreenId = 'story' | 'board' | 'interrogation' | 'final';
export type Axis = 'culprit' | 'motive' | 'method';

/** localStorage에 그대로 저장되는 전체 진행 상태. 정답이나 결말 글은 들어가지 않는다. */
export interface GameState {
  /** 저장 형식 버전 */
  v: number;
  caseId: string;
  /** 현재 단계 (0부터) */
  stageIndex: number;
  /** 현재 단계에서 지금까지 연 beat 수. 단계에 들어가면 1이다. */
  beatCount: number;
  /** 생긴 순서대로, 중복 없이 */
  flags: Flag[];
  /** 심문에서 일어난 일, 시간순 */
  log: LogEntry[];
  votesUsed: number;
  requestsUsed: number;
  revealedSecrets: { secretId: string; via: 'vote' | 'request' }[];
  /** 연 힌트 단계 수 */
  hintsUsed: number;
  /** 틀린 모순 지적 수 */
  missCount: number;
  accusations: AccusationAttempt[];
  outcome: null | 'solved' | 'failed';
  /** 플레이어가 열어 본 항목. 새 항목 표시에 쓴다. 키 형식: evidence:<id>, statement:<id>, secret:<id>, beat:<id> */
  seen: string[];
  screen: ScreenId;
  selectedSuspectId: string | null;
}

export type LogEntry =
  | { kind: 'question'; suspectId: string; questionId: string }
  | { kind: 'contradiction'; suspectId: string; statementId: string; contradictionId: string }
  | {
      kind: 'miss';
      suspectId: string;
      statementId: string;
      evidenceId: string;
      itemId?: string;
      /** Suspect.missLines에서 보여 줄 줄 번호 */
      lineIndex: number;
    };

export interface AccusationAttempt {
  culprit: string;
  motive: string;
  method: string;
  /** 틀린 축. 비어 있으면 정답이다. 정답 자체는 저장하지 않는다. */
  wrong: Axis[];
}

export type Action =
  /** 현재 단계의 다음 beat를 연다 */
  | { type: 'nextBeat' }
  /** 다음 단계로 간다. view.canAdvance가 false면 아무 일도 없다. */
  | { type: 'advanceStage' }
  | { type: 'ask'; suspectId: string; questionId: string }
  /** 모순 지적. 결과는 log의 마지막 항목(contradiction 또는 miss)으로 안다. */
  | { type: 'present'; suspectId: string; statementId: string; evidenceId: string; itemId?: string }
  | { type: 'vote'; suspectId: string; secretId: string }
  | { type: 'request'; secretId: string }
  | { type: 'useHint' }
  | { type: 'accuse'; culprit: string; motive: string; method: string }
  | { type: 'markSeen'; keys: string[] }
  | { type: 'setScreen'; screen: ScreenId }
  | { type: 'selectSuspect'; suspectId: string }
  | { type: 'reset' };

/** 허용되지 않는 행동(횟수 초과, 잠긴 항목, 결말 뒤의 행동)은 상태를 바꾸지 않고 그대로 돌려준다. */
export type Reducer = (caseFile: CaseFile, state: GameState, action: Action) => GameState;

export interface GradeResult {
  score: number;
  rankId: string;
  title: string;
  text: string;
  breakdown: {
    /** 지목 점수 (첫 지목, 재시도, 실패 0) */
    base: number;
    contradictions: number;
    /** 힌트 감점 (0 이하) */
    hints: number;
    foundContradictions: number;
    hintsUsed: number;
    solvedOnAttempt: number | null;
  };
}

/** 화면이 읽는 값. (caseFile, state)에서 계산한다. 잠긴 항목은 들어 있지 않다. */
export interface GameView {
  has(flag: Flag): boolean;

  // 진행
  stage: Stage;
  /** 1부터 */
  stageNumber: number;
  stageCount: number;
  /** 현재 단계에서 연 beat */
  shownBeats: Beat[];
  hasMoreBeats: boolean;
  /** 다음 단계로 가기 전에 해야 하는 행동. 없으면 null. */
  pendingAction: null | 'vote';
  canAdvance: boolean;
  isLastStage: boolean;
  /** 지난 단계 다시 보기 */
  pastStages: { stage: Stage; beats: Beat[] }[];

  // 보드
  evidence: Evidence[];
  evidenceItems(evidenceId: string): EvidenceItem[];
  timeline: TimelineEntry[];
  locations: MapLocation[];

  // 심문
  statements(suspectId: string): { statement: Statement; retracted: boolean }[];
  questions(suspectId: string): { question: Question; asked: boolean }[];
  suspectLog(suspectId: string): LogEntry[];
  foundContradictions: number;

  // 비밀, 투표, 의뢰
  secrets(suspectId: string): { secret: Secret; revealed: boolean; via?: 'vote' | 'request' }[];
  votesLeft: number;
  requestsLeft: number;
  /** vote beat를 열었고 투표가 남았다 */
  canVote: boolean;
  /** requests beat를 열었고 의뢰가 남았고 결말이 나지 않았다 */
  canRequest: boolean;

  // 힌트
  hintsShown: Hint[];
  hasMoreHints: boolean;

  // 지목과 결말
  /** accusation beat를 열었고 결말이 나지 않았다 */
  canAccuse: boolean;
  attemptsLeft: number;
  lastAttempt: AccusationAttempt | null;
  /** 결말이 난 뒤에만 값이 있다 */
  result: GradeResult | null;
  /** 결말이 난 뒤에만 값이 있다. solved면 epilogue, failed면 failEpilogue. */
  epilogue: Block[] | null;

  // 새 항목 표시
  isNew(key: string): boolean;
  newCount(screen: ScreenId): number;
}

/** src/game/index.ts가 내보내는 것 */
export interface GameApi {
  caseFile: CaseFile;
  state: GameState;
  view: GameView;
  dispatch(action: Action): void;
}

/*
 * src/game/index.ts 는 다음을 내보낸다.
 *   export function GameProvider(props: { caseFile: CaseFile; children: ReactNode }): JSX.Element
 *   export function useGame(): GameApi
 *   export { createInitialState, reduce, buildView, computeGrade, loadState, saveState, storageKey }
 *
 * 화면 쪽 약속 (engine 작업자가 만든다)
 *   src/ui/components/Blocks.tsx      <Blocks blocks={Block[]} />  quote.speaker와 chat.from은 인물 id면 이름으로 바꿔 보여 준다
 *   src/ui/components/AssetImage.tsx  <AssetImage src alt kind? className? />  kind: 'portrait' | 'map' | EvidenceKind
 *   src/ui/components/Sheet.tsx       <Sheet open title onClose>{children}</Sheet>
 *   src/styles/tokens.css             색, 간격, 글꼴 변수
 *
 * 각 화면은 props 없는 default export 컴포넌트 하나다. 앱 틀(engine)이 이 경로로 불러온다.
 *   src/ui/story/StoryScreen.tsx
 *   src/ui/board/BoardScreen.tsx
 *   src/ui/interrogation/InterrogationScreen.tsx
 *   src/ui/final/FinalScreen.tsx
 */
