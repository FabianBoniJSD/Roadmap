import Link, { type LinkProps } from 'next/link';
import Head from 'next/head';
import styles from './admin/Subpage.module.css';
import { type FC, type ReactNode } from 'react';
import SiteHeader from '@/components/SiteHeader';

type Breadcrumb = {
  label: string;
  href?: LinkProps['href'];
};

type AdminSubpageLayoutProps = {
  title: string;
  mainClassName?: string;
  description?: ReactNode;
  breadcrumbs?: Breadcrumb[];
  actions?: ReactNode;
  children: ReactNode;
  eyebrow?: string;
  maxWidthClassName?: string;
};

const resolveWidthModifier = (maxWidthClassName: string) => {
  if (maxWidthClassName.includes('max-w-3xl')) return 'is-narrow';
  if (maxWidthClassName.includes('max-w-6xl')) return 'is-wide';
  return '';
};

const AdminSubpageLayout: FC<AdminSubpageLayoutProps> = ({
  title,
  mainClassName = '',
  description,
  breadcrumbs,
  actions,
  children,
  eyebrow = 'Adminbereich',
  maxWidthClassName = 'max-w-5xl',
}) => {
  const widthModifier = resolveWidthModifier(maxWidthClassName);
  const home = breadcrumbs?.find((item) => item.label === 'Admin')?.href || '/admin';
  return (
    <div className="ds-page-shell">
      <Head>
        <title>{title} · JSDoIT Roadmap</title>
      </Head>
      <SiteHeader activeRoute="admin" />
      <main className={styles.main + ' ' + mainClassName} data-width={widthModifier}>
        {breadcrumbs?.length ? (
          <nav aria-label="Seitenpfad" className={styles.path}>
            {breadcrumbs.map((crumb, index) => (
              <span key={index}>
                {crumb.href && index !== breadcrumbs.length - 1 ? (
                  <Link href={crumb.href}>{crumb.label}</Link>
                ) : (
                  crumb.label
                )}
              </span>
            ))}
          </nav>
        ) : null}
        <header className={styles.header}>
          <div>
            {!breadcrumbs?.length && <p>{eyebrow}</p>}
            <h1>{title}</h1>
            {description && <div className={styles.description}>{description}</div>}
          </div>
          {actions && <div className={styles.actions}>{actions}</div>}
        </header>
        <div className={styles.body}>{children}</div>
      </main>
      <footer className={styles.footer}>
        <span>JSDoIT Roadmap Center</span>
        <Link href={home}>Admin</Link>
        <Link href="/help/admin">Admin-Handbuch</Link>
        <Link href="/instances">Instanzen</Link>
      </footer>
    </div>
  );
};
export default AdminSubpageLayout;
