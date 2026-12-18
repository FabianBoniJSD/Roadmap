import Image from 'next/image';
import { useState } from 'react';
import type { Project } from '@/types';

// Only the public example uses fictional portraits. A real person without an
// image always gets initials, including when a SharePoint photo cannot load.
const portraits = [
  'Nora Beispiel',
  'Luca Muster',
  'Mara Beispiel',
  'Lea Demo',
  'Jan Beispiel',
  'Sven Beispiel',
  'Eva Demo',
  'Mika Test',
  'Tina Muster',
  'Mila Beispiel',
  'Noel Demo',
  'Sara Test',
];

type Person = { name: string; imageUrl?: string | null };

export function Portrait({ person, preview = false }: { person: Person; preview?: boolean }) {
  const [failed, setFailed] = useState(false);
  const cell = preview ? portraits.indexOf(person.name) : -1;
  if (cell >= 0) {
    return (
      <span
        className="project-avatar demo-portrait"
        style={{
          backgroundPosition: ((cell % 4) * 100) / 3 + '% ' + Math.floor(cell / 4) * 50 + '%',
        }}
      />
    );
  }
  if (person.imageUrl && !failed) {
    return (
      <Image
        unoptimized
        className="project-avatar"
        src={person.imageUrl}
        alt=""
        width={40}
        height={40}
        onError={() => setFailed(true)}
      />
    );
  }
  const initials = person.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase();
  return <span className="project-avatar">{initials}</span>;
}

export function projectPeople(project: Project) {
  const people: Person[] = [];
  if (project.projektleitung?.trim())
    people.push({ name: project.projektleitung, imageUrl: project.projektleitungImageUrl });
  for (const member of project.teamMembers ?? []) {
    if (member.name?.trim() && !people.some((p) => p.name === member.name)) people.push(member);
  }
  return people;
}

export default function ProjectPeople({
  project,
  preview = false,
  limit = 3,
}: {
  project: Project;
  preview?: boolean;
  limit?: number;
}) {
  const people = projectPeople(project);
  if (!people.length) return null;
  const label = people.map((p) => p.name).join(', ');
  return (
    <span className="project-people" aria-label={label} role="img" title={label}>
      {people.slice(0, limit).map((person) => (
        <Portrait key={person.name + person.imageUrl} person={person} preview={preview} />
      ))}
      {people.length > limit && <span className="project-avatar">+{people.length - limit}</span>}
    </span>
  );
}
