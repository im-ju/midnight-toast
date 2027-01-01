import { useEffect, useRef, useState } from 'react';
import type { Axis } from '../../game/contract';
import { useGame } from '../../game';
import { AssetImage } from '../components/AssetImage';
import { Sheet } from '../components/Sheet';
import { text } from './text';
import Timeline from './Timeline';

const AXES: Axis[] = ['culprit', 'motive', 'method'];

export default function Accuse() {
  const { caseFile, view, dispatch } = useGame();
  const last = view.lastAttempt;
  // 지난 시도의 값을 남겨 둔다. 새로고침 뒤에도 상태에서 다시 채워진다.
  const [picks, setPicks] = useState<Record<Axis, string>>({
    culprit: last?.culprit ?? '',
    motive: last?.motive ?? '',
    method: last?.method ?? '',
  });
  const [confirming, setConfirming] = useState(false);
  // 확인 창 하나에서 지목은 한 번만 보낸다. click이 다시 그리기 전에 두 번 들어올 수 있다.
  const sent = useRef(false);
  const feedback = useRef<HTMLDivElement>(null);
  const seenAttempt = useRef(last);

  useEffect(() => {
    if (last && last !== seenAttempt.current) feedback.current?.focus();
    seenAttempt.current = last;
  }, [last]);

  // 선택지는 데이터에 적힌 순서 그대로 보여 준다.
  const options: Record<Axis, { id: string; label: string }[]> = {
    culprit: caseFile.suspects.map((s) => ({ id: s.id, label: s.name })),
    motive: caseFile.accusation.motives,
    method: caseFile.accusation.methods,
  };
  const labelOf = (axis: Axis, id: string) => options[axis].find((o) => o.id === id)?.label;
  const complete = AXES.every((axis) => picks[axis] !== '');
  const same = last !== null && AXES.every((axis) => picks[axis] === last[axis]);

  /** 지난 시도에 대한 표시. 맞음은 틀린 축에 들지 않은 축에만 붙는다. */
  const verdict = (axis: Axis) => {
    if (!last) return null;
    const right = !last.wrong.includes(axis);
    if (picks[axis] === last[axis]) {
      return (
        <span className={right ? 'tag fn-tag fn-tag-right' : 'tag fn-tag fn-tag-wrong'}>
          {right ? text.lastRight : text.lastWrong}
        </span>
      );
    }
    return right ? <span className="tag fn-tag">{text.rightWas(labelOf(axis, last[axis]) ?? '')}</span> : null;
  };

  const radio = (axis: Axis, id: string) => ({
    type: 'radio' as const,
    name: `fn-${axis}`,
    value: id,
    checked: picks[axis] === id,
    onChange: () => setPicks((p) => ({ ...p, [axis]: id })),
    'data-testid': `fn-${axis}-${id}`,
  });

  const submit = () => {
    if (sent.current) return;
    sent.current = true;
    setConfirming(false);
    dispatch({ type: 'accuse', ...picks });
  };

  return (
    <div className="fn-layout">
      <div className="fn-main">
        <p className="fn-intro">
          {text.intro} <strong data-testid="fn-attempts">{text.attemptsLeft(view.attemptsLeft)}</strong>
        </p>

        {last && last.wrong.length > 0 && (
          <div className="panel fn-panel fn-wrong" role="alert" tabIndex={-1} ref={feedback} data-testid="fn-feedback">
            <h2>{text.wrongTitle}</h2>
            {last.wrong.map((axis) => (
              <p key={axis} data-testid={`fn-wrong-${axis}`}>
                {caseFile.accusation.wrongAxis[axis]}
              </p>
            ))}
          </div>
        )}

        <div className="cork fn-slots">
        {AXES.map((axis) => (
          <fieldset key={axis} className="paper pinned fn-slot">
            <legend>{text.axis[axis]}</legend>
            <p className={picks[axis] ? 'fn-picked' : 'fn-picked fn-empty'}>
              <span>{labelOf(axis, picks[axis]) ?? text.notPicked}</span>
              {verdict(axis)}
            </p>
            {axis === 'culprit' ? (
              <div className="fn-suspects">
                {caseFile.suspects.map((s) => (
                  <label key={s.id} className="fn-option fn-suspect">
                    <input {...radio(axis, s.id)} />
                    <AssetImage src={s.portrait} alt="" kind="portrait" className="fn-portrait" />
                    <span className="fn-name">{s.name}</span>
                    <span className="fn-role">{s.role}</span>
                  </label>
                ))}
              </div>
            ) : (
              <div className="fn-choices">
                {options[axis].map((o) => (
                  <label key={o.id} className="fn-option">
                    <input {...radio(axis, o.id)} />
                    <span>{o.label}</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        ))}
        </div>
      </div>

      {/* 화면 아래에 붙어 있어, 고른 자리에서 바로 지목할 수 있다 */}
      <section className="fn-bar" aria-label={text.checklist}>
        <ul className="fn-checklist">
          {AXES.map((axis) => (
            <li key={axis} className={picks[axis] ? 'fn-done' : undefined}>
              <span>{text.axis[axis]}</span>
              <span className="tag fn-tag">{picks[axis] ? text.done : text.todo}</span>
            </li>
          ))}
        </ul>
        {same && <p>{text.sameAsBefore}</p>}
        <button
          type="button"
          className="button primary fn-button fn-submit"
          disabled={!complete}
          onClick={() => {
            sent.current = false;
            setConfirming(true);
          }}
          data-testid="fn-submit"
        >
          {text.submit}
        </button>
      </section>

      <Timeline />

      <Sheet open={confirming} title={text.confirmTitle} onClose={() => setConfirming(false)}>
        <dl className="fn-rows">
          {AXES.map((axis) => (
            <div key={axis}>
              <dt>{text.axis[axis]}</dt>
              <dd>{labelOf(axis, picks[axis])}</dd>
            </div>
          ))}
        </dl>
        <p>{text.confirmBody(view.attemptsLeft)}</p>
        <div className="sheet-actions">
          <button type="button" className="button fn-button" onClick={() => setConfirming(false)} data-testid="fn-cancel">
            {text.cancel}
          </button>
          <button type="button" className="button primary fn-button" onClick={submit} data-testid="fn-confirm">
            {text.confirm}
          </button>
        </div>
      </Sheet>
    </div>
  );
}
