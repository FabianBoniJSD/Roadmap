import { useEffect, useState, useCallback, type DragEvent } from 'react';
import clsx from 'clsx';
import { FaGripVertical } from 'react-icons/fa';
import { UNCATEGORIZED_ID } from '@/utils/categoryUtils';
import type { ProjectGroup } from '@/utils/roadmapOrder';
import { timelinePosition, projectProgress, type TimelineScale } from '@/utils/roadmapTimeline';
import type { SortItem } from './useRoadmapProjects';
import { ProjectTooltip, type HoveredProject } from './ProjectPreview';
import CompactProjectCard from './CompactProjectCard';
import ProjectPeople from './ProjectPeople';
import RoadmapDialog from './RoadmapDialog';

type MoveRequest = {
  source: SortItem;
  options: { id: string; name: string }[];
};

interface Props {
  groups: ProjectGroup[];
  canSortCategories: boolean;
  isAdmin: boolean;
  saving: boolean;
  year: number;
  scale: TimelineScale;
  slots: number;
  timeline: boolean;
  preview: boolean;
  embedded: boolean;
  onOpen: (projectId: string) => void;
  onMove: (item: SortItem, targetId: string) => void;
}

// The same ordering action is available to touch, keyboard and drag users.
function MoveDialog({
  request,
  onMove,
  onClose,
}: {
  request: MoveRequest;
  onMove: Props['onMove'];
  onClose: () => void;
}) {
  const { source, options } = request;
  const [target, setTarget] = useState(source.id);
  return (
    <RoadmapDialog
      title={source.kind === 'category' ? 'Bereich verschieben' : 'Projekt verschieben'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="plain-action" onClick={onClose}>
            Abbrechen
          </button>
          <button
            type="button"
            className="pill-button is-primary"
            disabled={target === source.id}
            onClick={() => {
              onClose();
              onMove(source, target);
            }}
          >
            Verschieben
          </button>
        </>
      }
    >
      <p>{options.find((entry) => entry.id === source.id)?.name}</p>
      <label className="sort-destination">
        Neue Position in der aktuellen Auswahl
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          {options.map((entry, index) => (
            <option key={entry.id} value={entry.id}>
              {index + 1} · {entry.name}
            </option>
          ))}
        </select>
      </label>
    </RoadmapDialog>
  );
}

