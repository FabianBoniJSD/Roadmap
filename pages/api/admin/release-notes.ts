import type { NextApiRequest, NextApiResponse } from 'next';
import { Prisma, type ReleaseNote } from '@prisma/client';
import prisma from '@/lib/prisma';
import { withActivityAudit } from '@/utils/auditLog';
import { requireSuperAdminAccess } from '@/utils/superAdminAccessServer';
import {
  validateRelease,
  type EditorialEntry,
  type ReleaseMailSummary,
} from '@/utils/releaseNotes';
import { releaseMailConfig } from '@/utils/releaseMailConfig';
import { releaseRecipients } from '@/utils/releaseRecipients';
import { cancelReleaseMail, mailSummaries, wakeReleaseMailQueue } from '@/utils/releaseMailQueue';

type Response =
  { items: EditorialEntry[] } | { item: EditorialEntry } | { deleted: true } | { error: string };

class MailPreviewChanged extends Error {}

function toEntry(row: ReleaseNote, mail?: ReleaseMailSummary): EditorialEntry {
  return {
    id: row.id,
    revision: row.revision,
    firstPublishedAt: row.firstPublishedAt?.toISOString() ?? null,
    mail: mail ?? null,
    title: row.title,
    version: row.version,
    releasedOn: row.releasedOn?.toISOString().slice(0, 10) ?? null,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    added: row.added,
    changed: row.changed,
    fixed: row.fixed,
  };
}

async function editorialEntries(db: Prisma.TransactionClient, rows: ReleaseNote[]) {
  const ids = rows.filter((row) => row.mailSnapshot).map((row) => row.id);
  const summaries = await mailSummaries(db, ids);
  return rows.map((row) => toEntry(row, summaries.get(row.id)));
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
      return res.status(200).json({ items: await editorialEntries(prisma, entries) });
    }
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method || '')) {
      res.setHeader('Allow', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
      return res.status(405).json({ error: 'Methode nicht erlaubt.' });
    }

    const { id, revision, intent, entry, creationKey } = req.body || {};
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
    if (req.method === 'PATCH' && (intent === 'withdraw' || intent === 'retry-mail')) {
      const retry = intent === 'retry-mail';
      if (retry && !releaseMailConfig()) {
        return res.status(409).json({ error: 'Der E-Mail-Versand ist deaktiviert.' });
      }
      const [item] = await prisma.$transaction(async (tx) => {
        const row = await tx.releaseNote.update({
          where: { id, revision, publishedAt: { not: null } },
          data: { ...(retry ? {} : { publishedAt: null }), revision: { increment: 1 } },
        });
        if (retry) {
          await tx.releaseMailDelivery.updateMany({
            where: { releaseId: id, state: 'failed', recipient: { not: null } },
            data: { state: 'queued', attempts: 0, retryAt: new Date() },
          });
        } else {
          await cancelReleaseMail(tx, id);
        }
        return editorialEntries(tx, [row]);
      });
      if (retry) wakeReleaseMailQueue();
      return res.status(200).json({ item });
    }
    const correct = intent === 'correct' && !create;
    if (req.method === 'PATCH' || (!correct && intent !== 'save' && intent !== 'publish')) {
      return res.status(400).json({ error: 'Ungültige Aktion.' });
    }

    const validated = validateRelease(entry, intent !== 'save');
    if ('error' in validated) return res.status(400).json({ error: validated.error });
    if (
      create &&
      creationKey != null &&
      (typeof creationKey !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(creationKey))
    ) {
      return res.status(400).json({ error: 'Ungültige Anfragekennung.' });
    }
    // The film is chosen in the send preview, independently of the public release text.
    const { releasedOn, mailFilm, ...fields } = validated.data;
    const publish = intent === 'publish';
    const [item] = await prisma.$transaction(async (tx) => {
      const previous =
        publish && !create
          ? await tx.releaseNote.findUniqueOrThrow({
              where: { id, revision },
              select: { firstPublishedAt: true },
            })
          : null;
      const first = publish && !previous?.firstPublishedAt;
      const send = first && Boolean(releaseMailConfig());
      const now = new Date();
      const data = {
        ...fields,
        releasedOn: releasedOn ? new Date(releasedOn + 'T00:00:00Z') : null,
        ...(publish ? { publishedAt: now } : {}),
        ...(first ? { firstPublishedAt: now } : {}),
        ...(send ? { mailSnapshot: { ...fields, releasedOn, ...(mailFilm && { mailFilm }) } } : {}),
      };
      const row = create
        ? await tx.releaseNote.create({ data: { ...data, creationKey } })
        : await tx.releaseNote.update({
            where: { id, revision, publishedAt: correct ? { not: null } : null },
            data: { ...data, revision: { increment: 1 } },
          });
      // Freeze the recipients and content in the same transaction as first publication.
      const recipients = send ? (await releaseRecipients(tx)).recipients : [];
      if (
        first &&
        typeof req.body.notify === 'boolean' &&
        req.body.notify !== Boolean(recipients.length)
      ) {
        throw new MailPreviewChanged();
      }
      if (recipients.length) {
        await tx.releaseMailDelivery.createMany({
          data: recipients.map((person) => ({ releaseId: row.id, ...person })),
        });
      }
      return editorialEntries(tx, [row]);
    });
    if (publish && item.mail?.pending) wakeReleaseMailQueue();
    return res.status(create ? 201 : 200).json({ item });
  } catch (error) {
    if (error instanceof MailPreviewChanged) {
      return res
        .status(409)
        .json({ error: 'Die Versandbedingungen haben sich geändert. Öffne die Vorschau erneut.' });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return res
        .status(409)
        .json({ error: 'Dieses Update wurde bereits gespeichert. Lade die Liste neu.' });
    }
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
