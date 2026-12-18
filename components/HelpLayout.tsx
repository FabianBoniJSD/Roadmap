import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import type { ComponentProps, ReactNode } from 'react';
import { FiArrowLeft, FiChevronRight } from 'react-icons/fi';
import SiteHeader from '@/components/SiteHeader';
import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import styles from './help/HelpLayout.module.css';

type HelpLinkProps = Omit<ComponentProps<typeof Link>, 'href'> & { href: string };

// Retain the selected workspace even when a guide is opened in a new tab.
export function HelpLink({ href, ...props }: HelpLinkProps) {
  const router = useRouter();
  const value = router.query[INSTANCE_QUERY_PARAM];
  const slug = Array.isArray(value) ? value[0] : value;
  const destination =
    slug && href !== '/instances'
      ? { pathname: href, query: { [INSTANCE_QUERY_PARAM]: slug } }
      : href;
  return <Link {...props} href={destination} />;
}

type HelpLayoutProps = {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  section?: string;
  admin?: boolean;
  children: ReactNode;
};

export function GuideFooter() {
  const { pathname } = useRouter();
  return (
    <footer className="dashboard-footer">
      <nav aria-label="Weitere Hilfe" className={styles.footer}>
        {pathname !== '/help/faq' && <HelpLink href="/help/faq">Häufige Fragen</HelpLink>}
        {pathname.startsWith('/docs') ? (
          <HelpLink href="/help">Hilfe</HelpLink>
        ) : (
          <HelpLink href="/docs">Dokumentation</HelpLink>
        )}
        {pathname !== '/support' && <HelpLink href="/support">Support</HelpLink>}
      </nav>
      <span>JSDoIT Roadmap Center</span>
    </footer>
  );
}

export default function HelpLayout({
  title,
  description,
  actions,
  section,
  admin,
  children,
}: HelpLayoutProps) {
  const { pathname } = useRouter();
  const home = pathname === '/help' || pathname === '/docs/pages';
  return (
    <>
      <Head>
        <title>{(section || title) + ' | JSDoIT Roadmap'}</title>
      </Head>
      <div className="ds-page-shell">
        <SiteHeader />
        <main className={styles.help}>
          <header className={styles.heading}>
            <div>
              {!home && (
                <nav className={styles.trail} aria-label="Seitenpfad">
                  <HelpLink href="/help">
                    <FiArrowLeft aria-hidden="true" />
                    Hilfe
                  </HelpLink>
                  {admin && (
                    <>
                      <FiChevronRight aria-hidden="true" />
                      <HelpLink href="/help/admin">Administration</HelpLink>
                    </>
                  )}
                  {section && (
                    <>
                      <FiChevronRight aria-hidden="true" />
                      <span aria-current="page">{section}</span>
                    </>
                  )}
                </nav>
              )}
              <h1>{title}</h1>
              {description && <p>{description}</p>}
            </div>
            {actions && <div className={styles.actions}>{actions}</div>}
          </header>
          {children}
        </main>
        <GuideFooter />
      </div>
    </>
  );
}
