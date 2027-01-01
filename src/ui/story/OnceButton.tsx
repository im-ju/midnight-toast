import { useRef } from 'react';

/** 확인 버튼. 같은 틱에 두 번 눌려도 한 번만 실행한다. 확인 창을 다시 열면 새로 만들어져 잠금이 풀린다. */
export function OnceButton({ testId, autoFocus, onClick, children }: { testId: string; autoFocus?: boolean; onClick: () => void; children: string }) {
  const done = useRef(false);
  return (
    <button
      type="button"
      className="button primary"
      data-testid={testId}
      autoFocus={autoFocus}
      onClick={() => {
        if (done.current) return;
        done.current = true;
        onClick();
      }}
    >
      {children}
    </button>
  );
}
