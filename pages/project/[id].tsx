import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useRef, useState, type FC, type ReactNode } from 'react';
import type { GetServerSideProps } from 'next';
import {
  FiArrowLeft,
  FiCalendar,
  FiEdit2,
  FiExternalLink,
  FiPaperclip,
  FiPieChart,
} from 'react-icons/fi';
import JSDoITLoader from '@/components/JSDoITLoader';
import RichTextContent from '@/components/RichTextContent';
import SiteHeader from '@/components/SiteHeader';
import type { Project } from '@/types';
import { Portrait } from '@/components/ProjectPeople';
import { projectPeople } from '@/utils/projectPhotos';
import { ProjectProgress } from '@/components/CompactProjectCard';
import ProjectBriefButton from '@/components/ProjectBriefButton';
import { formatProjectDate, statusLabels, phaseLabels } from '@/utils/roadmapTimeline';
import { normalizePhase, parseRoadmapView, roadmapViewQuery } from '@/utils/roadmapView';
import styles from '@/components/ProjectDetail.module.css';
import { buildAttachmentDownloadUrl } from '@/utils/attachmentUrls';
import {
  buildInstanceAwareUrl,
  hasAdminAccessToCurrentInstance,
  hasValidAdminSession,
} from '@/utils/auth';
import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import { extractAdminSessionFromHeaders } from '@/utils/apiAuth';
import { setInstanceCookieHeader } from '@/utils/instanceConfig';
import { isReadSessionAllowedForInstance } from '@/utils/instanceAccessServer';
import {
  resolveFirstAllowedInstanceForAdminSession,
  resolveInstanceForAdminSession,
} from '@/utils/instanceSelection';

const sanitizeProjectFields = (raw?: string | string[] | null): string[] => {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .map((entry) => (typeof entry === 'string' ? entry.trim() : `${entry}`.trim()))
      .filter(Boolean);
  }
  return raw
    .split(/[;,]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
};

const PageShell: FC<{ children: ReactNode; title?: string }> = ({
  children,
  title = 'Projektdetails',
}) => (
  <div className="ds-page-shell">
    <Head>
      <title>{title + ' | JSDoIT Roadmap'}</title>
    </Head>
    <SiteHeader activeRoute="roadmap" authenticated />
    <main className={styles.page}>{children}</main>
    <footer className="dashboard-footer">
      <Link href="/help/projekte-ansehen">Hilfe zur Roadmap</Link>
      <span>JSDoIT Roadmap Center</span>
    </footer>
  </div>
);

