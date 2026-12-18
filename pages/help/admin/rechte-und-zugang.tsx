import { HelpLink } from '@/components/HelpLayout';
import {
  HelpArticle,
  ArticleAction,
  Instructions,
  Explanations,
} from '@/components/help/HelpArticle';
import { topics } from '@/components/help/topics';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function RechteUndZugang() {
  return (
    <HelpArticle
      title={topics.roles.title}
      admin
      motif="lock"
      description="Die Microsoft-Anmeldung bestätigt deine Identität. Deine Rolle bestimmt, welche Roadmaps du ansehen oder bearbeiten kannst."
      actions={<ArticleAction href="/admin/login">Zur Anmeldung</ArticleAction>}
      sections={[
        {
          id: 'modell-heading',
          title: 'Die drei Zugriffsarten',
          body: (
            <Explanations
              items={[
                [
                  'Leserechte',
                  'Freigegebene Abteilungen können die entsprechende Roadmap ansehen. Die Projektpflege bleibt den zuständigen Admins vorbehalten.',
                ],
                [
                  'Instanz-Admin',
                  'Die Admin-Liste der Instanz oder eine konfigurierte Admin-Gruppe berechtigt dazu, Inhalte in dieser Instanz zu verwalten.',
                ],
                [
                  'Superadmin',
                  'Diese Rolle umfasst Aufgaben über mehrere Instanzen hinweg. Für die tägliche Pflege eines Bereichs genügen instanzbezogene Rechte.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'vergeben-heading',
          title: 'Instanz-Admin hinzufügen',
          body: (
            <Instructions
              items={[
                [
                  'Aufgabe und Bereich klären',
                  'Kläre, welche Informationen die Person pflegen muss und in welcher Instanz sie diese Aufgabe übernimmt.',
                ],
                [
                  'Zielinstanz kontrollieren',
                  <>
                    Öffne den <HelpLink href="/admin">Adminbereich</HelpLink> und prüfe den
                    Instanznamen über der Überschrift «Administration».
                  </>,
                ],
                [
                  'Person auswählen',
                  'Öffne «Rechte» und suche unter «Instanz-Admins» nach der Person. Wähle den passenden SharePoint-Eintrag, prüfe Konto und Instanz im Dialog und bestätige mit «Adminrecht vergeben».',
                ],
                [
                  'Zugriff gemeinsam prüfen',
                  'Die Person soll sich mit ihrem Microsoft-Konto anmelden und die Zielinstanz öffnen. Kontrolliert, ob die benötigten Bearbeitungsaktionen verfügbar sind.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'prinzip-heading',
          title: 'Rechte überprüfen',
          body: (
            <p>
              Prüfe bei einem Rollenwechsel oder Aufgabenende die benötigten Freigaben. Wähle in der
              Admin-Liste «Entfernen» und bestätige die Rückfrage, wenn eine Person die Rechte nicht
              mehr benötigt. Rechte aus Gruppen bleiben bestehen.
            </p>
          ),
        },
        {
          id: 'anmelden',
          title: 'Probleme beim Anmelden',
          body: (
            <p>
              Erlaube das Anmeldefenster für die Website. Besteht das Problem weiterhin, schicke dem{' '}
              <HelpLink href="/support">Support</HelpLink> deine geschäftliche Benutzerkennung,
              Instanz, Link und die genaue Meldung. Behalte Kennwörter, Sitzungscookies und
              Zugangstokens für dich.
            </p>
          ),
        },
      ]}
      related={[topics.admin, topics.faq, topics.support]}
    />
  );
}
