import { FiMail } from 'react-icons/fi';
import { HelpLink } from '@/components/HelpLayout';
import { HelpArticle, Instructions, Explanations } from '@/components/help/HelpArticle';
import { ContactTemplate } from '@/components/help/ContactTemplate';
import { topics } from '@/components/help/topics';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function ProjekteMelden() {
  return (
    <HelpArticle
      title="Projekte melden"
      motif="plane"
      description="Ein neues Vorhaben, ein verschobener Termin oder eine falsche Angabe? Hier findest du den passenden Kontakt."
      actions={
        <a className="pill-button is-primary" href="mailto:roadmap@jsd.bs.ch">
          <FiMail aria-hidden="true" /> E-Mail schreiben
        </a>
      }
      sections={[
        {
          id: 'kanal-heading',
          title: 'Wohin mit deiner Meldung?',
          body: (
            <Explanations
              items={[
                [
                  'Projektangaben',
                  <>
                    Sende neue Projekte oder Änderungen an Terminen, Status, Zuständigkeiten, Texten
                    und Links an <a href="mailto:roadmap@jsd.bs.ch">roadmap@jsd.bs.ch</a>.
                  </>,
                ],
                [
                  'Produktidee',
                  <>
                    Beschreibe deinen Vorschlag für eine neue Funktion im{' '}
                    <HelpLink href="/feedback">Feedback</HelpLink>. Angemeldete Personen können die
                    Vorschläge bewerten.
                  </>,
                ],
                [
                  'Störung',
                  <>
                    Wenn die Anmeldung fehlschlägt oder ein Zugriffsfehler erscheint, hilft dir der{' '}
                    <HelpLink href="/support">Support</HelpLink>.
                  </>,
                ],
              ]}
            />
          ),
        },
        {
          id: 'meldung-heading',
          title: 'Vorlage für deine E-Mail',
          body: (
            <>
              <p>
                Kopiere die Vorlage und ergänze die Angaben in deiner E-Mail. Bei Terminänderungen
                helfen der neue Zeitraum und der nächste Meilenstein.
              </p>
              <ContactTemplate
                lines={[
                  'Instanz',
                  'Projekt und Link',
                  'Aktueller Stand',
                  'Gewünschte Änderung',
                  'Zeitraum oder Meilenstein',
                  'Quelle oder Kontaktperson',
                ]}
              />
            </>
          ),
        },
        {
          id: 'ablauf-heading',
          title: 'Nach dem Absenden',
          body: (
            <Instructions
              items={[
                [
                  'Rückfragen beantworten',
                  'Das Team gleicht die Angaben mit der verantwortlichen Stelle ab. Bleibe bei Rückfragen im selben E-Mail-Verlauf.',
                ],
                [
                  'Freigabe abwarten',
                  'Der Zeitpunkt der Aktualisierung hängt vom Umfang und der fachlichen Freigabe ab. Begründe eine allfällige Dringlichkeit in der Meldung.',
                ],
                [
                  'Änderung prüfen',
                  'Öffne nach der Rückmeldung die richtige Instanz und kontrolliere Zeitraum, Filter und Projektdetails.',
                ],
              ]}
            />
          ),
        },
        {
          id: 'datenschutz-heading',
          title: 'Vertrauliche Angaben',
          body: (
            <p>
              Lass Passwörter, Zugangstokens und schützenswerte Personendaten weg. Verweise für
              vertrauliche Unterlagen auf den internen Ablageort und prüfe, ob die empfangende
              Person zugriffsberechtigt ist.
            </p>
          ),
        },
      ]}
      related={[topics.find, topics.faq, topics.support]}
    />
  );
}
