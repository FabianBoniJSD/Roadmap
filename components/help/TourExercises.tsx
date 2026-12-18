import { useState } from 'react';
import { FiAlignLeft, FiArrowUpRight, FiCheck, FiGrid } from 'react-icons/fi';
import type { Project } from '@/types';
import {
  initialAnswers,
  lessons,
  portal,
  categoryOf,
  tourCategories,
  tourProjects,
  tourYear,
  type TourAnswers,
} from '@/utils/guideTour';
import { formatProjectDate, statusLabels } from '@/utils/roadmapTimeline';
import { SampleTimeline } from './SampleTimeline';
import ProjectPeople, { Portrait } from '../ProjectPeople';
import { PreviewDialog } from '../ProjectPreview';
import CompactProjectCard from '../CompactProjectCard';
import SearchField from '../SearchField';
import RoadmapFilters, { ActiveFilters } from '../RoadmapFilters';
import styles from './TourExercises.module.css';

const compare = [portal, tourProjects[0]];
const candidates = tourProjects.slice(0, 3).map((project) => project.projektleitung);

type ExerciseProps = {
  lesson: (typeof lessons)[number]['id'];
  answers: TourAnswers;
  onAnswer: (patch: Partial<TourAnswers>) => void;
  results: Project[];
};

function ProjectButton({
  project,
  onOpen,
}: {
  project: Project;
  onOpen: (project: Project) => void;
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={styles.project}
      onClick={() => onOpen(project)}
    >
      <span>
        <strong>{project.title}</strong>
        {formatProjectDate(project.startDate)} – {formatProjectDate(project.endDate)} ·{' '}
        {statusLabels[project.status]}
      </span>
      <ProjectPeople project={project} preview />
      <FiArrowUpRight aria-hidden="true" />
    </button>
  );
}

export function TourExercises({ lesson, answers, onAnswer, results }: ExerciseProps) {
  const [opened, setOpened] = useState<Project | null>(null);
  const { filters, tiles } = answers;
  const changeFilters = (patch: Partial<typeof filters>) =>
    onAnswer({ filters: { ...filters, ...patch } });
  const openById = (id: string) => setOpened(tourProjects.find((p) => p.id === id) ?? null);

  return (
    <div className={styles.demo}>
      {lesson === 'timeline' && (
        <SampleTimeline
          projects={tourProjects}
          selectedId={answers.projectId}
          onSelect={(project) => onAnswer({ projectId: project.id })}
        />
      )}
      {lesson === 'search' && (
        <>
          <div className={styles.search}>
            <SearchField value={filters.q} onChange={(q) => changeFilters({ q })} />
            <RoadmapFilters
              projects={tourProjects}
              categories={tourCategories}
              filters={filters}
              resultCount={results.length}
              onChange={changeFilters}
            />
          </div>
          <ActiveFilters filters={filters} onChange={changeFilters} />
          <p className={styles.count} aria-live="polite">
            {results.length} von {tourProjects.length} Beispielprojekten
          </p>
          {results.length === 1 ? (
            <ProjectButton project={results[0]} onOpen={setOpened} />
          ) : results.length ? (
            <div className={styles.results}>
              {results.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => setOpened(project)}
                  aria-haspopup="dialog"
                >
                  <i
                    className="category-dot"
                    style={{ backgroundColor: categoryOf(project).color }}
                  />
                  <span>{project.title}</span>
                  <small>{statusLabels[project.status]}</small>
                  <FiArrowUpRight aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : (
            <div className={styles.empty}>
              <p>Keine passenden Projekte</p>
              <button
                type="button"
                className="pill-button"
                onClick={() => onAnswer({ filters: initialAnswers().filters })}
              >
                Alle Filter zurücksetzen
              </button>
            </div>
          )}
        </>
      )}
      {lesson === 'pointer' && (
        <>
          <ProjectButton project={portal} onOpen={setOpened} />
          <div className={styles.people} role="group" aria-label="Projektleitung auswählen">
            {candidates.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={answers.lead === name}
                onClick={() => onAnswer({ lead: name })}
              >
                <Portrait person={{ name }} preview />
                {name}
                <span>{answers.lead === name && <FiCheck aria-hidden="true" />}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {lesson === 'tiles' && (
        <>
          <div className={styles.viewBar}>
            <span>
              {compare.length} Projekte · {tourYear}
            </span>
            <div className="plan-views" role="group" aria-label="Ansicht">
              <button
                type="button"
                title="Zeitstrahl"
                aria-label="Zeitstrahl"
                aria-pressed={!tiles}
                onClick={() => onAnswer({ tiles: false })}
              >
                <FiAlignLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                title="Kacheln"
                aria-label="Kacheln"
                aria-pressed={tiles}
                onClick={() => onAnswer({ tiles: true })}
              >
                <FiGrid aria-hidden="true" />
              </button>
            </div>
          </div>
          {tiles ? (
            <div className={styles.tiles}>
              {compare.map((project) => (
                <CompactProjectCard
                  key={project.id}
                  project={project}
                  categoryName={categoryOf(project).name}
                  categoryColor={categoryOf(project).color}
                  onClick={openById}
                  grouped
                  preview
                />
              ))}
            </div>
          ) : (
            <SampleTimeline projects={compare} onSelect={setOpened} />
          )}
        </>
      )}
      {opened && (
        <PreviewDialog project={opened} closeLabel="Zur Übung" onClose={() => setOpened(null)} />
      )}
    </div>
  );
}
