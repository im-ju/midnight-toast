import type { CaseFile } from '../../../data/schema';
import type { ScreenId } from '../../game/contract';

export const shellText = {
  nav: '화면 전환',
  screens: {
    story: '수사 진행',
    board: '증거 보드',
    interrogation: '심문 기록',
    final: '최종 추리',
  } satisfies Record<ScreenId, string>,
  fileNo: (no: string) => `사건 파일 ${no}`,
  documentTitle: (screen: string, caseTitle: string) => `${screen} · ${caseTitle}`,
  newCount: (n: number) => `새 항목 ${n}개`,
  reset: '진행 기록 지우기',
  resetConfirm: '이 사건의 진행 기록을 모두 지우고 처음부터 시작합니다. 계속할까요?',

  start: {
    rules: '수사 규칙',
    /** 횟수가 0인 규칙은 이 사건에 없는 것이므로 적지 않는다. */
    ruleList: ({ voteCount, detectiveRequests, hintLevels, retryOnWrongAccusation }: CaseFile['rules']) =>
      [
        { n: voteCount, name: `투표 ${voteCount}회`, text: '의심스러운 용의자를 골라 비밀을 하나 공개합니다.' },
        { n: detectiveRequests, name: `탐정 의뢰 ${detectiveRequests}회`, text: '알고 싶은 비밀을 골라 조사를 맡깁니다.' },
        { n: hintLevels, name: `힌트 ${hintLevels}단계`, text: '막힐 때 하나씩 엽니다. 많이 열면 등급이 내려갈 수 있습니다.' },
        { n: retryOnWrongAccusation, name: `재시도 ${retryOnWrongAccusation}회`, text: '지목이 틀리면 틀린 부분만 듣고 다시 지목합니다.' },
      ].filter((rule) => rule.n > 0),
    begin: '수사 시작',
    resume: '이어하기',
    restart: '처음부터',
    cancel: '취소',
  },
};
