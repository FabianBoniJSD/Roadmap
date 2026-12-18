import { FiArrowUpRight, FiLogIn, FiRefreshCw } from 'react-icons/fi';
import Link from 'next/link';
import JSDoITLoader from './JSDoITLoader';
import styles from './Access.module.css';

interface Props {
  title: string;
  description: string;
  loading: boolean;
  enabled: boolean;
  status?: string;
  error?: string;
  onLogin: () => void;
  onRefresh: () => void;
}

export default function SignInPanel({
  title,
  description,
  loading,
  enabled,
  status,
  error,
  onLogin,
  onRefresh,
}: Props) {
  return (
    <section className={styles.signIn}>
      <div className={styles.form}>
        <h1>{title}</h1>
        <p>{description}</p>
        {error && <p role="alert">{error}</p>}
        {loading ? (
          <JSDoITLoader sizeRem={2} message={status || 'Anmeldung wird geprüft …'} />
        ) : (
          <>
            {enabled ? (
              <button type="button" className="pill-button is-primary" onClick={onLogin}>
                <FiLogIn aria-hidden="true" />
                Mit Microsoft anmelden
              </button>
            ) : (
              <p role="status">Microsoft SSO ist für diese Umgebung noch nicht eingerichtet.</p>
            )}
            <button type="button" onClick={onRefresh} className="plain-action">
              <FiRefreshCw aria-hidden="true" />
              Status erneut prüfen
            </button>
            {status && <p role="status">{status}</p>}
          </>
        )}
      </div>
      <Link href="/help/erste-schritte" className={styles.guide}>
        <span className={styles.art} aria-hidden="true" />
        <span>
          Erste Schritte mit der Roadmap
          <FiArrowUpRight aria-hidden="true" />
        </span>
      </Link>
    </section>
  );
}
