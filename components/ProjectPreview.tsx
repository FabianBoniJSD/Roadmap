import { useEffect, useRef } from 'react';
import { FiCalendar, FiFlag } from 'react-icons/fi';
import type { Project } from '@/types';
import { getRichTextPlainText } from '@/utils/richText';
import { formatProjectDate, phaseLabels, statusLabels } from '@/utils/roadmapTimeline';
import { ProjectProgress } from './CompactProjectCard';
import { projectPeople } from '@/utils/projectPhotos';
import ProjectPeople from './ProjectPeople';
import RoadmapDialog from './RoadmapDialog';
import ProjectBriefButton from './ProjectBriefButton';

export type HoveredProject = {
  project: Project;
  x: number;
  y: number;
};

function Summary({
  project,
  preview = false,
  detailed = false,
}: {
  project: Project;
  preview?: boolean;
  detailed?: boolean;
}) {
  const people = projectPeople([project]);
  const description = getRichTextPlainText(project.description);
  return (
    <div className="preview-content">
      <div className="preview-dates">
        <FiCalendar aria-hidden="true" />
        {formatProjectDate(project.startDate)} – {formatProjectDate(project.endDate)}
      </div>
      <div className="preview-tags">
        <span>{statusLabels[project.status] || 'Ohne Status'}</span>
        {project.projektphase && (
          <span>{phaseLabels[project.projektphase] || project.projektphase}</span>
        )}
        {project.badges?.map((b) => (
          <span key={b}>{b}</span>
        ))}
      </div>
      {description && <p>{description}</p>}
      <ProjectProgress project={project} />
      {project.naechster_meilenstein && (
        <div>
          <strong>
            <FiFlag aria-hidden="true" />
            Nächster Meilenstein
          </strong>
          <p>{project.naechster_meilenstein}</p>
        </div>
      )}
      {people.length > 0 && (
        <div className="preview-team-section">
          <strong>Team</strong>
          <div className="preview-team">
            <ProjectPeople project={project} preview={preview} />
            <p>
              {people
                .map((p) => (detailed && p.isLead ? p.name + ' (Leitung)' : p.name))
                .join(', ')}
            </p>
          </div>
        </div>
      )}
      {detailed && project.bisher && (
        <div>
          <strong>Bisher erreicht</strong>
          <p>{getRichTextPlainText(project.bisher)}</p>
        </div>
      )}
      {detailed && project.zukunft && (
        <div>
          <strong>Nächste Schritte</strong>
          <p>{getRichTextPlainText(project.zukunft)}</p>
        </div>
      )}
      {project.geplante_umsetzung && (
        <div>
          <strong>Geplante Umsetzung</strong>
          <p>{project.geplante_umsetzung}</p>
        </div>
      )}
      {project.budget && (
        <div>
          <strong>Budget</strong>
          <p>{project.budget} CHF</p>
        </div>
      )}
      {!!project.ProjectFields?.length && (
        <div>
          <strong>Projektfelder</strong>
          <p>{project.ProjectFields.join(', ')}</p>
        </div>
      )}
      {!!project.links?.length && (
        <div>
          <strong>Referenzen</strong>
          <p>{project.links.map((l) => l.title || l.url).join(', ')}</p>
        </div>
      )}
    </div>
  );
}

export function ProjectTooltip({
  item,
  onClose,
  preview,
}: {
  item: HoveredProject;
  onClose: () => void;
  preview: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    const margin = 14;
    const { height, width } = node.getBoundingClientRect();
    const left =
      item.x + width + margin > window.innerWidth ? item.x - width - margin : item.x + margin;
    node.style.left = Math.max(margin, left) + 'px';
    node.style.top =
      Math.max(margin, Math.min(window.innerHeight - height - margin, item.y + margin)) + 'px';
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('scroll', onClose, true);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('scroll', onClose, true);
      document.removeEventListener('keydown', close);
    };
  }, [item, onClose]);
  return (
    <div ref={ref} role="tooltip" id="project-tooltip" className="project-tooltip">
      <h3>{item.project.title}</h3>
      <Summary project={item.project} preview={preview} />
    </div>
  );
}

export function PreviewDialog({
  project,
  onClose,
  closeLabel = 'Zur Übersicht',
}: {
  project: Project;
  onClose: () => void;
  closeLabel?: string;
}) {
  return (
    <RoadmapDialog
      title={project.title}
      onClose={onClose}
      footer={
        <>
          <p className="preview-disclaimer">Vorschau mit Beispieldaten</p>
          <ProjectBriefButton project={project} preview />
          <button type="button" className="pill-button is-primary" onClick={onClose}>
            {closeLabel}
          </button>
        </>
      }
    >
      <Summary project={project} preview detailed />
    </RoadmapDialog>
  );
}
