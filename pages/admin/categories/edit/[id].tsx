import { adminHome } from '@/utils/adminProjects';
import { useRouter } from 'next/router';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;
import { useEffect, useState, type FC } from 'react';
import AdminSubpageLayout from '@/components/AdminSubpageLayout';
import CategoryForm from '@/components/CategoryForm';
import JSDoITLoader from '@/components/JSDoITLoader';
import withAdminAuth from '@/components/withAdminAuth';
import { Category } from '@/types';
import { buildInstanceAwareUrl } from '@/utils/auth';

const EditCategoryPage: FC = () => {
  const router = useRouter();
  const home = adminHome(router.query, 'categories');
  const { id } = router.query;

  const [category, setCategory] = useState<Category | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchCategory = async () => {
      if (!id || typeof id !== 'string') return;

      try {
        setLoading(true);
        setError(null);
        const response = await fetch(
          buildInstanceAwareUrl(`/api/categories/${encodeURIComponent(id)}`),
          {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
          }
        );
        if (!response.ok) {
          const payload = await response.json().catch(() => null);
          throw new Error(payload?.error || 'Kategorie konnte nicht geladen werden.');
        }
        const data = (await response.json()) as Category;
        if (cancelled) return;
        setCategory(data);
      } catch (err) {
        console.error('Error fetching category:', err);
        if (cancelled) return;
        setError('Kategorie konnte nicht geladen werden.');
      } finally {
        if (cancelled) return;
        setLoading(false);
      }
    };

    fetchCategory();
    // Refresh category when switching instance (route) so data stays aligned
    return () => {
      cancelled = true;
    };
  }, [id, router.asPath]);

  const handleCancel = () => {
    void router.push(home);
  };

  const handleSave = async (categoryData: Omit<Category, 'id'>) => {
    if (!id || typeof id !== 'string') {
      throw new Error('Ungültige Kategorie-ID');
    }

    const response = await fetch(
      buildInstanceAwareUrl(`/api/categories/${encodeURIComponent(id)}`),
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        credentials: 'same-origin',
        body: JSON.stringify(categoryData),
      }
    );

    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.error || 'Kategorie konnte nicht gespeichert werden.');
    }

    await router.push(home);
  };

  return (
    <AdminSubpageLayout
      title="Kategorie bearbeiten"

      breadcrumbs={[
        { label: 'Admin', href: home },
        { label: 'Kategorien', href: home },
        { label: 'Bearbeiten' },
      ]}
    >
      {loading ? (
        <section className="flex items-center justify-center rounded-3xl border border-slate-800/70 bg-slate-950/70 px-6 py-16 ">
          <JSDoITLoader message="Kategorie wird geladen …" />
        </section>
      ) : error || !category ? (
        <section className="rounded-3xl border border-slate-800/70 bg-slate-950/70 px-6 py-12 text-center ">
          <p className="text-sm text-slate-300">
            {error ?? 'Die gewünschte Kategorie wurde nicht gefunden.'}
          </p>
          <button
            type="button"
            onClick={() => router.push(home)}
            className="mt-4 rounded-full bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-400"
          >
            Zurück zum Dashboard
          </button>
        </section>
      ) : (
        <section>
          <CategoryForm
            key={category.id}
            category={category}
            onSave={handleSave}
            onCancel={handleCancel}
          />
        </section>
      )}
    </AdminSubpageLayout>
  );
};

export default withAdminAuth(EditCategoryPage);
