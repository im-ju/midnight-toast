import './components.css';
import type { Evidence } from '../../../data/schema';
import { useGame } from '../../game';
import { AssetImage } from './AssetImage';
import { Blocks } from './Blocks';
import { componentText as text } from './text';

/** 증거의 그림, 본문, 지금 보이는 세부 항목. Sheet 안에 놓는다. */
export function EvidenceDetail({ evidence }: { evidence: Evidence }) {
  const items = useGame().view.evidenceItems(evidence.id);
  return (
    <div className="evidence-detail">
      <div className="evidence-detail-image">
        <AssetImage src={evidence.image} alt={evidence.name} kind={evidence.kind} />
      </div>
      <div className="evidence-detail-text">
        <p className="tag">{text.kinds[evidence.kind]}</p>
        <p className="evidence-detail-summary">{evidence.summary}</p>
        <Blocks blocks={evidence.detail} />
      </div>
      {items.length > 0 && (
        <section className="evidence-items">
          <h3>{text.items(items.length)}</h3>
          <ul>
            {items.map((item) => (
              <li key={item.id} className="evidence-item">
                <p className="evidence-item-head">
                  <b>{item.label}</b>
                  {item.time && <time>{item.time}</time>}
                </p>
                {item.image && <AssetImage src={item.image} alt={item.label} kind={evidence.kind} />}
                <Blocks blocks={item.detail} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
