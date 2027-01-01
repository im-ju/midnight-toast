import { useGame } from '../../game';
import { text } from './text';

export default function Timeline() {
  const { view } = useGame();
  return (
    <section className="panel fn-panel fn-times" data-testid="fn-timeline" aria-labelledby="fn-timeline-title">
      <h2 id="fn-timeline-title">{text.timeline}</h2>
      {view.timeline.length === 0 ? (
        <p>{text.timelineEmpty}</p>
      ) : (
        <ol className="fn-timeline">
          {view.timeline.map((entry) => {
            const place = view.locations.find((l) => l.id === entry.locationId);
            return (
              <li key={entry.id} className={entry.uncertain ? 'fn-uncertain' : undefined}>
                <span className="fn-time">{entry.time}</span>
                <div>
                  <strong>{entry.label}</strong>
                  {entry.uncertain && <span className="tag fn-tag">{text.uncertain}</span>}
                  {place && <span className="fn-place">{place.name}</span>}
                  {entry.detail && <p>{entry.detail}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
