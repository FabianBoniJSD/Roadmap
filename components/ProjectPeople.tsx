import Image from 'next/image';
import { useEffect, useState } from 'react';
import type { Project } from '@/types';
import { normalizePersonName, projectPeople } from '@/utils/projectPhotos';
import { ADMIN_SESSION_CHANGED_EVENT } from '@/utils/auth';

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

// Empty image responses are not reliably cached by browsers. Avoid repeating
// the same failed lookup whenever a tooltip mounts. Never store image data.
const missingPhotos = new Map<string, number>();

function recordMissing(url: string) {
  if (missingPhotos.size >= 256) missingPhotos.delete(missingPhotos.keys().next().value);
  missingPhotos.set(url, Date.now() + 90_000);
}

export function Portrait({
  person,
  preview = false,
  onAvailability,
}: {
  person: Person;
  preview?: boolean;
  onAvailability?: (available: boolean) => void;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(() => {
    const url = person.imageUrl;
    return url && missingPhotos.get(url) > Date.now() ? url : null;
  });
  useEffect(() => {
    if (!failedUrl || failedUrl !== person.imageUrl) return;
    onAvailability?.(false);
    // Retry after recovering connectivity. A missing photo must not cause a retry loop.
    const retry = () => {
      missingPhotos.delete(failedUrl);
      setFailedUrl(null);
    };
    window.addEventListener('online', retry, { once: true });
    window.addEventListener(ADMIN_SESSION_CHANGED_EVENT, retry, { once: true });
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener(ADMIN_SESSION_CHANGED_EVENT, retry);
    };
  }, [failedUrl, person.imageUrl, onAvailability]);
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
  if (person.imageUrl && person.imageUrl !== failedUrl) {
    return (
      <Image
        unoptimized
        className="project-avatar"
        src={person.imageUrl}
        alt=""
        width={40}
        height={40}
        onLoad={() => {
          missingPhotos.delete(person.imageUrl);
          onAvailability?.(true);
        }}
        onError={() => {
          recordMissing(person.imageUrl);
          setFailedUrl(person.imageUrl ?? null);
        }}
      />
    );
  }
  const initials = normalizePersonName(person.name)
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase();
  return <span className="project-avatar">{initials}</span>;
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
  const people = projectPeople([project]);
  if (!people.length) return null;
  const label = people.map((p) => p.name).join(', ');
  return (
    <span className="project-people" aria-label={label} role="img" title={label}>
      {people.slice(0, limit).map((person) => (
        <Portrait key={person.userIdentifier || person.name} person={person} preview={preview} />
      ))}
      {people.length > limit && <span className="project-avatar">+{people.length - limit}</span>}
    </span>
  );
}
