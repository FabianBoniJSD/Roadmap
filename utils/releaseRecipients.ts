import type { Prisma, RoadmapAccount } from '@prisma/client';
import prisma from '@/lib/prisma';
import type { AdminSessionPayload } from './apiAuth';
import { getInstanceAdminAccessConfig } from './instanceAccess';

import { releaseAddress } from './releaseMailConfig';

export function personalName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim().normalize('NFC');
  return name.length <= 60 && /^\p{L}[\p{L}\p{M}'’. -]*$/u.test(name) ? name : null;
}

type Account = Pick<RoadmapAccount, 'userKey' | 'email' | 'aliases' | 'givenName'>;

export function accountFromSession(session: AdminSessionPayload): Account | null {
  const user = session.entra;
  if (session.source !== 'entra' || !user) return null;
  const email =
    releaseAddress(user.mail) || releaseAddress(user.upn) || releaseAddress(session.username);
  if (!email) return null;
  const userKey = user.id && user.tenantId ? (user.tenantId + ':' + user.id).toLowerCase() : email;
  const aliases = new Set<string>([email]);
  for (const candidate of [user.upn, user.onPremisesUserPrincipalName, session.username]) {
    const address = releaseAddress(candidate);
    if (address) aliases.add(address);
  }
  if (user.onPremisesDomainName && user.onPremisesSamAccountName) {
    aliases.add((user.onPremisesDomainName + '\\' + user.onPremisesSamAccountName).toLowerCase());
  }
  return { userKey, email, givenName: personalName(user.givenName), aliases: [...aliases] };
}

// Import an already verified session once. Only a fresh Microsoft login can
// replace the current address, so an older tab cannot undo a profile change.
const recorded = new Set<string>();
export async function rememberReleaseAccount(session: AdminSessionPayload, fresh = false) {
  const id = typeof session.jti === 'string' ? session.jti : '';
  if (!fresh && id && recorded.has(id)) return;
  const account = accountFromSession(session);
  if (!account) return;
  try {
    await prisma.roadmapAccount.upsert({
      where: { userKey: account.userKey },
      create: account,
      update: fresh
        ? { email: account.email, givenName: account.givenName, aliases: account.aliases }
        : {},
    });
    if (id) {
      if (recorded.size >= 2000) recorded.clear();
      recorded.add(id);
    }
  } catch {
    // A mail directory outage must never block an otherwise valid login.
    console.warn('[release-mail] Could not synchronise account');
  }
}

export function resolveReleaseRecipients(
  accounts: Account[],
  identifiers: string[],
  disabled: string[] = []
) {
  const blocked = new Set(disabled.map((id) => id.trim().toLowerCase()));
  const recipients = new Map<string, string | null>();
  const known = new Set<string>();
  const missing = new Set<string>();
  for (const account of accounts) {
    const aliases = [account.userKey, account.email, ...account.aliases].map((id) =>
      id.trim().toLowerCase()
    );
    for (const alias of aliases) known.add(alias);
    if (aliases.some((alias) => blocked.has(alias))) continue;
    const address = releaseAddress(account.email);
    if (!address) {
      missing.add(account.userKey);
      continue;
    }
    // A shared mailbox cannot be addressed to just one of its owners.
    recipients.set(address, recipients.has(address) ? null : personalName(account.givenName));
  }
  for (const id of identifiers) {
    const key = id.trim().toLowerCase();
    if (!key || known.has(key) || blocked.has(key)) continue;
    const address = releaseAddress(id);
    if (address) recipients.set(address, null);
    else missing.add(key);
  }
  return {
    recipients: Array.from(recipients, ([recipient, givenName]) => ({ recipient, givenName })),
    unresolved: missing.size,
  };
}

export async function releaseRecipients(db: Prisma.TransactionClient) {
  const [accounts, admins, instances, sessions, authors, voters] = await Promise.all([
    db.roadmapAccount.findMany({
      select: { userKey: true, email: true, aliases: true, givenName: true },
    }),
    db.superAdmin.findMany({ select: { normalizedUsername: true, isActive: true } }),
    db.roadmapInstance.findMany({ select: { settingsJson: true } }),
    db.authSession.findMany({
      where: { revokedAt: null, expiresAt: { gt: new Date() } },
      select: { userKey: true },
      distinct: ['userKey'],
    }),
    // Both keys are populated from requireUserSession, never from feedback content.
    db.feedbackRequest.groupBy({ by: ['createdBy'] }),
    db.feedbackVote.groupBy({ by: ['userKey'] }),
  ]);
  const ids = [...sessions, ...voters].map((row) => row.userKey);
  for (const author of authors) ids.push(author.createdBy);
  const disabled: string[] = [];
  for (const admin of admins) (admin.isActive ? ids : disabled).push(admin.normalizedUsername);
  for (const instance of instances) {
    if (!instance.settingsJson) continue;
    try {
      const { metadata } = JSON.parse(instance.settingsJson);
      ids.push(...(getInstanceAdminAccessConfig(metadata)?.allowedUsers ?? []));
    } catch {
      // Match instance access checks for legacy settings without access metadata.
    }
  }
  return resolveReleaseRecipients(accounts, ids, disabled);
}
