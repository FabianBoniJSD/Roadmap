import { useState } from 'react';
import type { Project } from '@/types';
import DocsLayout from '@/components/DocsLayout';
import { HelpLink } from '@/components/HelpLayout';
import { SampleTimeline } from '@/components/help/SampleTimeline';
import { PreviewDialog } from '@/components/ProjectPreview';
import { tourProjects, tourYear } from '@/utils/guideTour';
import { forceServerSideRendering } from '@/utils/serverRendering';

export const getServerSideProps = forceServerSideRendering;

export default function RoadmapDocsPage() {
  const [project, setProject] = useState<Project | null>(null);
  return (
    <>
      <DocsLayout>
        <div>
          <h1>Zeitstrahl und Kacheln</h1>
          <p>
            Welche Projekte laufen gleichzeitig? Auf dem Zeitstrahl zeigt die Länge des Balkens den
            Zeitraum. Die Prozentzahl steht für den Fortschritt. Öffne einen Balken, um das Projekt
            anzusehen.
          </p>
          <figure>
            <figcaption>Beispiel-Roadmap {tourYear}</figcaption>
            <SampleTimeline projects={tourProjects} onSelect={setProject} />
          </figure>
          <p>
            «Modern Workplace Rollout» reicht über alle vier Quartale. «Data Platform Foundation»
            endet bereits im zweiten Quartal. In der{' '}
            <HelpLink href="/help/erste-schritte">interaktiven Anleitung</HelpLink> kannst du selbst
            nach Projekten suchen und die Ansicht wechseln.
          </p>

          <h2>Die Auswahl eingrenzen</h2>
          <ol>
            <li>
              Wähle das Jahr mit den Pfeilen beim Kalender. Du kannst die Zeitachse nach Jahren,
              Quartalen, Monaten oder Wochen einteilen.
            </li>
            <li>Gib ein Stichwort, einen Projektnamen oder eine Person in die Suche ein.</li>
            <li>
              Wähle unter «Bereiche» die gewünschten Kategorien aus. Die Farbpunkte neben den Namen
              helfen bei der Zuordnung. Über «Filter» kannst du die Auswahl weiter eingrenzen.
            </li>
          </ol>
          <h2>Projektinhalte vergleichen</h2>
          <p>
            Wähle das Symbol mit den vier Quadraten. Die Kacheln zeigen zu deiner Auswahl auch
            Beschreibungen, Status, Fortschritt und Teams. Mit dem Balkensymbol kommst du zurück zum
            Zeitstrahl.
          </p>
          <p>
            Öffne ein Projekt für die vollständigen Angaben und die zugehörigen Dokumente. «Zur
            Roadmap» bringt dich aus den Projektdetails wieder zur gefilterten Ansicht. Im Beispiel
            oben schliesst du die Vorschau mit «Zum Zeitstrahl» oder Escape.
          </p>
          <h2>Verwandte Themen</h2>
          <ul>
            <li>
              <HelpLink href="/docs/funktionen/projekte">Projekte</HelpLink>
            </li>
            <li>
              <HelpLink href="/docs/funktionen/kategorien">Kategorien</HelpLink>
            </li>
            <li>
              <HelpLink href="/docs/admin">Admin-Anleitung</HelpLink>
            </li>
          </ul>
        </div>
      </DocsLayout>
      {project && (
        <PreviewDialog
          project={project}
          closeLabel="Zum Zeitstrahl"
          onClose={() => setProject(null)}
        />
      )}
    </>
  );
}
