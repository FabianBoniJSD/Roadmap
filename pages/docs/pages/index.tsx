import { FiArrowRight, FiArrowUpRight } from 'react-icons/fi';
import HelpLayout, { HelpLink } from '@/components/HelpLayout';
import { chapters } from '@/components/help/docChapters';
import { HelpArt } from '@/components/help/HelpArt';
import styles from '@/components/DocsLayout.module.css';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function DocsPage() {
  return (
    <HelpLayout
      title="Dokumentation"
      description="Von der ersten Installation bis zur API. Wähle das Kapitel, das du brauchst."
      actions={
        <HelpLink href="/help/erste-schritte" className="pill-button is-primary">
          Tour starten <FiArrowRight aria-hidden="true" />
        </HelpLink>
      }
    >
      <div className={styles.index}>
        {chapters.map(({ title, icon: Icon, motif, entries }) => (
          <section key={title}>
            <h2>
              <Icon aria-hidden="true" />
              {title}
            </h2>
            {motif === 'compass' && <HelpArt motif={motif} className={styles.compass} />}
            <ul>
              {entries.map(([label, href]) => (
                <li key={href}>
                  <HelpLink href={href}>
                    {label}
                    <FiArrowUpRight aria-hidden="true" />
                  </HelpLink>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </HelpLayout>
  );
}
