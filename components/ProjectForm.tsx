import React, { useState } from 'react';
import { Project, Category, InstanceBadgeOption, ProjectLink, TeamMember } from '../types';
import { normalizeAllowedExternalUrl } from '@/utils/safeUrl';
import { projectDay, projectStatus } from '@/utils/adminProjects';
import { directoryAccount, personPhotoUrl } from '@/utils/projectPhotos';
import { Portrait } from './ProjectPeople';
import {
  addDirectoryMember,
  calendarFields,
  projectIssues,
  ProjectSaveError,
} from '@/utils/projectForm';
import SaveBar, { focusField } from './admin/SaveBar';
import { useUnsavedChanges } from './admin/useUnsavedChanges';
import styles from './admin/Editor.module.css';
import { FaTrash, FaPlus, FaCheck } from 'react-icons/fa';
import SharePointUserPicker, { type SharePointUserOption } from './SharePointUserPicker';
import { categoryAccentStyle, normalizeCategoryId } from '@/utils/categoryUtils';
import { getCurrentBrowserInstanceSlug } from '@/utils/auth';
import RichTextEditor from './RichTextEditor';
import {
  buildMirrorTargetGroups,
  removeBadgeCaseInsensitive,
  toggleBadgeCaseInsensitive,
} from '@/utils/projectBadgeUi';
import { normalizeRichTextEditorValue, sanitizeRichTextHtml } from '@/utils/richText';

const uuidv4 = (): string => crypto.randomUUID();

function AccountPreview({
  name,
  identifier,
  slug,
  lead = false,
}: {
  name: string;
  identifier?: string;
  slug?: string | null;
  lead?: boolean;
}) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const account = directoryAccount(identifier);
  const label = account?.replace(/^i:0#\.(?:w\||f\|membership\|)/i, '');
  const imageUrl = slug ? personPhotoUrl(slug, name, account) : null;
  return (
    <div className={styles.account}>
      <span aria-hidden="true">
        <Portrait person={{ name, imageUrl }} onAvailability={setAvailable} />
      </span>
      <div>
        {lead && account ? 'Ausgewähltes Konto' : name}
        <p className={styles.hint}>
          {label || (available ? 'Über den Namen zugeordnet' : 'Ohne Kontoverknüpfung')}
          {available === false &&
            (account ? ' · Kein Foto verfügbar' : ' · Konto über die Suche auswählen')}
        </p>
      </div>
    </div>
  );
}

interface ProjectFormProps {
  initialProject?: Project;
  attachments?: React.ReactNode;
  categories: Category[];
  instanceBadgeOptions?: InstanceBadgeOption[];
  instanceBadgeOptionsError?: string | null;
  instanceSlug?: string | null;
  onSubmit: (project: Project) => void | Promise<void>;
  onCancel: () => void;
}

type ProjectPhase =
  'initialisierung' | 'konzept' | 'realisierung' | 'einführung' | 'einfuehrung' | 'abschluss';

const normalizePhase = (val?: string): ProjectPhase => {
  if (!val) return 'initialisierung';
  const lowered = val.toLowerCase();
  if (lowered === 'einführung') return 'einfuehrung';
  if (lowered === 'einfuehrung') return 'einfuehrung';
  const allowed: ProjectPhase[] = ['initialisierung', 'konzept', 'realisierung', 'abschluss'];
  return allowed.includes(lowered as ProjectPhase) ? (lowered as ProjectPhase) : 'initialisierung';
};

const normalizeBadgeList = (value: unknown): string[] => {
  if (!value) return [];
  if (Array.isArray(value)) {
    return Array.from(new Set(value.map((entry) => String(entry || '').trim()).filter(Boolean)));
  }

  if (typeof value === 'string') {
    return Array.from(
      new Set(
        value
          .split(/[\n,;]+/)
          .map((entry) => entry.trim())
          .filter(Boolean)
      )
    );
  }

  return [];
};
const requiredMark = (
  <span className={styles.required} aria-hidden="true">
    *
  </span>
);

