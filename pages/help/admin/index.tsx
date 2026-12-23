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
          id: 'updates-heading',
          title: 'Updates veröffentlichen',
          body: (
            <Instructions
              items={[
                [
                  'Entwurf anlegen',
                  <>
                    Öffne als Superadmin <HelpLink href="/release-notes">Was ist neu?</HelpLink> und
                    wähle «Updates verwalten». Bearbeite einen Entwurf oder wähle «Neues Update».
                  </>,
                ],
                [
                  'Änderungen beschreiben',
                  'Gib den Titel und das tatsächliche Einführungsdatum an. Beschreibe pro Zeile eine Änderung unter «Neu», «Verbessert» oder «Behoben». Eine Versionsnummer ist optional.',
                ],
                [
                  'Vorschau prüfen',
                  'Prüfe unter «Vorschau» die Roadmap, die E-Mail und die Empfängerzahl. Die Anrede verwendet den Vornamen aus dem Microsoft-Profil, wenn er bekannt ist. Lass vertrauliche Projektdaten weg.',
                ],
                [
                  'Veröffentlichen und senden',
                  'Das Update erscheint in allen Instanzen. Bei der ersten Veröffentlichung erhält jede bekannte Adresse eine eigene E-Mail. Konten ohne zugeordnete Adresse werden übersprungen.',
                ],
                [
                  'Versand prüfen',
                  'Unter dem Titel siehst du, wie viele E-Mails der Mailserver angenommen hat. Bei vorübergehenden Fehlern versucht die Roadmap es automatisch erneut. «Fehlgeschlagene erneut senden» berücksichtigt nur eindeutig fehlgeschlagene E-Mails.',
                ],
                [
                  'Korrigieren oder zurückziehen',
                  'Eine Korrektur löst keinen neuen Hinweis aus. «Zurückziehen» stoppt ausstehende E-Mails und macht das Update wieder zum Entwurf. Beim erneuten Veröffentlichen gibt es keine zweite E-Mail.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'status-heading',
          title: 'Instanzstatus einordnen',
          body: (
            <p>
              Unter «Instanzen verwalten» kannst du als Superadmin nach «Bereit», «Prüfen» und «Noch
              nicht geprüft» filtern. «Statusdetails» zeigt die letzte Prüfung. Erst wenn du «Prüfen
              und ergänzen» bestätigst, kann die Prüfung in SharePoint Listen und Spalten anlegen
              oder anpassen.
            </p>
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
