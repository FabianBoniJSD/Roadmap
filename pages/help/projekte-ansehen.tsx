import { HelpLink } from '@/components/HelpLayout';
import {
  HelpArticle,
  Instructions,
  Explanations,
  ArticleAction,
} from '@/components/help/HelpArticle';
import { topics } from '@/components/help/topics';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function ProjekteAnsehen() {
  return (
    <HelpArticle
      title={topics.find.title}
      description="Finde die passende Ansicht für eine Projektbesprechung und teile sie mit deinem Team."
      motif="search"
      actions={<ArticleAction href="/roadmap">Roadmap öffnen</ArticleAction>}
      sections={[
        {
          id: 'finden-heading',
          title: 'Ein Projekt finden',
          body: (
            <>
              <Instructions
                items={[
                  [
                    'Instanz und Jahr wählen',
                    <>
                      Öffne in der <HelpLink href="/instances">Instanzübersicht</HelpLink> die
                      Roadmap deines Bereichs. Über die Pfeile beim Kalender wechselst du das Jahr.
                    </>,
                  ],
                  [
                    'Mit einem Stichwort beginnen',
                    '«Portal» genügt oft. Die Suche prüft Titel, Beschreibung, Projektleitung, Team, nächsten Meilenstein, Tags und Badges.',
                  ],
                  [
                    'Die Treffer eingrenzen',
                    'Wähle einen Bereich oder öffne «Filter». Dort findest du Status, Phase, Projektart, Fortschritt, Leitung, Monate und weitere Merkmale. «Nur laufende Projekte» prüft den heutigen Tag anhand der Start- und Enddaten.',
                  ],
                ]}
              />
              <p>
                Du möchtest das direkt ausprobieren? Die{' '}
                <HelpLink href="/help/erste-schritte">interaktive Anleitung</HelpLink> führt dich
                Schritt für Schritt durch ein Beispiel.
              </p>
            </>
          ),
        },
        {
          id: 'ansichten-heading',
          title: 'Ansichten vergleichen',
          body: (
            <Explanations
              items={[
                [
                  'Zeitstrahl',
                  'Die Balken zeigen den Projektzeitraum, die Prozentzahlen den Fortschritt. Wähle Quartale, Monate, Wochen oder Jahre. Der kleine Strich unter dem Zeitraum markiert das aktuelle Datum.',
                ],
                [
                  'Kacheln',
                  'Über die vier Quadrate wechselst du zu den Kacheln. Deine Auswahl bleibt erhalten. Vergleiche Beschreibungen, Status, Laufzeiten, Links und Teams.',
                ],
                [
                  'Projektdetails',
                  'Öffne ein Projekt, um Meilensteine, Zuständigkeiten, Dokumente und weitere Angaben zu sehen. «Zur Roadmap» führt zur gleichen Auswahl zurück. In der Vorschau schliesst du das Fenster mit Escape.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'teilen-heading',
          title: 'Eine Ansicht teilen',
          body: (
            <>
              <p>
                In deiner Instanz stehen Suche, Filter, Bereiche, Jahr, Zeiteinheit und Ansicht in
                der Browseradresse. Kopiere die ganze Adresse nach dem Filtern. Zum Öffnen braucht
                dein Gegenüber Zugriff auf dieselbe Instanz.
              </p>
              <p>
                Die öffentliche Vorschau speichert ihre Auswahl nur für die Dauer des Seitenbesuchs.
                Für eine Tabelle kannst du in deiner Instanz die gefilterten Projekte mit «Excel
                exportieren» herunterladen.
              </p>
            </>
          ),
        },
        {
          id: 'zuruecksetzen',
          title: 'Fehlende Treffer',
          body: (
            <p>
              Lösche die Suche über das Kreuz und entferne einzelne Filter. Bei leerer Trefferliste
              wähle «Alle Filter zurücksetzen». Prüfe danach Instanz und Jahr. Fehlt ein Projekt
              weiterhin, <HelpLink href="/help/projekte-melden">melde es dem Roadmap-Team</HelpLink>
              .
            </p>
          ),
        },
      ]}
      related={[
        topics.tour,
        topics.report,
        { ...topics.docs, title: 'Technische Details', href: '/docs/funktionen/roadmap' },
      ]}
    />
  );
}
