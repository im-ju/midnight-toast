import { useEffect, useRef, useState } from 'react';
import type { Statement, Suspect } from '../../../data/schema';
import { useGame } from '../../game';
import { AssetImage } from '../components/AssetImage';
import { Blocks } from '../components/Blocks';
import { Sheet } from '../components/Sheet';
import { play } from '../sound/player';
import { LogResult } from './LogResult';
import { text } from './text';

/** 모순 지적 창: 증거 → (세부 항목) → 제시 → 결과 */
export function ConfrontSheet({
  suspect,
  statement,
  onClose,
}: {
  suspect: Suspect;
  statement: Statement;
  onClose: () => void;
}) {
  const { view, dispatch } = useGame();
  const [evidenceId, setEvidenceId] = useState<string>();
  const [itemId, setItemId] = useState<string>();
  // 제시하기 직전의 기록 길이. 기록이 늘면 마지막 항목이 결과다.
  const [presentedAt, setPresentedAt] = useState<number>();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const log = view.suspectLog(suspect.id);
  const last = presentedAt !== undefined && log.length > presentedAt ? log[log.length - 1] : undefined;
  const outcome = last && last.kind !== 'question' ? last : undefined;
  const evidence = view.evidence.find((e) => e.id === evidenceId);
  const items = evidence ? view.evidenceItems(evidence.id) : [];
  const item = items.find((i) => i.id === itemId);
  const step = outcome ? 'outcome' : evidence ? 'review' : 'evidence';

  // 단계가 바뀌면 그 단계의 제목으로 초점을 옮긴다. 처음 열 때의 초점은 창이 정한다.
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current && step === 'evidence') return;
    firstStep.current = false;
    headingRef.current?.focus();
  }, [step]);

  const pick = (id?: string) => {
    if (id) play('card');
    setEvidenceId(id);
    setItemId(undefined);
    setPresentedAt(undefined);
  };

  return (
    <Sheet open title={text.confront} onClose={onClose}>
      <div className="ig-sheet">
        <p className="visually-hidden" role="status">
          {outcome && (outcome.kind === 'miss' ? text.missed : text.solved)}
        </p>
        <blockquote className="ig-target paper">
          <span className="topic">{statement.topic}</span>
          <p>{statement.text}</p>
        </blockquote>

        {step === 'evidence' && (
          <>
            <h3 ref={headingRef} tabIndex={-1}>
              {text.pickEvidence}
            </h3>
            {view.evidence.length === 0 && <p>{text.noEvidence}</p>}
            <ul className="ig-evidence-list">
              {view.evidence.map((e) => (
                <li key={e.id}>
                  <button type="button" className="ig-evidence paper" data-testid={`ig-evidence-${e.id}`} onClick={() => pick(e.id)}>
                    <AssetImage src={e.image} alt="" kind={e.kind} className="ig-thumb" />
                    <span>
                      <b>{e.name}</b>
                      <span>{e.summary}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {step === 'review' && evidence && (
          <>
            <h3 ref={headingRef} tabIndex={-1}>
              {evidence.name}
            </h3>
            <Blocks blocks={evidence.detail} />
            {items.length > 0 && (
              <fieldset className="ig-items">
                <legend>{text.pickItem}</legend>
                {items.map((i) => (
                  <label key={i.id} className="ig-item">
                    <input
                      type="radio"
                      name="ig-item"
                      data-testid={`ig-item-${i.id}`}
                      checked={i.id === itemId}
                      onChange={() => setItemId(i.id)}
                    />
                    <span>{i.time ? `${i.time} · ${i.label}` : i.label}</span>
                  </label>
                ))}
              </fieldset>
            )}
            {item && (
              <div className="ig-item-detail">
                {item.image && <AssetImage src={item.image} alt={item.label} kind={evidence.kind} />}
                <Blocks blocks={item.detail} />
              </div>
            )}
            {/* 규칙이 상태를 바꾸지 않은 경우(이미 찾은 모순) */}
            {presentedAt !== undefined && <p role="status">{text.alreadyFound}</p>}
            <div className="sheet-actions">
              <button type="button" className="button" data-testid="ig-back" onClick={() => pick()}>
                {text.back}
              </button>
              <button
                type="button"
                className="button primary"
                data-testid="ig-present"
                disabled={items.length > 0 && !item}
                onClick={() => {
                  setPresentedAt(log.length);
                  dispatch({
                    type: 'present',
                    suspectId: suspect.id,
                    statementId: statement.id,
                    evidenceId: evidence.id,
                    itemId,
                  });
                }}
              >
                {text.present}
              </button>
            </div>
          </>
        )}

        {outcome && (
          <div className={`ig-outcome ig-outcome-${outcome.kind}`} data-testid={`ig-outcome-${outcome.kind}`}>
            <h3 ref={headingRef} tabIndex={-1}>
              {outcome.kind === 'miss' ? text.missed : text.solved}
            </h3>
            <LogResult suspect={suspect} entry={outcome} />
            <div className="sheet-actions">
              {outcome.kind === 'miss' && (
                <button type="button" className="button" data-testid="ig-retry" onClick={() => pick()}>
                  {text.retry}
                </button>
              )}
              <button type="button" className="button primary" data-testid="ig-done" onClick={onClose}>
                {text.done}
              </button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
