import { ProjectSaveError } from '@/utils/projectForm';
import { adminHome } from '@/utils/adminProjects';
import { useRouter } from 'next/router';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;
import { useEffect, useState, type FC } from 'react';
import AdminSubpageLayout from '@/components/AdminSubpageLayout';
import JSDoITLoader from '@/components/JSDoITLoader';
import ProjectForm from '@/components/ProjectForm';
import withAdminAuth from '@/components/withAdminAuth';
import { Category, InstanceBadgeOption, Project } from '@/types';
import { buildInstanceAwareUrl } from '@/utils/auth';
import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import {
  buildProjectSaveNoticeQuery,
  countUniqueMirrorTargets,
  hasUnconfirmedAccounts,
} from '@/utils/projectSaveNotice';

const NewProjectPage: FC = () => {
  const router = useRouter();
  const home = adminHome(router.query, 'projects');
  const instanceQuery = router.query?.[INSTANCE_QUERY_PARAM];
  const instanceSlug = Array.isArray(instanceQuery) ? instanceQuery[0] : instanceQuery || null;
  const [categories, setCategories] = useState<Category[]>([]);
  const [instanceBadgeOptions, setInstanceBadgeOptions] = useState<InstanceBadgeOption[]>([]);
  const [instanceBadgeOptionsError, setInstanceBadgeOptionsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchCategories = async () => {
      try {
        setLoading(true);
        setError(null);
        const [categoriesResponse, instancesResponse] = await Promise.all([
          fetch(buildInstanceAwareUrl('/api/categories'), {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
          }),
          fetch('/api/instances/slugs', {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
          }),
        ]);
        if (!categoriesResponse.ok) {
          const payload = await categoriesResponse.json().catch(() => null);
          throw new Error(payload?.error || 'Kategorien konnten nicht geladen werden');
        }
        const categoriesData = (await categoriesResponse.json()) as Category[];
        const instancesPayload = await instancesResponse.json().catch(() => null);
        if (cancelled) return;
        setCategories(categoriesData);
        const accessibleInstanceSlugs = new Set<string>(
          Array.isArray(instancesPayload?.instances)
            ? instancesPayload.instances
                .map((instance: unknown) =>
                  instance && typeof instance === 'object' && 'slug' in instance
                    ? String(instance.slug).trim().toLowerCase()
                    : ''
                )
                .filter(Boolean)
            : []
        );
        const validBadgeOptions = Array.isArray(instancesPayload?.badgeOptions)
          ? instancesPayload.badgeOptions.filter(
              (instance): instance is InstanceBadgeOption =>
                typeof instance?.slug === 'string' &&
                typeof instance?.displayName === 'string' &&
                typeof instance?.badge === 'string' &&
                instance.badge.trim().length > 0
            )
          : [];
        setInstanceBadgeOptions(
          validBadgeOptions.map((option) => ({
            ...option,
            hasDirectAccess: accessibleInstanceSlugs.has(option.slug.trim().toLowerCase()),
          }))
        );
        setInstanceBadgeOptionsError(
          instancesResponse.ok
            ? null
            : 'Spiegelziele konnten nicht geladen werden. Lade die Seite erneut.'
        );
      } catch {
        if (cancelled) return;
        setError('Kategorien konnten nicht geladen werden. Bitte versuche es erneut.');
      } finally {
        if (cancelled) return;
        setLoading(false);
      }
    };

    fetchCategories();
    // Refetch when route (instance) changes so the category list stays in sync
    return () => {
      cancelled = true;
    };
  }, [router.asPath]);

  const handleCancel = () => {
    void router.push(home);
  };

  const handleSubmit = async (project: Project) => {
    const response = await fetch(buildInstanceAwareUrl('/api/projects'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      credentials: 'same-origin',
      body: JSON.stringify(project),
    });

    if (!response.ok) throw new ProjectSaveError(response.status);

    const saved = await response.json().catch(() => null);
    await router.push({
      pathname: '/admin',
      query: buildProjectSaveNoticeQuery(home.query, {
        action: 'created',
        publishedCount: countUniqueMirrorTargets(saved?.mirrorTargetInstanceSlugs, instanceSlug),
        accountsUnconfirmed: hasUnconfirmedAccounts(project, saved),
      }),
    });
  };

  return (
    <AdminSubpageLayout
      title="Neues Projekt erstellen"
      breadcrumbs={[
        { label: 'Admin', href: home },
        { label: 'Projekte', href: home },
        { label: 'Neu' },
      ]}
    >
      {loading ? (
        <section className="flex items-center justify-center rounded-3xl border border-slate-800/70 bg-slate-950/70 px-6 py-16 ">
          <JSDoITLoader message="Kategorien werden geladen …" />
        </section>
      ) : error ? (
        <div role="alert" className="workspace-state">
          <p>{error}</p>
          <button type="button" className="pill-button" onClick={() => router.reload()}>
            Erneut versuchen
          </button>
        </div>
      ) : (
        <section>
          <ProjectForm
            categories={categories}
            instanceBadgeOptions={instanceBadgeOptions}
            instanceBadgeOptionsError={instanceBadgeOptionsError}
            instanceSlug={instanceSlug}
            onSubmit={handleSubmit}
            onCancel={handleCancel}
          />
        </section>
      )}
    </AdminSubpageLayout>
  );
};

export default withAdminAuth(NewProjectPage);
