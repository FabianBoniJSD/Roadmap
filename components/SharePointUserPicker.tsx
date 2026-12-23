import { useEffect, useRef, useState } from 'react';
import JSDoITLoader from '@/components/JSDoITLoader';
import { buildInstanceAwareUrl } from '@/utils/auth';
import { createLatestRequestManager, type LatestRequestManager } from '@/utils/latestRequest';

export type SharePointUserOption = {
  key: string;
  value: string;
  label: string;
  email: string | null;
  loginName: string | null;
  displayName: string;
};

type SharePointUserPickerProps = {
  instanceSlug?: string | null;
  projectAccounts?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onSelect: (user: SharePointUserOption) => void;
  buttonLabel?: string;
  emptyMessage?: string;
};

const SharePointUserPicker: React.FC<SharePointUserPickerProps> = ({
  instanceSlug,
  projectAccounts = false,
  disabled = false,
  placeholder = 'Person suchen …',
  onSelect,
  buttonLabel = 'Über SharePoint suchen',
  emptyMessage = 'Keine passenden Benutzer gefunden.',
}) => {
  const picker = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SharePointUserOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestManagerRef = useRef<LatestRequestManager | null>(null);
  if (!requestManagerRef.current) {
    requestManagerRef.current = createLatestRequestManager();
  }

  const canSearch = active && instanceSlug && query.trim().length >= 2 && !disabled;
  useEffect(() => {
    if (!active) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !picker.current?.contains(event.target)) setActive(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [active]);

  useEffect(() => {
    const requestManager = requestManagerRef.current;
    if (!requestManager) return;
    let request: ReturnType<LatestRequestManager['start']> | null = null;

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    if (!canSearch) {
      setLoading(false);
      setResults([]);
      setOpen(false);
      setError(null);
      return;
    }

    timeoutRef.current = setTimeout(async () => {
      timeoutRef.current = null;
      request = requestManager.start();

      try {
        setLoading(true);
        setError(null);
        const params = new URLSearchParams({ query: query.trim() });
        if (instanceSlug) params.set('roadmapInstance', instanceSlug);
        if (projectAccounts) params.set('purpose', 'project');
        const resp = await fetch(buildInstanceAwareUrl(`/api/sharepoint-user-search?${params}`), {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          signal: request.signal,
        });
        const payload = await resp.json().catch(() => null);
        if (!request.isCurrent()) return;
        if (!resp.ok) {
          throw new Error(payload?.error || 'Benutzer konnten nicht geladen werden');
        }
        setResults(Array.isArray(payload?.users) ? payload.users : []);
        setOpen(true);
      } catch (searchError) {
        if (!request.isCurrent()) return;
        const message =
          searchError instanceof Error
            ? searchError.message
            : 'Benutzer konnten nicht geladen werden';
        setResults([]);
        setOpen(true);
        setError(message);
      } finally {
        if (request.isCurrent()) {
          setLoading(false);
        }
      }
    }, 250);

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      request?.cancel();
    };
  }, [canSearch, instanceSlug, projectAccounts, query]);

  return (
    <div
      className="ds-admin-user-picker"
      ref={picker}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setActive(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && active) {
          event.preventDefault();
          event.stopPropagation();
          requestManagerRef.current?.cancel();
          setOpen(false);
          setLoading(false);
          picker.current?.querySelector('input')?.focus();
          setActive(false);
          return;
        }
        if (!active && event.key === 'ArrowDown') setActive(true);
        if (!open || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        const choices = Array.from(
          picker.current?.querySelectorAll('li button') || []
        ) as HTMLButtonElement[];
        if (!choices.length) return;
        event.preventDefault();
        const index = choices.indexOf(document.activeElement as HTMLButtonElement);
        const next = index + (event.key === 'ArrowUp' ? -1 : 1);
        if (next < 0) picker.current?.querySelector('input')?.focus();
        else choices[Math.min(next, choices.length - 1)].focus();
      }}
    >
      <div className="flex items-center gap-3">
        <input
          type="text"
          aria-label={placeholder}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (open) picker.current?.querySelector<HTMLButtonElement>('li button')?.focus();
            }
          }}
          value={query}
          autoComplete="off"
          onFocus={() => setActive(true)}
          onChange={(event) => {
            setActive(true);
            requestManagerRef.current?.cancel();
            setLoading(false);
            setResults([]);
            setOpen(false);
            setError(null);
            setQuery(event.target.value);
          }}
          disabled={disabled || !instanceSlug}
          placeholder={instanceSlug ? placeholder : `${buttonLabel}: zuerst Instanz wählen`}
          className="w-full disabled:cursor-not-allowed disabled:opacity-60"
        />
        {loading ? (
          <div className="pointer-events-none flex items-center">
            <JSDoITLoader sizeRem={1} message="" showGlow={false} className="px-0 py-0" />
          </div>
        ) : null}
      </div>

      {open ? (
        <div className="ds-picker-results">
          {error ? (
            <div className="ds-picker-error" role="alert">
              {error}
            </div>
          ) : results.length === 0 ? (
            <div role="status">{emptyMessage}</div>
          ) : (
            <ul aria-label="Suchergebnisse">
              {results.map((user) => (
                <li key={user.key}>
                  <button
                    type="button"
                    onClick={() => {
                      requestManagerRef.current?.cancel();
                      onSelect(user);
                      setActive(false);
                      setLoading(false);
                      setQuery('');
                      setResults([]);
                      setOpen(false);
                      setError(null);
                    }}
                    disabled={disabled}
                  >
                    <div>
                      <strong>{user.label}</strong>
                      <small>{user.email || user.loginName || user.value}</small>
                    </div>
                    <span>Auswählen</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
};

export default SharePointUserPicker;
