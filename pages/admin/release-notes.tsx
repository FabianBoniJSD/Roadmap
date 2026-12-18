import Head from 'next/head';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { FiArrowUpRight, FiEdit3, FiPlus } from 'react-icons/fi';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import JSDoITLoader from '@/components/JSDoITLoader';
import ReleaseEditor, { type EditTarget } from '@/components/ReleaseEditor';
import { RELEASES_CHANGED } from '@/components/useNewRelease';
import { ADMIN_SESSION_CHANGED_EVENT } from '@/utils/auth';
import { prefixBasePath } from '@/utils/nextBasePath';
import { formatReleaseDate, type EditorialEntry } from '@/utils/releaseNotes';
import styles from '@/components/ReleaseNotes.module.css';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function ManageReleases() {
  const [entries, setEntries] = useState<EditorialEntry[] | null>(null);
  const [target, setTarget] = useState<EditTarget | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    const refresh = () => setAttempt((n) => n + 1);
    setEntries(null);
    setTarget(null);
    setMessage('');
    setError('');
    const load = async () => {
      try {
        const response = await fetch(prefixBasePath('/api/admin/release-notes'), {
          signal: request.signal,
        });
        const data = await response.json();
        if (request.signal.aborted) return;
        if (!response.ok) {
          setError(data.error || 'Updates konnten nicht geladen werden.');
          return;
        }
        setEntries(data.items);
      } catch {
        if (!request.signal.aborted) setError('Updates konnten nicht geladen werden.');
      }
    };
    void load();
    window.addEventListener(ADMIN_SESSION_CHANGED_EVENT, refresh);
    return () => {
      request.abort();
      window.removeEventListener(ADMIN_SESSION_CHANGED_EVENT, refresh);
    };
  }, [attempt]);

  const edit = (selection: EditTarget) => {
    setTarget(selection);
    setMessage('');
  };
  const save = (notice: string, item: EditorialEntry | null) => {
    const others = entries.filter((row) => row.id !== target.item?.id);
    setEntries(item ? [item, ...others] : others);
    setMessage(notice);
    setTarget(null);
    window.dispatchEvent(new Event(RELEASES_CHANGED));
  };

  function list(live: boolean) {
    const rows = entries.filter((row) => Boolean(row.publishedAt) === live);
    if (live)
      rows.sort(
        (a, b) =>
          b.releasedOn.localeCompare(a.releasedOn) || b.publishedAt.localeCompare(a.publishedAt)
      );
    return (
      <section className={styles.list}>
        <h2>{live ? 'Veröffentlicht' : 'Entwürfe'}</h2>
        {!rows.length && (
          <p>{live ? 'Noch keine Updates veröffentlicht.' : 'Keine offenen Entwürfe.'}</p>
        )}
        {rows.map((item) => (
          <div className={styles.row} key={item.id}>
            <div>
              <h3>{item.title}</h3>
              <p>
                {item.releasedOn ? (
                  <time dateTime={item.releasedOn}>{formatReleaseDate(item.releasedOn)}</time>
                ) : (
                  'Datum noch offen'
                )}
                {item.version && ' · Version ' + item.version}
              </p>
            </div>
            <div className={styles.actions}>
              <button
                type="button"
                className="pill-button"
                onClick={() => edit({ action: 'edit', item })}
                aria-label={`Bearbeiten · ${item.title}`}
              >
                <FiEdit3 aria-hidden="true" /> Bearbeiten
              </button>
              <button
                type="button"
                className="plain-action"
                onClick={() => edit({ action: live ? 'withdraw' : 'delete', item })}
                aria-label={`${live ? 'Zurückziehen' : 'Löschen'} · ${item.title}`}
              >
                {live ? 'Zurückziehen' : 'Löschen'}
              </button>
            </div>
          </div>
        ))}
      </section>
    );
  }

  return (
    <div className="ds-page-shell">
      <Head>
        <title>Updates verwalten | JSDoIT Roadmap</title>
      </Head>
      <SiteHeader />
      <main className={styles.main}>
        <header className={styles.header}>
          <div>
            <h1>Updates verwalten</h1>
            <p>Veröffentlichte Einträge sind in allen Instanzen sichtbar.</p>
          </div>
          <div className={styles.actions}>
            <Link href="/release-notes" className="plain-action">
              Was ist neu? <FiArrowUpRight aria-hidden="true" />
            </Link>
            {entries && (
              <button
                type="button"
                className="pill-button is-primary"
                onClick={() => edit({ action: 'edit' })}
              >
                <FiPlus aria-hidden="true" /> Neues Update
              </button>
            )}
          </div>
        </header>
        {error ? (
          <div role="alert" className={styles.empty}>
            <p>{error}</p>
            <button type="button" className="pill-button" onClick={() => setAttempt((n) => n + 1)}>
              Erneut versuchen
            </button>
          </div>
        ) : entries ? (
          <>
            {message && (
              <p role="status" className={styles.notice}>
                {message}
              </p>
            )}
            {list(false)}
            {list(true)}
          </>
        ) : (
          <JSDoITLoader sizeRem={2.5} message="Zugriff wird geprüft …" />
        )}
        {target && (
          <ReleaseEditor target={target} onDismiss={() => setTarget(null)} onSaved={save} />
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
