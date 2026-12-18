import { useState } from 'react';
import { FiArrowRight, FiArrowUpRight, FiMail } from 'react-icons/fi';
import HelpLayout, { HelpLink } from '@/components/HelpLayout';
import { HelpArt } from '@/components/help/HelpArt';
import SearchField from '@/components/SearchField';
import { adminTopics, findTopics, topics } from '@/components/help/topics';
import type { Guide } from '@/components/help/GuideLinks';
import { forceServerSideRendering } from '@/utils/serverRendering';
import styles from '@/components/help/HelpHome.module.css';

export const getServerSideProps = forceServerSideRendering;

function Topics({ items, compact = false }: { items: Guide[]; compact?: boolean }) {
  return (
    <ul className={styles.list}>
      {items.map(({ title, description, icon: Icon, href }) => (
        <li key={href}>
          <HelpLink href={href}>
            <Icon aria-hidden="true" />
            <span>
              {title}
              {!compact && <small>{description}</small>}
            </span>
            <FiArrowUpRight aria-hidden="true" />
          </HelpLink>
        </li>
      ))}
    </ul>
  );
}

export default function HelpHome() {
  const [query, setQuery] = useState('');
  const results = findTopics(query);
  return (
    <HelpLayout
      title="Hilfe zur Roadmap"
      description="Anleitungen und Antworten für deine Arbeit mit der Roadmap."
      actions={
        <div className={styles.search}>
          <SearchField label="Anleitungen suchen" value={query} onChange={setQuery} />
        </div>
      }
    >
      {query.trim() ? (
        <section className={styles.panel}>
          <h2 aria-live="polite">
            {results.length === 0
              ? 'Keine passende Anleitung'
              : results.length === 1
                ? 'Eine Anleitung gefunden'
                : results.length + ' Anleitungen gefunden'}
          </h2>
          {results.length ? (
            <Topics items={results} />
          ) : (
            <div className={styles.empty}>
              <p>Probiere einen kürzeren Begriff wie «Filter» oder «Zugang».</p>
              <button type="button" className="pill-button is-primary" onClick={() => setQuery('')}>
                Alle Anleitungen
              </button>
              <HelpLink href="/support" className="plain-action">
                Support kontaktieren <FiArrowRight aria-hidden="true" />
              </HelpLink>
            </div>
          )}
        </section>
      ) : (
        <>
          <div className={styles.top}>
            <HelpLink href={topics.tour.href} className={styles.tour}>
              <HelpArt motif="compass" className={styles.art} />
              <div>
                <h2>Erste Schritte</h2>
                <p>Lerne die Roadmap in vier kurzen Übungen mit Beispielprojekten kennen.</p>
                <span className="pill-button">
                  Tour starten <FiArrowRight aria-hidden="true" />
                </span>
              </div>
            </HelpLink>
            <section className={styles.panel}>
              <h2>Die Roadmap nutzen</h2>
              <Topics items={[topics.find, topics.report, topics.faq]} />
            </section>
          </div>
          <div className={styles.bottom}>
            <section className={styles.panel}>
              <h2>
                <HelpLink href={topics.admin.href}>
                  Administration <FiArrowUpRight aria-hidden="true" />
                </HelpLink>
              </h2>
              <Topics items={adminTopics} compact />
            </section>
            <section className={styles.contact}>
              <h2>Persönliche Hilfe</h2>
              <p>
                Du kommst nicht weiter? Das Roadmap-Team hilft dir bei Fragen zu Projekten,
                Anmeldung und Zugriff.
              </p>
              <div>
                <HelpLink href={topics.support.href} className="pill-button">
                  Zum Support <FiArrowRight aria-hidden="true" />
                </HelpLink>
                <a href="mailto:roadmap@jsd.bs.ch">
                  <FiMail aria-hidden="true" /> E-Mail schreiben
                </a>
              </div>
            </section>
          </div>
        </>
      )}
    </HelpLayout>
  );
}
