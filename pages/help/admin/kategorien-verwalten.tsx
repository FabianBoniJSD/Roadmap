import {
  HelpArticle,
  ArticleAction,
  Instructions,
  Explanations,
} from '@/components/help/HelpArticle';
import { topics, openRoadmap } from '@/components/help/topics';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function KategorienVerwalten() {
  return (
    <HelpArticle
      title={topics.categories.title}
      admin
      motif="tiles"
      description="Kategorien ordnen Projekte den Bereichen in der Übersicht, im Filter und auf dem Zeitstrahl zu."
      actions={<ArticleAction href="/admin">Adminbereich öffnen</ArticleAction>}
      sections={[
        {
          id: 'anlegen-heading',
          title: 'Kategorie anlegen',
          body: (
            <Instructions
              items={[
                [
                  'Bestehende Einträge prüfen',
                  'Suche in der richtigen Instanz nach Kategorien mit ähnlicher Bedeutung.',
                ],
                [
                  'Name, Farbe und Symbol wählen',
                  'Öffne «Kategorien» und dann «Neue Kategorie». Gib einen kurzen, verständlichen Namen ein. Wähle eine Farbe und ein passendes Symbol. Die Vorschau zeigt, wie beides mit dem Namen zusammenpasst.',
                ],
                [
                  'Speichern und vergleichen',
                  'Kontrolliere, wie der Bereich neben anderen Bereichen in der Roadmap und im Filter erscheint.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'kontrolle-heading',
          title: 'Bereiche unterscheiden',
          body: (
            <Explanations
              items={[
                [
                  'Name',
                  'Wähle einen Begriff, den auch neue Teammitglieder ohne Farbe oder Symbol verstehen. Vermeide Abkürzungen und fast identische Namen.',
                ],
                [
                  'Farbe',
                  'Die Farbe erscheint am Zeitbalken, beim Bereichsnamen und im Fortschrittsbalken der Kachel. Prüfe, ob die Bereiche in «Hell» und «Dunkel» gut unterscheidbar sind.',
                ],
                [
                  'Icon',
                  'Nutze ein vertrautes Symbol, das zur Aufgabe des Bereichs passt. Prüfe bei ähnlichen Kategorien, ob sich ihre Symbole gut unterscheiden.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'aendern-heading',
          title: 'Zuordnung ändern',
          body: (
            <Explanations
              items={[
                [
                  'Umbenennen',
                  'Ändere über «Bearbeiten» den Namen, die Farbe oder das Icon. Passt die Bezeichnung weiterhin zu allen zugeordneten Projekten?',
                ],
                [
                  'Zusammenführen',
                  'Ordne die betroffenen Projekte einzeln der Zielkategorie zu. Eine automatische Zusammenführung ist nicht vorgesehen.',
                ],
                [
                  'Löschen',
                  'Über die Projektzahl siehst du alle zugeordneten Projekte. Solange Projekte oder Unterkategorien den Bereich verwenden, ist das Löschen gesperrt. Prüfe den Namen, bevor du eine freie Kategorie endgültig löschst.',
                ],
              ]}
            />
          ),
        },
      ]}
      related={[openRoadmap, topics.projects, topics.admin]}
    />
  );
}
