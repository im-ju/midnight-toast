import { createContext, type ReactNode, useContext, useEffect, useMemo, useReducer } from 'react';
import type { CaseFile } from '../../data/schema.ts';
import type { Action, GameApi, GameState } from './contract.ts';
import { reduce } from './reduce.ts';
import { adoptProgress, loadState, saveState, watchState } from './storage.ts';
import { buildView } from './view.ts';

const GameContext = createContext<GameApi | null>(null);

interface Props {
  caseFile: CaseFile;
  children: ReactNode;
}

/** 사건이 바뀌면 상태도 그 사건의 저장에서 새로 시작한다. */
export function GameProvider(props: Props) {
  return <CaseProvider key={props.caseFile.caseId} {...props} />;
}

/** saved: 저장소에서 받은 그대로라 다시 저장하지 않아도 되는 상태 */
interface Held {
  state: GameState;
  saved: boolean;
}

function CaseProvider({ caseFile, children }: Props) {
  const [{ state, saved }, dispatch] = useReducer(
    (held: Held, action: Action | { type: 'adopt'; next: GameState }): Held => {
      if (action.type === 'adopt') return { state: adoptProgress(held.state, action.next), saved: true };
      const state = reduce(caseFile, held.state, action);
      return state === held.state ? held : { state, saved: false };
    },
    caseFile,
    (c) => ({ state: loadState(c), saved: true }),
  );

  // 받은 상태는 다시 저장하지 않는다. 열기만 해서는 저장이 생기지 않고, 두 탭이 서로 덮어쓰지도 않는다.
  useEffect(() => {
    if (!saved) saveState(caseFile, state);
  }, [caseFile, state, saved]);
  useEffect(() => watchState(caseFile, (next) => dispatch({ type: 'adopt', next })), [caseFile]);

  const view = useMemo(() => buildView(caseFile, state), [caseFile, state]);
  const game = useMemo(() => ({ caseFile, state, view, dispatch }), [caseFile, state, view]);
  return <GameContext value={game}>{children}</GameContext>;
}

export function useGame(): GameApi {
  const game = useContext(GameContext);
  if (!game) throw new Error('GameProvider 밖에서 useGame을 불렀다');
  return game;
}
