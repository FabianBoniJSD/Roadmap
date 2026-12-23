import {
  directoryAccount,
  isPhotoPlaceholder,
  normalizePersonName,
  projectDirectoryLogin,
  projectDirectoryOptions,
} from './projectPhotos';
import { photoAccountPriority } from './photoAccounts';

type Entry = { name: string; userIdentifier?: string; email?: string };
type Candidate = { account: string; email?: string };

export type PhotoProfile = {
  accountName: string;
  path: string | null;
  fullName?: string;
  upn?: string;
  workEmail?: string;
  hidden: boolean;
};

export function directoryMail(value?: string | null): string | undefined {
  const email = value?.trim().toLowerCase();
  return email && /^[^\s@|<>/\\?#]+@[^\s@|<>/\\?#]+$/.test(email) && email.length <= 255
    ? email
    : undefined;
}

// An extra given name in the directory may be absent from the project's
// free-text field. Only accept it if the published work address corroborates
// the two names. Never generate an address from a person's name.
function matchesWorkAddress(name: string, entry: Entry) {
  const [first, last, extra] = name.split(' ');
  const parts = normalizePersonName(entry.name).toLowerCase().split(' ');
  if (!last || extra || parts.length < 3 || parts[0] !== first || parts.at(-1) !== last)
    return false;
  const alias = directoryMail(entry.email)?.split('@')[0];
  const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '');
  const key = first + '.' + last;
  return (
    alias === key ||
    alias === fold(key) ||
    alias ===
      fold(key.replace(/ü/g, 'ue').replace(/ö/g, 'oe').replace(/ä/g, 'ae').replace(/ß/g, 'ss'))
  );
}

// Only compare logins for the same person. Within the preferred group, keep
// an identifiable primary account, otherwise use the first in picker order.
export async function findPhotoAccount(
  person: string,
  search: (name: string) => Promise<Entry[]>,
  profile: (account: string) => Promise<PhotoProfile | null>
): Promise<Candidate | null> {
  const name = normalizePersonName(person);
  if (!name || isPhotoPlaceholder(name) || /[;\r\n]/.test(person)) return null;
  const key = name.toLowerCase();
  const parts = name.split(' ');
  let results = await search(name);
  // The on-premises picker sometimes only indexes "Surname, First name".
  // A shorter search is for discovery only. Verify the full name below.
  if (!results.length && parts.length > 1) {
    results = await search(parts.at(-1) + ', ' + parts[0]);
  }
  if (!results.length) return null;

  const exact = results.filter((row) => normalizePersonName(row.name).toLowerCase() === key);
  if (!exact.length) {
    // Inexact suggestions can include unrelated people. Confirm the account
    // against the full name or its published work address before using it.
    if (results.length >= 20) return null;
    const suggestions = results
      .map((row) => ({ row, priority: photoAccountPriority(projectDirectoryLogin(row)) }))
      .sort((a, b) => b.priority - a.priority);
    for (const { row, priority } of suggestions) {
      const account = directoryAccount(row.userIdentifier, row.email);
      if (!account || !priority) continue;
      const email = directoryMail(row.email);
      const addressMatches = matchesWorkAddress(key, row);
      if (results.length > 1 && !addressMatches) continue;
      const details = await profile(account);
      if (!details || details.hidden) continue;
      if (
        details.fullName?.toLowerCase() === key ||
        (addressMatches && details.workEmail === email)
      )
        return { account, email };
    }
    return null;
  }

  const candidates = new Map<string, Candidate>();
  for (const row of projectDirectoryOptions(exact)) {
    const account = directoryAccount(row.userIdentifier, row.email);
    if (!account) continue;
    const email = directoryMail(row.email);
    const id = account.toLowerCase();
    const existing = candidates.get(id);
    if (!existing) candidates.set(id, { account, email });
    else if (!existing.email && email) existing.email = email;
  }

  const [first] = candidates.values();
  if (!first) return null;
  if (candidates.size === 1) return first;
  // SharePoint returns secondary network accounts as well as mailboxes.
  // Keep using a unique, visible work account when one can be established.
  const mailboxes = [...candidates.values()].filter((row) => row.email);
  if (!mailboxes.length || mailboxes.length > 4) return first;
  if (new Set(mailboxes.map((row) => row.email)).size !== mailboxes.length) return first;
  const profiles = await Promise.all(mailboxes.map((row) => profile(row.account)));
  if (profiles.some((p) => !p)) return first;
  let match: Candidate | null = null;
  for (const [i, record] of profiles.entries()) {
    if (record.hidden || !record.workEmail) continue;
    if (match || record.workEmail !== mailboxes[i].email) return first;
    match = mailboxes[i];
  }
  return match ?? first;
}
