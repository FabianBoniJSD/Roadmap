import type { Project, TeamMember } from '@/types';
import { prefixBasePath } from './nextBasePath';
import { photoAccountPriority, preferredPhotoAccounts } from './photoAccounts';

export function normalizePersonName(name: string) {
  const parts = name
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .split(',')
    .map((part) => part.trim());
  return parts.length === 2 ? parts.reverse().join(' ') : parts.join(', ');
}

export function explicitAccount(name: string): string | null {
  const value = name.trim();
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  const mail = value.match(/<([^<>\s@]+@[^<>\s@]+)>$/);
  if (mail) return mail[1];
  if (
    /^(?:i:0(?:#\.[fw]|[a-z\d#]\.t)\|[^\s<>]+|[^\\\s|]+\\[^\\\s|]+|[^\s@|<>]+@[^\s@|<>]+)$/i.test(
      value
    )
  )
    return value;
  return null;
}

export function directoryAccount(...values: unknown[]): string | undefined {
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const account = explicitAccount(raw);
    if (account && account.length <= 255) return account;
  }
  return undefined;
}

// Keep the account selected in the directory. The display name alone may
// identify more than one person. Never persist a client-supplied image URL.
export function normalizeTeamMembers(value: unknown): TeamMember[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((member) => {
    if (!member || typeof member !== 'object') return [];
    const name = typeof member.name === 'string' ? member.name.trim() : '';
    if (!name) return [];
    const role = (typeof member.role === 'string' && member.role.trim()) || 'Teammitglied';
    const identifier = directoryAccount(member.userIdentifier);
    return [
      {
        name,
        role,
        ...(identifier ? { userIdentifier: identifier } : {}),
      },
    ];
  });
}

type DirectoryEntry = { name: string; userIdentifier?: string; email?: string };

// Some directory providers return a short login alongside the work address.
// Rank by that username, but still require a qualified account for the request.
export function projectDirectoryLogin({ userIdentifier, email }: DirectoryEntry) {
  const account = directoryAccount(userIdentifier, email);
  const key = userIdentifier?.trim();
  return account && key && /^[\w.-]+$/.test(key) ? key : account;
}

export function projectDirectoryOptions<T extends DirectoryEntry>(people: T[]) {
  return preferredPhotoAccounts(people, projectDirectoryLogin, (person) =>
    normalizePersonName(person.name).toLowerCase()
  );
}

export function teamPhotoAccount(name: string, people: DirectoryEntry[]) {
  const key = normalizePersonName(name).toLowerCase();
  if (!key || isPhotoPlaceholder(key)) return null;
  const matches = people.filter((person) => normalizePersonName(person.name).toLowerCase() === key);
  const [chosen] = projectDirectoryOptions(matches);
  return chosen ? directoryAccount(chosen.userIdentifier, chosen.email) : null;
}

function leadPhotoAccount(project: Project, name: string, singleLead: boolean) {
  const saved = singleLead ? directoryAccount(project.projektleitungIdentifier) : undefined;
  if (saved && photoAccountPriority(saved)) return saved;
  return teamPhotoAccount(name, project.teamMembers ?? []) ?? undefined;
}

export function isPhotoPlaceholder(value: string) {
  return /^(?:t\.?\s*b\.?\s*d\.?|tba|test|offen|vakant|unbekannt|n\/a|k\.?\s*a\.?|[-–—?]+)$/i.test(
    value.trim()
  );
}

type ProjectPerson = Pick<TeamMember, 'name' | 'imageUrl' | 'userIdentifier' | 'role'> & {
  isLead?: boolean;
};

// The project lead is a text field and may also have a directory entry in the team.
// Keep distinct logins with the same display name, without counting the lead twice.
export function projectPeople(projects: Project[]) {
  const byName = new Map<string, Map<string, ProjectPerson>>();
  function add(person: ProjectPerson) {
    const key = normalizePersonName(person.name).toLowerCase();
    const account = person.userIdentifier?.trim().toLowerCase() || '';
    const entries = byName.get(key) ?? new Map<string, ProjectPerson>();
    if (account) entries.delete('');
    else if (entries.size && !entries.has('')) return;
    const existing = entries.get(account);
    if (!existing) entries.set(account, person);
    else if (!existing.imageUrl && person.imageUrl)
      entries.set(account, { ...existing, imageUrl: person.imageUrl });
    byName.set(key, entries);
  }
  // Split legacy free-text lists for display only. Never apply one stored
  // account or image to all the people in a field.
  const names = (raw?: string) =>
    (raw || '')
      .split(/[;\r\n]+/)
      .map((name) => name.trim())
      .filter(Boolean);
  for (const project of projects) {
    const slug = project.photoInstanceSlug || '';
    const leads = names(project.projektleitung);
    for (const name of leads) {
      const userIdentifier = leadPhotoAccount(project, name, leads.length === 1);
      const imageUrl =
        (leads.length === 1 && project.projektleitungImageUrl) ||
        personPhotoUrl(slug, name, userIdentifier);
      add({ name, role: 'Projektleitung', isLead: true, userIdentifier, imageUrl });
    }
    for (const member of project.teamMembers ?? []) {
      const entries = names(member.name);
      for (const name of entries) {
        add(
          entries.length === 1
            ? {
                ...member,
                name,
                imageUrl: member.imageUrl || personPhotoUrl(slug, name, member.userIdentifier),
              }
            : { name, role: member.role, imageUrl: personPhotoUrl(slug, name) }
        );
      }
    }
  }
  return Array.from(byName.values()).flatMap((entries) => Array.from(entries.values()));
}

// Keep all photos in the viewer's instance, including mirrored projects.
export function personPhotoUrl(slug: string, name: string, userIdentifier?: string) {
  const stored = directoryAccount(userIdentifier);
  const person = photoAccountPriority(stored) ? stored : name?.trim();
  const explicit = person && explicitAccount(person);
  if (
    !slug ||
    !person ||
    person.length > 255 ||
    (explicit && !photoAccountPriority(explicit)) ||
    isPhotoPlaceholder(person) ||
    /[;\r\n]/.test(person)
  )
    return null;
  const query = new URLSearchParams({ person, roadmapInstance: slug });
  return prefixBasePath('/api/user-photo') + '?' + query.toString();
}

export function withProjectPhotos(project: Project, slug: string): Project {
  const lead = project.projektleitung?.trim();
  const matchingAccount = lead ? leadPhotoAccount(project, lead, true) : undefined;
  return {
    ...project,
    photoInstanceSlug: slug,
    projektleitungImageUrl:
      project.projektleitungImageUrl || personPhotoUrl(slug, lead, matchingAccount),
    teamMembers: (project.teamMembers ?? []).map((member) => ({
      ...member,
      imageUrl: member.imageUrl || personPhotoUrl(slug, member.name, member.userIdentifier),
    })),
  };
}
