import type { IncomingMessage } from 'http';
import type { NextApiRequest } from 'next';
import prisma from '@/lib/prisma';
import type { AdminSessionPayload } from '@/utils/apiAuth';
import { isDbSuperAdminSession } from '@/utils/superAdminAccessServer';
import {
  isReadSessionAllowedForInstance,
  resolveSessionDepartmentAcrossInstances,
} from '@/utils/instanceAccessServer';
import {
  getInstanceConfigFromRequest,
  mapInstanceRecord,
  type PrismaInstanceWithHosts,
} from '@/utils/instanceConfig';
import type { RoadmapInstanceConfig } from '@/types/roadmapInstance';

type ApiRequestLike =
  | Pick<NextApiRequest, 'headers' | 'cookies' | 'query'>
  | (IncomingMessage & {
      cookies?: Record<string, string>;
      query?: Record<string, string | string[]>;
    });

type ForwardedRequestHeaders = { authorization?: string; cookie?: string };

const getForwardedRequestHeaders = (req?: ApiRequestLike | null): ForwardedRequestHeaders => ({
  authorization:
    req && typeof req.headers?.authorization === 'string' ? req.headers.authorization : undefined,
  cookie: req && typeof req.headers?.cookie === 'string' ? req.headers.cookie : undefined,
});

/** Shared by the instance directory and the project overview. */
export async function readableInstanceRecords(
  session: AdminSessionPayload,
  requestHeaders: ForwardedRequestHeaders
): Promise<PrismaInstanceWithHosts[]> {
  const records = await prisma.roadmapInstance.findMany({
    include: { hosts: true },
    orderBy: { displayName: 'asc' },
  });
  if (await isDbSuperAdminSession(session)) return records;

  const resolvedDepartment = await resolveSessionDepartmentAcrossInstances({
    session,
    instanceSlugs: records.map((record) => record.slug),
    requestHeaders,
  });
  const checks = await Promise.all(
    records.map(({ slug }) =>
      isReadSessionAllowedForInstance({
        session,
        instance: { slug },
        requestHeaders,
        knownSuperAdmin: false,
        resolvedDepartment,
        allowSharePointFallback: false,
      }).catch(() => false)
    )
  );
  return records.filter((_, index) => checks[index]);
}

/**
 * Resolves the best instance for a given request + admin session.
 *
 * Goal: avoid SSR flakiness when no instance cookie/query is set yet.
 * - First honor explicit selection (query/cookie/host mapping)
 * - If none, pick the first instance the admin is allowed to access
 */
export async function resolveInstanceForAdminSession(
  req: ApiRequestLike,
  session: AdminSessionPayload
): Promise<RoadmapInstanceConfig | null> {
  const forwardedHeaders = getForwardedRequestHeaders(req);
  // 1) Use explicit request selection when present.
  const explicit = await getInstanceConfigFromRequest(req);
  if (explicit) return explicit;

  // 2) If superadmin, return the first configured instance (stable order).
  const records = (await prisma.roadmapInstance.findMany({
    include: { hosts: true },
    orderBy: { slug: 'asc' },
  })) as PrismaInstanceWithHosts[];

  if (records.length === 0) return null;
  if (await isDbSuperAdminSession(session)) {
    return mapInstanceRecord(records[0]);
  }

  // 3) For scoped admins, pick the first allowed instance.
  for (const record of records) {
    const instance = mapInstanceRecord(record);
    const allowed = await isReadSessionAllowedForInstance({
      session,
      instance,
      requestHeaders: forwardedHeaders,
      knownSuperAdmin: undefined,
      allowSharePointFallback: false,
    });
    if (allowed) return instance;
  }

  return null;
}

/**
 * Returns the first instance the admin is allowed to access.
 * Useful when a user manually selects a forbidden instance via query/cookie.
 */
export async function resolveFirstAllowedInstanceForAdminSession(
  session: AdminSessionPayload,
  req?: ApiRequestLike
): Promise<RoadmapInstanceConfig | null> {
  const forwardedHeaders = getForwardedRequestHeaders(req);
  const records = (await prisma.roadmapInstance.findMany({
    include: { hosts: true },
    orderBy: { slug: 'asc' },
  })) as PrismaInstanceWithHosts[];

  if (records.length === 0) return null;
  if (await isDbSuperAdminSession(session)) {
    return mapInstanceRecord(records[0]);
  }

  for (const record of records) {
    const instance = mapInstanceRecord(record);
    const allowed = await isReadSessionAllowedForInstance({
      session,
      instance,
      requestHeaders: forwardedHeaders,
      knownSuperAdmin: undefined,
      allowSharePointFallback: false,
    });
    if (allowed) return instance;
  }

  return null;
}