function Problem({ message, field }: { message?: string; field: string }) {
  return message ? (
    <p id={field + '-error'} className={styles.error}>
      {message}
    </p>
  ) : null;
}

const ProjectForm: React.FC<ProjectFormProps> = ({
  initialProject,
  attachments,
  categories,
  instanceBadgeOptions = [],
  instanceBadgeOptionsError = null,
  instanceSlug = null,
  onSubmit,
  onCancel,
}) => {
  // Projekt-Typ
  const [isShortTerm, setIsShortTerm] = useState<boolean>(
    (initialProject?.projectType || 'long') === 'short'
  );

  // Grundlegende Projektdaten
  const [title, setTitle] = useState(initialProject?.title || '');
  const [description, setDescription] = useState(
    normalizeRichTextEditorValue(initialProject?.description || '')
  );
  const [status, setStatus] = useState(initialProject?.status || 'planned');
  const [startDate, setStartDate] = useState(() => projectDay(initialProject?.startDate || ''));
  const [endDate, setEndDate] = useState(() => projectDay(initialProject?.endDate || ''));
  const [selectedCategory, setSelectedCategory] = useState<string>(() =>
    normalizeCategoryId(initialProject?.category || '', categories)
  );
  const [badges, setBadges] = useState<string[]>(() => normalizeBadgeList(initialProject?.badges));
  const [newBadge, setNewBadge] = useState('');

  // Zusätzliche Felder aus dem SharePoint-Schema
  const [projektleitung, setProjektleitung] = useState(initialProject?.projektleitung || '');
  const [leadIdentifier, setLeadIdentifier] = useState(
    initialProject?.projektleitungIdentifier || ''
  );
  const [bisher, setBisher] = useState(normalizeRichTextEditorValue(initialProject?.bisher || ''));
  const [zukunft, setZukunft] = useState(
    normalizeRichTextEditorValue(initialProject?.zukunft || '')
  );
  const [manualProgress, setProgress] = useState(String(initialProject?.fortschritt ?? 0));
  const completed = status === 'completed';
  const progress = completed ? '100' : manualProgress;
  const [geplantUmsetzung, setGeplantUmsetzung] = useState(
    initialProject?.geplante_umsetzung || ''
  );
  const [budget, setBudget] = useState(String(initialProject?.budget ?? ''));
  // Neue Felder: Projektphase & Nächster Meilenstein
  const [projektphase, setProjektphase] = useState<ProjectPhase>(
    normalizePhase(initialProject?.projektphase)
  );
  const [naechsterMeilenstein, setNaechsterMeilenstein] = useState(
    initialProject?.naechster_meilenstein || ''
  );

  const pickerInstanceSlug = instanceSlug?.trim() || getCurrentBrowserInstanceSlug();

  // Teammitglieder
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() => {
    if (!initialProject?.teamMembers) return [];
    const rawMembers = initialProject.teamMembers as (TeamMember | string)[];
    return rawMembers.map((member) =>
      typeof member === 'string'
        ? {
            id: `temp-${uuidv4()}`,
            name: member,
            role: 'Teammitglied',
            projectId: initialProject.id,
          }
        : { ...member, id: member.id || `temp-${uuidv4()}` }
    );
  });

  // Links-Verwaltung
  const [links, setLinks] = useState<ProjectLink[]>(initialProject?.links || []);
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const normalizedLinkUrl = normalizeAllowedExternalUrl(newLinkUrl);

  // Felder-Verwaltung
  const [selectedFields, setSelectedFields] = useState<string[]>(() => {
    if (!initialProject?.ProjectFields) return [];

    // Handle array of strings
    if (Array.isArray(initialProject.ProjectFields)) {
      return initialProject.ProjectFields;
    }

    // Handle string that might be semicolon or comma delimited
    if (typeof initialProject.ProjectFields === 'string') {
      const fieldStr = initialProject.ProjectFields as string;
      if (fieldStr.includes(';') || fieldStr.includes(',')) {
        return fieldStr
          .split(/[;,]/)
          .map((f) => f.trim())
          .filter(Boolean);
      }
      return [fieldStr];
    }

    return [];
  });

  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const basic = {
    title,
    description,
    category: selectedCategory,
    startDate,
    endDate,
    progress,
    isShortTerm,
    projektleitung,
    bisher,
    zukunft,
    geplantUmsetzung,
    budget,
  };
  const { dirty, cancel } = useUnsavedChanges(
    {
      ...basic,
      status,
      leadIdentifier,
      projektphase,
      naechsterMeilenstein,
      teamMembers,
      links,
      selectedFields,
      badges,
      newLinkTitle,
      newLinkUrl,
      newBadge,
    },
    isSubmitting,
    onCancel
  );

  const issues = projectIssues(basic, categories);
  if (newLinkTitle.trim() || newLinkUrl.trim())
    issues['link-title'] = 'Füge den Link hinzu oder leere die Eingabefelder.';
  if (newBadge.trim()) issues['new-project-badge'] = 'Füge das Badge hinzu oder leere das Feld.';
  const errors: Record<string, string> = attempted ? issues : {};
  const feedback = (id: string) => ({
    'aria-invalid': Boolean(errors[id]),
    'aria-describedby': errors[id] ? id + '-error' : undefined,
  });
  const handleAddTeamMember = (user: SharePointUserOption) => {
    const id = 'temp-' + uuidv4();
    setTeamMembers((members) => addDirectoryMember(members, user, initialProject?.id || '', id));
  };
  const handleRemoveTeamMember = (memberId: string) => {
    setTeamMembers((prevMembers) => prevMembers.filter((member) => member.id !== memberId));
  };

  const addBadge = () => {
    const normalized = newBadge.trim();
    if (!normalized) return;

    setBadges((prev) => {
      const exists = prev.some((badge) => badge.toLowerCase() === normalized.toLowerCase());
      return exists ? prev : [...prev, normalized];
    });
    setNewBadge('');
  };

  const removeBadge = (badgeToRemove: string) => {
    setBadges((prev) => removeBadgeCaseInsensitive(prev, badgeToRemove));
  };

  const toggleBadge = (badgeToToggle: string) => {
    setBadges((prev) => toggleBadgeCaseInsensitive(prev, badgeToToggle));
  };
  // Feld umschalten
  const toggleField = (fieldValue: string) => {
    setSelectedFields((prev) => {
      if (prev.includes(fieldValue)) {
        return prev.filter((name) => name !== fieldValue);
      } else {
        return [...prev, fieldValue];
      }
    });
  };

  // Link hinzufügen
  const addLink = () => {
    if (newLinkTitle.trim() && normalizedLinkUrl) {
      const newLink: ProjectLink = {
        id: uuidv4(),
        title: newLinkTitle.trim(),
        url: normalizedLinkUrl,
      };

      setLinks([...links, newLink]);
      setNewLinkTitle('');
      setNewLinkUrl('');
    }
  };

  // Link entfernen
  const removeLink = (linkId: string) => {
    setLinks(links.filter((link) => link.id !== linkId));
  };
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setFailure('');
    setAttempted(true);
    const first = Object.keys(issues)[0];
    if (first) {
      requestAnimationFrame(() => focusField(first));
      return;
    }

    const start = calendarFields(startDate);
    const end = calendarFields(endDate);
    setIsSubmitting(true);
    try {
      await onSubmit({
        id: initialProject?.id || '',
        title: title.trim(),
        description: sanitizeRichTextHtml(description),
        status,
        projectType: isShortTerm ? 'short' : 'long',
        category: selectedCategory,
        startQuarter: start.quarter,
        endQuarter: end.quarter,
        startDate: start.date,
        endDate: end.date,
        projektleitung: projektleitung.trim(),
        projektleitungIdentifier: leadIdentifier,
        badges,
        bisher: sanitizeRichTextHtml(bisher),
        zukunft: sanitizeRichTextHtml(zukunft),
        fortschritt: Number(progress),
        geplante_umsetzung: geplantUmsetzung,
        budget: budget.trim(),
        projektphase,
        naechster_meilenstein: naechsterMeilenstein,
        teamMembers,
        links,
        ProjectFields: selectedFields,
      });
    } catch (error) {
      const hint =
        error instanceof ProjectSaveError ? error.message : 'Deine Eingaben bleiben erhalten.';
      setFailure('Speichern fehlgeschlagen. ' + hint);
    } finally {
      setIsSubmitting(false);
    }
  };
  const availableFields = [
    { id: 'process', name: 'Prozess' },
    { id: 'technology', name: 'Technologie' },
    { id: 'service', name: 'Dienstleistung' },
    { id: 'data', name: 'Daten' },
    { id: 'security', name: 'Sicherheit' },
    { id: 'infrastructure', name: 'Infrastruktur' },
  ];

  const mirrorTargetGroups = buildMirrorTargetGroups(instanceBadgeOptions, pickerInstanceSlug);
  const mirrorTargetByBadge = new Map(
    mirrorTargetGroups.map((group) => [group.badge.toLowerCase(), group])
  );
  const richField = (
    id: string,
    label: string,
    value: string,
    onChange: (text: string) => void,
    placeholder: string,
    required: boolean
  ) => (
    <div>
      <label htmlFor={id}>
        {label} {required && requiredMark}
      </label>
      <RichTextEditor
        id={id}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        error={Boolean(errors[id])}
      />
      <Problem message={errors[id]} field={id} />
    </div>
  );

  const planning = (
    <div className={styles.grid}>
      <div className={styles.wide}>
        <div className={styles.grid}>
          <div>
            <label htmlFor="projektleitung">Projektleitung {!isShortTerm && requiredMark}</label>
            <input
              id="projektleitung"
              value={projektleitung}
              required={!isShortTerm}
              {...feedback('projektleitung')}
              placeholder="Vor- und Nachname"
              onChange={(event) => {
                setProjektleitung(event.target.value);
                setLeadIdentifier('');
              }}
            />
            <Problem message={errors.projektleitung} field="projektleitung" />
          </div>
          <div>
            <span className={styles.fieldName}>SharePoint-Konto</span>
            <SharePointUserPicker
              projectAccounts
              instanceSlug={pickerInstanceSlug}
              placeholder="Projektleitung suchen …"
              onSelect={(person) => {
                setProjektleitung(person.displayName || person.label);
                setLeadIdentifier(
                  directoryAccount(person.loginName, person.email, person.value) || ''
                );
              }}
            />
          </div>
        </div>
        <div role="status">
          {leadIdentifier ||
          (projektleitung.trim() && projektleitung === initialProject?.projektleitung) ? (
            <AccountPreview
              key={leadIdentifier}
              lead
              name={projektleitung}
              identifier={leadIdentifier}
              slug={pickerInstanceSlug}
            />
          ) : (
            <p className={styles.hint}>
              Wähle das passende Konto über die Suche. Bei mehreren Konten für denselben Namen
              bevorzugt die Roadmap Benutzernamen, die mit «sp» beginnen.
            </p>
          )}
        </div>
      </div>
      <div>
        <label htmlFor="budget">Budget in CHF {!isShortTerm && requiredMark}</label>
        <input
          id="budget"
          inputMode="numeric"
          value={budget}
          onChange={(event) => setBudget(event.target.value)}
          required={!isShortTerm}
          {...feedback('budget')}
        />
        <Problem field="budget" message={errors.budget} />
      </div>
      <div>
        <label htmlFor="projektphase">Projektphase</label>
        <select
          id="projektphase"
          value={projektphase}
          onChange={(event) => setProjektphase(normalizePhase(event.target.value))}
        >
          <option value="initialisierung">Initialisierung</option>
          <option value="konzept">Konzept</option>
          <option value="realisierung">Realisierung</option>
          <option value="einfuehrung">Einführung</option>
          <option value="abschluss">Abschluss</option>
        </select>
      </div>
      {richField('bisher', 'Bisher', bisher, setBisher, 'Was wurde bisher erreicht?', !isShortTerm)}
      {richField(
        'zukunft',
        'In Zukunft',
        zukunft,
        setZukunft,
        'Was ist als Nächstes geplant?',
        !isShortTerm
      )}
      <div className={styles.wide}>
        <label htmlFor="geplantUmsetzung">Geplante Umsetzung {!isShortTerm && requiredMark}</label>
        <textarea
          id="geplantUmsetzung"
          value={geplantUmsetzung}
          onChange={(event) => setGeplantUmsetzung(event.target.value)}
          rows={3}
          required={!isShortTerm}
          {...feedback('geplantUmsetzung')}
        />
        <Problem field="geplantUmsetzung" message={errors.geplantUmsetzung} />
      </div>
      <div className={styles.wide}>
        <label htmlFor="naechsterMeilenstein">Nächster Meilenstein</label>
        <input
          id="naechsterMeilenstein"
          value={naechsterMeilenstein}
          onChange={(event) => setNaechsterMeilenstein(event.target.value)}
        />
      </div>
    </div>
  );

  const selectedTargets = badges.flatMap(
    (badge) => mirrorTargetByBadge.get(badge.toLowerCase())?.targets || []
  );

  return (
    <form
      className={styles.form}
      onSubmit={handleSubmit}
      noValidate
      onChange={() => {
        if (failure) setFailure('');
      }}
    >
      <fieldset disabled={isSubmitting} className={styles.content}>
        <div className={styles.kind}>
          <div>
            <h2>Projektdaten</h2>
            <p className={styles.hint}>
              {isShortTerm
                ? 'Für Kurzzeitprojekte genügen die Basisangaben.'
                : 'Für Langzeitprojekte ist auch die Planung erforderlich.'}{' '}
              * Pflichtfeld
            </p>
          </div>
          <div role="group" aria-label="Projektart" className={styles.segment}>
            <button type="button" aria-pressed={!isShortTerm} onClick={() => setIsShortTerm(false)}>
              Langzeit
            </button>
            <button type="button" aria-pressed={isShortTerm} onClick={() => setIsShortTerm(true)}>
              Kurzzeit
            </button>
          </div>
        </div>
        <div className={styles.grid}>
          <div className={styles.wide}>
            <label htmlFor="title">Titel {requiredMark}</label>
            <input
              id="title"
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
              {...feedback('title')}
            />
            <Problem message={errors.title} field="title" />
          </div>
          <div className={styles.wide}>
            {richField(
              'description',
              'Beschreibung',
              description,
              setDescription,
              'Worum geht es in diesem Projekt?',
              true
            )}
          </div>
          <fieldset id="category" tabIndex={-1} className={styles.wide} {...feedback('category')}>
            <legend>Kategorie {requiredMark}</legend>
            <div className={styles.categories}>
              {categories.map((category) => (
                <label key={category.id} style={categoryAccentStyle(category.color)}>
                  <input
                    type="radio"
                    name="category"
                    value={category.id}
                    checked={selectedCategory === category.id}
                    onChange={() => setSelectedCategory(category.id)}
                    required
                  />
                  <span>{category.name}</span>
                </label>
              ))}
              {!categories.length && (
                <span className={styles.hint}>Erstelle zuerst eine Kategorie im Adminbereich.</span>
              )}
            </div>
            <Problem message={errors.category} field="category" />
          </fieldset>
          <div>
            <label htmlFor="startDate">Startdatum {requiredMark}</label>
            <input
              id="startDate"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              required
              {...feedback('startDate')}
            />
            <Problem message={errors.startDate} field="startDate" />
          </div>
          <div>
            <label htmlFor="endDate">Enddatum {requiredMark}</label>
            <input
              id="endDate"
              type="date"
              min={startDate || undefined}
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              required
              {...feedback('endDate')}
            />
            <Problem message={errors.endDate} field="endDate" />
          </div>
          <div>
            <label htmlFor="status">Status {requiredMark}</label>
            <select
              id="status"
              value={status}
              onChange={(event) => setStatus(event.target.value as Project['status'])}
              required
            >
              {Object.entries(projectStatus).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="fortschritt">Fortschritt in % {requiredMark}</label>
            <input
              id="fortschritt"
              type="number"
              min={0}
              max={100}
              step="any"
              required={!completed}
              readOnly={completed}
              value={progress}
              onChange={(event) => setProgress(event.target.value)}
              {...feedback('fortschritt')}
              aria-describedby={
                completed ? 'progress-note' : feedback('fortschritt')['aria-describedby']
              }
            />
            {completed && (
              <p id="progress-note" className={styles.hint}>
                Abgeschlossene Projekte haben automatisch 100 % Fortschritt.
              </p>
            )}
            <Problem message={errors.fortschritt} field="fortschritt" />
          </div>
        </div>

        {isShortTerm ? (
          <details>
            <summary>
              Planung und Projektleitung <span>Optional</span>
            </summary>
            {planning}
          </details>
        ) : (
          <section>
            <h2>Planung und Projektleitung</h2>
            {planning}
          </section>
        )}
        <details>
          <summary>
            Sichtbarkeit und Badges{' '}
            <span>
              {selectedTargets.length
                ? selectedTargets.map((target) => target.displayName).join(', ')
                : instanceBadgeOptionsError
                  ? 'Ziele prüfen'
                  : badges.length || 'Optional'}
            </span>
          </summary>
          <div className={styles.stack}>
            <div>
              <h3>In anderen Roadmaps anzeigen</h3>
              <p className={styles.hint}>
                Das Projekt erscheint nach dem Speichern schreibgeschützt in den ausgewählten
                Roadmaps. Die Auswahl gibt dir keinen direkten Zugriff auf diese Roadmaps.
              </p>
              <div className={styles.chips}>
                {mirrorTargetGroups.map(({ badge, targets }) => {
                  const selected = badges.some(
                    (value) => value.toLowerCase() === badge.toLowerCase()
                  );
                  return (
                    <button
                      key={badge}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleBadge(badge)}
                    >
                      {selected && <FaCheck aria-hidden="true" />}{' '}
                      {targets.map((target) => target.displayName).join(', ')}
                      {targets.some((target) => target.hasDirectAccess === false) &&
                        ' · kein Direktzugriff'}
                    </button>
                  );
                })}
                {!mirrorTargetGroups.length &&
                  (instanceBadgeOptionsError ? (
                    <p className={styles.error} role="alert">
                      {instanceBadgeOptionsError}
                    </p>
                  ) : (
                    <p className={styles.hint}>
                      Es sind keine anderen Roadmaps als Spiegelziel konfiguriert.
                    </p>
                  ))}
              </div>
            </div>
            <div>
              <label htmlFor="new-project-badge">Neues Badge</label>
              <div className={styles.append}>
                <input
                  id="new-project-badge"
                  value={newBadge}
                  placeholder="z. B. Pilot, Priorität oder KI"
                  onChange={(event) => setNewBadge(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ',') {
                      event.preventDefault();
                      addBadge();
                    }
                  }}
                  {...feedback('new-project-badge')}
                />
                <button
                  type="button"
                  onClick={addBadge}
                  disabled={!newBadge.trim()}
                  aria-label="Badge hinzufügen"
                >
                  <FaPlus aria-hidden="true" />
                </button>
              </div>
              <Problem message={errors['new-project-badge']} field="new-project-badge" />
              <p className={styles.hint}>
                Badges sind auf Projektkacheln sichtbar und stehen als Filter zur Verfügung.
              </p>
            </div>
            {badges.length > 0 && (
              <div className={styles.chips}>
                {badges.map((badge) => (
                  <button
                    key={badge}
                    type="button"
                    onClick={() => removeBadge(badge)}
                    aria-label={badge + ' entfernen'}
                  >
                    {badge} <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </details>

        <details>
          <summary>
            Team-Mitglieder <span>{teamMembers.length || 'Optional'}</span>
          </summary>
          <div className={styles.stack}>
            <SharePointUserPicker
              projectAccounts
              instanceSlug={pickerInstanceSlug}
              placeholder="Teammitglied suchen …"
              onSelect={handleAddTeamMember}
              emptyMessage="Keine passenden SharePoint-Benutzer gefunden."
            />
            <ul className={styles.rows}>
              {teamMembers.map((member) => (
                <li key={member.id}>
                  <AccountPreview
                    key={member.userIdentifier}
                    name={member.name}
                    identifier={member.userIdentifier}
                    slug={pickerInstanceSlug}
                  />
                  <div className={styles.append}>
                    <select
                      aria-label={'Rolle von ' + member.name}
                      value={member.role || 'Teammitglied'}
                      onChange={(event) => {
                        const role = event.target.value;
                        setTeamMembers((previous) =>
                          previous.map((item) => (item.id === member.id ? { ...item, role } : item))
                        );
                      }}
                    >
                      <option value="Teammitglied">Teammitglied</option>
                      <option value="Projektleiter">Projektleiter</option>
                      <option value="Fachexperte">Fachexperte</option>
                      <option value="Stakeholder">Stakeholder</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => member.id && handleRemoveTeamMember(member.id)}
                      aria-label={member.name + ' aus dem Team entfernen'}
                    >
                      <FaTrash aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </details>
        <details>
          <summary>
            Felder <span>{selectedFields.length || 'Optional'}</span>
          </summary>
          <div className={styles.grid}>
            {availableFields.map((field) => (
              <label key={field.id} className={styles.check}>
                <input
                  id={'field-' + field.id}
                  type="checkbox"
                  checked={selectedFields.includes(field.name)}
                  onChange={() => toggleField(field.name)}
                />
                <span>{field.name}</span>
              </label>
            ))}
          </div>
        </details>
        <details>
          <summary>
            Referenz-Links <span>{links.length || 'Optional'}</span>
          </summary>
          <div className={styles.stack}>
            <ul className={styles.rows}>
              {links.map((link) => (
                <li key={link.id}>
                  <div>
                    {link.title}
                    <br />
                    <a target="_blank" rel="noopener noreferrer" href={link.url}>
                      {link.url}
                    </a>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeLink(link.id)}
                    aria-label={link.title + ' entfernen'}
                  >
                    <FaTrash aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <div className={styles.grid}>
              <div>
                <label htmlFor="link-title">Link-Titel</label>
                <input
                  id="link-title"
                  value={newLinkTitle}
                  onChange={(event) => setNewLinkTitle(event.target.value)}
                  {...feedback('link-title')}
                />
              </div>
              <div>
                <label htmlFor="link-url">Zieladresse</label>
                <div className={styles.append}>
                  <input
                    id="link-url"
                    type="url"
                    value={newLinkUrl}
                    onChange={(event) => setNewLinkUrl(event.target.value)}
                    placeholder="https://…"
                  />
                  <button
                    type="button"
                    onClick={addLink}
                    disabled={!newLinkTitle.trim() || !normalizedLinkUrl}
                    aria-label="Link hinzufügen"
                  >
                    <FaPlus aria-hidden="true" />
                  </button>
                </div>
                {newLinkUrl.trim() && !normalizedLinkUrl && (
                  <p className={styles.error}>
                    Bitte eine gültige Adresse mit https://, http:// oder mailto: eingeben.
                  </p>
                )}
              </div>
            </div>
            <Problem message={errors['link-title']} field="link-title" />
          </div>
        </details>
        {attachments}
      </fieldset>
      <SaveBar
        dirty={dirty}
        saving={isSubmitting}
        label={initialProject ? 'Aktualisieren' : 'Erstellen'}
        cancel={cancel}
        issues={issues}
        failure={failure}
      />
    </form>
  );
};
export default ProjectForm;
