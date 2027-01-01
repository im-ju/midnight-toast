import { useEffect, useRef, useState } from 'react';
import { useGame } from '../../game';
import { Sheet } from '../components/Sheet';
import { useFocusAfterRender } from '../components/useFocusAfterRender';
import { play } from '../sound/player';
import { BeatView } from './BeatView';
import { EvidenceSheet, OpenEvidence } from './EvidenceCards';
import { OnceButton } from './OnceButton';
import { RequestPanel } from './Panels';
import { text } from './text';
import './story.css';

export default function StoryScreen() {
  const { view, dispatch } = useGame();
  const [evidenceId, setEvidenceId] = useState<string | null>(null);

  const notice = useNotice();

  const openEvidence = (id: string) => {
    play('card');
    setEvidenceId(id);
    dispatch({ type: 'markSeen', keys: [`evidence:${id}`] });
  };

  return (
    <OpenEvidence value={openEvidence}>
      <div className="st-screen">
        <p className="visually-hidden" role="status">
          {notice}
        </p>
        <StageHead />
        <CurrentStage key={view.stage.id} />
        <aside className="st-side">
          <Hints />
          <PastStages />
        </aside>
      </div>
      <EvidenceSheet evidenceId={evidenceId} onClose={() => setEvidenceId(null)} />
    </OpenEvidence>
  );
}

/** 새 단계나 새 장면이 열리면 낭독기에 알릴 글 */
function useNotice() {
  const { view } = useGame();
  const [notice, setNotice] = useState('');
  const count = view.shownBeats.length;
  const before = useRef({ stage: view.stageNumber, count });
  useEffect(() => {
    if (before.current.stage !== view.stageNumber) setNotice(text.stageOpened(view.stageNumber, view.stage.title));
    else if (count > before.current.count) setNotice(text.beatOpened(count));
    // 다른 탭에서 처음부터 다시 하면 같은 단계에서 장면이 줄어든다.
    else if (count < before.current.count) setNotice('');
    before.current = { stage: view.stageNumber, count };
  }, [view.stageNumber, view.stage.title, count]);
  return notice;
}

function StageHead() {
  const { view } = useGame();
  const ref = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(view.stageNumber);
  useEffect(() => {
    if (shown.current !== view.stageNumber) {
      // '다음 단계' 버튼은 사라지므로 새 단계의 제목으로 옮긴다.
      heading.current?.focus({ preventScroll: true });
      ref.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    }
    shown.current = view.stageNumber;
  }, [view.stageNumber]);

  return (
    <header className="st-head paper" ref={ref}>
      <p className="st-meta" data-testid="st-stage-number">
        {text.stageCount(view.stageNumber, view.stageCount)} · {view.stage.kicker}
      </p>
      <h2 ref={heading} tabIndex={-1}>
        {view.stage.title}
      </h2>
      <p>{view.stage.objective}</p>
      <ol className="st-progress" aria-label={text.progress}>
        {Array.from({ length: view.stageCount }, (_, i) => {
          const n = i + 1;
          // 결말이 나면 마지막 단계도 끝난 것이다.
          const done = n < view.stageNumber || view.result !== null;
          const now = !done && n === view.stageNumber;
          const state = done ? text.stepDone : now ? text.stepNow : text.stepTodo;
          return (
            <li key={n} aria-current={now ? 'step' : undefined} data-done={done || undefined}>
              <span aria-hidden>{n}</span>
              <span className="visually-hidden">{`${n} ${state}`}</span>
            </li>
          );
        })}
      </ol>
    </header>
  );
}

