import { useEffect, useRef, useState } from 'react';
import type { Block } from '../../../data/schema';
import type { GradeResult } from '../../game/contract';
import { useGame } from '../../game';
import { AssetImage } from '../components/AssetImage';
import { Blocks } from '../components/Blocks';
import { Sheet } from '../components/Sheet';
import { screenArt } from '../shell/art';
import { text } from './text';

export default function Result({ result, epilogue }: { result: GradeResult; epilogue: Block[] }) {
  const { state, dispatch } = useGame();
  const [confirming, setConfirming] = useState(false);
  const { breakdown } = result;
  const solved = state.outcome === 'solved';
  const heading = useRef<HTMLHeadingElement>(null);
  // 지목 버튼이 사라진 뒤에는 결말 제목으로 옮긴다. 메뉴로 들어온 때의 초점은 건드리지 않는다.
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus();
  }, []);

  return (
    <div className={solved ? 'fn-result' : 'fn-result fn-failed'}>
      <h2 data-testid="fn-outcome" ref={heading} tabIndex={-1}>{solved ? text.solvedTitle : text.failedTitle}</h2>

      <section className="paper fn-panel fn-epilogue" data-testid="fn-epilogue">
        <AssetImage src={solved ? screenArt.endingSolved : screenArt.endingFailed} alt="" className="sh-art" />
        <Blocks blocks={epilogue} />
      </section>

      <section className="paper pinned fn-panel fn-rank" data-testid="fn-rank" aria-labelledby="fn-rank-title">
        <h3 id="fn-rank-title">{text.rank}</h3>
        <p className="fn-stamp">{result.rankId}</p>
        <p>
          <strong>{result.title}</strong>
        </p>
        <p>{result.text}</p>
      </section>

      <section className="panel fn-panel fn-score" data-testid="fn-score" aria-labelledby="fn-score-title">
        <h3 id="fn-score-title">{text.breakdown}</h3>
        <dl className="fn-rows">
          <div>
            <dt>
              {text.base} ({text.attempt(breakdown.solvedOnAttempt)})
            </dt>
            <dd>{text.points(breakdown.base)}</dd>
          </div>
          <div>
            <dt>{text.contradictions(breakdown.foundContradictions)}</dt>
            <dd>{text.points(breakdown.contradictions)}</dd>
          </div>
          <div>
            <dt>{text.hints(breakdown.hintsUsed)}</dt>
            <dd>{text.points(breakdown.hints)}</dd>
          </div>
          <div className="fn-total">
            <dt>{text.total}</dt>
            <dd>{text.points(result.score)}</dd>
          </div>
        </dl>
      </section>

      <button type="button" className="button fn-button" onClick={() => setConfirming(true)} data-testid="fn-restart">
        {text.restart}
      </button>

      <Sheet open={confirming} title={text.restartTitle} onClose={() => setConfirming(false)}>
        <p>{text.restartBody}</p>
        <div className="sheet-actions">
          <button
            type="button"
            className="button fn-button"
            onClick={() => setConfirming(false)}
            data-testid="fn-restart-cancel"
          >
            {text.restartCancel}
          </button>
          <button
            type="button"
            className="button primary fn-button"
            onClick={() => {
              setConfirming(false);
              dispatch({ type: 'reset' });
            }}
            data-testid="fn-restart-confirm"
          >
            {text.restartConfirm}
          </button>
        </div>
      </Sheet>
    </div>
  );
}
