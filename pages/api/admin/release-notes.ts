import type { NextApiRequest, NextApiResponse } from 'next';
import { Prisma, type ReleaseNote } from '@prisma/client';
import prisma from '@/lib/prisma';
import { withActivityAudit } from '@/utils/auditLog';
import { requireSuperAdminAccess } from '@/utils/superAdminAccessServer';
import { validateRelease, type EditorialEntry } from '@/utils/releaseNotes';

type Response =
  { items: EditorialEntry[] } | { item: EditorialEntry } | { deleted: true } | { error: string };

function toEntry(row: ReleaseNote): EditorialEntry {
  return {
    id: row.id,
    revision: row.revision,
    title: row.title,
    version: row.version,
    releasedOn: row.releasedOn?.toISOString().slice(0, 10) ?? null,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    added: row.added,
    changed: row.changed,
    fixed: row.fixed,
  };
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2147483647;
}

async function handler(req: NextApiRequest, res: NextApiResponse<Response>) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    await requireSuperAdminAccess(req);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return res.status(401).json({ error: 'Bitte melde dich an.' });
    }
    return res.status(403).json({ error: 'Nur Superadmins können Updates verwalten.' });
  }

  try {
    if (req.method === 'GET') {
      const entries = await prisma.releaseNote.findMany({
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      });
      return res.status(200).json({ items: entries.map(toEntry) });
    }
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method || '')) {
      res.setHeader('Allow', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
      return res.status(405).json({ error: 'Methode nicht erlaubt.' });
    }

    const { id, revision, intent, entry } = req.body || {};
    const create = req.method === 'POST';
    if (
      create ? id != null || revision != null : !positiveInteger(id) || !positiveInteger(revision)
    ) {
      return res.status(400).json({ error: 'Ungültige Kennung oder Revision.' });
    }

    // Match revision and publication state in the write itself, including destructive actions.
    if (req.method === 'DELETE') {
      await prisma.releaseNote.delete({ where: { id, revision, publishedAt: null } });
      return res.status(200).json({ deleted: true });
    }
    if (req.method === 'PATCH' && intent === 'withdraw') {
      const row = await prisma.releaseNote.update({
        where: { id, revision, publishedAt: { not: null } },
        data: { publishedAt: null, revision: { increment: 1 } },
      });
      return res.status(200).json({ item: toEntry(row) });
    }
    const correct = intent === 'correct' && !create;
    if (req.method === 'PATCH' || (!correct && intent !== 'save' && intent !== 'publish')) {
      return res.status(400).json({ error: 'Ungültige Aktion.' });
    }

    const validated = validateRelease(entry, intent !== 'save');
    if ('error' in validated) return res.status(400).json({ error: validated.error });
    const { releasedOn, ...fields } = validated.data;
    const data = {
      ...fields,
      releasedOn: releasedOn ? new Date(releasedOn + 'T00:00:00Z') : null,
      // Correcting a typo must not send another new-update notification.
      ...(intent === 'publish' ? { publishedAt: new Date() } : {}),
    };
    const row = create
      ? await prisma.releaseNote.create({ data })
      : await prisma.releaseNote.update({
          where: { id, revision, publishedAt: correct ? { not: null } : null },
          data: { ...data, revision: { increment: 1 } },
        });
    return res.status(create ? 201 : 200).json({ item: toEntry(row) });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return res.status(409).json({
        error:
          'Dieser Eintrag wurde inzwischen geändert. Sichere deinen Text und lade die Liste neu.',
      });
    }
    return res.status(503).json({ error: 'Die Update-Verwaltung ist momentan nicht verfügbar.' });
  }
}

export const config = { api: { bodyParser: { sizeLimit: '64kb' } } };
export default withActivityAudit(handler);
