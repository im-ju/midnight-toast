import { useEffect, useRef, useState } from 'react';
import type { Suspect } from '../../../data/schema';
import { useGame } from '../../game';
import { AssetImage } from '../components/AssetImage';
import { Blocks } from '../components/Blocks';
import { ConfrontSheet } from './ConfrontSheet';
import { LogResult } from './LogResult';
import { text } from './text';
import './interrogation.css';

export default function InterrogationScreen() {
  const { caseFile, state, view, dispatch } = useGame();
  const suspect = caseFile.suspects.find((s) => s.id === state.selectedSuspectId) ?? caseFile.suspects[0];

  return (
    <div className="ig-screen">
      <p className="ig-lead">{text.lead}</p>

      <div className="ig-side">
        <div className="ig-picker" role="group" aria-label={text.pick}>
          {caseFile.suspects.map((s) => {
            const hasNew = view.statements(s.id).some(({ statement }) => view.isNew(`statement:${statement.id}`));
            return (
              <button
                key={s.id}
                type="button"
                data-testid={`ig-suspect-${s.id}`}
                aria-pressed={s.id === suspect.id}
                onClick={() => dispatch({ type: 'selectSuspect', suspectId: s.id })}
              >
                <AssetImage src={s.portrait} alt="" kind="portrait" className="ig-thumb" />
                <span className="ig-who">
                  <span>{s.name}</span>
                  {hasNew && <span className="ig-new">{text.hasNew}</span>}
                </span>
              </button>
            );
          })}
        </div>
        <section className="ig-profile" aria-labelledby="ig-name">
          <AssetImage src={suspect.portrait} alt={suspect.name} kind="portrait" className="ig-portrait" />
          <div className="ig-nameplate">
            <h2 id="ig-name">{suspect.name}</h2>
            <p>{text.person(suspect.age, suspect.role)}</p>
            <p>{suspect.relation}</p>
          </div>
        </section>
      </div>

      <Record key={suspect.id} suspect={suspect} />
    </div>
  );
}

