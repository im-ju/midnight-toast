import { createContext, useContext } from 'react';
import { useGame } from '../../game';
import { AssetImage } from '../components/AssetImage';
import { EvidenceDetail } from '../components/EvidenceDetail';
import { Sheet } from '../components/Sheet';
import { text } from './text';

export const OpenEvidence = createContext<(id: string) => void>(() => {});

/** 지금 보이는 증거만 카드로 그린다. 잠긴 id는 건너뛴다. */
export function EvidenceCards({ ids }: { ids: string[] }) {
  const { view } = useGame();
  const open = useContext(OpenEvidence);
  const list = ids.flatMap((id) => view.evidence.find((e) => e.id === id) ?? []);
  if (list.length === 0) return null;
  return (
    <ul className="st-evidence" aria-label={text.evidenceList}>
      {list.map((e) => (
        <li key={e.id}>
          <button type="button" className="st-card paper pinned" data-testid={`st-evidence-${e.id}`} onClick={() => open(e.id)}>
            <AssetImage src={e.image} alt="" kind={e.kind} className="st-card-image" />
            {view.isNew(`evidence:${e.id}`) && <span className="st-badge tag">{text.newBadge}</span>}
            <b>{e.name}</b>
            <span>{e.summary}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function EvidenceSheet({ evidenceId, onClose }: { evidenceId: string | null; onClose: () => void }) {
  const { view } = useGame();
  const evidence = view.evidence.find((e) => e.id === evidenceId);
  return (
    <Sheet open={evidence !== undefined} title={evidence?.name ?? ''} onClose={onClose}>
      {evidence && <EvidenceDetail evidence={evidence} />}
    </Sheet>
  );
}
