import { useState } from 'react';
import { prefixBasePath } from '@/utils/nextBasePath';
import { roadmapFilm } from '@/utils/releaseNotes';
import RoadmapDialog from './RoadmapDialog';
import styles from './ReleaseNotes.module.css';

export default function ReleaseFilmDialog({ onClose }: { onClose: () => void }) {
  const [failed, setFailed] = useState(false);
  const file = prefixBasePath('/release-mail/' + roadmapFilm.id);
  return (
    <RoadmapDialog className={styles.filmDialog} title={roadmapFilm.title} onClose={onClose}>
      <video
        controls
        playsInline
        preload="none"
        aria-label={roadmapFilm.title + ' · Produktfilm'}
        poster={file + '.jpg'}
        src={file + '.mp4'}
        onError={() => setFailed(true)}
      />
      {failed && <p role="alert">Der Film konnte nicht geladen werden.</p>}
      <div className={styles.filmMeta}>
        <span>{roadmapFilm.duration} · Mit Beispieldaten</span>
        <a href={file + '.mp4'} download>
          Film herunterladen
        </a>
      </div>
    </RoadmapDialog>
  );
}
