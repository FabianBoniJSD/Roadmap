import { useEffect, useId, useRef, type ReactNode } from 'react';
import { FiX } from 'react-icons/fi';
import styles from './RoadmapDialog.module.css';

type Props = {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  onClose: () => void;
};

export default function RoadmapDialog({ title, children, footer, onClose, className }: Props) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      // React can remove the dialog before the browser restores focus.
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={[styles.dialog, className].filter(Boolean).join(' ')}
      onCancel={(event) => {
        // Escape in a nested player must not close its parent editor.
        if (event.target !== event.currentTarget) return;
        // Let the parent keep the dialog open while saving or confirming unsaved changes.
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className={styles.layout}>
        <header>
          <h2 id={titleId}>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Schliessen" className="circle-button">
            <FiX aria-hidden="true" />
          </button>
        </header>
        <div className={styles.body} tabIndex={0} role="region" aria-labelledby={titleId}>
          {children}
        </div>
        {footer && <footer>{footer}</footer>}
      </section>
    </dialog>
  );
}