const ProjectDetailPage: FC<{ accessDenied?: boolean }> = ({ accessDenied }) => {
  const router = useRouter();
  const { id } = router.query;

  const instanceSlug = useMemo(() => {
    const raw = router.query?.[INSTANCE_QUERY_PARAM];
    return Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
  }, [router.query]);

  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [accessDeniedState, setAccessDeniedState] = useState<boolean>(Boolean(accessDenied));
  const [attachments, setAttachments] = useState<
    Array<{ DocumentId: string; FileName: string; ServerRelativeUrl: string }>
  >([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const fetchRequestIdRef = useRef(0);

  useEffect(() => {
    setAccessDeniedState(Boolean(accessDenied));
  }, [accessDenied]);

  useEffect(() => {
    const requestId = ++fetchRequestIdRef.current;
    const fetchProject = async () => {
      if (!id) return;
      if (accessDeniedState) return;
      try {
        setLoading(true);
        setLoadFailed(false);

        const projectUrl = buildInstanceAwareUrl(`/api/projects/${encodeURIComponent(String(id))}`);

        const projectResp = await fetch(projectUrl, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });

        if (projectResp.status === 401) {
          if (requestId !== fetchRequestIdRef.current) return;
          const returnUrl = typeof router.asPath === 'string' ? router.asPath : '/roadmap';
          void router.push(`/admin/login?returnUrl=${encodeURIComponent(returnUrl)}`);
          return;
        }

        if (projectResp.status === 403) {
          if (requestId !== fetchRequestIdRef.current) return;
          setAccessDeniedState(true);
          setProject(null);
          setAttachments([]);
          return;
        }

        if (!projectResp.ok) {
          if (requestId !== fetchRequestIdRef.current) return;
          if (projectResp.status === 404) {
            setProject(null);
            setAttachments([]);
            return;
          }
          const payload = await projectResp.json().catch(() => null);
          throw new Error(payload?.error || `Failed to fetch project (${projectResp.status})`);
        }

        const data = await projectResp.json();
        if (requestId !== fetchRequestIdRef.current) return;
        setAccessDeniedState(false);
        setProject(data);

        if (data?.isReadOnlyMirror) {
          setAttachments([]);
          return;
        }

        const attachmentsUrl = buildInstanceAwareUrl(
          `/api/attachments/${encodeURIComponent(String(id))}`
        );

        try {
          const attResp = await fetch(attachmentsUrl, {
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
          });

          if (attResp.status === 401) {
            setAttachments([]);
          } else if (attResp.status === 403) {
            setAttachments([]);
          } else if (!attResp.ok) {
            setAttachments([]);
          } else {
            const files = await attResp.json();
            if (requestId !== fetchRequestIdRef.current) return;
            setAttachments(Array.isArray(files) ? files : []);
          }
        } catch {
          if (requestId !== fetchRequestIdRef.current) return;
          setAttachments([]);
        }
      } catch (error) {
        console.error('Error fetching project:', error);
        if (requestId !== fetchRequestIdRef.current) return;
        setProject(null);
        setLoadFailed(true);
      } finally {
        if (requestId !== fetchRequestIdRef.current) return;
        setLoading(false);
      }
    };

    fetchProject();
  }, [id, accessDeniedState, instanceSlug, router, retry]);

  useEffect(() => {
    const checkAdmin = async () => {
      try {
        const [hasSession, hasInstanceAdminAccess] = await Promise.all([
          hasValidAdminSession(),
          hasAdminAccessToCurrentInstance(),
        ]);
        setIsAdmin(Boolean(hasSession && hasInstanceAdminAccess));
      } catch {
        setIsAdmin(false);
      }
    };

    checkAdmin();
  }, [instanceSlug]);

  const year = new Date().getFullYear();
  const instanceQuery = instanceSlug ? { [INSTANCE_QUERY_PARAM]: instanceSlug } : {};
  const fromOverview = router.query.from === 'overview';
  const fromAdmin = router.query.from === 'admin';
  const roadmapHref = fromAdmin
    ? { pathname: '/admin', query: { ...instanceQuery, tab: 'projects' } }
    : {
        pathname: fromOverview ? '/landing' : '/roadmap',
        query: {
          ...instanceQuery,
          ...roadmapViewQuery(parseRoadmapView(router.query, year), year),
        },
      };

  if (accessDeniedState) {
    return (
      <PageShell>
        <section className="workspace-state">
          <h1>Kein Zugriff</h1>
          <p>Dieses Projekt ist für dein Konto nicht freigegeben.</p>
          <Link className="pill-button is-primary" href="/instances">
            Instanz wechseln
          </Link>
        </section>
      </PageShell>
    );
  }
  if (loading)
    return (
      <PageShell>
        <JSDoITLoader message="Projektinformationen werden geladen …" />
      </PageShell>
    );
  if (!project) {
    return (
      <PageShell>
        <section className="workspace-state">
          <h1>{loadFailed ? 'Projekt nicht verfügbar' : 'Projekt nicht gefunden'}</h1>
          {loadFailed ? (
            <button
              type="button"
              className="pill-button is-primary"
              onClick={() => setRetry((value) => value + 1)}
            >
              Erneut versuchen
            </button>
          ) : (
            <p>Prüfe, ob du die richtige Instanz geöffnet hast.</p>
          )}
          <Link className="pill-button" href={roadmapHref}>
            <FiArrowLeft aria-hidden="true" />
            {fromAdmin ? 'Zum Adminbereich' : fromOverview ? 'Zur Projektübersicht' : 'Zur Roadmap'}
          </Link>
        </section>
      </PageShell>
    );
  }

  const projectFields = sanitizeProjectFields(project.ProjectFields);
  const title = project.title || 'Unbenanntes Projekt';
  const phase = normalizePhase(project.projektphase);
  const people = projectPeople([project]);

  return (
    <PageShell title={title}>
      <div className={styles.toolbar}>
        <Link className="plain-action" href={roadmapHref}>
          <FiArrowLeft aria-hidden="true" />
          {fromAdmin ? 'Zum Adminbereich' : fromOverview ? 'Zur Projektübersicht' : 'Zur Roadmap'}
        </Link>
        <div className={styles.actions}>
          <ProjectBriefButton
            project={{ ...project, ProjectFields: projectFields }}
            attachments={attachments}
          />
          {!project.isReadOnlyMirror && (
            <a className="pill-button" href="#anhange">
              <FiPaperclip aria-hidden="true" />
              Anhänge ({attachments.length})
            </a>
          )}
          {isAdmin && !project.isReadOnlyMirror && (
            <Link
              className="pill-button is-primary"
              href={{
                pathname: '/admin/projects/edit/[id]',
                query: { id: project.id, ...instanceQuery },
              }}
            >
              <FiEdit2 aria-hidden="true" />
              Projekt bearbeiten
            </Link>
          )}
        </div>
      </div>
      <header className={styles.heading}>
        <h1>{title}</h1>
        <div>
          <span>
            <FiCalendar aria-hidden="true" />
            {formatProjectDate(project.startDate)} – {formatProjectDate(project.endDate)}
          </span>
          {phase && <span>{phaseLabels[phase] || project.projektphase}</span>}
          {project.categoryLabel && <span>{project.categoryLabel}</span>}
          {project.badges?.map((b) => (
            <span key={b}>{b}</span>
          ))}
          {project.isReadOnlyMirror && (
            <span>
              Gespiegelt aus {project.mirrorSourceInstanceName || project.mirrorSourceInstanceSlug}
            </span>
          )}
        </div>
      </header>
      <div className={styles.columns}>
        <div className={styles.column}>
          <div className={styles.card}>
            <InfoCard title="Beschreibung">
              <RichTextContent
                value={project.description}
                emptyText="Keine Beschreibung hinterlegt."
              />
            </InfoCard>
            <InfoCard title="Bisher erreicht">
              <RichTextContent value={project.bisher} emptyText="Keine Informationen hinterlegt." />
            </InfoCard>
            <InfoCard title="Nächste Schritte">
              <RichTextContent
                value={project.zukunft}
                emptyText="Keine Informationen hinterlegt."
              />
            </InfoCard>
            <InfoCard title="Geplante Umsetzung">
              <p>{project.geplante_umsetzung || 'Keine Angaben zur Umsetzung vorhanden.'}</p>
            </InfoCard>
          </div>
          <div className={styles.card}>
            {Boolean(project.links?.length) && (
              <InfoCard title="Referenzen und Links">
                <ul className={styles.files}>
                  {project.links.map((link) => (
                    <li key={link.id}>
                      <a href={link.url} target="_blank" rel="noopener noreferrer">
                        {link.title || link.url}
                        <FiExternalLink aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              </InfoCard>
            )}
            <InfoCard title="Anhänge" id="anhange">
              {project.isReadOnlyMirror ? (
                <p>Öffne das Projekt in der Quell-Roadmap, um die Anhänge anzusehen.</p>
              ) : attachments.length ? (
                <ul className={styles.files}>
                  {attachments.map((attachment) => (
                    <li key={attachment.DocumentId}>
                      <a
                        href={buildAttachmentDownloadUrl(String(id), attachment.DocumentId)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {attachment.FileName}
                        <FiExternalLink aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Keine Anhänge vorhanden.</p>
              )}
            </InfoCard>
          </div>
        </div>
        <div className={styles.column}>
          <section className={styles.status}>
            <h2>
              {statusLabels[project.status] || 'Ohne Status'}
              <FiPieChart aria-hidden="true" />
            </h2>
            <ProjectProgress project={project} />
            {project.naechster_meilenstein && (
              <p>
                <span>Nächster Meilenstein</span>
                {project.naechster_meilenstein}
              </p>
            )}
          </section>
          <div className={styles.card}>
            <InfoCard title="Team">
              {people.length ? (
                <ul className={styles.team}>
                  {people.map((person, index) => (
                    <li key={person.name + person.imageUrl + index}>
                      <Portrait person={{ ...person, name: person.name || 'Teammitglied' }} />
                      <span>
                        {person.name || 'Teammitglied'}
                        <small>{person.role || 'Team'}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Keine Teammitglieder eingetragen.</p>
              )}
            </InfoCard>
            <InfoCard title="Projektfelder">
              {projectFields.length ? (
                <ul className={styles.tags}>
                  {projectFields.map((field, index) => (
                    <li key={field + index}>{field}</li>
                  ))}
                </ul>
              ) : (
                <p>Keine Felder hinterlegt.</p>
              )}
            </InfoCard>
            <InfoCard title="Budget">
              <p>{project.budget ? project.budget + ' CHF' : 'Keine Budgetangabe'}</p>
            </InfoCard>
          </div>
        </div>
      </div>
      <section className={styles.phase}>
        <h2>Projektphase</h2>
        <ol>
          {steps.map(([key, description], index) => (
            <li key={key} aria-current={phase === key ? 'step' : undefined}>
              <header>
                <span>0{index + 1}</span>
                {phase === key && <span>Aktiv</span>}
              </header>
              <h3>{phaseLabels[key]}</h3>
              <p>{description}</p>
            </li>
          ))}
        </ol>
      </section>
    </PageShell>
  );
};

const steps = [
  ['initialisierung', 'Ziele, Umfang und Machbarkeit klären.'],
  ['konzept', 'Lösung entwerfen und Umsetzung planen.'],
  ['realisierung', 'Lösung umsetzen, testen und integrieren.'],
  ['einfuehrung', 'Lösung einführen und Teams schulen.'],
  ['abschluss', 'Ergebnisse prüfen und Projekt übergeben.'],
];

function InfoCard({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section id={id}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export default ProjectDetailPage;

export const getServerSideProps: GetServerSideProps<{ accessDenied?: boolean }> = async (ctx) => {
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
    const returnUrl = typeof ctx.resolvedUrl === 'string' ? ctx.resolvedUrl : '/project';
    return {
      redirect: {
        destination: `/admin/login?returnUrl=${encodeURIComponent(returnUrl)}`,
        permanent: false,
      },
    };
  }

  const instance = await resolveInstanceForAdminSession(ctx.req, session);
  if (!instance) {
    return { props: {} };
  }

  if (ctx.res) {
    ctx.res.setHeader('Set-Cookie', setInstanceCookieHeader(instance.slug));
  }

  if (
    !(await isReadSessionAllowedForInstance({
      session,
      instance,
      requestHeaders: forwardedHeaders,
    }))
  ) {
    const fallback = await resolveFirstAllowedInstanceForAdminSession(session, ctx.req);
    if (fallback && fallback.slug && fallback.slug !== instance.slug) {
      if (ctx.res) {
        ctx.res.setHeader('Set-Cookie', setInstanceCookieHeader(fallback.slug));
      }
      return {
        redirect: {
          destination: `/roadmap?${INSTANCE_QUERY_PARAM}=${encodeURIComponent(fallback.slug)}`,
          permanent: false,
        },
      };
    }
    return { props: { accessDenied: true } };
  }

  return { props: {} };
};
