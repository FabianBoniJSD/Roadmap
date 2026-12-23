import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from '@/lib/prisma';
import { withActivityAudit } from '@/utils/auditLog';
import { releaseMailConfig } from '@/utils/releaseMailConfig';
import { renderReleaseMail } from '@/utils/releaseMailTemplate';
import { releaseRecipients } from '@/utils/releaseRecipients';
import { validateRelease, type ReleaseMailPreview } from '@/utils/releaseNotes';
import { requireSuperAdminAccess } from '@/utils/superAdminAccessServer';

async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ReleaseMailPreview | { error: string }>
) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Methode nicht erlaubt.' });
  }
  try {
    await requireSuperAdminAccess(req);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return res.status(401).json({ error: 'Bitte melde dich an.' });
    }
    return res.status(403).json({ error: 'Nur Superadmins können Updates verwalten.' });
  }
  const result = validateRelease(req.body?.entry, true);
  if ('error' in result) return res.status(400).json({ error: result.error });
  try {
    const { recipients, unresolved } = await releaseRecipients(prisma);
    const { html, subject } = renderReleaseMail(result.data, '#', true, 'Anna');
    const mail = releaseMailConfig();
    return res.status(200).json({
      enabled: Boolean(mail),
      from: mail?.from ?? null,
      count: recipients.length,
      unresolved,
      subject,
      html,
    });
  } catch {
    return res.status(503).json({ error: 'Die E-Mail-Vorschau ist momentan nicht verfügbar.' });
  }
}

export const config = { api: { bodyParser: { sizeLimit: '64kb' } } };
export default withActivityAudit(handler);
