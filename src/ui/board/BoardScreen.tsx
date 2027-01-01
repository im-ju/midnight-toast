import './board.css';
import { useState } from 'react';
import type { Evidence, Person } from '../../../data/schema';
import { useGame } from '../../game';
import { AssetImage } from '../components/AssetImage';
import { EvidenceDetail } from '../components/EvidenceDetail';
import { Sheet } from '../components/Sheet';
import { play } from '../sound/player';
import { MapSection } from './MapSection';
import { boardText as text } from './text';

export default function BoardScreen() {
  const { caseFile, view, dispatch } = useGame();
  const [openedId, setOpenedId] = useState<string>();
  const opened = view.evidence.find((e) => e.id === openedId);
  const evidence = [...view.evidence].sort((a, b) => a.round - b.round);
  const placeName = (id?: string) => view.locations.find((l) => l.id === id)?.name;

  const open = (e: Evidence) => {
    play('card');
    setOpenedId(e.id);
    dispatch({ type: 'markSeen', keys: [`evidence:${e.id}`] });
  };

  return (
    <div className="bd-board cork">
      <section className="bd-people-section" aria-labelledby="bd-h-people">
        <h2 id="bd-h-people" className="label">
          {text.suspects}
        </h2>
        <ul className="bd-people">
          {caseFile.suspects.map((s) => {
            const retracted = view.statements(s.id).filter((x) => x.retracted).length;
            const secrets = view.secrets(s.id).filter((x) => x.revealed).length;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  className="bd-person paper pinned"
                  data-testid={`bd-suspect-${s.id}`}
                  title={text.interrogate(s.name)}
                  onClick={() => {
                    dispatch({ type: 'selectSuspect', suspectId: s.id });
                    dispatch({ type: 'setScreen', screen: 'interrogation' });
                  }}
                >
                  <PersonCard person={s} />
                  {retracted > 0 && <span className="stamp">{text.retracted(retracted)}</span>}
                  {secrets > 0 && <span className="stamp">{text.secrets(secrets)}</span>}
                </button>
              </li>
            );
          })}
          <li>
            <div className="bd-person bd-victim paper pinned">
              <PersonCard person={caseFile.victim} />
              <span className="stamp">{text.victim}</span>
            </div>
          </li>
        </ul>
      </section>

      <MapSection onOpen={open} />

      <section className="bd-evidence" aria-labelledby="bd-h-evidence">
        <h2 id="bd-h-evidence" className="label">
          {text.evidence}
        </h2>
        {evidence.length === 0 && <p>{text.noEvidence}</p>}
        <ul className="bd-evidence-grid">
          {evidence.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className="bd-evidence-card paper"
                data-testid={`bd-evidence-${e.id}`}
                onClick={() => open(e)}
              >
                <AssetImage src={e.image} alt="" kind={e.kind} />
                <span>
                  <span className="bd-badge">{caseFile.stages[e.round - 1]?.kicker}</span>
                  {view.isNew(`evidence:${e.id}`) && <span className="bd-new">{text.isNew}</span>}
                  <b>{e.name}</b>
                  <span>{e.summary}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="bd-timeline-section panel" aria-labelledby="bd-h-timeline">
        <h2 id="bd-h-timeline" className="label">
          {text.timeline}
        </h2>
        {view.timeline.length === 0 && <p>{text.noTimeline}</p>}
        <ol className="bd-timeline">
          {view.timeline.map((t) => (
            <li key={t.id} className={t.uncertain ? 'bd-uncertain' : undefined}>
              <time>{t.time}</time>
              <div>
                <b>{t.label}</b>
                {t.uncertain && <span className="tag">{text.uncertain}</span>}
                {t.detail && <p>{t.detail}</p>}
                {placeName(t.locationId) && <p className="bd-place">{placeName(t.locationId)}</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <Sheet open={opened !== undefined} title={opened?.name ?? ''} onClose={() => setOpenedId(undefined)}>
        {opened && <EvidenceDetail evidence={opened} />}
      </Sheet>
    </div>
  );
}

function PersonCard({ person }: { person: Person }) {
  return (
    <>
      <AssetImage src={person.portrait} alt="" kind="portrait" />
      <span className="bd-person-text">
        <b>{person.name}</b>
        <span className="bd-role">{text.person(person.age, person.role)}</span>
        <span>{person.blurb}</span>
      </span>
    </>
  );
}
