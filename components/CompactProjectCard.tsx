import { categoryAccentStyle } from '@/utils/categoryUtils';
import { FiArrowUpRight, FiLink, FiUsers } from 'react-icons/fi';
import type { Project } from '@/types';
import { getRichTextPlainText } from '@/utils/richText';
import { formatProjectDate, projectProgress, statusLabels } from '@/utils/roadmapTimeline';
import ProjectPeople from './ProjectPeople';

export function ProjectProgress({ project }: { project: Project }) {
  const progress = projectProgress(project);
  return (
    <span className="project-progress">
      <span>Fortschritt</span>
      <span>{progress === null ? '—' : progress + ' %'}</span>
      {progress !== null && (
        <span
          role="progressbar"
          aria-label={'Fortschritt ' + project.title}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <span style={{ width: progress + '%' }} />
        </span>
      )}
    </span>
  );
}

interface CompactProjectCardProps {
  project: Project;
  categoryName: string;
  categoryColor: string;
  preview?: boolean;
  grouped?: boolean;
  onClick: (projectId: string) => void;
}

export default function CompactProjectCard({
  project,
  categoryName,
  categoryColor,
  preview,
  grouped,
  onClick,
}: CompactProjectCardProps) {
  const Heading = grouped ? 'h3' : 'h2';
  const description = getRichTextPlainText(project.description);
  return (
    <article className="compact-project-card" style={categoryAccentStyle(categoryColor)}>
      <div className="tile-category">
        <span className="tile-category-label">
          <i className="category-dot" aria-hidden="true" />
          {categoryName}
        </span>
        <FiArrowUpRight aria-hidden="true" />
      </div>
      <Heading>
        <button type="button" className="compact-project-open" onClick={() => onClick(project.id)}>
          {project.title}
        </button>
      </Heading>
      <div className="tile-meta">
        {formatProjectDate(project.startDate)} – {formatProjectDate(project.endDate)} ·{' '}
        {statusLabels[project.status] || 'Ohne Status'}
      </div>
      {description && <p>{description}</p>}
      {!!project.badges?.length && (
        <div className="tile-badges">
          {project.badges.map((b) => (
            <span key={b}>{b}</span>
          ))}
        </div>
      )}
      <ProjectProgress project={project} />
      <div className="tile-team">
        <ProjectPeople project={project} preview={preview} />
        {!!project.teamMembers?.length && (
          <span>
            <FiUsers aria-hidden="true" />
            {project.teamMembers.length} im Team
          </span>
        )}
        {!!project.links?.length && (
          <span>
            <FiLink aria-hidden="true" />
            {project.links.length} {project.links.length === 1 ? 'Link' : 'Links'}
          </span>
        )}
      </div>
    </article>
  );
}
