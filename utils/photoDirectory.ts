import { directoryAccount, isPhotoPlaceholder, normalizePersonName } from './projectPhotos';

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

// Never choose a person by result order or by who happens to have a picture.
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
  if (!results.length || results.length >= 20) return null;

  const exact = results.filter((row) => normalizePersonName(row.name).toLowerCase() === key);
  const candidates = new Map<string, Candidate>();
  for (const row of exact.length ? exact : results) {
    const account = directoryAccount(row.userIdentifier, row.email);
    if (!account) return null;
    const email = directoryMail(row.email);
    const id = account.toLowerCase();
    if (email || !candidates.has(id)) candidates.set(id, { account, email });
  }

  if (!exact.length) {
    if (candidates.size !== 1) return null;
    const [only] = candidates.values();
    const details = await profile(only.account);
    if (!details || details.hidden) return null;
    if (details.fullName?.toLowerCase() === key) return only;
    if (details.workEmail === only.email && matchesWorkAddress(key, results[0])) return only;
    return null;
  }

  if (candidates.size === 1) return candidates.values().next().value;
  // SharePoint returns secondary network accounts as well as mailboxes.
  // Only the primary, visible work account can disambiguate old text fields.
  const mailboxes = [...candidates.values()].filter((row) => row.email);
  if (!mailboxes.length || mailboxes.length > 4) return null;
  if (new Set(mailboxes.map((row) => row.email)).size !== mailboxes.length) return null;
  const profiles = await Promise.all(mailboxes.map((row) => profile(row.account)));
  if (profiles.some((p) => !p)) return null;
  let match: Candidate | null = null;
  for (const [i, record] of profiles.entries()) {
    if (record.hidden || !record.workEmail) continue;
    if (match || record.workEmail !== mailboxes[i].email) return null;
    match = mailboxes[i];
  }
  return match;
}
