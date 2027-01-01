import './ui/shell/shell.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { useGame } from './game';
import { StartScreen } from './ui/shell/StartScreen';
import { screenComponents, screenOrder } from './ui/shell/screens';
import { shellText } from './ui/shell/text';
import { play } from './ui/sound/player';
import { SoundButtons } from './ui/sound/SoundButtons';
import { useGameSounds } from './ui/sound/useGameSounds';

export function App() {
  const [entered, setEntered] = useState(false);
  useGameSounds();
  const enter = () => {
    play('start');
    setEntered(true);
  };
  return entered ? <Game /> : <StartScreen onEnter={enter} />;
}

function Game() {
  const { caseFile, state, view, dispatch } = useGame();
  const { screen } = state;
  const Screen = screenComponents[screen];
  const heading = useRef<HTMLHeadingElement>(null);
  // 결말 화면에는 '처음부터 다시'가 따로 있다.
  const hasOwnRestart = screen === 'final' && view.result !== null;

  useLayoutEffect(() => {
    document.title = shellText.documentTitle(shellText.screens[screen], caseFile.title);
    window.scrollTo(0, 0);
    // 시작 화면이나 다른 화면에서 누른 버튼은 사라지므로 초점을 새 화면의 제목으로 옮긴다.
    heading.current?.focus({ preventScroll: true });
  }, [caseFile, screen]);

  const reset = () => {
    if (!window.confirm(shellText.resetConfirm)) return;
    dispatch({ type: 'reset' });
    heading.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <header className="sh-top">
        <div className="sh-case-title">
          <span className="sh-file-no paper">{shellText.fileNo(caseFile.fileNo)}</span>
          <p>
            <b>{caseFile.title}</b>
            <span>{caseFile.subtitle}</span>
          </p>
          <SoundButtons />
        </div>
        <nav aria-label={shellText.nav}>
          {screenOrder.map((id, i) => {
            const count = view.newCount(id);
            return (
              <button
                key={id}
                type="button"
                data-testid={`sh-nav-${id}`}
                aria-current={id === screen ? 'page' : undefined}
                onClick={() => dispatch({ type: 'setScreen', screen: id })}
              >
                <span className="sh-nav-no" aria-hidden>
                  {`0${i + 1}`}
                </span>
                {shellText.screens[id]}
                {count > 0 && (
                  <span className="sh-new" role="img" aria-label={shellText.newCount(count)}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>
      <main className={`sh-main sh-at-${screen}`}>
        <div className="sh-screen-title">
          <h1 ref={heading} tabIndex={-1}>
            {shellText.screens[screen]}
          </h1>
          {/* 진행 화면은 목표를, 심문 화면은 안내 한 줄을 스스로 보여 준다 */}
          {screen !== 'story' && screen !== 'interrogation' && <p>{view.stage.objective}</p>}
        </div>
        <Screen />
        {!hasOwnRestart && (
          <footer className="sh-foot">
            <button type="button" className="button" data-testid="sh-reset" onClick={reset}>
              {shellText.reset}
            </button>
          </footer>
        )}
      </main>
    </>
  );
}
