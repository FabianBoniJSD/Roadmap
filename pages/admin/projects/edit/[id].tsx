import { ProjectSaveError } from '@/utils/projectForm';
import { adminHome } from '@/utils/adminProjects';
import { useRouter } from 'next/router';
import { getAttachmentMaxBytes } from '@/utils/attachmentDocuments';
import { useEffect, useRef, useState, type FC } from 'react';
import AdminSubpageLayout from '@/components/AdminSubpageLayout';
import JSDoITLoader from '@/components/JSDoITLoader';
import ProjectForm from '@/components/ProjectForm';
import withAdminAuth from '@/components/withAdminAuth';
import { Category, InstanceBadgeOption, Project, TeamMember } from '@/types';
import { buildInstanceAwareUrl } from '@/utils/auth';
import { buildAttachmentDownloadUrl } from '@/utils/attachmentUrls';
import { clientDataService } from '@/utils/clientDataService';
import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import { parseMirroredProjectId } from '@/utils/instanceMirroring';
import {
  buildProjectSaveNoticeQuery,
  countUniqueMirrorTargets,
  hasUnconfirmedAccounts,
} from '@/utils/projectSaveNotice';

type Attachment = {
  DocumentId: string;
  FileName: string;
  ServerRelativeUrl: string;
};

export const getServerSideProps = async () => ({
  props: { attachmentMaxBytes: getAttachmentMaxBytes() },
});

