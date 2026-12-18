import type { Category, TeamMember } from '@/types';
import { directoryAccount } from './projectPhotos';
import { getRichTextPlainText } from './richText';

export class ProjectSaveError extends Error {
  constructor(status: number) {
    const messages: Record<number, string> = {
      400: 'Prüfe die Angaben und Links.',
      401: 'Deine Sitzung ist abgelaufen.',
      403: 'Die Schreibberechtigung fehlt.',
    };
    super(messages[status] || 'Deine Eingaben bleiben erhalten.');
  }
}

export function calendarFields(day: string) {
  // Native date inputs already give us the desired calendar day. Converting
  // local midnight to UTC first would shift Swiss dates backwards a day.
  const [year, month] = day.split('-');
  return {
    date: day ? day + 'T00:00:00Z' : '',
    quarter: day ? 'Q' + Math.ceil(Number(month) / 3) + ' ' + year : '',
  };
}

export function projectIssues(
  values: {
    title: string;
    description: string;
    category: string;
    startDate: string;
    endDate: string;
    progress: string;
    isShortTerm: boolean;
    projektleitung: string;
    bisher: string;
    zukunft: string;
    geplantUmsetzung: string;
    budget: string;
  },
  categories: Category[]
) {
  const issues: Record<string, string> = {};
  if (!values.title.trim()) issues.title = 'Gib einen Titel ein.';
  if (!getRichTextPlainText(values.description)) issues.description = 'Beschreibe das Projekt.';
  if (!categories.some((category) => category.id === values.category))
    issues.category = 'Wähle eine Kategorie.';
  if (!values.startDate) issues.startDate = 'Wähle das Startdatum.';
  if (!values.endDate) issues.endDate = 'Wähle das Enddatum.';
  else if (values.startDate > values.endDate)
    issues.endDate = 'Das Enddatum liegt vor dem Startdatum.';
  const progress = Number(values.progress);
  if (!values.progress.trim() || !Number.isFinite(progress) || progress < 0 || progress > 100)
    issues.fortschritt = 'Gib einen Fortschritt zwischen 0 und 100 % ein.';
  if (!values.isShortTerm && !values.projektleitung.trim())
    issues.projektleitung = 'Gib die Projektleitung an.';
  const budget = String(values.budget).trim();
  if (!values.isShortTerm && !budget) issues.budget = 'Gib ein Budget an.';
  else if (budget && !/^\d+$/.test(budget)) issues.budget = 'Gib das Budget in ganzen Franken ein.';
  if (!values.isShortTerm) {
    if (!getRichTextPlainText(values.bisher)) issues.bisher = 'Was wurde bisher erreicht?';
    if (!getRichTextPlainText(values.zukunft)) issues.zukunft = 'Was ist als Nächstes geplant?';
    if (!values.geplantUmsetzung.trim())
      issues.geplantUmsetzung = 'Beschreibe die geplante Umsetzung.';
  }
  return issues;
}

type DirectoryPerson = {
  loginName: string | null;
  email: string | null;
  value: string;
  displayName: string;
  label: string;
};

export function addDirectoryMember(
  members: TeamMember[],
  user: DirectoryPerson,
  projectId: string,
  id: string
): TeamMember[] {
  const name = user.displayName || user.label;
  const aliases = [user.loginName, user.email, user.value]
    .map((value) => directoryAccount(value)?.toLowerCase())
    .filter(Boolean);
  const userIdentifier = directoryAccount(user.loginName, user.email, user.value);
  const index = members.findIndex((member) =>
    member.userIdentifier
      ? aliases.includes(member.userIdentifier.trim().toLowerCase())
      : member.name.trim().toLowerCase() === name.trim().toLowerCase()
  );
  if (index !== -1) {
    // Re-selecting a legacy entry upgrades just its account, keeping the role.
    return members.map((member, i) =>
      index === i ? { ...member, userIdentifier: userIdentifier || member.userIdentifier } : member
    );
  }
  return [...members, { id, name, role: 'Teammitglied', userIdentifier, projectId }];
}
