import type { Project, TeamMember } from '@/types';
import { prefixBasePath } from './nextBasePath';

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

export function uniquePhotoAccount(name: string, people: DirectoryEntry[]) {
  const key = normalizePersonName(name).toLowerCase();
  const matches = new Map<string, string>();
  for (const person of people) {
    if (normalizePersonName(person.name).toLowerCase() !== key) continue;
    const account = directoryAccount(person.userIdentifier, person.email);
    if (!account) return null;
    matches.set(account.toLowerCase(), account);
  }
  return matches.size === 1 ? Array.from(matches.values())[0] : null;
}

type ProjectPerson = Pick<TeamMember, 'name' | 'imageUrl' | 'userIdentifier'>;

// The project lead is a text field and may also have a directory entry in the team.
// Keep distinct logins with the same display name, without counting the lead twice.
export function projectPeople(projects: Project[]) {
  const byName = new Map<string, Map<string, ProjectPerson>>();
  function add(person: ProjectPerson) {
    if (!person.name?.trim()) return;
    const key = normalizePersonName(person.name).toLowerCase();
    const account = person.userIdentifier?.trim().toLowerCase() || '';
    const entries = byName.get(key) ?? new Map<string, ProjectPerson>();
    if (account) entries.delete('');
    else if (entries.size && !entries.has('')) return;
    if (!entries.get(account)?.imageUrl) entries.set(account, person);
    byName.set(key, entries);
  }
  for (const project of projects) {
    add({
      name: project.projektleitung,
      userIdentifier: directoryAccount(project.projektleitungIdentifier),
      imageUrl: project.projektleitungImageUrl,
    });
    project.teamMembers?.forEach(add);
  }
  return Array.from(byName.values()).flatMap((entries) => Array.from(entries.values()));
}

// Keep all photos in the viewer's instance, including mirrored projects.
export function personPhotoUrl(slug: string, name: string, userIdentifier?: string) {
  const person = directoryAccount(userIdentifier) || name?.trim();
  if (!slug || !person) return null;
  const query = new URLSearchParams({ person, roadmapInstance: slug });
  return prefixBasePath('/api/user-photo') + '?' + query.toString();
}

export function withProjectPhotos(project: Project, slug: string): Project {
  const lead = project.projektleitung?.trim();
  const matchingAccount =
    lead &&
    (directoryAccount(project.projektleitungIdentifier) ||
      uniquePhotoAccount(lead, project.teamMembers ?? []));
  return {
    ...project,
    projektleitungImageUrl:
      project.projektleitungImageUrl || personPhotoUrl(slug, lead, matchingAccount || undefined),
    teamMembers: (project.teamMembers ?? []).map((member) => ({
      ...member,
      imageUrl: member.imageUrl || personPhotoUrl(slug, member.name, member.userIdentifier),
    })),
  };
}
