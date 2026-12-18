import { useEffect, useState } from 'react';
import { FiRefreshCw } from 'react-icons/fi';
import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import { prefixBasePath } from '@/utils/nextBasePath';
import JSDoITLoader from '@/components/JSDoITLoader';
import styles from './Dashboard.module.css';

export function instanceUrl(slug: string, path: string) {
  const separator = path.includes('?') ? '&' : '?';
  return prefixBasePath(
    slug ? path + separator + INSTANCE_QUERY_PARAM + '=' + encodeURIComponent(slug) : path
  );
}

export function useAdminList<T>(url: string, field?: string) {
  const [items, setItems] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      try {
        const response = await fetch(url, {
          signal,
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) throw new Error();
        const payload = await response.json();
        const rows = field ? payload?.[field] : payload;
        if (!Array.isArray(rows)) throw new Error();
        if (!signal.aborted) setItems(rows);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    };
    void load();
    return () => controller.abort();
  }, [url, field, version]);
  const retry = () => {
    setItems(null);
    setFailed(false);
    setVersion((v) => v + 1);
  };
  return { items, setItems, failed, retry };
}

export function LoadState({
  label,
  resource,
}: {
  label: string;
  resource: Pick<ReturnType<typeof useAdminList>, 'failed' | 'retry'>;
}) {
  if (!resource.failed) return <JSDoITLoader sizeRem={2.4} message={label + ' werden geladen …'} />;
  return (
    <div className={styles.issue} role="alert">
      <p>{label} konnten nicht geladen werden.</p>
      <button type="button" className="pill-button" onClick={resource.retry}>
        <FiRefreshCw aria-hidden="true" /> Erneut versuchen
      </button>
    </div>
  );
}