const EditProjectPage: FC<{ attachmentMaxBytes: number }> = ({ attachmentMaxBytes }) => {
  const router = useRouter();
  const home = adminHome(router.query, 'projects');
  const { id } = router.query;
  const instanceQuery = router.query?.[INSTANCE_QUERY_PARAM];
  const instanceSlug = Array.isArray(instanceQuery) ? instanceQuery[0] : instanceQuery || null;

  const [project, setProject] = useState<Project | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [instanceBadgeOptions, setInstanceBadgeOptions] = useState<InstanceBadgeOption[]>([]);
  const [instanceBadgeOptionsError, setInstanceBadgeOptionsError] = useState<string | null>(null);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [currentFileName, setCurrentFileName] = useState('');
  const [selectedFilesLabel, setSelectedFilesLabel] = useState('Keine Datei ausgewählt');

  const uploadAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fetchRequestIdRef = useRef(0);

  const refreshAttachments = async (projectId: string) => {
    try {
      const list = await clientDataService.listAttachments(projectId);
      setAttachments(list);
    } catch (err) {
      console.error('Error refreshing attachments:', err);
      setAttachments([]);
    }
  };

  useEffect(() => {
    const requestId = ++fetchRequestIdRef.current;
    const fetchData = async () => {
      if (!id || typeof id !== 'string') return;
      const mirroredRequest = parseMirroredProjectId(id);

      try {
        setLoading(true);
        setError(null);
        setProject(null);

        const [projectResponse, categoriesResponse, attachmentsData, instancesResponse] =
          await Promise.all([
            fetch(buildInstanceAwareUrl(`/api/projects/${encodeURIComponent(id)}`), {
              headers: { Accept: 'application/json' },
              credentials: 'same-origin',
            }),
            fetch(buildInstanceAwareUrl('/api/categories'), {
              headers: { Accept: 'application/json' },
              credentials: 'same-origin',
            }),
            mirroredRequest ? Promise.resolve([]) : clientDataService.listAttachments(id),
            fetch('/api/instances/slugs', {
              headers: { Accept: 'application/json' },
              credentials: 'same-origin',
            }),
          ]);

        if (!projectResponse.ok || !categoriesResponse.ok) {
          const projectPayload = await projectResponse.json().catch(() => null);
          const categoriesPayload = await categoriesResponse.json().catch(() => null);
          throw new Error(
            projectPayload?.error ||
              categoriesPayload?.error ||
              'Projektdaten konnten nicht geladen werden.'
          );
        }

        const [projectData, categoriesData] = (await Promise.all([
          projectResponse.json(),
          categoriesResponse.json(),
        ])) as [Project | null, Category[]];
        const instancesPayload = await instancesResponse.json().catch(() => null);

        if (requestId !== fetchRequestIdRef.current) return;

        setProject(projectData);
        setCategories(categoriesData);
        const accessibleInstanceSlugs = new Set<string>(
          Array.isArray(instancesPayload?.instances)
            ? instancesPayload.instances
                .map((instance: unknown) =>
                  instance && typeof instance === 'object' && 'slug' in instance
                    ? String(instance.slug).trim().toLowerCase()
                    : ''
                )
                .filter(Boolean)
            : []
        );
        const validBadgeOptions = Array.isArray(instancesPayload?.badgeOptions)
          ? instancesPayload.badgeOptions.filter(
              (instance): instance is InstanceBadgeOption =>
                typeof instance?.slug === 'string' &&
                typeof instance?.displayName === 'string' &&
                typeof instance?.badge === 'string' &&
                instance.badge.trim().length > 0
            )
          : [];
        setInstanceBadgeOptions(
          validBadgeOptions.map((option) => ({
            ...option,
            hasDirectAccess: accessibleInstanceSlugs.has(option.slug.trim().toLowerCase()),
          }))
        );
        setInstanceBadgeOptionsError(
          instancesResponse.ok
            ? null
            : 'Spiegelziele konnten nicht geladen werden. Lade die Seite erneut.'
        );
        setTeamMembers(Array.isArray(projectData?.teamMembers) ? projectData.teamMembers : []);
        setAttachments(attachmentsData);
      } catch {
        if (requestId !== fetchRequestIdRef.current) return;
        setError('Projekt konnte nicht geladen werden. Bitte versuche es erneut.');
      } finally {
        if (requestId !== fetchRequestIdRef.current) return;
        setLoading(false);
      }
    };

    fetchData();
    // Reload project data when the route (instance) changes to avoid mixing instances
  }, [id, router.asPath]);

  const handleCancel = () => {
    void router.push(home);
  };

  const handleFileSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const projectId = project?.id || (typeof id === 'string' ? id : null);
    if (!projectId) return;

    const files = event.target.files ? Array.from(event.target.files) : [];
    if (!files.length) return;

    setSelectedFilesLabel(
      files.length === 1 ? files[0].name : `${files.length} Dateien ausgewählt`
    );

    setUploadError('');
    setUploading(true);

    try {
      for (const file of files) {
        setCurrentFileName(file.name);
        setUploadPct(0);
        const controller = new AbortController();
        uploadAbortRef.current = controller;

        const result = await clientDataService.uploadAttachment(projectId, file, {
          onProgress: (pct) => setUploadPct(pct),
          signal: controller.signal,
          maxBytes: attachmentMaxBytes,
        });

        if (result.ok) {
          await refreshAttachments(projectId);
        } else if (result.aborted) {
          setUploadError('Upload abgebrochen');
          break;
        } else {
          setUploadError(result.error || 'Upload fehlgeschlagen');
        }
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload fehlgeschlagen');
    } finally {
      uploadAbortRef.current = null;
      setCurrentFileName('');
      setUploadPct(0);
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
        setSelectedFilesLabel('Keine Datei ausgewählt');
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    }
  };

  const handleAbortUpload = () => {
    uploadAbortRef.current?.abort();
  };

  const handleDeleteAttachment = async (documentId: string) => {
    const projectId = project?.id || (typeof id === 'string' ? id : null);
    if (!projectId) return;

    const file = attachments.find((item) => item.DocumentId === documentId);
    if (!window.confirm('«' + (file?.FileName || 'Anhang') + '» aus SharePoint löschen?')) return;
    setUploadError('');
    const ok = await clientDataService.deleteAttachment(projectId, documentId);
    if (ok) {
      setAttachments((prev) => prev.filter((item) => item.DocumentId !== documentId));
    } else {
      setUploadError('Anhang konnte nicht gelöscht werden.');
    }
  };

  const handleSubmit = async (updatedProject: Project) => {
    const projectToSave: Project = {
      id: updatedProject.id,
      title: updatedProject.title || '',
      projectType: updatedProject.projectType || 'long',
      category: updatedProject.category || '',
      startQuarter: updatedProject.startQuarter || '',
      endQuarter: updatedProject.endQuarter || '',
      description: updatedProject.description || '',
      status: updatedProject.status || 'planned',
      badges: updatedProject.badges || [],
      projektleitung: updatedProject.projektleitung || '',
      projektleitungIdentifier: updatedProject.projektleitungIdentifier,
      bisher: updatedProject.bisher || '',
      zukunft: updatedProject.zukunft || '',
      fortschritt: typeof updatedProject.fortschritt === 'number' ? updatedProject.fortschritt : 0,
      geplante_umsetzung: updatedProject.geplante_umsetzung || '',
      budget: updatedProject.budget || '',
      startDate: '',
      endDate: '',
      projektphase: updatedProject.projektphase || undefined,
      naechster_meilenstein: updatedProject.naechster_meilenstein || '',
      ProjectFields: [] as string[],
      teamMembers: updatedProject.teamMembers,
      links: updatedProject.links,
    };

    if (updatedProject.startDate) {
      const startDate = new Date(updatedProject.startDate);
      if (!Number.isNaN(startDate.getTime())) {
        projectToSave.startDate = `${startDate.toISOString().split('T')[0]}T00:00:00Z`;
      }
    }

    if (updatedProject.endDate) {
      const endDate = new Date(updatedProject.endDate);
      if (!Number.isNaN(endDate.getTime())) {
        projectToSave.endDate = `${endDate.toISOString().split('T')[0]}T00:00:00Z`;
      }
    }

    const projectFieldsRaw = updatedProject.ProjectFields as unknown;

    if (projectFieldsRaw) {
      if (Array.isArray(projectFieldsRaw)) {
        projectToSave.ProjectFields = projectFieldsRaw.map((field) => String(field));
      } else if (typeof projectFieldsRaw === 'string') {
        const fieldString = projectFieldsRaw;
        if (fieldString.includes(';') || fieldString.includes(',')) {
          projectToSave.ProjectFields = fieldString
            .split(/[;,]/)
            .map((item) => item.trim())
            .filter(Boolean);
        } else {
          projectToSave.ProjectFields = [fieldString];
        }
      } else {
        projectToSave.ProjectFields = [String(projectFieldsRaw)];
      }
    }
    const response = await fetch(
      buildInstanceAwareUrl(`/api/projects/${encodeURIComponent(projectToSave.id)}`),
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        credentials: 'same-origin',
        body: JSON.stringify(projectToSave),
      }
    );

    if (!response.ok) throw new ProjectSaveError(response.status);

    const saved = await response.json().catch(() => null);
    await router.push({
      pathname: '/admin',
      query: buildProjectSaveNoticeQuery(home.query, {
        action: 'updated',
        publishedCount: countUniqueMirrorTargets(saved?.mirrorTargetInstanceSlugs, instanceSlug),
        accountsUnconfirmed: hasUnconfirmedAccounts(projectToSave, saved),
      }),
    });
  };

  const attachmentsSection = () => (
    <section>
      <header className="space-y-1 border-b border-slate-800/60 pb-5">
        <p className="text-sm text-slate-300">
          Hochgeladene und gelöschte Dateien werden sofort in SharePoint geändert. Erlaubt sind PDF,
          Office, Bilder, Text, CSV und ZIP (max. {attachmentMaxBytes / (1024 * 1024)}&nbsp;MB je
          Datei).
        </p>
      </header>

      <div className="mt-6 space-y-5">
        <div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              id="attachment-upload"
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFileSelection}
              disabled={uploading}
              className="sr-only"
            />
            <label
              htmlFor="attachment-upload"
              className={`inline-flex items-center justify-center rounded-full px-5 py-2.5 text-sm font-semibold transition ${
                uploading
                  ? 'cursor-not-allowed bg-slate-800/60 text-slate-400'
                  : 'cursor-pointer bg-slate-800 text-slate-100 hover:bg-slate-700'
              }`}
            >
              Dateien auswählen
            </label>
            <div
              className="flex-1 truncate rounded-2xl border border-slate-800/70 bg-slate-900/60 px-4 py-3 text-sm text-slate-300"
              aria-live="polite"
            >
              {uploading
                ? currentFileName
                  ? `Lädt hoch: ${currentFileName}`
                  : 'Upload läuft …'
                : selectedFilesLabel}
            </div>
          </div>
          {uploading && (
            <div className="mt-3 space-y-2">
              <div className="h-2 rounded-full bg-slate-800/70">
                <div
                  className="h-full rounded-full bg-sky-500 transition-[width]"
                  style={{ width: `${uploadPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="truncate">{currentFileName || 'Upload läuft …'}</span>
                <button
                  type="button"
                  onClick={handleAbortUpload}
                  className="rounded-full border border-slate-700 px-3 py-1 font-semibold text-slate-200 transition hover:border-rose-400 hover:text-rose-100"
                >
                  Abbrechen
                </button>
              </div>
            </div>
          )}
          {uploadError && (
            <p className="mt-2 text-sm text-rose-300" role="alert">
              {uploadError}
            </p>
          )}
        </div>

        <ul className="space-y-2 text-sm text-slate-200">
          {attachments.length === 0 && !uploading && !uploadError && (
            <li className="rounded-2xl border border-slate-800/70 bg-slate-900/70 px-4 py-3 text-slate-400">
              Keine Anhänge vorhanden.
            </li>
          )}
          {attachments.map((attachment) => (
            <li
              key={attachment.DocumentId}
              className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800/70 bg-slate-900/70 px-4 py-3"
            >
              <a
                href={buildAttachmentDownloadUrl(
                  resolvedProjectId || String(id),
                  attachment.DocumentId
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 truncate text-sky-300 transition hover:text-sky-200"
              >
                {attachment.FileName}
              </a>
              <button
                type="button"
                onClick={() => handleDeleteAttachment(attachment.DocumentId)}
                className="rounded-full border border-rose-500/50 px-3 py-1 text-xs font-semibold text-rose-200 transition hover:border-rose-400 hover:text-rose-100"
              >
                Löschen
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );

  const resolvedProjectId = typeof id === 'string' ? (project?.id ?? id) : null;

  return (
    <AdminSubpageLayout
      title="Projekt bearbeiten"
      description={project?.title}
      breadcrumbs={[
        { label: 'Admin', href: home },
        { label: 'Projekte', href: home },
        { label: 'Bearbeiten' },
      ]}
    >
      {loading ? (
        <section className="flex items-center justify-center rounded-3xl border border-slate-800/70 bg-slate-950/70 px-6 py-16 ">
          <JSDoITLoader message="Projekt wird geladen …" />
        </section>
      ) : !project || !id || typeof id !== 'string' ? (
        <section className="flex items-center justify-center rounded-3xl border border-slate-800/70 bg-slate-950/70 px-6 py-16 text-center ">
          <div className="space-y-4">
            <h2 className="text-xl font-semibold text-white">
              {error ? 'Projekt konnte nicht geladen werden' : 'Projekt nicht gefunden'}
            </h2>
            <p className="text-sm text-slate-300">
              {error ||
                'Das gewünschte Projekt konnte nicht geladen werden. Kehre zum Dashboard zurück und wähle ein anderes Projekt aus.'}
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              {error && (
                <button
                  type="button"
                  onClick={() => router.reload()}
                  className="rounded-full bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-400"
                >
                  Erneut versuchen
                </button>
              )}
              <button
                type="button"
                onClick={() => router.push(home)}
                className="rounded-full border border-slate-700 px-5 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-sky-400 hover:text-white"
              >
                Zurück zum Dashboard
              </button>
            </div>
          </div>
        </section>
      ) : project.isReadOnlyMirror ? (
        <section className="rounded-3xl border border-amber-500/30 bg-amber-500/10 px-6 py-8 sm:px-9">
          <div className="space-y-4">
            <h2 className="text-xl font-semibold text-white">Gespiegeltes Projekt</h2>
            <p className="text-sm text-slate-200">
              Dieses Projekt wird aus der Instanz{' '}
              {project.mirrorSourceInstanceName || project.mirrorSourceInstanceSlug || 'Quelle'}{' '}
              gespiegelt und kann hier nur gelesen werden.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() =>
                  router.push({
                    pathname: `/project/${encodeURIComponent(project.id)}`,
                    query: instanceSlug ? { [INSTANCE_QUERY_PARAM]: instanceSlug } : {},
                  })
                }
                className="rounded-full bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-400"
              >
                Projekt ansehen
              </button>
              <button
                type="button"
                onClick={() => router.push(home)}
                className="rounded-full border border-slate-700 px-5 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-sky-400 hover:text-white"
              >
                Zurück zur Übersicht
              </button>
            </div>
          </div>
        </section>
      ) : (
        <ProjectForm
          key={project.id}
          attachments={
            resolvedProjectId && (
              <details>
                <summary>
                  Dokumente und Anhänge <span>{attachments.length}</span>
                </summary>
                {attachmentsSection()}
              </details>
            )
          }
          initialProject={{
            ...project,
            teamMembers: teamMembers.map((member) => ({
              id: member.id,
              name: member.name,
              userIdentifier: member.userIdentifier,
              role: member.role,
              projectId: member.projectId,
            })),
          }}
          categories={categories}
          instanceBadgeOptions={instanceBadgeOptions}
          instanceBadgeOptionsError={instanceBadgeOptionsError}
          instanceSlug={instanceSlug}
          onSubmit={handleSubmit}
          onCancel={handleCancel}
        />
      )}
    </AdminSubpageLayout>
  );
};

export default withAdminAuth(EditProjectPage);
