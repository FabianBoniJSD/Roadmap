import { buildInstanceAwareUrl } from '@/utils/auth';

export const buildAttachmentDownloadUrl = (projectId: string, documentId: string) =>
  buildInstanceAwareUrl(
    `/api/attachments/${encodeURIComponent(projectId)}/download?documentId=${encodeURIComponent(documentId)}`
  );
