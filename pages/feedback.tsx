import Head from 'next/head';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;
import { useRouter } from 'next/router';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  FiArrowDown,
  FiArrowUp,
  FiCheck,
  FiCheckCircle,
  FiEdit2,
  FiRefreshCw,
  FiPlus,
  FiRotateCcw,
  FiTrash2,
  FiX,
} from 'react-icons/fi';
import JSDoITLoader from '@/components/JSDoITLoader';
import SignInPanel from '@/components/SignInPanel';
import access from '@/components/Access.module.css';
import styles from '@/components/Feedback.module.css';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';
import { buildInstanceAwareUrl, getAdminSessionState } from '@/utils/auth';

type FeedbackVoteValue = -1 | 0 | 1;

type FeedbackItem = {
  id: number;
  title: string;
  description: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  status: 'OPEN' | 'COMPLETED';
  completedAt: string | null;
  upVotes: number;
  downVotes: number;
  score: number;
  userVote: FeedbackVoteValue;
};

type EntraStatus = {
  enabled: boolean;
};

const getAuthHeaders = (): HeadersInit => {
  return {};
};

const formatDate = (value: string) =>
  new Intl.DateTimeFormat('de-CH', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value));

const FeedbackPage = () => {
  const router = useRouter();
  const [checkingSession, setCheckingSession] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [entraStatus, setEntraStatus] = useState<EntraStatus>({ enabled: false });
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [hasLoadedItems, setHasLoadedItems] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [votingId, setVotingId] = useState<number | null>(null);
  const [managingId, setManagingId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  const returnUrl = useMemo(() => {
    const raw = typeof router.asPath === 'string' ? router.asPath : '/feedback';
    return raw.split('#')[0] || '/feedback';
  }, [router.asPath]);

  const activeItems = useMemo(
    () =>
      items
        .filter((item) => item.status !== 'COMPLETED')
        .sort((left, right) => {
          if (right.score !== left.score) return right.score - left.score;
          return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
        }),
    [items]
  );

  const completedItems = useMemo(
    () =>
      items
        .filter((item) => item.status === 'COMPLETED')
        .sort(
          (left, right) =>
            new Date(right.completedAt || right.updatedAt).getTime() -
            new Date(left.completedAt || left.updatedAt).getTime()
        ),
    [items]
  );

  const loadFeedback = useCallback(async () => {
    setLoadingItems(true);
    setHasLoadedItems(false);
    setLoadError('');
    setError('');
    try {
      const response = await fetch(buildInstanceAwareUrl('/api/feedback'), {
        headers: getAuthHeaders(),
      });
      if (response.status === 401) {
        setAuthenticated(false);
        setItems([]);
        return;
      }
      if (!response.ok) {
        throw new Error('Feedback konnte nicht geladen werden.');
      }
      const data = (await response.json()) as { items?: FeedbackItem[] };
      setItems(Array.isArray(data.items) ? data.items : []);
      setHasLoadedItems(true);
    } catch (err) {
      setLoadError('Feedback konnte nicht geladen werden.');
      setError(err instanceof Error ? err.message : 'Feedback konnte nicht geladen werden.');
    } finally {
      setLoadingItems(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      setCheckingSession(true);
      try {
        const session = await getAdminSessionState(true);
        if (!cancelled) {
          setAuthenticated(Boolean(session?.authenticated));
          setIsSuperAdmin(Boolean(session?.isSuperAdmin));
        }

        try {
          const response = await fetch(buildInstanceAwareUrl('/api/auth/entra/status'));
          if (response.ok) {
            const data = (await response.json()) as EntraStatus;
            if (!cancelled) setEntraStatus({ enabled: Boolean(data.enabled) });
          }
        } catch {
          if (!cancelled) setEntraStatus({ enabled: false });
        }

        if (session?.authenticated && !cancelled) {
          await loadFeedback();
        }
      } finally {
        if (!cancelled) setCheckingSession(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [loadFeedback]);

  const startSso = () => {
    const loginUrl = buildInstanceAwareUrl(
      `/api/auth/entra/login?returnUrl=${encodeURIComponent(returnUrl)}`
    );
    window.location.assign(loginUrl);
  };

  const submitFeedback = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();

    if (trimmedTitle.length < 4) {
      setError('Gib einen Titel mit mindestens vier Zeichen ein.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const response = await fetch(buildInstanceAwareUrl('/api/feedback'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ title: trimmedTitle, description: trimmedDescription }),
      });
      const data = (await response.json().catch(() => null)) as {
        item?: FeedbackItem;
        error?: string;
      } | null;

      if (response.status === 401) {
        setAuthenticated(false);
        setIsSuperAdmin(false);
        throw new Error('Melde dich erneut an.');
      }
      if (!response.ok || !data?.item) {
        throw new Error(data?.error || 'Feature-Wunsch konnte nicht gespeichert werden.');
      }

      setItems((current) => [data.item as FeedbackItem, ...current]);
      setTitle('');
      setDescription('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Feature-Wunsch konnte nicht gespeichert werden.'
      );
    } finally {
      setSaving(false);
    }
  };

  const vote = async (item: FeedbackItem, value: Exclude<FeedbackVoteValue, 0>) => {
    const nextVote = item.userVote === value ? 0 : value;
    setVotingId(item.id);
    setError('');
    try {
      const response = await fetch(buildInstanceAwareUrl(`/api/feedback/${item.id}/vote`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ value: nextVote }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (response.status === 401) {
        setAuthenticated(false);
        throw new Error('Melde dich erneut an.');
      }
      if (!response.ok) {
        throw new Error(data?.error || 'Stimme konnte nicht gespeichert werden.');
      }
      await loadFeedback();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stimme konnte nicht gespeichert werden.');
    } finally {
      setVotingId(null);
    }
  };

  const updateFeedback = async (
    item: FeedbackItem,
    changes: { title?: string; description?: string; status?: FeedbackItem['status'] }
  ): Promise<boolean> => {
    setManagingId(item.id);
    setError('');
    try {
      const response = await fetch(buildInstanceAwareUrl(`/api/feedback/${item.id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(changes),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (response.status === 401) {
        setAuthenticated(false);
        setIsSuperAdmin(false);
        throw new Error('Melde dich erneut an.');
      }
      if (!response.ok) {
        throw new Error(data?.error || 'Feedback konnte nicht aktualisiert werden.');
      }
      await loadFeedback();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Feedback konnte nicht aktualisiert werden.');
      return false;
    } finally {
      setManagingId(null);
    }
  };

  const startEditing = (item: FeedbackItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditDescription(item.description || '');
    setError('');
  };

  const saveEdit = async (item: FeedbackItem) => {
    const trimmedTitle = editTitle.trim();
    if (trimmedTitle.length < 4) {
      setError('Gib einen Titel mit mindestens vier Zeichen ein.');
      return;
    }
    const updated = await updateFeedback(item, {
      title: trimmedTitle,
      description: editDescription.trim(),
    });
    if (updated) setEditingId(null);
  };

  const deleteFeedback = async (item: FeedbackItem) => {
    if (!window.confirm(`Feedback „${item.title}“ wirklich löschen?`)) return;
    setManagingId(item.id);
    setError('');
    try {
      const response = await fetch(buildInstanceAwareUrl(`/api/feedback/${item.id}`), {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (response.status === 401) {
        setAuthenticated(false);
        setIsSuperAdmin(false);
        throw new Error('Melde dich erneut an.');
      }
      if (!response.ok) throw new Error(data?.error || 'Feedback konnte nicht gelöscht werden.');
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      if (editingId === item.id) setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Feedback konnte nicht gelöscht werden.');
    } finally {
      setManagingId(null);
    }
  };

  const renderFeedbackItem = (item: FeedbackItem) => {
    const completed = item.status === 'COMPLETED';
    const editing = editingId === item.id;
    const managing = managingId === item.id;
    const voteButton = (value: -1 | 1) => (
      <button
        type="button"
        onClick={() => vote(item, value)}
        className="circle-button"
        aria-pressed={item.userVote === value}
        disabled={votingId === item.id || managing}
        aria-label={(value === 1 ? 'Dafür stimmen' : 'Dagegen stimmen') + ' – ' + item.title}
      >
        {value === 1 ? <FiArrowUp aria-hidden="true" /> : <FiArrowDown aria-hidden="true" />}
      </button>
    );

    return (
      <article className={styles.item} key={item.id}>
        {completed ? (
          <span className={styles.done}>
            <FiCheckCircle aria-hidden="true" /> Umgesetzt
          </span>
        ) : (
          <div role="group" className={styles.votes} aria-label={'Abstimmung für ' + item.title}>
            {voteButton(1)}
            <span>{item.score}</span>
            {voteButton(-1)}
          </div>
        )}
        <div>
          <div className={styles.meta}>
            <span>
              {completed && item.completedAt ? 'Umgesetzt am ' : ''}
              {formatDate(completed && item.completedAt ? item.completedAt : item.createdAt)}
            </span>
            {item.createdByName && <span>von {item.createdByName}</span>}
          </div>
          {editing ? (
            <div className={styles.fields}>
              <input
                value={editTitle}
                onChange={(event) => setEditTitle(event.target.value)}
                maxLength={120}
                aria-label="Titel bearbeiten"
              />
              <textarea
                value={editDescription}
                onChange={(event) => setEditDescription(event.target.value)}
                maxLength={1200}
                aria-label="Beschreibung bearbeiten"
                rows={4}
              />
              <div className={styles.actions}>
                <button
                  type="button"
                  className="pill-button is-primary"
                  onClick={() => saveEdit(item)}
                  disabled={managing || editTitle.trim().length < 4}
                >
                  <FiCheck aria-hidden="true" /> {managing ? 'Speichert …' : 'Speichern'}
                </button>
                <button
                  type="button"
                  className="plain-action"
                  onClick={() => setEditingId(null)}
                  disabled={managing}
                >
                  <FiX aria-hidden="true" /> Abbrechen
                </button>
              </div>
            </div>
          ) : (
            <>
              <h3>{item.title}</h3>
              {item.description && <p>{item.description}</p>}
              {!completed && (
                <div className={styles.meta}>
                  <span>{item.upVotes} dafür</span>
                  <span>{item.downVotes} dagegen</span>
                </div>
              )}
            </>
          )}
          {isSuperAdmin && !editing && (
            <div className={styles.actions}>
              <button
                type="button"
                className="plain-action"
                onClick={() => startEditing(item)}
                disabled={managing}
              >
                <FiEdit2 aria-hidden="true" /> Bearbeiten
              </button>
              <button
                type="button"
                className="plain-action"
                onClick={() => updateFeedback(item, { status: completed ? 'OPEN' : 'COMPLETED' })}
                disabled={managing}
              >
                {completed ? (
                  <FiRotateCcw aria-hidden="true" />
                ) : (
                  <FiCheckCircle aria-hidden="true" />
                )}
                {completed ? 'Wieder öffnen' : 'Als erledigt markieren'}
              </button>
              <button
                type="button"
                className="plain-action"
                onClick={() => deleteFeedback(item)}
                disabled={managing}
              >
                <FiTrash2 aria-hidden="true" /> Löschen
              </button>
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <>
      <Head>
        <title>Feedback | JSDoIT Roadmap</title>
      </Head>
      <div className="ds-page-shell">
        <SiteHeader activeRoute="feedback" />
        {checkingSession || !authenticated ? (
          <main className={access.main}>
            <SignInPanel
              title="Feedback geben"
              description="Melde dich mit deinem Microsoft-Konto an, um neue Funktionen vorzuschlagen und über die Ideen anderer abzustimmen."
              loading={checkingSession}
              enabled={entraStatus.enabled}
              error={error}
              onLogin={startSso}
              onRefresh={() => router.reload()}
            />
          </main>
        ) : (
          <main className={styles.main}>
            <header className={styles.heading}>
              <div>
                <h1>Feature-Wünsche</h1>
                <p>
                  Schlage neue Funktionen vor oder stimme über Ideen ab. Pro Wunsch hast du eine
                  Stimme.
                </p>
              </div>
              <button
                type="button"
                className="pill-button"
                onClick={loadFeedback}
                disabled={loadingItems}
              >
                <FiRefreshCw aria-hidden="true" />
                {loadingItems ? 'Lädt …' : 'Aktualisieren'}
              </button>
            </header>
            {error && (
              <p role="alert" className={styles.alert}>
                {error}
              </p>
            )}
            <div className={styles.content}>
              <div className={styles.results}>
                <section aria-labelledby="active-feedback">
                  <h2 id="active-feedback">
                    Offene Wünsche
                    <span aria-live="polite" aria-busy={loadingItems}>
                      {hasLoadedItems && !loadingItems ? activeItems.length : loadError ? '–' : '…'}
                    </span>
                  </h2>
                  {loadingItems && !items.length ? (
                    <JSDoITLoader sizeRem={2} message="Feature-Wünsche werden geladen …" />
                  ) : loadError ? (
                    <p role="status">Wähle «Aktualisieren», um es erneut zu versuchen.</p>
                  ) : activeItems.length ? (
                    activeItems.map(renderFeedbackItem)
                  ) : (
                    <p>
                      Es gibt noch keine offenen Wünsche. Was würde deine Arbeit mit der Roadmap
                      erleichtern?
                    </p>
                  )}
                </section>
                {completedItems.length > 0 && (
                  <section aria-labelledby="new-features-heading">
                    <h2 id="new-features-heading">Neue Features</h2>
                    {completedItems.map(renderFeedbackItem)}
                  </section>
                )}
              </div>
              <form className={styles.fields} onSubmit={submitFeedback}>
                <h2>Neuer Wunsch</h2>
                <label>
                  Titel
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={120}
                    placeholder="Roadmap als PDF exportieren"
                    minLength={4}
                    required
                  />
                </label>
                <label>
                  Beschreibung
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={1200}
                    rows={5}
                    placeholder="Wobei würde dir die Funktion helfen?"
                  />
                </label>
                <button
                  type="submit"
                  className="pill-button is-primary"
                  disabled={saving || title.trim().length < 4}
                >
                  <FiPlus aria-hidden="true" />
                  {saving ? 'Wird gespeichert …' : 'Wunsch einreichen'}
                </button>
              </form>
            </div>
          </main>
        )}
        <SiteFooter />
      </div>
    </>
  );
};
export default FeedbackPage;
