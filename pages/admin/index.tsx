import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FiArrowUpRight,
  FiBookOpen,
  FiChevronDown,
  FiGift,
  FiLayers,
  FiLogOut,
  FiMoreHorizontal,
  FiPlus,
  FiSettings,
  FiX,
} from 'react-icons/fi';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import RoadmapDialog from '@/components/RoadmapDialog';
import withAdminAuth from '@/components/withAdminAuth';
import { instanceUrl, LoadState, useAdminList } from '@/components/admin/AdminData';
import { AdminProjects, AdminCategories, type DeleteTarget } from '@/components/admin/AdminLists';
import DeleteDialog from '@/components/admin/DeleteDialog';
import AdminSettings from '@/components/admin/AdminSettings';
import AdminAccess from '@/components/admin/AdminAccess';
import type { Category, Project } from '@/types';
import { getAdminSessionState, getCurrentBrowserInstanceSlug, logout } from '@/utils/auth';
import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import { prefixBasePath } from '@/utils/nextBasePath';
import { forceServerSideRendering } from '@/utils/serverRendering';
import {
  getProjectSaveNoticeMessage,
  parseProjectSaveNotice,
  PROJECT_SAVE_NOTICE_PARAM,
  PROJECT_SAVE_ACCOUNTS_PARAM,
  PROJECT_SAVE_PUBLISHED_PARAM,
} from '@/utils/projectSaveNotice';
import {
  adminTab,
  adminTabs,
  allProjects,
  categoryUsage,
  projectRows,
  type AdminTab,
  type ProjectFilters,
} from '@/utils/adminProjects';
import styles from '@/components/admin/Dashboard.module.css';

export const getServerSideProps = forceServerSideRendering;

const labels = {
  projects: 'Projekte',
  categories: 'Kategorien',
  rights: 'Rechte',
  settings: 'Einstellungen',
};
type View = { tab: AdminTab; filters: ProjectFilters; y: number; at: number };

// Remember the list only for a return from an editor. Search terms stay out of URLs.
function previousView(key: string, tab: AdminTab): View | null {
  try {
    const view: View = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (
      view?.tab !== tab ||
      !view.filters ||
      !Number.isFinite(view.at) ||
      Date.now() - view.at > 3600000 ||
      !Number.isFinite(view.y) ||
      typeof view.filters.search !== 'string' ||
      typeof view.filters.category !== 'string' ||
      typeof view.filters.status !== 'string' ||
      !['default', 'name', 'end'].includes(view.filters.sort) ||
      !['all', 'mirrors', 'due'].includes(view.filters.scope)
    )
      return null;
    return view;
  } catch {
    return null;
  }
}

