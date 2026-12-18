import Head from 'next/head';
import Link from 'next/link';
import type { GetServerSideProps } from 'next';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import SignInPanel from '@/components/SignInPanel';
import styles from '@/components/Access.module.css';
import { FiArrowRight, FiLayers, FiMapPin, FiSettings } from 'react-icons/fi';
import prisma from '@/lib/prisma';
import JSDoITLoader from '@/components/JSDoITLoader';
import SiteHeader from '@/components/SiteHeader';
import {
  ADMIN_SESSION_CHANGED_EVENT,
  buildInstanceAwareUrl,
  getAdminSessionState,
} from '@/utils/auth';
import { extractAdminSessionFromHeaders } from '@/utils/apiAuth';
import {
  isReadSessionAllowedForInstance,
  resolveSessionDepartmentAcrossInstances,
} from '@/utils/instanceAccessServer';
import { isDbSuperAdminSession } from '@/utils/superAdminAccessServer';

const HTTP_URL_REGEX = /^https?:\/\//i;

type LandingInstance = {
  slug: string;
  displayName: string;
  department: string | null;
  description: string | null;
  sharePointUrl: string;
  strategy: string;
  hosts: string[];
  frontendTarget: string | null;
  landingPage: string | null;
};

type LandingPageProps = {
  instances: LandingInstance[];
};

type MetadataRecord = Record<string, unknown>;

const isRecord = (value: unknown): MetadataRecord | undefined => {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as MetadataRecord;
  }
  return undefined;
};

const toTrimmedString = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const firstStringFromArray = (value: unknown): string | null => {
  if (!Array.isArray(value)) return null;
  for (const entry of value) {
    const candidate = toTrimmedString(entry);
    if (candidate) return candidate;
  }
  return null;
};

const parseMetadata = (settingsJson?: string | null): MetadataRecord | undefined => {
  if (!settingsJson) return undefined;
  try {
    const parsed = JSON.parse(settingsJson);
    const parsedRecord = isRecord(parsed);
    const metadataCandidate = parsedRecord?.metadata;
    return isRecord(metadataCandidate);
  } catch {
    return undefined;
  }
};

const joinNormalizedPaths = (basePath: string, extraPath?: string | null): string => {
  const baseSegments = String(basePath || '')
    .split('/')
    .filter(Boolean);
  const extraSegments = String(extraPath || '')
    .split('/')
    .filter(Boolean);

  if (!extraSegments.length) {
    return baseSegments.length ? `/${baseSegments.join('/')}` : '';
  }

  let overlap = 0;
  for (let size = Math.min(baseSegments.length, extraSegments.length); size > 0; size -= 1) {
    const baseTail = baseSegments.slice(-size).map((segment) => segment.toLowerCase());
    const extraHead = extraSegments.slice(0, size).map((segment) => segment.toLowerCase());
    if (baseTail.every((segment, index) => segment === extraHead[index])) {
      overlap = size;
      break;
    }
  }

  const joinedSegments = [...baseSegments, ...extraSegments.slice(overlap)];
  return joinedSegments.length ? `/${joinedSegments.join('/')}` : '';
};

const buildTargetFromHost = (hostValue: string | null, path?: string | null): string | null => {
  if (!hostValue) return null;
  const trimmed = hostValue.trim();
  if (!trimmed) return null;
  if (HTTP_URL_REGEX.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const joinedPath = joinNormalizedPaths(parsed.pathname, path);
      return `${parsed.origin}${joinedPath}${parsed.search}${parsed.hash}`;
    } catch {
      const sanitized = trimmed.replace(/\/+$/, '');
      return `${sanitized}${joinNormalizedPaths('', path)}`;
    }
  }
  if (trimmed.startsWith('//')) {
    try {
      const parsed = new URL(`https:${trimmed}`);
      const joinedPath = joinNormalizedPaths(parsed.pathname, path);
      return `//${parsed.host}${joinedPath}${parsed.search}${parsed.hash}`;
    } catch {
      const sanitized = trimmed.replace(/\/+$/, '');
      return `${sanitized}${joinNormalizedPaths('', path)}`;
    }
  }
  if (trimmed.startsWith('/')) {
    return joinNormalizedPaths(trimmed, path);
  }
  try {
    const parsed = new URL(`https://${trimmed}`);
    const joinedPath = joinNormalizedPaths(parsed.pathname, path);
    return `//${parsed.host}${joinedPath}${parsed.search}${parsed.hash}`;
  } catch {
    const sanitizedHost = trimmed.replace(/\/+$/, '');
    return `//${sanitizedHost}${joinNormalizedPaths('', path)}`;
  }
};

