import { adminHome } from '@/utils/adminProjects';
import { useRouter } from 'next/router';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;
import { type FC } from 'react';
import AdminSubpageLayout from '@/components/AdminSubpageLayout';
import CategoryForm from '@/components/CategoryForm';
import withAdminAuth from '@/components/withAdminAuth';
import { buildInstanceAwareUrl } from '@/utils/auth';
import type { Category } from '@/types';

const NewCategoryPage: FC = () => {
  const router = useRouter();
  const home = adminHome(router.query, 'categories');

  const handleCancel = () => {
    void router.push(home);
  };

  const handleSave = async (categoryData: Omit<Category, 'id'>) => {
    const response = await fetch(buildInstanceAwareUrl('/api/categories'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      credentials: 'same-origin',
      body: JSON.stringify(categoryData),
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.error || 'Kategorie konnte nicht gespeichert werden.');
    }

    await router.push(home);
  };

  return (
    <AdminSubpageLayout
      title="Neue Kategorie anlegen"

      breadcrumbs={[
        { label: 'Admin', href: home },
        { label: 'Kategorien', href: home },
        { label: 'Neu' },
      ]}
    >
      <section>
        <CategoryForm onSave={handleSave} onCancel={handleCancel} />
      </section>
    </AdminSubpageLayout>
  );
};

export default withAdminAuth(NewCategoryPage);
