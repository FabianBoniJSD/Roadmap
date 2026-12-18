import { FiArrowUpRight } from 'react-icons/fi';
import { HelpLink } from '@/components/HelpLayout';
import { HelpArticle, Instructions, Explanations } from '@/components/help/HelpArticle';
import { ContactTemplate } from '@/components/help/ContactTemplate';
import { topics } from '@/components/help/topics';
import { ORBIT_URL } from '@/utils/orbit';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function SupportPage() {
  return (
    <HelpArticle
      title="Support"
      motif="compass"
      description="Prüfe die häufigsten Ursachen oder beschreibe das Problem direkt dem Roadmap-Team."
      actions={
        <a
          className="pill-button is-primary"
          href={ORBIT_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Support-Portal öffnen (neuer Tab)"
        >
          Support-Portal öffnen <FiArrowUpRight aria-hidden="true" />
        </a>
      }
      sections={[
        {
          id: 'selbsthilfe-heading',
          title: 'Erste Hilfe',
          body: (
            <Instructions
              items={[
                [
                  'Anmeldung prüfen',
                  'Lade die Seite neu. Öffne bei einer Anmeldeschleife die Anmeldung erneut und wähle «Status erneut prüfen».',
                ],
                [
                  'Instanz, Jahr und Filter prüfen',
                  'Öffne die Instanz deines Bereichs, wähle das passende Jahr und setze die Suche und die Filter zurück.',
                ],
                [
                  'Lösung nachschlagen',
                  <>
                    In den <HelpLink href="/help/faq">häufigen Fragen</HelpLink> findest du
                    Antworten zu Anmeldung, Zugriff und Darstellung. Die{' '}
                    <HelpLink href="/help/erste-schritte">ersten Schritte</HelpLink> kannst du auch
                    ohne Zugang ausprobieren.
                  </>,
                ],
              ]}
            />
          ),
        },
        {
          id: 'kanal-heading',
          title: 'Kontakt aufnehmen',
          body: (
            <Explanations
              items={[
                [
                  'Störung oder Zugriff',
                  <>
                    Öffne das{' '}
                    <a href={ORBIT_URL} target="_blank" rel="noopener noreferrer">
                      Support-Portal
                    </a>{' '}
                    oder schreibe an <a href="mailto:roadmap@jsd.bs.ch">roadmap@jsd.bs.ch</a>. Den
                    Link «Support» findest du auch in der Navigation.
                  </>,
                ],
                [
                  'Projektangaben',
                  <>
                    Für neue Projekte, fehlende Einträge oder Korrekturen nutze die{' '}
                    <HelpLink href="/help/projekte-melden">Anleitung für Projektmeldungen</HelpLink>
                    .
                  </>,
                ],
                [
                  'Neue Funktion',
                  <>
                    Im <HelpLink href="/feedback">Feedback</HelpLink> kannst du Wünsche für Filter,
                    Ansichten oder andere Funktionen einreichen und bewerten.
                  </>,
                ],
              ]}
            />
          ),
        },
        {
          id: 'anfrage-heading',
          title: 'Vorlage für deine Anfrage',
          body: (
            <>
              <p>
                Kopiere diese Felder in deine Nachricht und ergänze den genauen Wortlaut des Fehlers
                und die bereits geprüften Schritte.
              </p>
              <ContactTemplate
                lines={[
                  'Instanz',
                  'Seite oder Projektlink',
                  'Datum und Uhrzeit',
                  'Browser und Gerät',
                  'Erwartetes Ergebnis',
                  'Beobachtetes Verhalten',
                  'Fehlermeldung',
                  'Bereits geprüft',
                ]}
              />
            </>
          ),
        },
        {
          id: 'sicherheit-heading',
          title: 'Sicher kommunizieren',
          body: (
            <p>
              Lass Passwörter, Sitzungscookies, Zugangstokens und geheime Einstellungen weg.
              Entferne persönliche oder vertrauliche Angaben aus Bildschirmfotos, die für die
              Prüfung nicht gebraucht werden.
            </p>
          ),
        },
        {
          id: 'danach-heading',
          title: 'Nach dem Absenden',
          body: (
            <p>
              Das Team prüft, ob die Ursache bei der Bedienung, den Inhalten, dem Zugriff oder der
              Technik liegt. Beantworte Rückfragen im selben Verlauf. Wiederhole nach der
              Rückmeldung den ursprünglichen Vorgang und prüfe das Ergebnis.
            </p>
          ),
        },
      ]}
      related={[topics.faq, topics.report, topics.docs]}
    />
  );
}