function Dashboard({ slug }: { slug: string }) {
  const router = useRouter();
  const tab = adminTab(router.query.tab);
  const baseQuery = slug ? { [INSTANCE_QUERY_PARAM]: slug } : {};
  const restoreKey = 'roadmap:admin:return:' + slug;
  const [view] = useState(() => previousView(restoreKey, tab));
  const [filters, setFilters] = useState<ProjectFilters>(view?.filters || allProjects);
  const restored = useRef(false);
  const [notice, setNotice] = useState('');
  const [target, setTarget] = useState<DeleteTarget | null>(null);
  const [accountWarning, setAccountWarning] = useState(false);
  const [actions, setActions] = useState(false);
  const [superAdmin, setSuperAdmin] = useState(false);
  const projects = useAdminList<Project>(instanceUrl(slug, '/api/projects?view=admin'));
  const categories = useAdminList<Category>(instanceUrl(slug, '/api/categories'));
  const instances = useAdminList<{ slug: string; displayName: string }>(
    prefixBasePath('/api/instances/slugs'),
    'instances'
  );
  const instance =
    instances.items?.find((item) => item.slug === slug)?.displayName || slug || 'Aktive Instanz';
  const rows = useMemo(
    () => projectRows(projects.items || [], categories.items || []),
    [projects.items, categories.items]
  );

  useEffect(() => {
    let active = true;
    void getAdminSessionState().then((session) => {
      if (active) setSuperAdmin(Boolean(session?.isSuperAdmin));
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!router.isReady) return;
    const saved = parseProjectSaveNotice(router.query);
    if (!saved && !router.query.id) return;
    if (saved) {
      setNotice(getProjectSaveNoticeMessage(saved));
      setAccountWarning(Boolean(saved.accountsUnconfirmed));
    }
    const query = { ...router.query };
    delete query.id;
    delete query[PROJECT_SAVE_NOTICE_PARAM];
    delete query[PROJECT_SAVE_ACCOUNTS_PARAM];
    delete query[PROJECT_SAVE_PUBLISHED_PARAM];
    void router.replace({ pathname: '/admin', query }, undefined, { shallow: true, scroll: false });
  }, [router]);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 10000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    if (restored.current) return;
    try {
      sessionStorage.removeItem(restoreKey);
    } catch {
      /* Storage may be disabled. */
    }
    if (
      !view ||
      tab !== view.tab ||
      (!projects.items && !projects.failed) ||
      (!categories.items && !categories.failed)
    )
      return;
    const frame = requestAnimationFrame(() => {
      window.scrollTo({ top: view.y, behavior: 'instant' });
      restored.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [restoreKey, view, tab, projects.items, projects.failed, categories.items, categories.failed]);

  const navigate = (path: string) => {
    try {
      sessionStorage.setItem(
        restoreKey,
        JSON.stringify({ tab, filters, y: window.scrollY, at: Date.now() })
      );
    } catch {
      /* The tab is also preserved in the URL. */
    }
    void router.push({
      pathname: path,
      query: { ...baseQuery, ...(path.startsWith('/admin/') ? { tab } : { from: 'admin' }) },
    });
  };
  const switchTab = (next: AdminTab) => {
    if (next === tab) return;
    setTarget(null);
    setNotice('');
    setAccountWarning(false);
    void router.replace({ pathname: '/admin', query: { ...baseQuery, tab: next } }, undefined, {
      shallow: true,
      scroll: false,
    });
  };
  const showProjects = (id: string, reload = false) => {
    if (reload) projects.retry();
    setFilters({ ...allProjects, category: id });
    setTarget(null);
    switchTab('projects');
    window.scrollTo({ top: 0 });
  };
  const deleted = () => {
    if (!target) return;
    const id = target.item.id;
    if (target.kind === 'category') {
      categories.setItems((items) => items.filter((item) => item.id !== id));
      if (filters.category === id) setFilters({ ...filters, category: '' });
      setNotice('Kategorie «' + target.item.name + '» gelöscht.');
    } else {
      projects.setItems((items) => items.filter((item) => item.id !== id));
      setNotice('Projekt «' + target.item.title + '» gelöscht.');
    }
    setTarget(null);
  };
  const listProps = { rows, categories: categories.items || [], navigate, onDelete: setTarget };
  const isProjects = tab === 'projects';
  const primary = isProjects || tab === 'categories';

  return (
    <div className="ds-page-shell">
      <Head>
        <title>{labels[tab]} · Administration | JSDoIT Roadmap</title>
      </Head>
      <SiteHeader activeRoute="admin" selectedInstanceSlug={slug} />
      <main className={styles.main}>
        <header className={styles.heading}>
          <div>
            <Link
              className={styles.instance}
              href={{ pathname: '/instances', query: baseQuery }}
              title="Instanz wechseln"
            >
              <FiLayers aria-hidden="true" />
              {instance}
              <FiChevronDown aria-hidden="true" />
            </Link>
            <h1>Administration</h1>
          </div>
          <div className={styles.actions}>
            {primary && (
              <button
                type="button"
                className="pill-button is-primary"
                onClick={() =>
                  navigate(isProjects ? '/admin/projects/new' : '/admin/categories/new')
                }
              >
                <FiPlus aria-hidden="true" />
                {isProjects ? 'Neues Projekt' : 'Neue Kategorie'}
              </button>
            )}
            <button
              type="button"
              className="circle-button"
              aria-label="Weitere Adminaktionen"
              aria-haspopup="dialog"
              onClick={() => setActions(true)}
            >
              <FiMoreHorizontal aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className={styles.tabs} role="tablist" aria-label="Administration">
          {adminTabs.map((id, i) => (
            <button
              type="button"
              role="tab"
              key={id}
              id={'admin-tab-' + id}
              aria-controls={'admin-panel-' + id}
              aria-selected={tab === id}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => switchTab(id)}
              onKeyDown={(e) => {
                const n = adminTabs.length;
                const index = {
                  ArrowLeft: (i + n - 1) % n,
                  ArrowRight: (i + 1) % n,
                  Home: 0,
                  End: n - 1,
                }[e.key];
                if (index === undefined) return;
                e.preventDefault();
                const next = adminTabs[index];
                document.getElementById('admin-tab-' + next)?.focus();
                switchTab(next);
              }}
            >
              {labels[id]}
            </button>
          ))}
        </div>
        {notice && (
          <p role="status" className={styles.notice}>
            {notice}
          </p>
        )}
        {accountWarning && (
          <div className={styles.accountWarning} role="alert">
            <p>
              SharePoint hat nicht alle Konten für die Profilbilder bestätigt. Prüfe die
              Verknüpfungen im gespeicherten Projekt.{' '}
              <Link href="/help/admin/projekte-verwalten#profilbilder-heading">
                Hilfe zu Profilbildern
              </Link>
            </p>
            <button
              type="button"
              className="circle-button"
              aria-label="Hinweis ausblenden"
              onClick={() => setAccountWarning(false)}
            >
              <FiX aria-hidden="true" />
            </button>
          </div>
        )}
        {adminTabs.map((id) => (
          <section
            key={id}
            id={'admin-panel-' + id}
            role="tabpanel"
            aria-labelledby={'admin-tab-' + id}
            tabIndex={0}
            hidden={tab !== id}
            className={styles.panel}
          >
            {tab === id && id === 'projects' && (
              <>
                {categories.failed && <LoadState label="Kategorien" resource={categories} />}
                {projects.items ? (
                  <AdminProjects
                    {...listProps}
                    filters={filters}
                    setFilters={setFilters}
                    categoriesReady={Boolean(categories.items)}
                  />
                ) : (
                  <LoadState label="Projekte" resource={projects} />
                )}
              </>
            )}
            {tab === id && id === 'categories' && (
              <>
                {projects.failed && <LoadState label="Projekte" resource={projects} />}
                {categories.items ? (
                  <AdminCategories
                    {...listProps}
                    projectsReady={Boolean(projects.items)}
                    showProjects={showProjects}
                  />
                ) : (
                  <LoadState label="Kategorien" resource={categories} />
                )}
              </>
            )}
            {tab === id && id === 'rights' && <AdminAccess slug={slug} instance={instance} />}
            {tab === id && id === 'settings' && <AdminSettings slug={slug} />}
          </section>
        ))}
        {target && (
          <DeleteDialog
            target={target}
            instance={instance}
            slug={slug}
            usage={
              target.kind === 'category' && projects.items && categories.items
                ? categoryUsage(rows, categories.items, target.item.id)
                : undefined
            }
            onClose={() => setTarget(null)}
            onDeleted={deleted}
            review={(reload) => showProjects(target.item.id, reload)}
          />
        )}
        {actions && (
          <RoadmapDialog title="Weitere Adminaktionen" onClose={() => setActions(false)}>
            <div className={styles.menu}>
              <Link href={{ pathname: '/roadmap', query: baseQuery }}>
                <FiArrowUpRight aria-hidden="true" /> Zur Roadmap
              </Link>
              <Link href={{ pathname: '/help/admin', query: baseQuery }}>
                <FiBookOpen aria-hidden="true" /> Admin-Handbuch
              </Link>
              {superAdmin && (
                <>
                  <Link href="/admin/instances">
                    <FiSettings aria-hidden="true" /> Instanzen verwalten
                  </Link>
                  <Link href="/admin/release-notes">
                    <FiGift aria-hidden="true" /> Updates verwalten
                  </Link>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Wirklich abmelden?')) logout();
                }}
              >
                <FiLogOut aria-hidden="true" /> Abmelden
              </button>
            </div>
          </RoadmapDialog>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function AdminPage() {
  const { query } = useRouter();
  const raw = query[INSTANCE_QUERY_PARAM];
  const slug = (Array.isArray(raw) ? raw[0] : raw) || getCurrentBrowserInstanceSlug() || '';
  return <Dashboard key={slug} slug={slug} />;
}

export default withAdminAuth(AdminPage);
