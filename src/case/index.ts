import type { CaseFile } from '../../data/schema.ts';
// 엔진이 읽는 사건은 이 한 줄로 정한다. 형식은 `pnpm validate`가 검사한다.
import data from '../../data/case-002.json' with { type: 'json' };

export const caseFile = data as unknown as CaseFile;
