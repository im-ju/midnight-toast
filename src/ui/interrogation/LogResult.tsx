import type { Suspect } from '../../../data/schema';
import { useGame } from '../../game';
import type { LogEntry } from '../../game/contract';
import { Blocks } from '../components/Blocks';

/** 모순 지적 결과의 본문. 결과 창과 지난 문답이 같이 쓴다. */
export function LogResult({ suspect, entry }: { suspect: Suspect; entry: Exclude<LogEntry, { kind: 'question' }> }) {
  const { caseFile } = useGame();
  if (entry.kind === 'miss') {
    const line = suspect.missLines[entry.lineIndex];
    return <Blocks blocks={[{ type: 'quote', speaker: suspect.id, text: line }]} />;
  }
  const found = caseFile.contradictions.find((c) => c.id === entry.contradictionId);
  return found ? <Blocks blocks={found.result} /> : null;
}
