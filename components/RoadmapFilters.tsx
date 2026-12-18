import { useMemo, useState } from 'react';
import { FiSliders, FiX } from 'react-icons/fi';
import type { Category, Project } from '@/types';
import {
  attributeLabels,
  defaultFilters,
  normalizePhase,
  progressLabels,
  projectTypeLabels,
  toggleChoice,
  type ChoiceFilter,
  type RoadmapFilters as Filters,
} from '@/utils/roadmapView';
import { months, phaseLabels, statusLabels } from '@/utils/roadmapTimeline';
import RoadmapDialog from './RoadmapDialog';
import CategorySidebar from './CategorySidebar';

type FilterProps = {
  filters: Filters;
  onChange: (changes: Partial<Filters>) => void;
};

const labels: Partial<Record<ChoiceFilter, Record<string, string>>> = {
  status: statusLabels,
  phase: phaseLabels,
  ptype: projectTypeLabels,
  attrs: attributeLabels,
};
const choiceLabel = (key: ChoiceFilter, value: string) => labels[key]?.[value] || value;
const choices: Record<ChoiceFilter, string> = {
  status: 'Status',
  phase: 'Projektphase',
  ptype: 'Projektart',
  lead: 'Projektleitung',
  attrs: 'Merkmale',
  badges: 'Badges',
  tags: 'Tags',
};

function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b, 'de'));
}

function countFilters(filters: Filters) {
  return (
    (Object.keys(choices) as ChoiceFilter[]).reduce((n, k) => n + filters[k].length, 0) +
    Number(filters.running) +
    Number(filters.start !== 1 || filters.end !== 12) +
    Number(filters.progress !== 'all') +
    Number(filters.cats !== null)
  );
}

export function ActiveFilters({ filters, onChange }: FilterProps) {
  if (!countFilters(filters)) return null;
  const chips: Array<{ key: string; label: string; patch: Partial<Filters> }> = (
    Object.keys(choices) as ChoiceFilter[]
  ).flatMap((key) =>
    filters[key].map((value) => ({
      label: choiceLabel(key, value),
      patch: { [key]: toggleChoice(filters[key], value) },
      key: key + ':' + value,
    }))
  );
  if (filters.progress !== 'all')
    chips.push({
      key: 'progress',
      label: progressLabels[filters.progress],
      patch: { progress: 'all' },
    });
  if (filters.running)
    chips.push({ key: 'running', label: 'Nur laufende Projekte', patch: { running: false } });
  if (filters.start !== 1 || filters.end !== 12)
    chips.push({
      key: 'date',
      label: months[filters.start - 1] + ' – ' + months[filters.end - 1],
      patch: { start: 1, end: 12 },
    });
  if (filters.cats !== null)
    chips.push({
      key: 'cats',
      label: filters.cats.length === 1 ? '1 Bereich' : filters.cats.length + ' Bereiche',
      patch: { cats: null },
    });
  return (
    <div className="active-filters">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          aria-label={chip.label + ' entfernen'}
          onClick={() => onChange(chip.patch)}
        >
          {chip.label}
          <FiX />
        </button>
      ))}
      <button type="button" className="plain-action" onClick={() => onChange(defaultFilters)}>
        Zurücksetzen
      </button>
    </div>
  );
}

interface Props extends FilterProps {
  projects: Project[];
  categories: Category[];
  resultCount: number;
}

