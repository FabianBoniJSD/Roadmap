import { Portrait } from '@/components/ProjectPeople';
import { FiArrowUpRight, FiEdit3, FiFolder, FiSearch, FiTrash2 } from 'react-icons/fi';
import type { Category, Project } from '@/types';
import {
  allProjects,
  categoryUsage,
  filterProjects,
  projectStatus,
  type ProjectFilters,
  type projectRows,
} from '@/utils/adminProjects';
import { UNCATEGORIZED_ID, categoryAccentStyle } from '@/utils/categoryUtils';
import { getIconByName } from '@/utils/reactIcons';
import styles from './Dashboard.module.css';

type Rows = ReturnType<typeof projectRows>;
export type DeleteTarget =
  { kind: 'project'; item: Project } | { kind: 'category'; item: Category };

type ListProps = {
  categories: Category[];
  rows: Rows;
  navigate: (path: string) => void;
  onDelete: (target: DeleteTarget) => void;
};

function CategoryName({ category, text }: { category?: Category; text: string }) {
  const Icon = getIconByName(category?.icon) || FiFolder;
  return (
    <span className={styles.category} style={categoryAccentStyle(category?.color)}>
      <span aria-hidden="true">
        <Icon />
      </span>
      {text}
    </span>
  );
}

function Actions({ name, edit, remove }: { name: string; edit: () => void; remove: () => void }) {
  return (
    <div className={styles.rowActions}>
      <button type="button" onClick={edit} title="Bearbeiten" aria-label={'Bearbeiten · ' + name}>
        <FiEdit3 aria-hidden="true" />
      </button>
      <button type="button" onClick={remove} title="Löschen" aria-label={'Löschen · ' + name}>
        <FiTrash2 aria-hidden="true" />
      </button>
    </div>
  );
}

