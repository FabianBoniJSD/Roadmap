import {
  HelpArticle,
  ArticleAction,
  Instructions,
  Explanations,
} from '@/components/help/HelpArticle';
import { topics, openRoadmap } from '@/components/help/topics';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function ProjekteVerwalten() {
  return (
    <HelpArticle
      title={topics.projects.title}
      admin
      motif="timeline"
      description="Wähle die Projektart, erfasse die nötigen Angaben und prüfe den Eintrag im Zeitstrahl."
      actions={<ArticleAction href="/admin">Adminbereich öffnen</ArticleAction>}
      sections={[
        {
          id: 'anlegen-heading',
          title: 'Neues Projekt anlegen',
          body: (
            <Instructions
              items={[
                [
                  'Bestehende Projekte prüfen',
                  'Kontrolliere die aktive Instanz und suche nach ähnlichen Einträgen, um Dubletten zu vermeiden.',
                ],
                [
                  'Projektart wählen',
                  'Öffne «Projekte» und «Neues Projekt». Wähle je nach Vorhaben «Kurzzeit» oder «Langzeit».',
                ],
                [
                  'Basisangaben eintragen',
                  'Erfasse Titel, Beschreibung, Status, Kategorie, Start- und Enddatum. Das Ende darf auf den Starttag oder einen späteren Tag fallen.',
                ],
                [
                  'Speichern und kontrollieren',
                  'Öffne dieselbe Instanz in der Roadmap. Stimmen Kategorie, Laufzeit, Status und Projektdetails?',
                ],
              ]}
            />
          ),
        },
        {
          id: 'projektart',
          title: 'Pflichtfelder nach Projektart',
          body: (
            <Explanations
              items={[
                [
                  'Kurzzeitprojekt',
                  'Die Basisangaben reichen. Du kannst Projektleitung, Budget, Phase, Rückblick und Ausblick ergänzen. Gib das Budget in ganzen Zahlen ein.',
                ],
                [
                  'Langzeitprojekt',
                  'Ergänze Projektleitung, Budget in ganzen Zahlen, «Bisher», «In Zukunft» und die geplante Umsetzung. Phase, Meilenstein, Team, Links und Badges liefern zusätzlichen Kontext.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'aktualisieren-heading',
          title: 'Bestehende Projekte',
          body: (
            <Explanations
              items={[
                [
                  'Bearbeiten',
                  'Öffne in der Projektliste «Bearbeiten». Prüfe Zeitraum, Status, Fortschritt, Phase, Verantwortung, nächsten Meilenstein und die verknüpften Dokumente.',
                ],
                [
                  'Abschliessen',
                  'Setze regulär beendete Projekte auf «Abgeschlossen» und den Fortschritt auf 100 %. So bleibt der Verlauf sichtbar.',
                ],
                [
                  'Löschen',
                  'Lösche nur versehentliche Einträge oder Dubletten. Nach der Bestätigung kannst du das Projekt über die Oberfläche nicht wiederherstellen.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'spiegel-heading',
          title: 'Gespiegelte Projekte',
          body: (
            <>
              <p>
                Unter «Sichtbarkeit und Badges» wählst du die Roadmaps aus, in denen ein Projekt
                schreibgeschützt erscheinen soll. Die Liste kann Ziele enthalten, auf die du selbst
                keinen Zugriff hast.
              </p>
              <p>
                Steht in der Adminliste «Read-only Spiegelung», kannst du das Projekt nur in der
                Quellinstanz ändern. Die Projektdetails nennen die Quelle. Fehlt dir dort die
                Berechtigung, wende dich an die zuständige Administration.
              </p>
            </>
          ),
        },
      ]}
      related={[openRoadmap, topics.categories, topics.report]}
    />
  );
}
