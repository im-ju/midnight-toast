import type { EvidenceKind } from '../../../data/schema';

export const componentText = {
  close: '닫기',
  items: (n: number) => `세부 항목 ${n}개`,
  kinds: {
    document: '문서',
    photo: '사진',
    object: '물건',
    messages: '문자',
    record: '기록',
    article: '기사',
  } satisfies Record<EvidenceKind, string>,
};