export function AdminProjects({
  categories,
  rows,
  navigate,
  onDelete,
  filters,
  setFilters,
  categoriesReady,
}: ListProps & {
  filters: ProjectFilters;
  setFilters: (next: ProjectFilters) => void;
  categoriesReady: boolean;
}) {
  const { counts, result } = filterProjects(rows, filters);
  const scopes = [
    { id: 'all', label: 'Alle' },
    { id: 'due', label: 'Termin prüfen' },
    { id: 'mirrors', label: 'Gespiegelt' },
  ] as const;
  const filtered = Boolean(
    filters.search || filters.category || filters.status || filters.scope !== 'all'
  );
  return (
    <>
      <div className={styles.toolbar} role="search" aria-label="Projektliste">
        <label className={styles.search}>
          <FiSearch aria-hidden="true" />
          <input
            type="search"
            aria-label="Projekt oder Leitung suchen"
            placeholder="Projekt oder Leitung suchen"
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
          />
        </label>
        <select
          aria-label="Kategorie filtern"
          disabled={!categoriesReady}
          value={filters.category}
          onChange={(e) => setFilters({ ...filters, category: e.target.value })}
        >
          <option value="">Alle Kategorien</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
          <option value={UNCATEGORIZED_ID}>Ohne Kategorie</option>
        </select>
        <select
          aria-label="Status filtern"
          value={filters.status}
          onChange={(e) => setFilters({ ...filters, status: e.target.value })}
        >
          <option value="">Alle Status</option>
          {Object.entries(projectStatus).map(([value, label]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Sortierung"
          value={filters.sort}
          onChange={(e) =>
            setFilters({ ...filters, sort: e.target.value as ProjectFilters['sort'] })
          }
        >
          <option value="default">Standard</option>
          <option value="name">Name A–Z</option>
          <option value="end">Enddatum</option>
        </select>
      </div>
      <div className={styles.scopeRow}>
        <div className={styles.scopes} role="group" aria-label="Projekte eingrenzen">
          {scopes.map((scope) => (
            <button
              key={scope.id}
              type="button"
              aria-pressed={filters.scope === scope.id}
              title={
                scope.id === 'due'
                  ? 'Offene eigene Projekte mit überschrittenem Enddatum'
                  : undefined
              }
              onClick={() => setFilters({ ...filters, scope: scope.id })}
            >
              {scope.label} <span>{counts[scope.id]}</span>
            </button>
          ))}
        </div>
        <span className="sr-only" role="status">
          {result.length} von {rows.length} Projekten
        </span>
        {filtered && (
          <button className="plain-action" type="button" onClick={() => setFilters(allProjects)}>
            Filter zurücksetzen
          </button>
        )}
      </div>
      {!result.length ? (
        <div className={styles.empty}>
          <h2>{!rows.length ? 'Noch keine Projekte' : 'Keine passenden Projekte'}</h2>
          <p>
            {!rows.length
              ? 'Mit «Neues Projekt» legst du das erste Projekt an.'
              : 'Ändere die Suche oder setze die Filter zurück.'}
          </p>
        </div>
      ) : (
        <table className={styles.projects}>
          <caption className="sr-only">Projekte der aktiven Instanz</caption>
          <thead>
            <tr>
              <th scope="col">Projekt und Leitung</th>
              <th scope="col">Kategorie</th>
              <th scope="col">Status</th>
              <th scope="col">Zeitraum</th>
              <th scope="col">Fortschritt</th>
              <th scope="col">Aktionen</th>
            </tr>
          </thead>
          <tbody>
            {result.map(({ project, category, categoryName, period, due, mirror }) => {
              const id = encodeURIComponent(project.id);
              const name = project.title || 'Projekt ' + project.id;
              const open = () => navigate(mirror ? '/project/' + id : '/admin/projects/edit/' + id);
              const progress = Number.isFinite(project.fortschritt)
                ? Math.min(100, Math.max(0, Math.round(project.fortschritt)))
                : null;
              return (
                <tr key={project.id}>
                  <th scope="row" className={styles.identity}>
                    <button type="button" onClick={open}>
                      {name}
                    </button>
                    <span className={styles.lead}>
                      {project.projektleitung && (
                        <span aria-hidden="true" className={styles.avatar}>
                          <Portrait
                            person={{
                              name: project.projektleitung,
                              imageUrl: project.projektleitungImageUrl,
                            }}
                          />
                        </span>
                      )}
                      {project.projektleitung || 'Leitung offen'}
                    </span>
                  </th>
                  <td className={styles.categoryCell}>
                    <CategoryName
                      category={category}
                      text={categoriesReady || mirror ? categoryName : 'Kategorie offen'}
                    />
                    {mirror && <small>Gespiegelt · Nur lesen</small>}
                  </td>
                  <td className={styles.statusCell}>
                    <span className={styles.status} data-status={project.status}>
                      {projectStatus[project.status] || 'Unbekannt'}
                    </span>
                  </td>
                  <td className={styles.period}>
                    <span>{period[0]}</span> <span>– {period[1]}</span>
                    {due && <strong>Termin prüfen</strong>}
                  </td>
                  <td className={styles.progress} style={categoryAccentStyle(category?.color)}>
                    {progress === null ? (
                      '–'
                    ) : (
                      <>
                        <span>{progress} %</span>
                        <progress aria-label={'Fortschritt · ' + name} max={100} value={progress} />
                      </>
                    )}
                  </td>
                  <td className={styles.actionCell}>
                    {mirror ? (
                      <button
                        type="button"
                        className={styles.details}
                        aria-label={'Details ansehen · ' + name}
                        onClick={open}
                      >
                        Details <FiArrowUpRight aria-hidden="true" />
                      </button>
                    ) : (
                      <Actions
                        name={name}
                        edit={open}
                        remove={() => onDelete({ kind: 'project', item: project })}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

export function AdminCategories({
  categories,
  rows,
  navigate,
  onDelete,
  projectsReady,
  showProjects,
}: ListProps & {
  projectsReady: boolean;
  showProjects: (id: string) => void;
}) {
  if (!categories.length)
    return (
      <div className={styles.empty}>
        <h2>Noch keine Kategorien</h2>
        <p>Mit «Neue Kategorie» legst du den ersten Bereich an.</p>
      </div>
    );
  return (
    <ul className={styles.categories}>
      {categories.map((category) => {
        const usage = categoryUsage(rows, categories, category.id);
        return (
          <li key={category.id}>
            <CategoryName category={category} text={category.name} />
            <div className={styles.usage}>
              {projectsReady ? (
                <button
                  type="button"
                  disabled={!usage.projects}
                  onClick={() => showProjects(category.id)}
                  aria-label={'Projekte in ' + category.name + ' anzeigen'}
                >
                  {usage.projects} {usage.projects === 1 ? 'Projekt' : 'Projekte'}
                  {usage.projects > 0 && <FiArrowUpRight aria-hidden="true" />}
                </button>
              ) : (
                <span>Zuordnung offen</span>
              )}
              {usage.children > 0 && (
                <small>
                  {usage.children} {usage.children === 1 ? 'Unterkategorie' : 'Unterkategorien'}
                </small>
              )}
            </div>
            <Actions
              name={category.name}
              edit={() => navigate('/admin/categories/edit/' + encodeURIComponent(category.id))}
              remove={() => onDelete({ kind: 'category', item: category })}
            />
          </li>
        );
      })}
    </ul>
  );
}
