import { useState } from 'react';
import Link from 'next/link';
import {
  FiArrowRight,
  FiArrowUpRight,
  FiCompass,
  FiFilm,
  FiInfo,
  FiMessageSquare,
} from 'react-icons/fi';
import RoadmapDialog from './RoadmapDialog';
import ReleaseFilmDialog from './ReleaseFilmDialog';
import { HelpArt } from './help/HelpArt';
import styles from './RoadmapAbout.module.css';

export default function RoadmapAbout({ authenticated = false }: { authenticated?: boolean }) {
  const [open, setOpen] = useState<'about' | 'film' | null>(null);
  return (
    <>
      <footer className="dashboard-footer">
        <div className={styles.links}>
          <button type="button" aria-haspopup="dialog" onClick={() => setOpen('about')}>
            <FiInfo aria-hidden="true" /> Über die Roadmap
          </button>
          <Link href="/help/erste-schritte">
            <FiCompass aria-hidden="true" /> Erste Schritte
          </Link>
          <button type="button" aria-haspopup="dialog" onClick={() => setOpen('film')}>
            <FiFilm aria-hidden="true" /> Film ansehen
          </button>
        </div>
        <span>JSDoIT Roadmap Center</span>
      </footer>
      {open === 'film' && <ReleaseFilmDialog onClose={() => setOpen(null)} />}
      {open === 'about' && (
        <RoadmapDialog
          title="Über die Roadmap"
          onClose={() => setOpen(null)}
          footer={
            <>
              <Link href="/feedback" className="plain-action">
                <FiMessageSquare aria-hidden="true" /> Feedback geben
              </Link>
              <Link href="/help/erste-schritte" className="pill-button is-primary">
                Erste Schritte <FiArrowRight aria-hidden="true" />
              </Link>
            </>
          }
        >
          <div className={styles.intro}>
            <div>
              <h3>Welches Projekt läuft wann?</h3>
              <p>
                Die Zeitachse zeigt Laufzeit, Fortschritt und Team. Die Farbe am Balken zeigt, zu
                welchem Bereich ein Projekt gehört.
              </p>
            </div>
            <HelpArt motif="timeline" className={styles.art} />
          </div>
          <div className={styles.info}>
            <section>
              <h3>Deine Roadmap öffnen</h3>
              <p>
                {authenticated
                  ? 'Unter «Projektübersicht» kannst du zwischen deinen freigegebenen Roadmaps wechseln. Die letzte Auswahl bleibt in diesem Browser gespeichert.'
                  : 'Die Vorschau enthält fünf Beispielprojekte. Melde dich mit deinem Microsoft-Konto an, um die Roadmaps deines Bereichs zu öffnen.'}
              </p>
              <Link
                href="/instances"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instanz wählen (neuer Tab)"
              >
                Instanz wählen <FiArrowUpRight aria-hidden="true" />
              </Link>
            </section>
            <section>
              <h3>Wer pflegt die Daten?</h3>
              <p>
                Die Fachbereiche verwalten ihre Projekte und Kategorien selbst. Die Instanz-Admins
                aktualisieren die Angaben. Superadmins verwalten die Instanzen und Zugriffsrechte.
              </p>
            </section>
          </div>
        </RoadmapDialog>
      )}
    </>
  );
}
