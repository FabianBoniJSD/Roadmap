import { useState } from 'react';
import {
  FiArrowUpRight,
  FiChevronLeft,
  FiChevronRight,
  FiPieChart,
  FiTarget,
  FiUsers,
} from 'react-icons/fi';
import type { Project } from '@/types';
import { currentSlot, months, type projectSummary, statusLabels } from '@/utils/roadmapTimeline';
import ProjectPeople from './ProjectPeople';
import { ProjectProgress } from './CompactProjectCard';

interface Props {
  projects: Project[];
  onOpen: (projectId: string) => void;
}

const decimal = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 1 });

function MonthlyChart({ values, year }: { values: number[]; year: number }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...values);
  const positions = values.map((n, i) => i * 20 + ' ' + (60 - (n / max) * 54));
  const path = 'M' + positions.join(' L');
  const today = currentSlot(year, 'months', values.length);
  const month = active ?? today;
  const label = (index: number) =>
    months[index] + ' · ' + values[index] + (values[index] === 1 ? ' Projekt' : ' Projekte');
  return (
    <figure className="month-chart">
      <figcaption>{active === null ? 'Projekte pro Monat' : label(active)}</figcaption>
      <div>
        <span>{max}</span>
        <span>0</span>
        <div className="chart-plot">
          <svg
            viewBox="0 0 220 66"
            preserveAspectRatio="none"
            role="img"
            aria-label={values.map((n, i) => months[i] + ' ' + n).join(', ')}
          >
            <path
              className="chart-guides"
              d="M0 6H220 M0 33H220 M0 60H220"
              vectorEffect="non-scaling-stroke"
            />
            <path d={path} vectorEffect="non-scaling-stroke" />
            {month >= 0 && (
              <path
                d={'M' + positions[month] + 'h.01'}
                vectorEffect="non-scaling-stroke"
                stroke="var(--instance-accent)"
                strokeWidth={7}
              />
            )}
          </svg>
          <input
            type="range"
            min={0}
            max={11}
            aria-label={'Projekte pro Monat ' + year}
            aria-valuetext={label(Math.max(0, month))}
            value={Math.max(0, month)}
            onChange={(e) => setActive(e.currentTarget.valueAsNumber)}
            onFocus={() => setActive((value) => value ?? Math.max(0, today))}
            onBlur={() => setActive(null)}
            onPointerMove={(e) => {
              if (e.pointerType !== 'mouse') return;
              const { x, width } = e.currentTarget.getBoundingClientRect();
              setActive(Math.max(0, Math.min(11, Math.round(((e.clientX - x) * 11) / width))));
            }}
            onPointerLeave={(e) => {
              if (!e.currentTarget.matches(':focus-visible')) setActive(null);
            }}
          />
        </div>
      </div>
      <div className="chart-axis">
        <span>Jan</span>
        <span>Jun</span>
        <span>Dez</span>
      </div>
    </figure>
  );
}

export function ProjectStatus({ summary }: { summary: ReturnType<typeof projectSummary> }) {
  const ordered = Array.from(summary.statuses.keys()).sort(
    (a, b) => Object.keys(statusLabels).indexOf(a) - Object.keys(statusLabels).indexOf(b)
  );
  return (
    <section className="project-status dashboard-panel">
      <div className="panel-heading">
        <h2>Projektstatus</h2>
        <FiPieChart aria-hidden="true" />
      </div>
      <div className="status-figure">
        <strong>{summary.average === null ? '—' : decimal.format(summary.average) + ' %'}</strong>
        <span>
          Ø Fortschritt{' '}
          {summary.measured < summary.count &&
            '(' + summary.measured + ' von ' + summary.count + ')'}
        </span>
      </div>
      <MonthlyChart key={summary.year} values={summary.monthly} year={summary.year} />
      <dl className="status-totals">
        {ordered.map((status) => (
          <div key={status}>
            <dt>
              <i data-status={status} />
              {statusLabels[status] || 'Ohne Status'}
            </dt>
            <dd>{summary.statuses.get(status)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Pager({
  value,
  length,
  onChange,
  label,
}: {
  value: number;
  length: number;
  onChange: (index: number) => void;
  label: string;
}) {
  if (length <= 1) return null;
  return (
    <div className="project-pager" data-count={length} role="group" aria-label={label}>
      <button
        type="button"
        aria-label={label + ' – zurück'}
        onClick={() => onChange((value + length - 1) % length)}
      >
        <FiChevronLeft />
      </button>
      <button
        type="button"
        aria-label={label + ' – weiter'}
        onClick={() => onChange((value + 1) % length)}
      >
        <FiChevronRight />
      </button>
    </div>
  );
}

export function ProjectFocus({ projects, onOpen }: Props) {
  const [selected, setSelected] = useState('');
  const index = Math.max(
    0,
    projects.findIndex((p) => p.id === selected)
  );
  const current = projects[index];
  if (!current) return null;
  return (
    <section className="project-focus dashboard-panel">
      <div className="panel-heading">
        <h2>
          <FiTarget aria-hidden="true" />
          Im Fokus
        </h2>
        <Pager
          label="Projekt im Fokus"
          value={index}
          length={projects.length}
          onChange={(i) => setSelected(projects[i].id)}
        />
      </div>
      <button type="button" className="focus-project" onClick={() => onOpen(current.id)}>
        <span className="focus-art" aria-hidden="true" />
        <span className="focus-info" aria-live="polite">
          <span>
            <strong>{current.title}</strong>
            <small>{current.projektleitung || statusLabels[current.status]}</small>
          </span>
          <FiArrowUpRight aria-hidden="true" />
        </span>
      </button>
    </section>
  );
}

export function ProjectTeams({
  projects,
  onOpen,
  preview,
  people,
}: { preview: boolean; people: number } & Props) {
  const [start, setStart] = useState(0);
  if (!projects.length) return null;
  const index = start % projects.length;
  const visible = Array.from(
    { length: Math.min(3, projects.length) },
    (_, i) => projects[(i + index) % projects.length]
  );
  return (
    <section className="project-teams">
      <div className="panel-heading">
        <h2>Projektteams</h2>
        <span className="teams-total">
          <FiUsers aria-hidden="true" />
          {people} {people === 1 ? 'Person' : 'Personen'}
        </span>
        <Pager label="Projektteams" value={index} length={projects.length} onChange={setStart} />
      </div>
      <div className="team-deck" aria-live="polite">
        {visible.map((project) => (
          <button
            key={project.id}
            type="button"
            className="team-item"
            onClick={() => onOpen(project.id)}
          >
            <span className="team-title">
              {project.title}
              <FiArrowUpRight aria-hidden="true" />
            </span>
            <span className="team-lead">{project.projektleitung || 'Keine Projektleitung'}</span>
            <ProjectPeople project={project} preview={preview} limit={4} />
            <ProjectProgress project={project} />
          </button>
        ))}
      </div>
    </section>
  );
}
