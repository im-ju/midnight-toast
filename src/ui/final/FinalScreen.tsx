import { useGame } from '../../game';
import Accuse from './Accuse';
import './final.css';
import Result from './Result';
import { text } from './text';
import Timeline from './Timeline';

export default function FinalScreen() {
  const { view, state } = useGame();
  // 낭독기가 놓치지 않도록 알림 영역은 화면이 바뀌어도 그대로 둔다.
  return (
    <>
      <p className="visually-hidden" role="status">
        {view.result && (state.outcome === 'solved' ? text.solvedTitle : text.failedTitle)}
      </p>
      <FinalBody />
    </>
  );
}

function FinalBody() {
  const { view } = useGame();


  if (view.result && view.epilogue) return <Result result={view.result} epilogue={view.epilogue} />;
  if (view.canAccuse) return <Accuse />;

  return (
    <div className="fn-locked">
      <section className="panel fn-panel fn-lock" data-testid="fn-locked">
        <h2>{text.lockedTitle}</h2>
        <p>{text.lockedBody}</p>
      </section>
      <Timeline />
    </div>
  );
}