function Record({ suspect }: { suspect: Suspect }) {
  const { view, dispatch } = useGame();
  const [targetId, setTargetId] = useState<string>();
  const statementsRef = useRef<HTMLOListElement>(null);
  const logRef = useRef<HTMLOListElement>(null);
  // 방금 질문했으면 새로 쌓인 답으로 옮겨 간다.
  const jumpToNewAnswer = useRef(false);

  const statements = view.statements(suspect.id);
  const questions = view.questions(suspect.id);
  const log = view.suspectLog(suspect.id);
  const target = statements.find((s) => s.statement.id === targetId)?.statement;

  // 지적에 성공하면 '모순 지적' 버튼이 사라져 창이 돌려놓을 곳이 없다. 그때는 그 진술로 옮긴다.
  const lastTarget = useRef<string>(undefined);
  useEffect(() => {
    if (!targetId && lastTarget.current && document.activeElement === document.body) {
      document.querySelector<HTMLElement>(`[data-testid="ig-statement-${lastTarget.current}"]`)?.focus();
    }
    lastTarget.current = targetId;
  }, [targetId]);

  const show = (index: number) => {
    const entry = logRef.current?.children[index] as HTMLElement | undefined;
    entry?.focus({ preventScroll: true });
    entry?.scrollIntoView({ block: 'nearest' });
  };

  useEffect(() => {
    if (!jumpToNewAnswer.current) return;
    jumpToNewAnswer.current = false;
    show(log.length - 1);
  }, [log.length]);

  // 화면에 보인 진술만 읽은 것으로 기록한다.
  const unseen = statements
    .map(({ statement }) => `statement:${statement.id}`)
    .filter((key) => view.isNew(key))
    .join(' ');

  useEffect(() => {
    const list = statementsRef.current;
    if (!unseen || !list) return;
    const keys = new Set(unseen.split(' '));
    const observer = new IntersectionObserver(
      (entries) => {
        const seen = entries
          .filter((e) => e.isIntersecting)
          .map((e) => (e.target as HTMLElement).dataset.key!);
        if (seen.length) dispatch({ type: 'markSeen', keys: seen });
      },
      { threshold: 0.5 },
    );
    for (const li of list.children) {
      if (keys.has((li as HTMLElement).dataset.key!)) observer.observe(li);
    }
    return () => observer.disconnect();
  }, [unseen, dispatch]);

  return (
    <div className="ig-record">
      <section aria-labelledby="ig-h-statements">
        <h2 id="ig-h-statements">{text.statements}</h2>
        {statements.length === 0 && <p>{text.noStatements}</p>}
        <ol className="ig-list" ref={statementsRef}>
          {statements.map(({ statement, retracted }) => (
            <li
              key={statement.id}
              data-key={`statement:${statement.id}`}
              data-testid={`ig-statement-${statement.id}`}
              tabIndex={-1}
              className={retracted ? 'ig-statement paper ig-retracted' : 'ig-statement paper'}
            >
              <div className="ig-statement-head">
                <span className="topic">{statement.topic}</span>
                {retracted ? (
                  <span className="stamp">{text.retracted}</span>
                ) : (
                  <button
                    type="button"
                    className="button"
                    disabled={view.result !== null}
                    data-testid={`ig-confront-${statement.id}`}
                    aria-label={text.confrontLabel(statement.topic)}
                    onClick={() => setTargetId(statement.id)}
                  >
                    {text.confront}
                  </button>
                )}
              </div>
              <p>{retracted ? <s>{statement.text}</s> : statement.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="ig-h-questions">
        <h2 id="ig-h-questions">{text.questions}</h2>
        {questions.length === 0 && <p>{text.noQuestions}</p>}
        <ul className="ig-list">
          {questions.map(({ question, asked }) => (
            <li key={question.id}>
              <button
                type="button"
                className={asked ? 'ig-question ig-asked' : 'ig-question'}
                data-testid={`ig-question-${question.id}`}
                disabled={!asked && view.result !== null}
                onClick={() => {
                  if (asked) {
                    show(log.findIndex((e) => e.kind === 'question' && e.questionId === question.id));
                    return;
                  }
                  jumpToNewAnswer.current = true;
                  dispatch({ type: 'ask', suspectId: suspect.id, questionId: question.id });
                }}
              >
                <span>{question.text}</span>
                {asked && <span className="ig-asked-tag">{text.asked}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="ig-h-log">
        <h2 id="ig-h-log">{text.log}</h2>
        {log.length === 0 && <p>{text.emptyLog}</p>}
        <ol className="ig-list" ref={logRef} data-testid="ig-log">
          {log.map((entry, i) => {
            if (entry.kind === 'question') {
              const q = questions.find((x) => x.question.id === entry.questionId)?.question;
              return (
                <li key={i} tabIndex={-1} className="ig-entry">
                  <h3>{q?.text}</h3>
                  {q && <Blocks blocks={q.answer} />}
                </li>
              );
            }
            const statement = statements.find((s) => s.statement.id === entry.statementId)?.statement;
            const evidence = entry.kind === 'miss' ? view.evidence.find((e) => e.id === entry.evidenceId) : undefined;
            return (
              <li key={i} tabIndex={-1} className={`ig-entry ig-${entry.kind}`}>
                <h3>{entry.kind === 'miss' ? text.missed : text.solved}</h3>
                {statement && <p className="ig-quoted">“{statement.text}”</p>}
                {evidence && <p>{text.presented(evidence.name)}</p>}
                <LogResult suspect={suspect} entry={entry} />
              </li>
            );
          })}
        </ol>
      </section>

      {target && <ConfrontSheet suspect={suspect} statement={target} onClose={() => setTargetId(undefined)} />}
    </div>
  );
}
