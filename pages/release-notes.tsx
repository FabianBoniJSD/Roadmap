import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import { FiEdit3, FiSearch, FiX } from 'react-icons/fi';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import SignInPanel from '@/components/SignInPanel';
import JSDoITLoader from '@/components/JSDoITLoader';
import ReleaseArticle from '@/components/ReleaseArticle';
import ReleaseFilmDialog from '@/components/ReleaseFilmDialog';
import { lastVisit, markVisited } from '@/components/useNewRelease';
import { ADMIN_SESSION_CHANGED_EVENT, buildInstanceAwareUrl } from '@/utils/auth';
import { prefixBasePath } from '@/utils/nextBasePath';
import { matchesRelease, roadmapFilm, type ReleaseFeed } from '@/utils/releaseNotes';
import access from '@/components/Access.module.css';
import styles from '@/components/ReleaseNotes.module.css';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function ReleaseNotesPage() {
  const router = useRouter();
  const [feed, setFeed] = useState<ReleaseFeed | null>(null);
  const [seen, setSeen] = useState('');
  const [login, setLogin] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [year, setYear] = useState('');
  const refresh = () => setAttempt((n) => n + 1);

  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    setFeed(null);
    setFailed(false);
    setLogin(null);
    const load = async () => {
      try {
        const response = await fetch(prefixBasePath('/api/release-notes'), { signal });
        if (response.status === 401) {
          const status = await fetch(prefixBasePath('/api/auth/entra/status'), { signal });
          if (!status.ok) throw new Error();
          const data = await status.json();
          if (!signal.aborted) setLogin(Boolean(data.enabled));
          return;
        }
        if (!response.ok) throw new Error();
        const data: ReleaseFeed = await response.json();
        if (signal.aborted) return;
        setSeen(lastVisit(data.readerKey));
        setFeed(data);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    };
    void load();
    window.addEventListener(ADMIN_SESSION_CHANGED_EVENT, refresh);
    return () => {
      request.abort();
      window.removeEventListener(ADMIN_SESSION_CHANGED_EVENT, refresh);
    };
  }, [attempt]);

  useEffect(() => {
    if (!feed) return;
    const visit = () => {
      if (document.visibilityState === 'visible') markVisited(feed);
    };
    visit();
    document.addEventListener('visibilitychange', visit);
    return () => document.removeEventListener('visibilitychange', visit);
  }, [feed]);

  const selected = router.query.update;
  useEffect(() => {
    if (feed && typeof selected === 'string' && /^\d+$/.test(selected)) {
      document.getElementById('update-' + selected)?.scrollIntoView({ block: 'start' });
    }
  }, [feed, selected]);

  const entries = feed?.items ?? [];
  const years = Array.from(new Set(entries.map((item) => item.releasedOn.slice(0, 4))));
  const results = entries.filter(
    (item) => item.releasedOn.startsWith(year) && matchesRelease(item, query)
  );
  const resetFilters = () => {
    setQuery('');
    setYear('');
  };
  return (
    <div className="ds-page-shell">
      <Head>
        <title>Was ist neu? | JSDoIT Roadmap</title>
      </Head>
      <SiteHeader activeRoute="releases" />
      {feed && router.query.film === roadmapFilm.id && (
        <ReleaseFilmDialog
          onClose={() => {
            const query = { ...router.query };
            delete query.film;
            void router.replace({ pathname: router.pathname, query }, undefined, {
              shallow: true,
              scroll: false,
            });
          }}
        />
      )}
      {login !== null ? (
        <main className={access.main}>
          <SignInPanel
            title="Was ist neu?"
            description="Melde dich an, um die neuesten Änderungen der Roadmap zu sehen."
            loading={false}
            enabled={login}
            onRefresh={refresh}
            onLogin={() =>
              window.location.assign(
                buildInstanceAwareUrl(
                  '/api/auth/entra/login?returnUrl=' +
                    encodeURIComponent(prefixBasePath(router.asPath))
                )
              )
            }
          />
        </main>
      ) : (
        <main className={styles.main}>
          <header className={styles.header}>
            <div>
              <h1>Was ist neu?</h1>
              <p>Updates der Roadmap für alle Instanzen</p>
            </div>
            {feed?.canManage && (
              <Link href="/admin/release-notes" className="pill-button">
                <FiEdit3 aria-hidden="true" /> Updates verwalten
              </Link>
            )}
          </header>
          {failed ? (
            <div className={styles.empty} role="alert">
              <p>Die Updates konnten nicht geladen werden.</p>
              <button type="button" className="pill-button is-primary" onClick={refresh}>
                Erneut versuchen
              </button>
            </div>
          ) : !feed ? (
            <JSDoITLoader sizeRem={2.5} message="Updates werden geladen …" />
          ) : !entries.length ? (
            <div className={styles.empty}>
              <h2>Noch keine Updates veröffentlicht</h2>
              <p>Hier findest du künftig das Datum und die Änderungen jedes Updates.</p>
            </div>
          ) : (
            <>
              {entries.length > 1 && (
                <div className={styles.filters} role="search" aria-label="Updates filtern">
                  <div className={styles.search}>
                    <FiSearch aria-hidden="true" />
                    <input
                      aria-label="Updates durchsuchen"
                      type="search"
                      placeholder="Updates durchsuchen"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                    {query && (
                      <button type="button" aria-label="Suche leeren" onClick={() => setQuery('')}>
                        <FiX aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {years.length > 1 && (
                    <select
                      value={year}
                      aria-label="Jahr des Updates"
                      onChange={(e) => setYear(e.target.value)}
                    >
                      <option value="">Alle Jahre</option>
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  )}
                  <span role="status">
                    {results.length} {results.length === 1 ? 'Update' : 'Updates'}
                  </span>
                </div>
              )}
              {results.length ? (
                <div className={styles.timeline}>
                  {results.map((entry) => (
                    <ReleaseArticle
                      key={entry.id}
                      id={'update-' + entry.id}
                      entry={entry}
                      unread={Boolean(seen && entry.publishedAt > seen)}
                    />
                  ))}
                </div>
              ) : (
                <div className={styles.empty}>
                  <h2>Keine passenden Updates</h2>
                  <button type="button" onClick={resetFilters} className="pill-button">
                    Filter zurücksetzen
                  </button>
                </div>
              )}
            </>
          )}
        </main>
      )}
      <SiteFooter />
    </div>
  );
}
