import './start.css';
import { useLayoutEffect, useState } from 'react';
import { hasSave, useGame } from '../../game';
import { AssetImage } from '../components/AssetImage';
import { Sheet } from '../components/Sheet';
import { SoundButtons } from '../sound/SoundButtons';
import { screenArt } from './art';
import { shellText } from './text';

const text = shellText.start;

/** 게임에 들어가기 전 화면. 저장이 있으면 이어하기를, 없으면 새 시작을 보여 준다. */
export function StartScreen({ onEnter }: { onEnter: () => void }) {
  const { caseFile, dispatch } = useGame();
  const [confirming, setConfirming] = useState(false);
  const rules = text.ruleList(caseFile.rules);

  useLayoutEffect(() => {
    document.title = caseFile.title;
  }, [caseFile]);

  // 새 상태가 저장되어, 다음에 열면 이어하기가 나온다.
  const begin = () => {
    dispatch({ type: 'reset' });
    onEnter();
  };

  return (
    <main className="sh-start">
      <div className="sh-start-file paper pinned">
        <AssetImage src={screenArt.title} alt="" className="sh-art" />
        <p className="stamp">{shellText.fileNo(caseFile.fileNo)}</p>
        <h1>{caseFile.title}</h1>
        <p className="sh-start-subtitle">{caseFile.subtitle}</p>
        {rules.length > 0 && (
          <section aria-labelledby="sh-h-rules">
            <h2 id="sh-h-rules">{text.rules}</h2>
            <dl>
              {rules.map((rule) => (
                <div key={rule.name}>
                  <dt>{rule.name}</dt>
                  <dd>{rule.text}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <div className="sh-start-actions">
          {hasSave(caseFile) ? (
            <>
              <button type="button" className="button primary" data-testid="shell-continue" onClick={onEnter}>
                {text.resume}
              </button>
              <button type="button" className="button" data-testid="shell-restart" onClick={() => setConfirming(true)}>
                {text.restart}
              </button>
            </>
          ) : (
            <button type="button" className="button primary" data-testid="shell-start" onClick={begin}>
              {text.begin}
            </button>
          )}
        </div>
        <SoundButtons />
      </div>
      <Sheet open={confirming} title={text.restart} onClose={() => setConfirming(false)}>
        <p>{shellText.resetConfirm}</p>
        <div className="sheet-actions">
          <button type="button" className="button" onClick={() => setConfirming(false)}>
            {text.cancel}
          </button>
          <button type="button" className="button primary" data-testid="shell-restart-confirm" onClick={begin}>
            {text.restart}
          </button>
        </div>
      </Sheet>
    </main>
  );
}
