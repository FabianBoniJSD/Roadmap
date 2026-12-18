import { useRouter } from 'next/router';
import { useEffect, useRef } from 'react';

function discard() {
  return window.confirm('Ungespeicherte Änderungen verwerfen und die Seite verlassen?');
}

// Keep the draft in memory only. In particular, never store directory accounts in browser storage.
export function useUnsavedChanges(values: unknown, saving: boolean, onCancel: () => void) {
  const current = JSON.stringify(values);
  const initial = useRef(current);
  const dirty = current !== initial.current;

  useNavigationGuard(dirty);
  return {
    dirty,
    cancel: () => {
      if (!saving && (!dirty || discard())) onCancel();
    },
  };
}

export function useNavigationGuard(dirty: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const click = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest<HTMLAnchorElement>('a[href]');
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
      if (
        link.origin === location.origin &&
        link.pathname === location.pathname &&
        link.search === location.search &&
        link.hash
      )
        return;
      if (link.origin === location.origin && !discard()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    // The browser already moved the history cursor when Next calls beforePopState.
    const entry = { state: history.state, href: location.href };
    router.beforePopState(() => {
      if (discard()) return true;
      history.pushState(entry.state, '', entry.href);
      return false;
    });
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', click, true);
    return () => {
      router.beforePopState(() => true);
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', click, true);
    };
  }, [dirty, router]);
}
