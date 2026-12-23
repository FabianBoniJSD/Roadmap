import React, { useMemo, useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import clsx from 'clsx';
import {
  FiArrowUpRight,
  FiDownload,
  FiGrid,
  FiMaximize2,
  FiMinimize2,
  FiSearch,
  FiAlignLeft,
} from 'react-icons/fi';
import { FaGripVertical } from 'react-icons/fa';
import type { Category, Project, ProjectOrderByCategory } from '../types';
import type { ThemeSettings } from '../utils/theme';
import { INSTANCE_QUERY_PARAM } from '../utils/instanceConfig';
import { exportRoadmapToExcel } from '@/utils/roadmapExcelExport';
import {
  currentSlot,
  projectSummary,
  scales,
  timelineSlots,
  type TimelineScale,
} from '@/utils/roadmapTimeline';
import {
  defaultFilters,
  parseRoadmapView,
  roadmapViewQuery,
  type RoadmapView,
} from '@/utils/roadmapView';
import RoadmapYearNavigation from './RoadmapYearNavigation';
import RoadmapIntro from './RoadmapIntro';
import CategorySidebar from './CategorySidebar';
import SearchField from './SearchField';
import RoadmapFilters, { ActiveFilters } from './RoadmapFilters';
import useRoadmapProjects from './useRoadmapProjects';
import ProjectRows from './ProjectRows';
import { PreviewDialog } from './ProjectPreview';
import { ProjectFocus, ProjectStatus, ProjectTeams } from './RoadmapInsights';

interface RoadmapProps {
  initialProjects: Project[];
  initialCategories: Category[];
  initialProjectOrderByCategory: ProjectOrderByCategory;
  initialTheme: ThemeSettings;
  initialIsAdmin: boolean;
  initialInstanceSlug?: string;
  overviewPicker?: React.ReactNode;
  preview?: boolean;
  embedded?: boolean;
}

const Roadmap: React.FC<RoadmapProps> = ({
  initialProjects,
  initialCategories,
  initialProjectOrderByCategory,
  initialTheme,
  initialIsAdmin,
  preview = false,
  embedded = false,
  initialInstanceSlug = '',
  overviewPicker,
}) => {
  const router = useRouter();
  const slug = router.query[INSTANCE_QUERY_PARAM];
  const instanceSlug = initialInstanceSlug || (Array.isArray(slug) ? slug[0] : slug) || '';
  const thisYear = new Date().getFullYear();
  const [view, setView] = useState<RoadmapView>(() =>
    parseRoadmapView(preview ? {} : router.query, thisYear)
  );
  const { year: currentYear, scale, view: mode } = view;
  const [expanded, setExpanded] = useState(false);
  const [previewProject, setPreviewProject] = useState<Project | null>(null);
  const isAdmin = initialIsAdmin && !preview;
  const changed = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const {
    categories,
    availableCategories,
    groups,
    displayedProjects,
    orderedProjects,
    canSortCategories,
    canReorder,
    move,
    saving: savingOrder,
    error: orderError,
  } = useRoadmapProjects({
    initialProjects,
    initialCategories,
    initialProjectOrderByCategory,
    instanceSlug,
    view,
    isAdmin,
  });
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const updateView = (patch: Partial<RoadmapView>) => {
    changed.current = true;
    setView((current) => ({ ...current, ...patch }));
  };

  // Initialise from shared URLs before writing to them. The public example
  // never changes the selected instance or adds search terms to its URL.
  useEffect(() => {
    if (preview || !changed.current || !router.isReady) return;
    changed.current = false;
    const query = roadmapViewQuery(view, thisYear);
    if (instanceSlug) query[INSTANCE_QUERY_PARAM] = instanceSlug;
    void router.replace({ pathname: router.pathname, query }, undefined, {
      shallow: true,
      scroll: false,
    });
  }, [view, thisYear, instanceSlug, preview, router]);

  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [currentYear, scale, mode]);

  const summary = useMemo(
    () => projectSummary(orderedProjects, currentYear),
    [orderedProjects, currentYear]
  );
  const slots = timelineSlots(currentYear, scale);
  const currentPeriod = currentSlot(currentYear, scale, slots.length);

  const handleExcelExport = async () => {
    const projectsToExport = orderedProjects;
    if (projectsToExport.length === 0 || isExporting) return;

    setExportError(null);
    setIsExporting(true);
    try {
      await exportRoadmapToExcel({
        projects: projectsToExport,
        categories,
        year: currentYear,
        instanceSlug,
      });
    } catch (error) {
      console.error('Error exporting roadmap to Excel:', error);
      setExportError('Der Excel-Export konnte nicht erstellt werden. Bitte versuche es erneut.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleProjectClick = (projectId: string) => {
    if (preview) {
      setPreviewProject(orderedProjects.find((p) => p.id === projectId) ?? null);
      return;
    }
    void router.push({
      pathname: '/project/[id]',
      query: {
        id: projectId,
        ...(overviewPicker ? { from: 'overview' } : {}),
        ...roadmapViewQuery(view, thisYear),
        ...(instanceSlug ? { [INSTANCE_QUERY_PARAM]: instanceSlug } : {}),
      },
    });
  };

  const timeline = mode === 'timeline';
  const title = preview || overviewPicker ? 'Projektübersicht' : initialTheme.siteTitle;
  const Heading = embedded ? 'h2' : 'h1';
  const pickCategories = (cats: string[] | null) => updateView({ cats });
  const count = orderedProjects.length;
  const showReset = count !== displayedProjects.length;
  const hasProjects = count > 0;

  return (
    <div
      className="roadmap-dashboard"
      style={{ '--instance-accent': initialTheme.gradientFrom } as React.CSSProperties}
    >
      <div className="dashboard-toolbar">
        <div className="dashboard-title">
          <Heading>{title}</Heading>
          <div className="dashboard-context">
            {overviewPicker}
            <span aria-live="polite">
              {preview && <span>Beispieldaten · </span>}
              {count}
              {showReset ? ' von ' + displayedProjects.length : ''}{' '}
              {displayedProjects.length === 1 ? 'Projekt' : 'Projekte'}
            </span>
          </div>
        </div>
        <div className="dashboard-tools">
          <SearchField value={view.q} onChange={(q) => updateView({ q })} />
          <RoadmapFilters
            projects={displayedProjects}
            categories={availableCategories}
            resultCount={count}
            filters={view}
            onChange={updateView}
          />
          {preview && overviewPicker ? (
            <Link
              className="pill-button is-primary instance-open"
              href={{ pathname: '/roadmap', query: { [INSTANCE_QUERY_PARAM]: instanceSlug } }}
            >
              Zur Roadmap
              <FiArrowUpRight aria-hidden="true" />
            </Link>
          ) : preview ? (
            <Link
              className="pill-button is-primary instance-open"
              href="/instances"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instanz wählen (neuer Tab)"
            >
              Instanz wählen
              <FiArrowUpRight aria-hidden="true" />
            </Link>
          ) : (
            <button
              type="button"
              className="pill-button is-primary export-button"
              onClick={handleExcelExport}
              disabled={!count || isExporting}
              title="Sichtbare Projekte als Excel-Datei exportieren"
            >
              <FiDownload aria-hidden="true" />
              {isExporting ? 'Export läuft …' : 'Excel exportieren'}
            </button>
          )}
        </div>
      </div>
      <ActiveFilters filters={view} onChange={updateView} />
      {exportError && (
        <p className="plan-error" role="alert">
          {exportError}
        </p>
      )}
      {orderError && (
        <p className="plan-error" role="alert">
          {orderError}
        </p>
      )}
      <div
        className={clsx('dashboard-top', {
          'is-expanded': expanded,
          'is-empty': !hasProjects,
          'show-tiles': !timeline,
        })}
      >
        <section
          className="project-plan"
          aria-label={timeline ? 'Projektzeitstrahl' : 'Projektkacheln'}
        >
          <div className="plan-toolbar">
            <RoadmapYearNavigation
              year={currentYear}
              onYearChange={(year) => updateView({ year })}
            />
            {timeline && (
              <div className="plan-scales" role="group" aria-label="Zeiteinheit">
                {(Object.keys(scales) as TimelineScale[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => updateView({ scale: key })}
                    aria-pressed={scale === key}
                  >
                    {scales[key]}
                  </button>
                ))}
              </div>
            )}
            <div className="plan-views" role="group" aria-label="Ansicht">
              <button
                type="button"
                title="Zeitstrahl"
                aria-label="Zeitstrahl"
                onClick={() => updateView({ view: 'timeline' })}
                aria-pressed={timeline}
              >
                <FiAlignLeft />
              </button>
              <button
                type="button"
                title="Kacheln"
                aria-label="Kacheln"
                onClick={() => updateView({ view: 'tiles' })}
                aria-pressed={!timeline}
              >
                <FiGrid />
              </button>
              {timeline && (
                <button
                  type="button"
                  title={expanded ? 'Übersicht anzeigen' : 'Zeitstrahl vergrössern'}
                  aria-label={expanded ? 'Übersicht anzeigen' : 'Zeitstrahl vergrössern'}
                  aria-pressed={expanded}
                  onClick={() => setExpanded((current) => !current)}
                >
                  {expanded ? <FiMinimize2 /> : <FiMaximize2 />}
                </button>
              )}
            </div>
          </div>
          {canReorder && (
            <p role="status" className={savingOrder ? 'reorder-note' : 'sr-only'}>
              {savingOrder
                ? 'Reihenfolge wird gespeichert …'
                : 'Zum Sortieren die Griffe anklicken oder ziehen'}
            </p>
          )}
          {!hasProjects ? (
            <div className="plan-empty">
              <FiSearch aria-hidden="true" />
              <h2>
                {showReset ? 'Keine passenden Projekte' : 'Keine Projekte für ' + currentYear}
              </h2>
              {showReset ? (
                <button
                  type="button"
                  className="pill-button"
                  onClick={() => updateView(defaultFilters)}
                >
                  Alle Filter zurücksetzen
                </button>
              ) : currentYear !== thisYear ? (
                <button
                  type="button"
                  className="pill-button"
                  onClick={() => updateView({ year: thisYear })}
                >
                  Zurück zu {thisYear}
                </button>
              ) : (
                <p>Wähle ein anderes Jahr, um weitere Projekte zu sehen.</p>
              )}
            </div>
          ) : (
            <div
              ref={scrollRef}
              className={clsx('plan-scroll', { 'is-timeline': timeline })}
              data-scale={scale}
              tabIndex={timeline ? 0 : undefined}
              role="region"
              aria-label={'Projekte ' + currentYear}
            >
              <div
                className="plan-canvas"
                style={{ '--slot-count': slots.length } as React.CSSProperties}
              >
                {timeline && (
                  <div className="plan-axis">
                    <span
                      title={
                        canReorder ? 'Zum Sortieren die Griffe anklicken oder ziehen' : undefined
                      }
                    >
                      {canReorder && <FaGripVertical aria-hidden="true" />}
                      {scale === 'weeks' ? 'Kalenderwoche' : 'Projekte'}
                    </span>
                    <div>
                      {slots.map((s, i) => (
                        <span key={s} aria-current={i === currentPeriod ? 'date' : undefined}>
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <ProjectRows
                  groups={groups}
                  year={currentYear}
                  scale={scale}
                  slots={slots.length}
                  canSortCategories={canSortCategories}
                  isAdmin={isAdmin}
                  saving={savingOrder}
                  timeline={timeline}
                  preview={preview}
                  embedded={embedded}
                  onOpen={handleProjectClick}
                  onMove={move}
                />
              </div>
            </div>
          )}
        </section>
        {hasProjects && timeline && !expanded && (
          <>
            <ProjectStatus summary={summary} />
            <ProjectFocus projects={orderedProjects} onOpen={handleProjectClick} />
          </>
        )}
      </div>
      <div className={clsx('dashboard-bottom', { 'is-empty': !hasProjects })}>
        {availableCategories.length > 0 && (
          <CategorySidebar
            categories={availableCategories}
            selected={view.cats}
            onChange={pickCategories}
          />
        )}
        <ProjectTeams
          projects={orderedProjects}
          people={summary.people}
          preview={preview}
          onOpen={handleProjectClick}
        />
      </div>

      {!embedded && <RoadmapIntro />}
      {previewProject && (
        <PreviewDialog project={previewProject} onClose={() => setPreviewProject(null)} />
      )}
    </div>
  );
};

export default Roadmap;
