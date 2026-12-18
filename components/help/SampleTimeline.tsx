import { categoryAccentStyle } from '@/utils/categoryUtils';
import type { Project } from '@/types';
import { categoryOf, quarters, tourPosition, tourYear } from '@/utils/guideTour';
import { projectProgress } from '@/utils/roadmapTimeline';
import ProjectPeople from '../ProjectPeople';
import styles from './TourExercises.module.css';

export function SampleTimeline({
  projects,
  selectedId,
  onSelect,
}: {
  projects: Project[];
  selectedId?: string;
  onSelect: (project: Project) => void;
}) {
  return (
    <div className={styles.demo} role="group" aria-label={'Projektzeitstrahl ' + tourYear}>
      <div className={styles.axis} aria-hidden="true">
        <span>Beispielprojekte</span>
        <div>
          {quarters.map((quarter) => (
            <span key={quarter}>{quarter}</span>
          ))}
        </div>
      </div>
      {projects.map((project) => {
        const category = categoryOf(project);
        const { left, width } = tourPosition(project);
        const progress = projectProgress(project);
        return (
          <button
            type="button"
            key={project.id}
            className={styles.row}
            style={categoryAccentStyle(category.color)}
            aria-pressed={selectedId === undefined ? undefined : selectedId === project.id}
            aria-haspopup={selectedId === undefined ? 'dialog' : undefined}
            aria-label={
              project.title +
              ', ' +
              project.startQuarter +
              ' bis ' +
              project.endQuarter +
              ', ' +
              progress +
              ' %'
            }
            onClick={() => onSelect(project)}
          >
            <span className="lane-project">
              <strong>{project.title}</strong>
              <span>
                <i className="category-dot" aria-hidden="true" />
                {category.name}
              </span>
            </span>
            <span className="lane-track">
              <span className="lane-bar" style={{ left: left + '%', width: width + '%' }}>
                <span className="lane-fill">
                  <span className="lane-value">{progress} %</span>
                  <ProjectPeople project={project} preview />
                </span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
