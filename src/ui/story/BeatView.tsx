import type { Beat } from '../../../data/schema';
import { useGame } from '../../game';
import { AssetImage } from '../components/AssetImage';
import { Blocks } from '../components/Blocks';
import { EvidenceCards } from './EvidenceCards';
import { RequestPanel, RequestResults, VotePanel } from './Panels';
import { text } from './text';

function Portrait({ suspectId, label }: { suspectId: string; label: string }) {
  const { caseFile } = useGame();
  const s = caseFile.suspects.find((x) => x.id === suspectId);
  if (!s) return null;
  return (
    <header className="st-person">
      <AssetImage src={s.portrait} alt={s.name} kind="portrait" className="st-portrait" />
      <div>
        <p className="st-meta">{label}</p>
        <h3>{s.name}</h3>
        <p>{[s.age === undefined ? undefined : text.age(s.age), s.role].filter(Boolean).join(' · ')}</p>
        <p>{s.relation}</p>
      </div>
    </header>
  );
}

/** 장면 종류마다 다른 바탕. 나머지 모양은 story.css의 st-beat-<종류>가 정한다 */
const surface: Record<Beat['type'], string> = {
  narration: 'paper',
  call: 'panel',
  intro: 'paper',
  evidence: 'cork',
  confession: 'panel',
  vote: 'paper',
  requests: 'panel',
  interrogation: 'panel',
  accusation: 'panel',
};

export function BeatView({ beat, past }: { beat: Beat; past: boolean }) {
  const { view, dispatch } = useGame();
  const title = 'title' in beat ? beat.title : undefined;
  return (
    <article className={`st-beat st-beat-${beat.type} ${surface[beat.type]}`} data-testid={`st-beat-${beat.id}`}>
      {beat.type === 'call' && <p className="st-caller">{text.caller(beat.caller)}</p>}
      {beat.type === 'intro' && <Portrait suspectId={beat.suspectId} label={text.intro} />}
      {beat.type === 'confession' && <Portrait suspectId={beat.suspectId} label={text.confession} />}
      {title && <h3>{title}</h3>}
      <Blocks blocks={beat.blocks} />
      {(beat.type === 'evidence' || beat.type === 'confession') && <EvidenceCards ids={beat.evidenceIds ?? []} />}
      {beat.type === 'vote' && <VotePanel past={past} />}
      {beat.type === 'requests' && (past ? <RequestResults /> : <RequestPanel />)}
      {!past && beat.type === 'interrogation' && (
        <button type="button" className="button primary" data-testid="st-to-interrogation" onClick={() => dispatch({ type: 'setScreen', screen: 'interrogation' })}>
          {text.toInterrogation}
        </button>
      )}
      {!past && beat.type === 'accusation' && (
        <button type="button" className="button primary" data-testid="st-to-final" onClick={() => dispatch({ type: 'setScreen', screen: 'final' })}>
          {view.result ? text.toResult : text.toFinal}
        </button>
      )}
    </article>
  );
}
