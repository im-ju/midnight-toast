import './components.css';
import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef } from 'react';
import { componentText } from './text';

interface SheetProps {
  open: boolean;
  title: string;
  /** 닫기 버튼, Esc, 바깥 누르기에서 부른다 */
  onClose: () => void;
  children: ReactNode;
}

const TABBABLE = 'button, input, select, textarea, a[href], summary, [tabindex]:not([tabindex="-1"])';

/** 창의 처음이나 끝에서 Tab을 누르면 반대쪽으로 돌린다. 그냥 두면 초점이 브라우저 주소창으로 나간다. */
function wrapFocus(e: KeyboardEvent<HTMLDialogElement>) {
  const active = document.activeElement!;
  const list = [...e.currentTarget.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) => !el.matches(':disabled') && el.getClientRects().length > 0,
  );
  const side = e.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  // 라디오 묶음은 Tab 한 번에 지나가므로 같은 이름은 남은 것으로 치지 않는다.
  const name = active.getAttribute('name');
  if (list.some((el) => active.compareDocumentPosition(el) & side && (!name || el.getAttribute('name') !== name))) return;
  e.preventDefault();
  (e.shiftKey ? list.at(-1) : list[0])?.focus();
}

/** 겹쳐 뜨는 창. 배경 잠그기와 초점 되돌리기는 브라우저의 dialog가 한다. */
export function Sheet({ open, ...rest }: SheetProps) {
  return open ? <OpenSheet {...rest} /> : null;
}

function OpenSheet({ title, onClose, children }: Omit<SheetProps, 'open'>) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // 닫힐 때 브라우저가 원래 초점으로 돌려놓도록 DOM에서 빠지기 전에 close를 부른다.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      onKeyDown={(e) => e.key === 'Tab' && wrapFocus(e)}
      ref={ref}
      className="sheet"
      data-testid="sheet"
      aria-labelledby={titleId}
      onClose={(e) => e.target === ref.current && !ref.current.open && onClose()}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet-frame">
        <header className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="button" data-testid="sheet-close" onClick={onClose}>
            {componentText.close}
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </dialog>
  );
}