export default function RoadmapFilters({
  projects,
  filters,
  categories,
  resultCount,
  onChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const count = countFilters(filters);
  const options = useMemo<Record<ChoiceFilter, string[]>>(() => {
    const statuses = projects.map((p) => p.status);
    const phases = projects.map((p) => normalizePhase(p.projektphase));
    return {
      status: Object.keys(statusLabels).filter((s) => statuses.includes(s as Project['status'])),
      phase: Object.keys(phaseLabels).filter((phase) => phases.includes(phase)),
      ptype: Object.keys(projectTypeLabels),
      attrs: Object.keys(attributeLabels),
      lead: unique(projects.map((p) => p.projektleitung?.trim())),
      badges: unique(projects.flatMap((p) => p.badges || [])),
      tags: unique(projects.flatMap((p) => p.ProjectFields || [])),
    };
  }, [projects]);

  const group = (key: ChoiceFilter) => (
    <fieldset>
      <legend>{choices[key]}</legend>
      <div className="filter-choices">
        {options[key].length === 0 && <p>Keine Angaben vorhanden</p>}
        {options[key].map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={filters[key].includes(value)}
            onClick={() => onChange({ [key]: toggleChoice(filters[key], value) })}
          >
            {choiceLabel(key, value)}
          </button>
        ))}
      </div>
    </fieldset>
  );

  return (
    <>
      <button
        type="button"
        className="pill-button filter-trigger"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={count ? 'Erweiterte Filter, ' + count + ' aktiv' : 'Erweiterte Filter'}
      >
        <FiSliders aria-hidden="true" />
        <span>Filter</span>
        {count > 0 && <b>{count}</b>}
      </button>
      {open && (
        <RoadmapDialog
          title="Erweiterte Filter"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button
                className="plain-action"
                type="button"
                onClick={() => onChange(defaultFilters)}
              >
                Alle Filter zurücksetzen
              </button>
              <button
                className="pill-button is-primary"
                type="button"
                onClick={() => setOpen(false)}
              >
                <span aria-live="polite">
                  {resultCount} von {projects.length} anzeigen
                </span>
              </button>
            </>
          }
        >
          <div className="roadmap-filters-shell">
            <label className="filter-search">
              Suche
              <input
                type="search"
                value={filters.q}
                onChange={(e) => onChange({ q: e.target.value })}
                placeholder="Projekt, Leitung oder Team"
              />
            </label>
            {group('status')}
            <CategorySidebar
              categories={categories}
              selected={filters.cats}
              onChange={(cats) => onChange({ cats })}
            />
            <fieldset>
              <legend>Zeitraum</legend>
              <div className="month-selectors">
                {(['start', 'end'] as const).map((key) => {
                  const update = (value: number) =>
                    onChange(
                      key === 'start'
                        ? { start: Math.min(value, filters.end) }
                        : { end: Math.max(value, filters.start) }
                    );
                  return (
                    <div key={key}>
                      <label>
                        {key === 'start' ? 'Von' : 'Bis'}
                        <select
                          value={filters[key]}
                          onChange={(e) => update(Number(e.target.value))}
                        >
                          {months.map((month, index) => (
                            <option
                              key={month}
                              value={index + 1}
                              disabled={
                                key === 'start'
                                  ? index + 1 > filters.end
                                  : index + 1 < filters.start
                              }
                            >
                              {month}
                            </option>
                          ))}
                        </select>
                      </label>
                      <input
                        type="range"
                        aria-label={key === 'start' ? 'Startmonat' : 'Endmonat'}
                        min="1"
                        max="12"
                        value={filters[key]}
                        onChange={(e) => update(Number(e.target.value))}
                      />
                    </div>
                  );
                })}
              </div>
              <label className="running-check">
                <input
                  type="checkbox"
                  checked={filters.running}
                  onChange={(e) => onChange({ running: e.target.checked })}
                />
                Nur laufende Projekte anzeigen
              </label>
            </fieldset>
            {group('phase')}
            {group('ptype')}
            <fieldset>
              <legend>Fortschritt</legend>
              <div className="filter-choices">
                {(Object.keys(progressLabels) as Filters['progress'][]).map((key) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={filters.progress === key}
                    onClick={() => onChange({ progress: key })}
                  >
                    {progressLabels[key]}
                  </button>
                ))}
              </div>
            </fieldset>
            {group('lead')}
            {group('attrs')}
            {group('badges')}
            {group('tags')}
          </div>
        </RoadmapDialog>
      )}
    </>
  );
}
