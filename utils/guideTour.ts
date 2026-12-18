import type { Project } from '@/types';
import { getSampleCategories, getSampleProjects } from './sampleInstanceData';
import { matchesProject, parseRoadmapView, type RoadmapView } from './roadmapView';
import { timelinePosition, timelineSlots } from './roadmapTimeline';

export const tourProjects = getSampleProjects();
export const tourCategories = getSampleCategories();
export const tourYear = new Date(tourProjects[0].startDate).getUTCFullYear();
export const quarters = timelineSlots(tourYear, 'quarters');
export const portal = tourProjects.find((project) => project.id === 'sample-service-portal')!;
export const categoryOf = (project: Project) =>
  tourCategories.find((category) => category.id === project.category)!;
export const tourPosition = (project: Project) =>
  timelinePosition(project, tourYear, 'quarters', quarters.length);

export const lessons = [
  {
    id: 'timeline',
    label: 'Zeitstrahl',
    title: 'Den Zeitstrahl lesen',
    text: 'Die Länge des Balkens zeigt die Laufzeit. Die Zahl im Balken verrät, wie weit das Projekt ist.',
    question: 'Welches Projekt läuft in allen vier Quartalen?',
    action: 'Wähle den passenden Balken aus.',
    hint: 'Suche einen Balken, der bei Q1 beginnt und bis Q4 reicht.',
  },
  {
    id: 'search',
    label: 'Suche',
    title: 'Projekte finden',
    text: 'Suche nach einem Namen oder Stichwort. Über «Filter» kannst du die Auswahl zum Beispiel auf einen Status eingrenzen.',
    question: 'Wie findest du das Service Portal?',
    action: 'Grenze die Liste so ein, dass nur «' + portal.title + '» übrig bleibt.',
    hint: 'Gib «Portal» ein oder wähle im Filter den Status «Geplant».',
  },
  {
    id: 'pointer',
    label: 'Details',
    title: 'Ein Projekt öffnen',
    text: 'Im Projekt findest du die verantwortlichen Personen, den nächsten Meilenstein und weitere Unterlagen.',
    question: 'Wer leitet das Projekt?',
    action: 'Öffne die Projektkarte. Schliesse die Vorschau und wähle die richtige Person.',
    hint: 'Suche unter «Team» nach dem Zusatz «Leitung». Mit «Zur Übung» kommst du zurück.',
  },
  {
    id: 'tiles',
    label: 'Ansichten',
    title: 'Ansichten wechseln',
    text: 'Auf dem Zeitstrahl siehst du, wann Projekte laufen. In den Kacheln kannst du Beschreibungen und Teams vergleichen.',
    question: 'Wie sehen die Projekte als Kacheln aus?',
    action: 'Wechsle mit dem Symbol rechts zur Kachelansicht.',
    hint: 'Das Symbol mit den vier kleinen Quadraten öffnet die Kacheln.',
  },
] as const;

export type TourAnswers = {
  projectId: string;
  filters: RoadmapView;
  lead: string;
  tiles: boolean;
};

export function initialAnswers(): TourAnswers {
  return { projectId: '', filters: parseRoadmapView({}, tourYear), lead: '', tiles: false };
}

export function checkAnswers(answers: TourAnswers, now: number) {
  const { projectId, filters, lead, tiles } = answers;
  const selected = tourProjects.find((project) => project.id === projectId);
  const results = tourProjects.filter(
    (project) =>
      (filters.cats === null || filters.cats.includes(project.category)) &&
      matchesProject(project, filters, now)
  );
  const correct = {
    timeline: !!selected && tourPosition(selected).width === 100,
    search: results.length === 1 && results[0].id === portal.id,
    pointer: lead === portal.projektleitung,
    tiles,
  };
  const solved = lessons.filter(({ id }) => correct[id]).length;
  return { selected, results, correct, solved };
}
