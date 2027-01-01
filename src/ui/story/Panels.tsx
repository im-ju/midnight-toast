import { useEffect, useRef, useState } from 'react';
import type { Secret } from '../../../data/schema';
import { useGame } from '../../game';
import { Blocks } from '../components/Blocks';
import { useFocusAfterRender } from '../components/useFocusAfterRender';
import { EvidenceCards } from './EvidenceCards';
import { OnceButton } from './OnceButton';
import { text } from './text';

/** 공개된 비밀. 공개 전의 title과 result는 여기로 넘기지 않는다. */
function SecretResult({ secret, name }: { secret: Secret; name: string }) {
  return (
    <article className="st-secret paper" data-testid={`st-secret-${secret.id}`} tabIndex={-1}>
      <p className="st-meta">
        {name} · {secret.probe}
      </p>
      <h4>{secret.title}</h4>
      <Blocks blocks={secret.result} />
      {secret.evidenceId && <EvidenceCards ids={[secret.evidenceId]} />}
    </article>
  );
}

function Confirm({ message, testId, onOk, onCancel }: { message: string; testId: string; onOk: () => void; onCancel: () => void }) {
  return (
    <div className="st-confirm" role="group" aria-label={message}>
      <p>{message}</p>
      <OnceButton testId={testId} autoFocus onClick={onOk}>
        {text.confirm}
      </OnceButton>
      <button type="button" className="button" onClick={onCancel}>
        {text.cancel}
      </button>
    </div>
  );
}

export function VotePanel({ past }: { past: boolean }) {
  const { caseFile, view, dispatch } = useGame();
  const [suspectId, setSuspectId] = useState<string>();
  const [secretId, setSecretId] = useState<string>();
  const [asking, setAsking] = useState(false);
  const focusNext = useFocusAfterRender();

  const voted = caseFile.suspects.flatMap((s) =>
    view.secrets(s.id).filter((x) => x.revealed && x.via === 'vote').map((x) => ({ secret: x.secret, name: s.name })),
  );
  const suspect = caseFile.suspects.find((s) => s.id === suspectId);
  const probes = suspect ? view.secrets(suspect.id) : [];
  const chosen = probes.find((x) => x.secret.id === secretId && !x.revealed)?.secret;

  return (
    <div className="st-panel">
      {voted.length > 0 && (
        <section>
          <h3>{text.voteResult}</h3>
          {voted.map((v) => (
            <SecretResult key={v.secret.id} {...v} />
          ))}
        </section>
      )}
      {!past && view.canVote && (
        <>
          <p className="st-meta">{text.votesLeft(view.votesLeft)}</p>
          <fieldset>
            <legend>{text.votePick}</legend>
            {caseFile.suspects.map((s) => (
              <label key={s.id} className="st-choice">
                <input
                  type="radio"
                  name="st-vote-suspect"
                  data-testid={`st-vote-suspect-${s.id}`}
                  checked={s.id === suspectId}
                  onChange={() => {
                    setSuspectId(s.id);
                    setSecretId(undefined);
                    setAsking(false);
                  }}
                />
                {s.name}
              </label>
            ))}
          </fieldset>
          {suspect && (
            <fieldset>
              <legend>{text.probePick(suspect.name)}</legend>
              {probes.map(({ secret, revealed }) => (
                <label key={secret.id} className="st-choice">
                  <input
                    type="radio"
                    name="st-vote-probe"
                    data-testid={`st-vote-probe-${secret.id}`}
                    disabled={revealed}
                    checked={secret.id === secretId}
                    onChange={() => {
                      setSecretId(secret.id);
                      setAsking(false);
                    }}
                  />
                  {secret.probe}
                </label>
              ))}
            </fieldset>
          )}
          {asking && suspect && chosen ? (
            <Confirm
              message={text.voteConfirm(suspect.name, chosen.probe)}
              testId="st-vote-confirm"
              onOk={() => {
                dispatch({ type: 'vote', suspectId: suspect.id, secretId: chosen.id });
                focusNext(`st-secret-${chosen.id}`);
              }}
              onCancel={() => {
                setAsking(false);
                focusNext('st-vote-submit');
              }}
            />
          ) : (
            <button type="button" className="button primary" data-testid="st-vote-submit" disabled={!chosen} onClick={() => setAsking(true)}>
              {text.voteSubmit}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function RequestPanel() {
  const { caseFile, view, dispatch } = useGame();
  const [asking, setAsking] = useState<string>();
  const [opened, setOpened] = useState<string>();
  const result = useRef<HTMLDivElement>(null);
  const focusNext = useFocusAfterRender();
  const shown = caseFile.suspects
    .flatMap((s) => view.secrets(s.id).map((x) => ({ ...x, name: s.name })))
    .find((x) => x.revealed && x.secret.id === opened);

  useEffect(() => {
    if (opened) result.current?.scrollIntoView({ block: 'nearest' });
  }, [opened]);

  return (
    <div className="st-panel">
      <p className="st-count" data-testid="st-requests-left" role="status">
        {text.requestsLeft(view.requestsLeft)}
      </p>
      <ul className="st-requests">
        {caseFile.suspects.map((s) => (
          <li key={s.id}>
            <h4>{s.name}</h4>
            {view.secrets(s.id).map(({ secret, revealed }) => (
              <div key={secret.id} className="st-request">
                <span>{secret.probe}</span>
                {revealed ? (
                  <button
                    type="button"
                    className="button"
                    data-testid={`st-result-${secret.id}`}
                    aria-expanded={opened === secret.id}
                    aria-label={`${s.name} ${secret.probe} ${opened === secret.id ? text.hideResult : text.showResult}`}
                    onClick={() => {
                      setOpened(opened === secret.id ? undefined : secret.id);
                      dispatch({ type: 'markSeen', keys: [`secret:${secret.id}`] });
                    }}
                  >
                    {opened === secret.id ? text.hideResult : text.showResult}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="button"
                    data-testid={`st-request-${secret.id}`}
                    aria-label={`${s.name} ${secret.probe} ${text.request}`}
                    disabled={!view.canRequest}
                    onClick={() => setAsking(secret.id)}
                  >
                    {text.request}
                  </button>
                )}
                {asking === secret.id && !revealed && (
                  <Confirm
                    message={text.requestConfirm(s.name, secret.probe)}
                    testId="st-request-confirm"
                    onOk={() => {
                      dispatch({ type: 'request', secretId: secret.id });
                      setAsking(undefined);
                      setOpened(secret.id);
                      focusNext(`st-secret-${secret.id}`);
                    }}
                    onCancel={() => {
                      setAsking(undefined);
                      focusNext(`st-request-${secret.id}`);
                    }}
                  />
                )}
              </div>
            ))}
          </li>
        ))}
      </ul>
      {shown && (
        <div ref={result}>
          <SecretResult secret={shown.secret} name={shown.name} />
        </div>
      )}
    </div>
  );
}

/** 지난 단계에서는 의뢰로 공개한 결과만 보여 준다. */
export function RequestResults() {
  const { caseFile, view } = useGame();
  const done = caseFile.suspects.flatMap((s) =>
    view.secrets(s.id).filter((x) => x.revealed && x.via === 'request').map((x) => ({ secret: x.secret, name: s.name })),
  );
  if (done.length === 0) return null;
  return (
    <section className="st-panel">
      <h3>{text.requestsUsed}</h3>
      {done.map((d) => (
        <SecretResult key={d.secret.id} {...d} />
      ))}
    </section>
  );
}