/** 단계마다 새로 만든다 (key). 고르다 만 선택이 다음 단계로 넘어가지 않는다. */
function CurrentStage() {
  const { view, dispatch } = useGame();
  const [confirmAdvance, setConfirmAdvance] = useState(false);
  const [showRequests, setShowRequests] = useState(false);
  const last = useRef<HTMLDivElement>(null);
  const count = view.shownBeats.length;
  const shownCount = useRef(count);

  // 새 beat가 열렸을 때만 내려간다. 새로고침 직후에는 움직이지 않는다.
  useEffect(() => {
    if (count > shownCount.current) {
      // 새 장면의 처음으로 옮긴다. 마지막 장면이면 '다음' 버튼이 사라진다.
      last.current?.focus({ preventScroll: true });
      last.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    }
    shownCount.current = count;
  }, [count]);

  const hasRequestBeat = view.stage.beats.some((b) => b.type === 'requests');
  const requestsShownHere = view.shownBeats.some((b) => b.type === 'requests');
  // 단계마다 새로 만들어지므로 한 단계에서 한 번만 넘긴다. 두 번 눌려 다음 단계까지 지나치지 않는다.
  const advanced = useRef(false);
  const advance = () => {
    if (advanced.current) return;
    advanced.current = true;
    dispatch({ type: 'advanceStage' });
  };

  return (
    <div className="st-stage">
      {view.shownBeats.map((beat, i) => (
        <div key={beat.id} ref={i === count - 1 ? last : undefined} className="st-anchor" tabIndex={-1}>
          <BeatView beat={beat} past={false} />
        </div>
      ))}

      {/* 마지막 의뢰를 쓴 뒤에도 펼쳐 둔 결과는 남긴다 */}
      {(view.canRequest || showRequests) && !requestsShownHere && (
        <section className="st-late">
          <button type="button" className="button" data-testid="st-requests-toggle" aria-expanded={showRequests} onClick={() => setShowRequests(!showRequests)}>
            {showRequests ? text.closeRequests : `${text.openRequests} (${text.requestsLeft(view.requestsLeft)})`}
          </button>
          {showRequests && <RequestPanel />}
        </section>
      )}

      <div className="st-actions">
        {view.hasMoreBeats ? (
          <button type="button" className="button primary" data-testid="st-next" onClick={() => dispatch({ type: 'nextBeat' })}>
            {text.next}
          </button>
        ) : (
          !view.isLastStage && (
            <>
              {view.pendingAction === 'vote' && (
                <p id="st-pending" role="status">
                  {text.mustVote}
                </p>
              )}
              <button
                type="button"
                className="button primary"
                data-testid="st-advance"
                disabled={!view.canAdvance}
                aria-describedby={view.pendingAction ? 'st-pending' : undefined}
                onClick={() => (hasRequestBeat && view.requestsLeft > 0 ? setConfirmAdvance(true) : advance())}
              >
                {view.stage.advanceLabel}
              </button>
            </>
          )
        )}
      </div>

      <Sheet open={confirmAdvance} title={text.requestPanel} onClose={() => setConfirmAdvance(false)}>
        <p>{text.advanceWithRequests(view.requestsLeft)}</p>
        <div className="sheet-actions">
          <OnceButton testId="st-advance-confirm" onClick={advance}>
            {text.advanceAnyway}
          </OnceButton>
          <button type="button" className="button" onClick={() => setConfirmAdvance(false)}>
            {text.cancel}
          </button>
        </div>
      </Sheet>
    </div>
  );
}

function Hints() {
  const { view, dispatch } = useGame();
  const [asking, setAsking] = useState(false);
  const canOpen = view.hasMoreHints && !view.result;
  const focusNext = useFocusAfterRender();
  return (
    <section className="st-hints panel" aria-label={text.hints}>
      <h3>{text.hints}</h3>
      <ol>
        {view.hintsShown.map((h) => (
          <li key={h.level} data-testid={`st-hint-${h.level}`} tabIndex={-1}>
            <b>{text.hintLevel(h.level)}</b> {h.text}
          </li>
        ))}
      </ol>
      {canOpen && (
        <button type="button" className="button" data-testid="st-hint" onClick={() => setAsking(true)}>
          {text.openHint}
        </button>
      )}
      <Sheet open={asking} title={text.openHint} onClose={() => setAsking(false)}>
        <p>{text.hintConfirm}</p>
        <div className="sheet-actions">
          <OnceButton
            testId="st-hint-confirm"
            onClick={() => {
              dispatch({ type: 'useHint' });
              setAsking(false);
              focusNext(`st-hint-${view.hintsShown.length + 1}`);
            }}
          >
            {text.openHint}
          </OnceButton>
          <button type="button" className="button" onClick={() => setAsking(false)}>
            {text.cancel}
          </button>
        </div>
      </Sheet>
    </section>
  );
}

function PastStages() {
  const { view } = useGame();
  const [open, setOpen] = useState<string[]>([]);
  if (view.pastStages.length === 0) return null;
  return (
    <section className="st-past panel" aria-label={text.past}>
      <h3>{text.past}</h3>
      {view.pastStages.map(({ stage, beats }) => (
        <details
          key={stage.id}
          data-testid={`st-past-${stage.id}`}
          onToggle={(e) => {
            const isOpen = e.currentTarget.open;
            setOpen((ids) => (isOpen ? [...ids, stage.id] : ids.filter((id) => id !== stage.id)));
          }}
        >
          <summary>
            {stage.kicker} · {stage.title}
          </summary>
          {open.includes(stage.id) && beats.map((beat) => <BeatView key={beat.id} beat={beat} past />)}
        </details>
      ))}
    </section>
  );
}

function scrollBehavior(): ScrollBehavior {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}
