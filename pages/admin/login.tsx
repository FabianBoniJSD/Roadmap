import { useEffect, useState } from 'react';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import SignInPanel from '@/components/SignInPanel';
import styles from '@/components/Access.module.css';
import SiteHeader from '@/components/SiteHeader';
import { buildInstanceAwareUrl, hasValidAdminSession, persistAdminSession } from '@/utils/auth';
import { normalizeLocalReturnUrl } from '@/utils/sessionSecurity';

const AdminLogin: React.FC = () => {
  const router = useRouter();
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [status, setStatus] = useState<string>('Prüfe SSO-Konfiguration …');
  const [entraStatus, setEntraStatus] = useState<{
    enabled: boolean;
    allowlistConfigured: boolean;
  }>({ enabled: false, allowlistConfigured: false });

  const returnUrl = normalizeLocalReturnUrl(
    typeof router.query.returnUrl === 'string' ? router.query.returnUrl : null,
    '/admin'
  );
  const autoEntraSso =
    String(process.env.NEXT_PUBLIC_ENTRA_AUTO_LOGIN || '').toLowerCase() === 'true' ||
    String(router.query.autoSso || '') === '1';

  useEffect(() => {
    if (!router.isReady) return;
    const errorParam = typeof router.query.error === 'string' ? router.query.error : '';
    const descParam =
      typeof router.query.error_description === 'string' ? router.query.error_description : '';
    const msg = descParam || errorParam;
    if (msg) {
      setError(msg);
    }
  }, [router.isReady, router.query.error, router.query.error_description]);

  const fetchEntraStatus = async () => {
    try {
      const resp = await fetch(buildInstanceAwareUrl('/api/auth/entra/status'));
      if (!resp.ok) return;
      const data = await resp.json();
      setEntraStatus({
        enabled: Boolean(data.enabled),
        allowlistConfigured: Boolean(data.allowlistConfigured),
      });
    } catch {
      // ignore
    }
  };

  const fetchAuthMode = async () => {
    try {
      setLoading(true);
      setError('');
      setStatus('Prüfe SSO-Session …');

      try {
        const alreadyAuthed = await hasValidAdminSession();
        if (alreadyAuthed) {
          setStatus('Bereits angemeldet. Weiterleitung …');
          setTimeout(() => router.push(returnUrl), 200);
          return;
        }
      } catch {
        // ignore and continue
      }
      setStatus('');
    } catch (err) {
      console.error('Admin check failed:', err);
      setError('Fehler bei der Session-Prüfung. Bitte erneut anmelden.');
      setStatus('');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAuthMode();
    fetchEntraStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!router.isReady) return;
    if (typeof window === 'undefined') return;
    if (!autoEntraSso) return;
    if (loading) return;
    if (!entraStatus.enabled) return;

    if (
      typeof router.query.error === 'string' ||
      typeof router.query.error_description === 'string'
    ) {
      return;
    }

    setError('');
    setStatus('Weiterleitung zu Microsoft SSO …');

    const loginUrl = buildInstanceAwareUrl(
      `/api/auth/entra/login?returnUrl=${encodeURIComponent(returnUrl)}`
    );
    window.location.assign(loginUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, autoEntraSso, loading, entraStatus.enabled, returnUrl]);

  useEffect(() => {
    if (!router.isReady) return;
    if (typeof window === 'undefined') return;
    try {
      const hash = window.location.hash || '';
      if (!hash.startsWith('#')) return;
      const params = new URLSearchParams(hash.substring(1));
      const token = params.get('token');
      const u = params.get('username');
      if (!token) return;

      persistAdminSession(token, u || 'Microsoft SSO');
      setStatus('Anmeldung erfolgreich. Weiterleitung …');
      try {
        const cleanUrl = returnUrl || '/admin';
        window.location.replace(cleanUrl);
        return;
      } catch {
        window.location.hash = '';
      }
      setTimeout(() => window.location.reload(), 150);
    } catch {
      // ignore
    }
  }, [router.isReady, returnUrl, router]);

  const startEntraPopupLogin = async () => {
    try {
      setError('');
      setStatus('Microsoft SSO wird geöffnet …');

      const popupUrl = buildInstanceAwareUrl(
        `/api/auth/entra/login?popup=1&returnUrl=${encodeURIComponent(returnUrl)}`
      );

      const popup = window.open(
        popupUrl,
        'entraSsoLogin',
        'width=520,height=720,menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes'
      );

      if (!popup) {
        setStatus('');
        setError('Popup wurde blockiert. Bitte Popups erlauben und erneut versuchen.');
        return;
      }

      type EntraPopupMessage =
        | { type: 'AUTH_SUCCESS'; username?: string }
        | { type: 'AUTH_ERROR'; error?: string }
        | { type: string; [key: string]: unknown };

      const onMessage = (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        const data = event.data as unknown;
        if (!data || typeof data !== 'object') return;

        const msg = data as EntraPopupMessage;

        if (msg.type === 'AUTH_SUCCESS') {
          persistAdminSession(null, String(msg.username || 'Microsoft SSO'));
          setStatus('Anmeldung erfolgreich. Weiterleitung …');
          window.removeEventListener('message', onMessage);
          try {
            popup.close();
          } catch {
            // ignore
          }
          setTimeout(() => window.location.replace(returnUrl), 150);
        }

        if (msg.type === 'AUTH_ERROR') {
          setStatus('');
          setError(String(msg.error || 'SSO fehlgeschlagen'));
          window.removeEventListener('message', onMessage);
        }
      };

      window.addEventListener('message', onMessage);

      const poll = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(poll);
          window.removeEventListener('message', onMessage);
          setStatus('');
        }
      }, 500);
    } catch (err) {
      setStatus('');
      setError(err instanceof Error ? err.message : 'SSO fehlgeschlagen');
    }
  };

  const admin = returnUrl.startsWith('/admin');

  return (
    <>
      <Head>
        <title>Anmeldung | JSDoIT Roadmap</title>
      </Head>

      <div className="ds-page-shell before:[position:absolute] before:[inset:0] before:[z-index:0] before:[pointer-events:none] before:[background-size:56px_56px] after:[position:absolute] after:[right:-10%] after:[bottom:-25%] after:[left:-10%] after:[z-index:0] after:[height:38vh] after:[pointer-events:none] [position:relative] [isolation:isolate] [display:flex] [min-height:100vh] [flex-direction:column] [overflow:hidden] [background:var(--ds-bg-page)] [color:var(--ds-text-default)] [font-family:var(--ds-font-sans)] [&>*]:[position:relative] [&>*]:[z-index:1]">
        <SiteHeader activeRoute={admin ? 'admin' : 'roadmap'} />
        <main className={styles.main}>
          <SignInPanel
            title={admin ? 'Administration' : 'Roadmap öffnen'}
            description={
              admin
                ? 'Melde dich mit deinem Microsoft-Konto an, um die für dich freigegebenen Instanzen zu verwalten.'
                : 'Melde dich mit deinem Microsoft-Konto an, um die ausgewählte Roadmap zu öffnen.'
            }
            loading={loading}
            enabled={entraStatus.enabled}
            status={status}
            error={error}
            onLogin={startEntraPopupLogin}
            onRefresh={() => {
              void fetchAuthMode();
              void fetchEntraStatus();
            }}
          />
        </main>
        <footer className="dashboard-footer">
          <Link href="/instances">Alle Instanzen</Link>
          <span>JSDoIT Roadmap Center</span>
        </footer>
      </div>
    </>
  );
};

export default AdminLogin;
