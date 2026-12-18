import { HelpLink } from '@/components/HelpLayout';
import {
  HelpArticle,
  ArticleAction,
  Instructions,
  Explanations,
} from '@/components/help/HelpArticle';
import { topics, openRoadmap } from '@/components/help/topics';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function EinstellungenUndDesign() {
  return (
    <HelpArticle
      title={topics.design.title}
      admin
      motif="pointer"
      description="Lege fest, welche Projekte die Übersicht zeigt. Passe Titel und Zeitmarkierung für deine Instanz an."
      actions={<ArticleAction href="/admin">Adminbereich öffnen</ArticleAction>}
      sections={[
        {
          id: 'vorschau-heading',
          title: 'Beispieldaten in der Übersicht',
          body: (
            <>
              <p>
                Öffne im Adminbereich deiner Instanz «Einstellungen». Schalte «Beispieldaten in der
                Projektübersicht anzeigen» ein, wenn du dort fünf Beispielprojekte zeigen möchtest.
                Die Änderung wird sofort gespeichert.
              </p>
              <p>
                Schalte die Vorschau wieder aus, damit angemeldete Personen in der Übersicht die
                Projekte ihrer gewählten Roadmap sehen. Die Projekte in SharePoint bleiben
                unverändert. Gäste sehen immer die Vorschau.
              </p>
            </>
          ),
        },
        {
          id: 'schluessel-heading',
          title: 'Titel und Akzentfarbe',
          body: (
            <Explanations
              items={[
                [
                  'Titel der Roadmap',
                  'Der Titel steht über der geöffneten Roadmap. In der Projektübersicht wählst du die Instanz über ihren Anzeigenamen.',
                ],
                [
                  'Zeitmarkierung',
                  'Diese Farbe markiert den aktuellen Zeitraum auf dem Zeitstrahl und den ausgewählten Monat im Diagramm. Verwende einen Hex-Wert mit sechs Ziffern oder Buchstaben, etwa #eab308.',
                ],
                [
                  'Bisherige Verlaufsfarbe',
                  'Dieser Wert stammt aus dem früheren Titelverlauf. Die neue Projektübersicht verwendet ihn nicht für den Titel oder die Zeitmarkierung.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'ablauf-heading',
          title: 'Einen Wert ändern',
          body: (
            <Instructions
              items={[
                [
                  'Instanz prüfen',
                  'Öffne den Adminbereich der richtigen Roadmap und wähle «Einstellungen». Dort findest du die gespeicherten Werte.',
                ],
                [
                  'Bisherigen Wert sichern',
                  'Notiere die bisherige Einstellung, bevor du eine Änderung vornimmst. So kannst du den bisherigen Stand wieder eintragen.',
                ],
                [
                  'Bearbeiten und speichern',
                  'Wähle «Bearbeiten», ändere einen Wert und speichere ihn. Bei Farbangaben kannst du die Farbauswahl oder einen sechsstelligen Hex-Wert verwenden.',
                ],
                [
                  'Darstellung prüfen',
                  'Lade dieselbe Instanz neu. Prüfe Titel und Markierung auf Desktop und Smartphone sowie in «Hell» und «Dunkel».',
                ],
              ]}
            />
          ),
        },
        {
          id: 'reihenfolge-heading',
          title: 'Projekte und Kategorien sortieren',
          body: (
            <p>
              Wähle «Zur Roadmap» und setze alle Filter zurück. Verschiebe die Einträge über die
              Griffe in die gewünschte Reihenfolge. Die Sortierung der Projektliste im Adminbereich
              gilt nur für deine Ansicht.
            </p>
          ),
        },
        {
          id: 'fehler-heading',
          title: 'Fehlende Änderungen',
          body: (
            <p>
              Prüfe die aktive Instanz und den gespeicherten Wert. Die Beispielansicht hat einen
              eigenen Titel. Stelle bei Bedarf den vorherigen Wert wieder her und kontaktiere den{' '}
              <HelpLink href="/support">Support</HelpLink>.
            </p>
          ),
        },
      ]}
      related={[openRoadmap, topics.categories, topics.admin]}
    />
  );
}
