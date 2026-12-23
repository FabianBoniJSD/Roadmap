import { useState } from 'react';
import { FiDownload } from 'react-icons/fi';
import type { Project } from '@/types';
import { buildInstanceAwareUrl } from '@/utils/auth';
import { buildAttachmentDownloadUrl } from '@/utils/attachmentUrls';
import { findCategoryByAnyValue } from '@/utils/categoryUtils';
import { prefixBasePath } from '@/utils/nextBasePath';
import { downloadProjectPdf } from '@/utils/projectBriefPdf';
import { getSampleCategories, getSampleProjectById } from '@/utils/sampleInstanceData';

async function categoryFor(project: Project, sample: boolean) {
  if (sample) return findCategoryByAnyValue(project.category, getSampleCategories());
  if (!project.category || project.categoryLabel) return undefined;
  try {
    const response = await fetch(buildInstanceAwareUrl('/api/categories'), {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) return findCategoryByAnyValue(project.category, await response.json());
  } catch {
    // Category enrichment is optional. The project itself is already loaded.
  }
}

export default function ProjectBriefButton({
  project,
  preview = false,
  attachments = [],
}: {
  project: Project;
  preview?: boolean;
  attachments?: Array<{ DocumentId: string; FileName: string }>;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function download() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const sample = preview || Boolean(getSampleProjectById(project.id));
      const absolute = (path: string) => new URL(path, window.location.origin).href;
      const projectUrl = sample
        ? undefined
        : absolute(
            buildInstanceAwareUrl(prefixBasePath('/project/' + encodeURIComponent(project.id)))
          );
      const files = attachments.map((file) => ({
        title: file.FileName,
        url: absolute(buildAttachmentDownloadUrl(project.id, file.DocumentId)),
      }));
      const category = await categoryFor(project, sample);
      await downloadProjectPdf({
        project,
        category,
        preview: sample,
        projectUrl,
        attachments: files,
      });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="pill-button project-brief-button"
        disabled={busy}
        aria-busy={busy}
        onClick={download}
      >
        <FiDownload aria-hidden="true" />
        {busy ? 'PDF wird erstellt …' : 'Projektsteckbrief (PDF)'}
      </button>
      {failed && (
        <p className="project-brief-error" role="alert">
          Der Steckbrief konnte nicht erstellt werden. Versuche es erneut.
        </p>
      )}
    </>
  );
}
