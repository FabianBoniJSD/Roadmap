import Head from 'next/head';
import { useRouter } from 'next/router';
import { useState, type ReactNode } from 'react';
import { FiArrowLeft, FiChevronDown } from 'react-icons/fi';
import { GuideFooter, HelpLink } from './HelpLayout';
import SiteHeader from './SiteHeader';
import { chapters } from './help/docChapters';
import { HelpArt } from './help/HelpArt';
import styles from './DocsLayout.module.css';

function Chapters({ path }: { path: string }) {
  const [open, setOpen] = useState(false);
  const current = chapters.find((chapter) => chapter.entries.some(([, href]) => href === path));
  return (
    <nav className={styles.navigation} aria-label="Dokumentation">
      <div className={styles.bar}>
        <HelpLink href="/docs">
          <FiArrowLeft aria-hidden="true" /> Dokumentation
        </HelpLink>
        <HelpArt motif={current?.motif || 'compass'} className={styles.motif} />
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="chapters"
        >
          Kapitel <FiChevronDown aria-hidden="true" />
        </button>
      </div>
      <div className={styles.groups} id="chapters" data-open={open}>
        {chapters.map((group) => (
          <details key={group.title} open={current === group}>
            <summary>
              {group.title}
              <FiChevronDown aria-hidden="true" />
            </summary>
            {group.entries.map(([label, href]) => (
              <HelpLink key={href} href={href} aria-current={path === href ? 'page' : undefined}>
                {label}
              </HelpLink>
            ))}
          </details>
        ))}
      </div>
    </nav>
  );
}

export default function DocsLayout({ children }: { children: ReactNode }) {
  const { pathname } = useRouter();
  const path = pathname === '/docs/erste-schritte/uebersicht' ? '/docs/erste-schritte' : pathname;
  const page = chapters.flatMap((chapter) => chapter.entries).find(([, href]) => href === path);
  return (
    <>
      <Head>
        <title>{(page?.[0] || 'Dokumentation') + ' | JSDoIT Roadmap'}</title>
      </Head>
      <div className="ds-page-shell">
        <SiteHeader activeRoute="docs" />
        <main className={styles.main}>
          <div className={styles.layout}>
            <Chapters path={path} key={path} />
            <article className={styles.body}>{children}</article>
          </div>
        </main>
        <GuideFooter />
      </div>
    </>
  );
}
