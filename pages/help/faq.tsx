import { HelpLink } from '@/components/HelpLayout';
import { HelpArticle, Answers, ArticleAction } from '@/components/help/HelpArticle';
import { topics } from '@/components/help/topics';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function FAQ() {
  return (
    <HelpArticle
      title="Häufige Fragen"
      motif="compass"
      description="Wähle eine Frage, um die Antwort zu öffnen."
      actions={<ArticleAction href="/support">Zum Support</ArticleAction>}
      sections={[
        {
          id: 'faq-orientierung-inhalte',
          title: 'Orientierung und Inhalte',
          body: (
            <Answers
              items={[
                [
                  'Was zeigt die Roadmap?',
                  'Eine Instanz bündelt die Projekte eines Bereichs. Du siehst je nach Projekt den Zeitraum, Status, Fortschritt, die Phase, verantwortliche Personen, Meilensteine, Links und Anhänge. Die öffentliche Vorschau nutzt Beispieldaten.',
                ],
                [
                  'Wie wechsle ich die Roadmap auf der Startseite?',
                  'Nach der Anmeldung kannst du unter «Projektübersicht» den Namen der Roadmap anklicken. Wähle eine deiner freigegebenen Instanzen. Beim Wechsel werden Suche und Filter zurückgesetzt.',
                ],
                [
                  'Warum sehe ich Beispielprojekte?',
                  'Gäste sehen die öffentliche Vorschau. Nach der Anmeldung erscheint sie nur für eine entsprechend konfigurierte Instanz. Mit «Zur Roadmap» öffnest du die zugehörige Roadmap.',
                ],
                [
                  'Was zeigt die Glocke?',
                  'Die Glocke beim Konto zeigt bis zu acht Änderungen der aktuellen Instanz aus den letzten sieben Tagen. Auf dem Smartphone findest du sie oben neben dem Menü. Die Zahl gibt an, wie viele Einträge die Liste enthält.',
                ],
                [
                  'Warum haben manche Personen nur Initialen?',
                  'Wenn ein passendes Konto oder ein Foto fehlt, zeigt die Roadmap Initialen. Die automatische Suche bevorzugt Konten mit «sp» am Anfang, danach andere reguläre Konten. Konten mit «u» am Anfang sind die letzte Wahl. Konten mit «ajd» scheiden aus. Bei einem falschen Foto kann die Projektverwaltung die Zuordnung prüfen.',
                ],
                [
                  'Warum sehe ich andere Projekte als mein Team?',
                  <>
                    Prüfe zuerst Instanz, Jahr und aktive Filter. Auch die Abteilung und einzelne
                    Freigaben bestimmen, welche Instanzen du siehst.{' '}
                    <HelpLink href="/help/projekte-ansehen">Projekte finden und filtern</HelpLink>
                  </>,
                ],
                [
                  'Was bedeutet «Read-only Spiegelung»?',
                  'Das Projekt stammt aus einer anderen Instanz. Du kannst es hier ansehen. Nur die zuständigen Personen in der Quellinstanz können es ändern.',
                ],
                [
                  'Warum fehlen im Projekt einzelne Angaben?',
                  'Nicht jedes Projekt benötigt alle Felder. Bei Kurzzeitprojekten sind zum Beispiel Budget und Projektleitung optional.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'faq-suche-darstellung',
          title: 'Suche und Darstellung',
          body: (
            <Answers
              items={[
                [
                  'Wie finde ich ein bestimmtes Projekt?',
                  <>
                    Beginne mit einem Stichwort aus Titel, Beschreibung, Projektleitung,
                    Meilenstein, Tags oder Team. Grenze danach die Treffer mit einem Filter ein.{' '}
                    <HelpLink href="/help/projekte-ansehen">
                      Anleitung zu Suche und Filtern
                    </HelpLink>
                  </>,
                ],
                [
                  'Warum zeigt die Suche keine Treffer?',
                  'Wähle «Alle Filter zurücksetzen» und prüfe Instanz und Jahr. Versuche einen kürzeren Suchbegriff. Achte auch auf «Nur laufende Projekte» und die ausgewählten Monate.',
                ],
                [
                  'Welche Ansicht passt zu meiner Frage?',
                  'Der Zeitstrahl zeigt parallele Projektlaufzeiten. Kacheln helfen beim Vergleich der Inhalte. Öffne das Projekt für die vollständigen Details.',
                ],
                [
                  'Wie teile ich eine gefilterte Ansicht?',
                  'Kopiere in deiner Instanz die vollständige Browseradresse. Sie enthält Suche, Filter, Kategorien, Jahr, Zeiteinheit und Darstellung. Die Person, die den Link öffnet, benötigt die passende Berechtigung.',
                ],
                [
                  'Wie wechsle ich zwischen Hell und Dunkel?',
                  'Wähle unten in der Seitenleiste «Hell» oder «Dunkel». Auf dem Smartphone findest du die Sonne oder den Mond oben im Kopfbereich. Deine Auswahl bleibt in diesem Browser gespeichert.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'faq-zugang-support',
          title: 'Zugang und Support',
          body: (
            <Answers
              items={[
                [
                  'Warum erhalte ich «Kein Zugriff»?',
                  <>
                    Kontrolliere deine Instanz und dein Microsoft-Konto. Bleibt die Meldung
                    bestehen, nenne dem Support die Instanz und den genauen Meldungstext.{' '}
                    <HelpLink href="/help/admin/rechte-und-zugang">Zugriff prüfen</HelpLink>
                  </>,
                ],
                [
                  'Wie erhalte ich Admin-Rechte?',
                  <>
                    Die Admin-Liste der Instanz, eine konfigurierte Admin-Gruppe oder die
                    Superadmin-Rolle bestimmen die Rechte. Bitte die zuständige Administration um
                    die Freigabe für deine Instanz.{' '}
                    <HelpLink href="/help/admin/rechte-und-zugang">Rollen und Freigaben</HelpLink>
                  </>,
                ],
                [
                  'Wie melde ich eine falsche Projektangabe?',
                  <>
                    Schicke dem Roadmap-Team Instanz, Projektlink, aktuellen Stand, gewünschte
                    Änderung und Kontaktperson. Vorschläge für neue Funktionen gehören ins Feedback.{' '}
                    <HelpLink href="/help/projekte-melden">Zur Kopiervorlage</HelpLink>
                  </>,
                ],
                [
                  'Was hilft bei einer Anmeldeschleife?',
                  'Öffne die Anmeldung und wähle «Status erneut prüfen». Erlaube das Anmeldefenster, falls dein Browser es blockiert. Bleibt das Problem bestehen, nenne dem Support Browser, Instanz und die genaue Fehlermeldung.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'support-heading',
          title: 'Deine Frage ist noch offen?',
          body: (
            <p>
              Schicke dem <HelpLink href="/support">Support</HelpLink> den Link zur betroffenen
              Seite. Beschreibe, was du erwartet hast und was tatsächlich passiert ist. Lass
              Passwörter und Zugangstokens weg.
            </p>
          ),
        },
      ]}
      related={[topics.tour, topics.find, topics.support]}
    />
  );
}