export default function ProjectRows({
  groups,
  canSortCategories,
  isAdmin,
  saving,
  year,
  scale,
  slots,
  timeline,
  preview,
  embedded,
  onOpen,
  onMove,
}: Props) {
  const [drag, setDrag] = useState<SortItem | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [request, setRequest] = useState<MoveRequest | null>(null);
  const [hovered, setHovered] = useState<HoveredProject | null>(null);
  const clearHover = useCallback(() => setHovered(null), []);
  useEffect(clearHover, [groups, clearHover]);

  const finish = () => {
    setDrag(null);
    setOver(null);
  };
  function start(event: DragEvent<HTMLElement>, item: SortItem) {
    event.stopPropagation();
    if (saving || !isAdmin) {
      event.preventDefault();
      return;
    }
    clearHover();
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', item.id);
    setDrag(item);
  }
  function dropZone(target: SortItem) {
    if (!drag || drag.kind !== target.kind || drag.id === target.id) return {};
    if (
      drag.kind === 'project' &&
      target.kind === 'project' &&
      drag.categoryId !== target.categoryId
    )
      return {};
    return {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setOver(target.id);
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
        finish();
        onMove(drag, target.id);
      },
    };
  }
  function grip(item: SortItem, name: string, group: ProjectGroup) {
    const label = (item.kind === 'project' ? 'Projekt ' : 'Bereich ') + name + ' verschieben';
    return (
      <button
        type="button"
        className="plan-grip"
        draggable={!saving}
        aria-disabled={saving}
        onDragStart={(e) => start(e, item)}
        onDragEnd={finish}
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        onClick={() => {
          if (saving) return;
          clearHover();
          const options =
            item.kind === 'category'
              ? groups.map((g) => g.category).filter((c) => c.id !== UNCATEGORIZED_ID)
              : group.projects.map((p) => ({ id: p.id, name: p.title }));
          setRequest({ source: item, options });
        }}
      >
        <FaGripVertical aria-hidden="true" />
      </button>
    );
  }
  function open(id: string) {
    clearHover();
    onOpen(id);
  }

  return (
    <>
      {groups.map((group) => {
        const { category, projects } = group;
        const groupHeading = projects.length > 1;
        const movable = isAdmin && groupHeading;
        const categoryItem: SortItem = { kind: 'category', id: category.id };
        const sortable = canSortCategories && category.id !== UNCATEGORIZED_ID;
        const categoryGrip = sortable && grip(categoryItem, category.name, group);
        return (
          <div
            key={category.id}
            className={clsx('plan-group', {
              'has-heading': groupHeading,
              'is-dragged': drag?.kind === 'category' && drag.id === category.id,
              'is-drop-target': drag?.kind === 'category' && over === category.id,
            })}
            {...(sortable ? dropZone(categoryItem) : {})}
          >
            {groupHeading && (
              <h2 className="plan-group-title">
                {categoryGrip}
                <span className="category-dot" style={{ backgroundColor: category.color }} />
                {category.name} <small>{projects.length}</small>
              </h2>
            )}
            <div className={timeline ? 'plan-lanes' : 'project-tiles'}>
              {projects.map((project) => {
                const item: SortItem = { kind: 'project', id: project.id, categoryId: category.id };
                const handle = movable
                  ? grip(item, project.title, group)
                  : !groupHeading && categoryGrip;
                const position = timelinePosition(project, year, scale, slots);
                const progress = projectProgress(project);
                const events = {
                  onClick: () => open(project.id),
                  onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
                    if (!drag && e.pointerType === 'mouse')
                      setHovered({ project, x: e.clientX, y: e.clientY });
                  },
                  onPointerLeave: clearHover,
                };
                return (
                  <div
                    key={project.id}
                    className={clsx('plan-entry', {
                      'is-dragged': drag?.kind === 'project' && drag.id === project.id,
                      'is-drop-target': drag?.kind === 'project' && over === project.id,
                    })}
                    draggable={movable && !saving}
                    onDragStart={movable ? (e) => start(e, item) : undefined}
                    onDragEnd={finish}
                    {...dropZone(item)}
                  >
                    {timeline ? (
                      <>
                        <div className="lane-info">
                          {handle}
                          <button
                            type="button"
                            className="lane-project"
                            aria-describedby={
                              hovered?.project.id === project.id ? 'project-tooltip' : undefined
                            }
                            onFocus={(e) => {
                              if (!e.currentTarget.matches(':focus-visible')) return;
                              const rect = e.currentTarget.getBoundingClientRect();
                              setHovered({ project, x: rect.right, y: rect.top });
                            }}
                            onBlur={clearHover}
                            {...events}
                          >
                            <strong>{project.title}</strong>
                            {!groupHeading && (
                              <span>
                                <i
                                  className="category-dot"
                                  style={{ backgroundColor: category.color }}
                                />
                                {category.name}
                              </span>
                            )}
                          </button>
                        </div>
                        <div className="lane-track">
                          <button
                            type="button"
                            className="lane-bar"
                            tabIndex={-1}
                            aria-label={
                              project.title +
                              (progress !== null ? ', Fortschritt ' + progress + ' %' : '')
                            }
                            style={{ left: position.left + '%', width: position.width + '%' }}
                            {...events}
                          >
                            <span className="lane-fill">
                              <span className="lane-value">
                                {progress === null ? '—' : progress + ' %'}
                              </span>
                              <ProjectPeople project={project} preview={preview} />
                            </span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        {handle}
                        <CompactProjectCard
                          project={project}
                          categoryName={category.name}
                          grouped={groupHeading || embedded}
                          categoryColor={category.color}
                          preview={preview}
                          onClick={open}
                        />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {hovered && !drag && <ProjectTooltip item={hovered} onClose={clearHover} />}
      {request && <MoveDialog request={request} onMove={onMove} onClose={() => setRequest(null)} />}
    </>
  );
}
