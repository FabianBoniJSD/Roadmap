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
      description="Passe den Titel und die Zeitmarkierung für eine Instanz an. Den Hell- oder Dunkelmodus wählt jede Person selbst."
      actions={<ArticleAction href="/admin">Adminbereich öffnen</ArticleAction>}
      sections={[
        {
          id: 'schluessel-heading',
          title: 'Titel und Akzentfarbe',
          body: (
            <Explanations
              items={[
                [
                  'siteTitle',
                  'Der Titel steht über der Projektübersicht. Ein kurzer Name wie «Digitalisierungs-Roadmap» bleibt auch auf schmalen Bildschirmen gut lesbar.',
                ],
                [
                  'gradientFrom',
                  'Diese Farbe markiert den aktuellen Zeitraum auf dem Zeitstrahl und den ausgewählten Monat im Diagramm. Verwende einen Hex-Wert mit sechs Ziffern oder Buchstaben, etwa #eab308.',
                ],
                [
                  'gradientTo',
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
                  'Öffne den Adminbereich der richtigen Roadmap und wähle «Einstellungen». Dort stehen die Schlüssel mit ihren gespeicherten Werten.',
                ],
                [
                  'Bisherigen Wert sichern',
                  'Notiere Schlüssel und Wert, bevor du eine Änderung vornimmst. So kannst du den bisherigen Stand wieder eintragen.',
                ],
                [
                  'Bearbeiten und speichern',
                  'Wähle «Bearbeiten», ändere einen Wert und speichere ihn. Die Ansicht zeigt keine Vorschau und prüft nicht alle Eingaben.',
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