const resolveFrontendTarget = (settingsJson: string | null, hosts: string[]): string | null => {
  const metadata = parseMetadata(settingsJson);
  const frontendConfig = isRecord(metadata?.frontend);
  const directUrl = toTrimmedString(metadata?.frontendUrl) || toTrimmedString(frontendConfig?.url);
  if (directUrl) {
    return directUrl;
  }
  const hostCandidate =
    toTrimmedString(metadata?.frontendHost) ||
    firstStringFromArray(metadata?.frontendHosts) ||
    toTrimmedString(frontendConfig?.host) ||
    hosts[0] ||
    null;
  if (!hostCandidate) return null;
  const pathCandidate =
    toTrimmedString(metadata?.frontendPath) || toTrimmedString(frontendConfig?.path) || null;
  return buildTargetFromHost(hostCandidate, pathCandidate);
};

const InstancesPage = ({ instances }: LandingPageProps) => {
  const router = useRouter();
  const [selectingSlug, setSelectingSlug] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [visibleInstances, setVisibleInstances] = useState<LandingInstance[]>(instances);
  const [instancesLoading, setInstancesLoading] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [canManageInstances, setCanManageInstances] = useState(false);
  const [entraEnabled, setEntraEnabled] = useState(false);
  const [authStatus, setAuthStatus] = useState<string>('');
  const [sessionRevision, setSessionRevision] = useState(0);

  const returnUrl = useMemo(() => {
    const raw = typeof router.asPath === 'string' ? router.asPath : '/instances';
    return raw.split('#')[0] || '/instances';
  }, [router.asPath]);

  const autoEntraSso =
    String(process.env.NEXT_PUBLIC_ENTRA_AUTO_LOGIN || '').toLowerCase() === 'true' ||
    String(router.query.autoSso || '') === '1';

  useEffect(() => {
    setVisibleInstances(instances);
  }, [instances]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleSessionChanged = () => {
      setSessionRevision((prev) => prev + 1);
    };
    window.addEventListener(ADMIN_SESSION_CHANGED_EVENT, handleSessionChanged);
    window.addEventListener('focus', handleSessionChanged);
    return () => {
      window.removeEventListener(ADMIN_SESSION_CHANGED_EVENT, handleSessionChanged);
      window.removeEventListener('focus', handleSessionChanged);
    };
  }, []);

  useEffect(() => {
    if (!router.isReady) return;
    let cancelled = false;

    const run = async () => {
      try {
        try {
          const resp = await fetch(buildInstanceAwareUrl('/api/auth/entra/status'));
          if (resp.ok) {
            const data = await resp.json();
            if (!cancelled) setEntraEnabled(Boolean(data.enabled));
          }
        } catch {
          // ignore
        }

        const sessionState = await getAdminSessionState();
        if (!cancelled) {
          setAuthed(Boolean(sessionState?.authenticated));
          setCanManageInstances(Boolean(sessionState?.isSuperAdmin));
        }
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [router.isReady, sessionRevision]);

  useEffect(() => {
    if (!authChecked || !authed) return;
    let cancelled = false;

    const run = async () => {
      setErrorMessage(null);
      setInstancesLoading(true);
      try {
        const resp = await fetch(buildInstanceAwareUrl('/api/instances/slugs?details=landing'), {
          credentials: 'same-origin',
        });
        const payload = await resp.json().catch(() => null);
        if (!resp.ok) {
          throw new Error(payload?.error || 'Instanzen konnten nicht geladen werden');
        }
        if (!cancelled) {
          setVisibleInstances(Array.isArray(payload?.instances) ? payload.instances : []);
        }
      } catch (error) {
        if (!cancelled) {
          const message =
            error instanceof Error ? error.message : 'Instanzen konnten nicht geladen werden';
          setErrorMessage(message);
        }
      } finally {
        if (!cancelled) setInstancesLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [authChecked, authed, sessionRevision]);

  useEffect(() => {
    if (!router.isReady) return;
    if (typeof window === 'undefined') return;
    if (!authChecked) return;
    if (authed) return;
    if (!entraEnabled) return;
    if (!autoEntraSso) return;

    if (
      typeof router.query.error === 'string' ||
      typeof router.query.error_description === 'string'
    ) {
      return;
    }

    setAuthStatus('Weiterleitung zu Microsoft SSO ...');
    const loginUrl = buildInstanceAwareUrl(
      `/api/auth/entra/login?returnUrl=${encodeURIComponent(returnUrl)}`
    );
    window.location.assign(loginUrl);
  }, [router.isReady, authChecked, authed, entraEnabled, autoEntraSso, returnUrl, router.query]);

  const startSso = () => {
    const loginUrl = buildInstanceAwareUrl(
      `/api/auth/entra/login?returnUrl=${encodeURIComponent(returnUrl)}`
    );
    window.location.assign(loginUrl);
  };

  const buildClientRedirectUrl = (target?: string | null): string | null => {
    if (!target) return null;
    if (HTTP_URL_REGEX.test(target) || target.startsWith('/')) {
      return target;
    }
    if (target.startsWith('//')) {
      const protocol =
        typeof window !== 'undefined' && window.location?.protocol
          ? window.location.protocol
          : 'https:';
      return `${protocol}${target}`;
    }
    return `https://${target}`;
  };

  const appendInstanceQuery = (url: string, slug: string) => {
    if (!slug) return url;
    const [base, hash] = url.split('#');
    const separator = base.includes('?') ? '&' : '?';
    const withQuery = `${base}${separator}roadmapInstance=${encodeURIComponent(slug)}`;
    return hash ? `${withQuery}#${hash}` : withQuery;
  };

  const openInstance = async (instance?: LandingInstance) => {
    if (typeof window === 'undefined' || !instance?.slug) return;
    if (!authed) return;
    setSelectingSlug(instance.slug);
    setErrorMessage(null);
    try {
      document.cookie = `roadmap-instance=${encodeURIComponent(instance.slug)}; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`;

      try {
        await fetch('/api/instances/select', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: instance.slug }),
        });
      } catch {
        // ignore and continue with client-side redirect + cookie fallback
      }

      const target = buildClientRedirectUrl(instance.frontendTarget) || '/roadmap';
      const redirectTarget = appendInstanceQuery(target, instance.slug);
      window.location.assign(redirectTarget);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unbekannter Fehler';
      setErrorMessage(message);
      setSelectingSlug(null);
    }
  };

  const refresh = () => setSessionRevision((value) => value + 1);

  return (
    <>
      <Head>
        <title>JSDoIT Instanzübersicht</title>
      </Head>
      <div className="ds-page-shell before:[position:absolute] before:[inset:0] before:[z-index:0] before:[pointer-events:none] before:[background-size:56px_56px] after:[position:absolute] after:[right:-10%] after:[bottom:-25%] after:[left:-10%] after:[z-index:0] after:[height:38vh] after:[pointer-events:none] [position:relative] [isolation:isolate] [display:flex] [min-height:100vh] [flex-direction:column] [overflow:hidden] [background:var(--ds-bg-page)] [color:var(--ds-text-default)] [font-family:var(--ds-font-sans)] [&>*]:[position:relative] [&>*]:[z-index:1]">
        <SiteHeader activeRoute="instances" />

        <main className={styles.main}>
          {!authChecked || !authed ? (
            <SignInPanel
              title="Deine Roadmaps"
              description="Melde dich mit deinem Microsoft-Konto an. Danach kannst du aus den für dich freigegebenen Roadmap-Instanzen wählen."
              loading={!authChecked}
              enabled={entraEnabled}
              status={authStatus}
              onLogin={startSso}
              onRefresh={() => {
                setAuthChecked(false);
                refresh();
              }}
            />
          ) : (
            <section className={styles.directory}>
              <header>
                <div>
                  <h1>Deine Roadmaps</h1>
                  <p aria-live="polite">
                    {visibleInstances.length === 1
                      ? 'Eine freigegebene Instanz'
                      : visibleInstances.length + ' freigegebene Instanzen'}
                  </p>
                </div>
                {canManageInstances && (
                  <Link className="pill-button is-primary" href="/admin/instances">
                    <FiSettings aria-hidden="true" />
                    Instanzen verwalten
                  </Link>
                )}
              </header>
              {errorMessage && <p role="alert">{errorMessage}</p>}
              <div className={styles.list} aria-busy={instancesLoading}>
                {visibleInstances.length ? (
                  visibleInstances.map((instance) => (
                    <button
                      type="button"
                      key={instance.slug}
                      className={styles.instance}
                      disabled={selectingSlug !== null}
                      onClick={() => void openInstance(instance)}
                    >
                      <span className={styles.icon}>
                        <FiLayers aria-hidden="true" />
                      </span>
                      <span className={styles.info}>
                        <span className={styles.title}>
                          <strong>{instance.displayName}</strong>
                          <small>{instance.slug}</small>
                        </span>
                        {instance.description && <span>{instance.description}</span>}
                        {instance.department && (
                          <span className={styles.meta}>
                            <FiMapPin aria-hidden="true" />
                            {instance.department}
                          </span>
                        )}
                        <span className={selectingSlug === instance.slug ? undefined : 'sr-only'}>
                          {selectingSlug === instance.slug
                            ? 'Roadmap wird geöffnet …'
                            : 'Roadmap öffnen'}
                        </span>
                      </span>
                      <FiArrowRight aria-hidden="true" />
                    </button>
                  ))
                ) : instancesLoading ? (
                  <JSDoITLoader sizeRem={2} message="Instanzen werden geladen …" />
                ) : errorMessage ? (
                  <button type="button" className="pill-button" onClick={refresh}>
                    Erneut versuchen
                  </button>
                ) : (
                  <p>
                    {canManageInstances
                      ? 'Lege die erste Roadmap-Instanz in der Verwaltung an.'
                      : 'Für dein Konto ist aktuell keine Roadmap freigegeben.'}
                  </p>
                )}
              </div>
              <div className={styles.actions}>
                <Link href="/help/erste-schritte" className="plain-action">
                  Erste Schritte <FiArrowRight aria-hidden="true" />
                </Link>
                <Link href="/feedback" className="plain-action">
                  Feedback geben <FiArrowRight aria-hidden="true" />
                </Link>
              </div>
            </section>
          )}
        </main>
        <footer className="dashboard-footer">
          <Link href="/help">Hilfe zur Anmeldung</Link>
          <span>JSDoIT Roadmap Center</span>
        </footer>
      </div>
    </>
  );
};

export const getServerSideProps: GetServerSideProps<LandingPageProps> = async (ctx) => {
  const session = await extractAdminSessionFromHeaders({
    authorization: ctx.req.headers.authorization,
    cookie: ctx.req.headers.cookie,
  });
  const forwardedHeaders = {
    authorization:
      typeof ctx.req.headers.authorization === 'string' ? ctx.req.headers.authorization : undefined,
    cookie: typeof ctx.req.headers.cookie === 'string' ? ctx.req.headers.cookie : undefined,
  };

  if (!session) {
    return {
      props: { instances: [] },
    };
  }

  const records = await prisma.roadmapInstance.findMany({
    include: { hosts: true },
    orderBy: { displayName: 'asc' },
  });

  if (await isDbSuperAdminSession(session)) {
    const instances: LandingInstance[] = records.map((record) => {
      const hosts = record.hosts.map((host) => host.host);
      return {
        slug: record.slug,
        displayName: record.displayName,
        department: record.department ?? null,
        description: record.description ?? null,
        sharePointUrl: (record.sharePointSiteUrlProd || record.sharePointSiteUrlDev).replace(
          /\/$/,
          ''
        ),
        strategy: record.sharePointStrategy || 'kerberos',
        hosts,
        frontendTarget: resolveFrontendTarget(record.settingsJson ?? null, hosts),
        landingPage: record.landingPage ?? null,
      };
    });

    return {
      props: { instances },
    };
  }

  const resolvedDepartment = await resolveSessionDepartmentAcrossInstances({
    session,
    instanceSlugs: records.map((record) => record.slug),
    requestHeaders: forwardedHeaders,
  });

  const checks = await Promise.all(
    records.map(async (r) => {
      try {
        const allowed = await isReadSessionAllowedForInstance({
          session,
          instance: { slug: r.slug },
          requestHeaders: forwardedHeaders,
          knownSuperAdmin: false,
          resolvedDepartment,
          allowSharePointFallback: false,
        });
        return { record: r, allowed };
      } catch {
        return { record: r, allowed: false };
      }
    })
  );

  const filtered = checks.filter((c) => c.allowed).map((c) => c.record);

  const instances: LandingInstance[] = filtered.map((record) => {
    const hosts = record.hosts.map((host) => host.host);
    return {
      slug: record.slug,
      displayName: record.displayName,
      department: record.department ?? null,
      description: record.description ?? null,
      sharePointUrl: (record.sharePointSiteUrlProd || record.sharePointSiteUrlDev).replace(
        /\/$/,
        ''
      ),
      strategy: record.sharePointStrategy || 'kerberos',
      hosts,
      frontendTarget: resolveFrontendTarget(record.settingsJson ?? null, hosts),
      landingPage: record.landingPage ?? null,
    };
  });

  return {
    props: { instances },
  };
};

export default InstancesPage;
