import { useRouter } from 'next/router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FiLogIn, FiRefreshCw } from 'react-icons/fi';
import type { Project } from '@/types';
import { buildInstanceAwareUrl, getCurrentBrowserInstanceSlug } from '@/utils/auth';
import { prefixBasePath } from '@/utils/nextBasePath';
import { projectPeople } from '@/utils/projectPhotos';
import { getSampleProjectById } from '@/utils/sampleInstanceData';
import { loadTeamPhotos, type TeamPhoto } from '@/utils/teamPhotos';
import { Portrait } from './ProjectPeople';
import styles from './ProjectDetail.module.css';

export default function ProjectTeam({
  project,
  instanceSlug,
}: {
  project: Project;
  instanceSlug: string;
}) {
  const router = useRouter();
  const preview = Boolean(getSampleProjectById(project.id));
  const people = useMemo(
    () =>
      projectPeople([
        preview || project.photoInstanceSlug
          ? project
          : { ...project, photoInstanceSlug: instanceSlug || getCurrentBrowserInstanceSlug() },
      ]),
    [project, instanceSlug, preview]
  );
  const [photos, setPhotos] = useState<Record<string, TeamPhoto>>({});
  const retry = useRef<() => void>();

  useEffect(() => {
    if (preview) return;
    setPhotos({});
    const request = loadTeamPhotos(
      people.map((person) => person.imageUrl),
      (url, photo) => setPhotos((previous) => ({ ...previous, [url]: photo }))
    );
    retry.current = request.retry;
    return request.dispose;
  }, [people, preview]);

  if (!people.length) return <p>Keine Teammitglieder eingetragen.</p>;
  const statuses = Object.values(photos).map((photo) => photo.status);
  const returnUrl = prefixBasePath(router.asPath);
  return (
    <>
      <ul className={styles.team}>
        {people.map((person, index) => {
          const photo = photos[person.imageUrl];
          const name = person.name || 'Teammitglied';
          return (
            <li key={name + person.imageUrl + index}>
              <Portrait person={{ name, imageUrl: photo?.src }} preview={preview} />
              <span>
                {name}
                <small>{person.role || 'Team'}</small>
              </span>
            </li>
          );
        })}
      </ul>
      {statuses.includes('sign-in') ? (
        <div className={styles.teamHint} role="status">
          <p>Melde dich erneut an, um weitere Teamfotos aus Microsoft 365 zu laden.</p>
          <a
            className="pill-button"
            href={buildInstanceAwareUrl(
              '/api/auth/entra/login?returnUrl=' + encodeURIComponent(returnUrl)
            )}
          >
            <FiLogIn aria-hidden="true" /> Mit Microsoft anmelden
          </a>
        </div>
      ) : statuses.includes('retry') ? (
        <div className={styles.teamHint} role="status">
          <p>Einige Teamfotos konnten nicht geladen werden.</p>
          <button type="button" className="pill-button" onClick={() => retry.current?.()}>
            <FiRefreshCw aria-hidden="true" /> Erneut versuchen
          </button>
        </div>
      ) : statuses.includes('denied') ? (
        <p className={styles.teamHint} role="status">
          Microsoft 365 hat den Zugriff auf weitere Teamfotos verweigert.
        </p>
      ) : null}
    </>
  );
}
