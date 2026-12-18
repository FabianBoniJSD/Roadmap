import { createHash } from 'node:crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from '@/lib/prisma';
import { requireUserSession } from '@/utils/apiAuth';
import { resolveAuditActor } from '@/utils/auditLog';
import { isDbSuperAdminSession } from '@/utils/superAdminAccessServer';
import type { ReleaseFeed, ReleaseSummary } from '@/utils/releaseNotes';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ReleaseFeed | ReleaseSummary | { error: string }>
) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Methode nicht erlaubt.' });
  }
  const session = await requireUserSession(req).catch(() => null);
  if (!session) return res.status(401).json({ error: 'Bitte melde dich an.' });

  try {
    // Keep separate read markers on shared devices without putting account names in storage.
    const readerKey = createHash('sha256')
      .update('roadmap-release-notes:' + resolveAuditActor(session).actorKey)
      .digest('hex')
      .slice(0, 24);
    const where = { publishedAt: { not: null }, releasedOn: { not: null } };
    if (req.query.latest === '1') {
      const recent = await prisma.releaseNote.findFirst({
        where,
        orderBy: { publishedAt: 'desc' },
        select: { publishedAt: true },
      });
      return res
        .status(200)
        .json({ readerKey, latest: recent?.publishedAt?.toISOString() ?? null });
    }

    const [rows, canManage] = await Promise.all([
      prisma.releaseNote.findMany({
        where,
        orderBy: [{ releasedOn: 'desc' }, { publishedAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          title: true,
          version: true,
          releasedOn: true,
          publishedAt: true,
          added: true,
          changed: true,
          fixed: true,
        },
      }),
      isDbSuperAdminSession(session),
    ]);
    const items = rows.map((row) => ({
      ...row,
      releasedOn: row.releasedOn.toISOString().slice(0, 10),
      publishedAt: row.publishedAt.toISOString(),
    }));
    // A newly published correction to the history can have an earlier rollout date.
    const latest = items.reduce<string | null>(
      (max, item) => (!max || item.publishedAt > max ? item.publishedAt : max),
      null
    );
    return res.status(200).json({ items, latest, readerKey, canManage });
  } catch {
    return res.status(503).json({ error: 'Die Updates sind momentan nicht verfügbar.' });
  }
}
