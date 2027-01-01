import { useEffect, useState } from 'react';

/** 누른 버튼이 사라질 때, 다시 그린 뒤 초점을 옮길 곳을 data-testid로 정한다. */
export function useFocusAfterRender() {
  const [testId, setTestId] = useState<string>();
  useEffect(() => {
    if (!testId) return;
    document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.focus();
    setTestId(undefined);
  }, [testId]);
  return setTestId;
}
