import { useState } from 'react';
import type { Evidence } from '../../../data/schema';
import { useGame } from '../../game';
import { AssetImage } from '../components/AssetImage';
import { boardText as text } from './text';

export function MapSection({ onOpen }: { onOpen: (evidence: Evidence) => void }) {
  const { caseFile, view } = useGame();
  const [selectedId, setSelectedId] = useState<string>();
  const selected = view.locations.find((l) => l.id === selectedId);
  const found = view.evidence.filter((e) => selected && e.locationId === selected.id);

  return (
    <section className="bd-map-section" aria-labelledby="bd-h-map">
      <h2 id="bd-h-map" className="label">
        {text.map}
      </h2>
      <div className="bd-map pinned">
        <AssetImage src={caseFile.map.image} alt={caseFile.map.alt} kind="map" />
        {view.locations.map((l) => {
          // 나중에 열리는 위치가 있어도 번호가 바뀌지 않게 전체 목록의 순서를 쓴다.
          const number = caseFile.map.locations.findIndex((x) => x.id === l.id) + 1;
          return (
            <button
              key={l.id}
              type="button"
              className="bd-pin"
              data-testid={`bd-pin-${l.id}`}
              style={{ left: `${l.x}%`, top: `${l.y}%` }}
              aria-label={text.pin(number, l.name)}
              aria-pressed={l.id === selectedId}
              title={l.name}
              onClick={() => setSelectedId(l.id)}
            >
              <span>{number}</span>
            </button>
          );
        })}
      </div>
      <div className="bd-place-note paper" aria-live="polite">
        {selected ? (
          <>
            <h3>{selected.name}</h3>
            <p>{selected.description}</p>
            {found.map((e) => (
              <button key={e.id} type="button" className="button" onClick={() => onOpen(e)}>
                {e.name}
              </button>
            ))}
          </>
        ) : (
          <p>{text.pinPrompt}</p>
        )}
      </div>
    </section>
  );
}
