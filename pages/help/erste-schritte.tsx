import { useRef, useState } from 'react';
import { FiBookOpen, FiPlay } from 'react-icons/fi';
import HelpLayout from '@/components/HelpLayout';
import RoadmapTour from '@/components/help/RoadmapTour';
import { openRoadmap, topics } from '@/components/help/topics';
import { GuideLinks } from '@/components/help/GuideLinks';
import SampleRoadmap from '@/components/SampleRoadmap';
import { forceServerSideRendering } from '@/utils/serverRendering';
export const getServerSideProps = forceServerSideRendering;

const more = [topics.find, topics.report, openRoadmap];

export default function ErsteSchritte() {
  const [practice, setPractice] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  function changeMode() {
    setPractice((active) => !active);
    toggle.current?.focus({ preventScroll: true });
    if (toggle.current && toggle.current.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  }

  return (
    <HelpLayout
      section="Erste Schritte"
      title={practice ? 'Frei üben' : 'Schritt für Schritt'}
      description={
        practice
          ? 'Alle Änderungen bleiben in dieser Vorschau. Deine eigene Roadmap bleibt unverändert.'
          : undefined
      }
      actions={
        <button type="button" className="pill-button is-primary" ref={toggle} onClick={changeMode}>
          {practice ? (
            <>
              <FiBookOpen aria-hidden="true" />
              Zur Anleitung
            </>
          ) : (
            <>
              <FiPlay aria-hidden="true" />
              Frei üben
            </>
          )}
        </button>
      }
    >
      <div hidden={practice}>
        <RoadmapTour onPractice={changeMode} />
      </div>
      {practice && (
        <section aria-label="Interaktive Beispiel-Roadmap">
          <SampleRoadmap embedded />
        </section>
      )}
      <GuideLinks items={more} />
    </HelpLayout>
  );
}
