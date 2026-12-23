import type { Prisma, ReleaseMailDelivery } from '@prisma/client';
import prisma from '@/lib/prisma';
import { releaseAddress, releaseMailConfig, type ReleaseMailConfig } from './releaseMailConfig';
import { releaseMessage } from './releaseMailTemplate';
import { createReleaseTransport, deliveryFailure } from './releaseMailTransport';
import { validateRelease, type ReleaseMailSummary } from './releaseNotes';
import { personalName } from './releaseRecipients';

const delays = [1, 5, 30].map((minutes) => minutes * 60_000);
const clearPersonalData = { recipient: null, givenName: null };

export async function mailSummaries(db: Prisma.TransactionClient, releaseIds: number[]) {
  const summaries = new Map<number, ReleaseMailSummary>();
  if (!releaseIds.length) return summaries;
  for (const id of releaseIds) {
    summaries.set(id, {
      total: 0,
      sent: 0,
      pending: 0,
      retryAt: null,
      failed: 0,
      uncertain: 0,
      cancelled: 0,
    });
  }
  const counts = await db.releaseMailDelivery.groupBy({
    by: ['releaseId', 'state'],
    where: { releaseId: { in: releaseIds } },
    _count: { _all: true },
    _min: { retryAt: true, attempts: true },
  });
  for (const { releaseId, state, _count, _min } of counts) {
    const summary = summaries.get(releaseId);
    summary.total += _count._all;
    summary[state === 'queued' || state === 'sending' ? 'pending' : state] += _count._all;
    if (state === 'queued' && _min.attempts > 0 && _min.retryAt.getTime() > Date.now()) {
      summary.retryAt = _min.retryAt.toISOString();
    }
  }
  return summaries;
}

export async function cancelReleaseMail(db: Prisma.TransactionClient, releaseId: number) {
  await db.releaseMailDelivery.updateMany({
    where: { releaseId, state: { in: ['queued', 'failed'] } },
    data: { state: 'cancelled', ...clearPersonalData },
  });
  // An active SMTP transaction cannot be recalled. Never replay it on republication.
  await db.releaseMailDelivery.updateMany({
    where: { releaseId, state: 'sending' },
    data: { state: 'uncertain', ...clearPersonalData },
  });
}

function failedAttempt(
  attempts: number,
  temporary: boolean
): Prisma.ReleaseMailDeliveryUpdateManyMutationInput {
  const delay = delays[attempts];
  return temporary && delay
    ? { state: 'queued', retryAt: new Date(Date.now() + delay) }
    : { state: 'failed' };
}

type Job = ReleaseMailDelivery & { release: { mailSnapshot: Prisma.JsonValue } };

async function deliver(
  job: Job,
  config: ReleaseMailConfig,
  transport: ReturnType<typeof createReleaseTransport>
) {
  // Compare and claim before touching SMTP, including when two PM2 processes overlap.
  const claimed = await prisma.releaseMailDelivery.updateMany({
    where: {
      id: job.id,
      state: 'queued',
      attempts: job.attempts,
      retryAt: { lte: new Date() },
      release: { publishedAt: { not: null } },
    },
    data: { state: 'sending', attempts: { increment: 1 } },
  });
  if (!claimed.count) return;
  const where = { id: job.id, state: 'sending' as const };
  const recipient = releaseAddress(job.recipient);
  const entry = validateRelease(job.release.mailSnapshot, true, '9999-12-31');
  if (!recipient || 'error' in entry) {
    await prisma.releaseMailDelivery.updateMany({
      where,
      data: { state: 'cancelled', ...clearPersonalData },
    });
    return;
  }
  try {
    await transport.sendMail(
      releaseMessage(entry.data, {
        href: config.url + '?update=' + job.releaseId,
        from: config.from,
        recipient,
        givenName: personalName(job.givenName),
      })
    );
  } catch (error) {
    const result = deliveryFailure(error);
    const data: Prisma.ReleaseMailDeliveryUpdateManyMutationInput =
      result === 'uncertain'
        ? { state: 'uncertain', ...clearPersonalData }
        : failedAttempt(job.attempts, result === 'temporary');
    await prisma.releaseMailDelivery.updateMany({ where, data });
    return;
  }
  // A database outage after the SMTP acknowledgement cannot trigger a replay.
  await prisma.releaseMailDelivery.updateMany({
    where: { id: job.id, state: { in: ['sending', 'uncertain'] } },
    data: { state: 'sent', ...clearPersonalData },
  });
}

async function drain(config: ReleaseMailConfig) {
  const now = new Date();
  await prisma.releaseMailDelivery.updateMany({
    where: { state: 'sending', updatedAt: { lt: new Date(now.getTime() - 10 * 60_000) } },
    data: { state: 'uncertain', ...clearPersonalData },
  });
  const due = {
    state: 'queued' as const,
    retryAt: { lte: now },
    release: { publishedAt: { not: null } },
  };
  const batch = () =>
    prisma.releaseMailDelivery.findMany({
      where: due,
      orderBy: [{ retryAt: 'asc' }, { id: 'asc' }],
      take: 40,
      include: { release: { select: { mailSnapshot: true } } },
    });
  let jobs = await batch();
  if (!jobs.length) return;
  const transport = createReleaseTransport(config);
  try {
    try {
      // If the relay rejects the connection, back off once for the whole queue.
      await transport.verify();
    } catch {
      for (let attempts = delays.length; attempts >= 0; attempts--) {
        await prisma.releaseMailDelivery.updateMany({
          where: { ...due, attempts },
          data: { ...failedAttempt(attempts, true), attempts: { increment: 1 } },
        });
      }
      console.warn(
        '[release-mail] SMTP handshake failed. Pending deliveries deferred or marked failed.'
      );
      return;
    }
    while (jobs.length) {
      for (let i = 0; i < jobs.length; i += 2) {
        await Promise.all(jobs.slice(i, i + 2).map((job) => deliver(job, config, transport)));
      }
      jobs = await batch();
    }
  } finally {
    transport.close();
  }
}

const worker = globalThis as typeof globalThis & {
  releaseMailTimer?: NodeJS.Timeout;
  releaseMailRun?: Promise<void>;
};

export function wakeReleaseMailQueue() {
  const config = releaseMailConfig();
  if (!config || worker.releaseMailRun) return;
  worker.releaseMailRun = drain(config)
    .catch(() =>
      console.warn('[release-mail] Queue processing interrupted. Will resume automatically.')
    )
    .finally(() => {
      worker.releaseMailRun = undefined;
    });
}

export function startReleaseMailWorker() {
  if (!releaseMailConfig() || worker.releaseMailTimer) return;
  worker.releaseMailTimer = setInterval(wakeReleaseMailQueue, 30_000);
  worker.releaseMailTimer.unref();
}
