import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { Drawing } from './Drawing.tsx';
import { BackIcon, DownIcon, Mark } from './icons.tsx';
import { STATUS, type ViewerState } from './prism.ts';
import { Link, useAddress, viewerAddress } from './router.tsx';

interface Props {
  title: string;
  /** The viewers to change to, and the one that is shown. */
  viewers: ViewerState[];
  current?: ViewerState;
  children?: ReactNode;
}

/** The thin header of every page but the first one: the way back, and to the other viewers. */
export function Bar({ title, viewers, current, children }: Props) {
  const list = useRef<HTMLDialogElement>(null);
  const address = useAddress();
  // The browser can leave the page while the list is open, and nothing else works until it closes.
  useEffect(() => list.current?.close(), [address]);
  const open = (): void => {
    list.current?.showModal();
    list.current?.querySelector<HTMLElement>('[aria-current]')?.focus();
  };
  const close = ({ target }: MouseEvent): void => {
    // A click next to the list is one on the dialog itself.
    if (target === list.current || (target as Element).closest('a')) list.current?.close();
  };
  return (
    <>
      <header className="bar" data-area={current?.area}>
        <Link
          href="/"
          className="bar-button bar-back"
          aria-label="Back to all views"
          title="Back to all views"
        >
          <BackIcon />
          <Mark size={22} />
        </Link>
        <h1>
          <button
            type="button"
            className="bar-button"
            aria-haspopup="dialog"
            title="Change the view"
            onClick={open}
          >
            {title}
            <DownIcon />
          </button>
        </h1>
        {children}
      </header>
      <dialog ref={list} className="switcher" aria-label="Change the view" onClick={close}>
        <nav aria-label="Viewers">
          {viewers.map((viewer) => (
            <Link
              key={viewer.id}
              href={viewerAddress(viewer.id)}
              className="choice"
              data-area={viewer.area}
              aria-current={viewer === current ? 'page' : undefined}
            >
              <Drawing id={viewer.id} />
              <span className="choice-text">
                <span className="choice-title">{viewer.title}</span>
                {viewer.status === 'ready' ? (
                  <span className="area">{viewer.area}</span>
                ) : (
                  <span className="quiet">{STATUS[viewer.status]}</span>
                )}
              </span>
            </Link>
          ))}
        </nav>
      </dialog>
    </>
  );
}
