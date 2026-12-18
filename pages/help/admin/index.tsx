import { HelpLink } from '@/components/HelpLayout';
import { HelpArticle, ArticleAction, Instructions } from '@/components/help/HelpArticle';
import { GuideLinks } from '@/components/help/GuideLinks';
import { adminTopics, topics, openRoadmap } from '@/components/help/topics';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function AdminHelp() {
  return (
    <HelpArticle
      title={topics.admin.title}
      motif="lock"
      description="Änderungen an Projekten, Kategorien und Einstellungen gelten für die ausgewählte Instanz."
      actions={<ArticleAction href="/admin">Adminbereich öffnen</ArticleAction>}
      sections={[
        {
          id: 'themen-heading',
          title: 'Anleitungen für Admins',
          body: <GuideLinks items={adminTopics} label="Admin-Anleitungen" />,
        },
        {
          id: 'sicherer-ablauf-heading',
          title: 'Änderungen prüfen',
          body: (
            <Instructions
              items={[
                [
                  'Instanz kontrollieren',
                  'Prüfe die aktive Instanz, den Eintrag und die fachliche Quelle. Bearbeite gespiegelte Projekte in der Quellinstanz.',
                ],
                [
                  'Gezielt bearbeiten',
                  'Ändere nur die bestätigten Angaben. Prüfe Pflichtfelder, Datum, Status und Schreibweise vor dem Speichern.',
                ],
                [
                  'Ergebnis ansehen',
                  <>
                    Öffne dieselbe Instanz in der <HelpLink href="/roadmap">Roadmap</HelpLink>.
                    Kontrolliere Filter, Zeitstrahl und Projektdetails.
                  </>,
                ],
              ]}
            />
          ),
        },
        {
          id: 'loeschen-heading',
          title: 'Vor dem Löschen',
          body: (
            <p>
              Schliesse beendete Projekte über ihren Status ab. Ordne Projekte neu zu, bevor du eine
              Kategorie entfernst. Lösche nur Dubletten oder irrtümliche Einträge. Kläre offene
              Fragen zuerst mit der zuständigen Person oder dem{' '}
              <HelpLink href="/support">Roadmap-Team</HelpLink>.
            </p>
          ),
        },
      ]}
      related={[openRoadmap, topics.faq, topics.support]}
    />
  );
}
