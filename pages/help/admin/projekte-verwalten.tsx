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
                  'Erfasse Titel, Beschreibung, Status, Kategorie, Start- und Enddatum. Gib den Fortschritt in Prozent ein. Das Ende darf auf den Starttag oder einen späteren Tag fallen.',
                ],
                [
                  'Speichern und kontrollieren',
                  'Die Leiste unten zeigt offene Angaben. Klicke darauf, um zur ersten fehlenden Eingabe zu springen. Prüfe nach dem Speichern die Projektdetails in der Roadmap.',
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
          id: 'profilbilder-heading',
          title: 'Personen und Profilbilder',
          body: (
            <>
              <p>
                Öffne «Planung und Projektleitung» und suche die Person unter «SharePoint-Konto».
                Wähle den Eintrag mit der passenden Anmeldung. Änderst du den Namen danach von Hand,
                wird die Verknüpfung gelöst.
              </p>
              <p>
                Weitere Personen fügst du unter «Team-Mitglieder» hinzu. Wenn mehrere Personen
                gleich heissen, prüfe die E-Mail-Adresse in den Suchergebnissen. Wähle für jede
                Person das passende Konto und die Rolle und speichere das Projekt.
              </p>
              <p>
                Bei mehreren Konten zum gleichen Namen bevorzugt die Suche Benutzernamen mit «sp» am
                Anfang. Danach folgen andere reguläre Konten. Ein Konto mit «u» am Anfang erscheint
                nur, wenn es kein besser passendes Konto gibt. Konten mit «ajd» am Anfang bleiben
                ausgeblendet. Die gleiche Reihenfolge gilt für die automatische Fotoauswahl. Bei
                Gleichstand zählt der erste passende Treffer.
              </p>
              <p>
                Zum dauerhaften Speichern der Verknüpfungen braucht die Instanz die aktuellen
                SharePoint-Spalten. Wenn SharePoint die Konten beim Speichern nicht bestätigt, öffne
                das Projekt erneut. Fehlt die Auswahl, kann ein Superadmin die Spalten
                «ProjektleitungIdentifier» und «UserIdentifier» prüfen.
              </p>
            </>
          ),
        },
        {
          id: 'aktualisieren-heading',
          title: 'Bestehende Projekte',
          body: (
            <Explanations
              items={[
                [
                  'Termin prüfen',
                  'Dieser Filter zeigt eigene offene Projekte mit einem Enddatum vor heute. Abgeschlossene, gestoppte und gespiegelte Projekte bleiben ausgeblendet.',
                ],
                [
                  'Bearbeiten',
                  'Öffne in der Projektliste «Bearbeiten». Prüfe Zeitraum, Status, Fortschritt, Phase, Verantwortung, nächsten Meilenstein und die verknüpften Dokumente.',
                ],
                [
                  'Abschliessen',
                  'Setze regulär beendete Projekte auf «Abgeschlossen». Der Fortschritt steigt automatisch auf 100 %. So bleibt der Verlauf sichtbar.',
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
                Steht in der Adminliste «Gespiegelt · Nur lesen», kannst du das Projekt nur in der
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
