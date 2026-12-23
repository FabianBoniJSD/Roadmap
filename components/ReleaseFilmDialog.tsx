import { useRef, useState } from 'react';
import { FiArrowRight, FiPlay } from 'react-icons/fi';
import { prefixBasePath } from '@/utils/nextBasePath';
import { roadmapFilm } from '@/utils/releaseNotes';
import RoadmapDialog from './RoadmapDialog';
import styles from './ReleaseNotes.module.css';

type Props = { onClose: () => void; intro?: boolean };

export default function ReleaseFilmDialog({ onClose, intro = false }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [showPoster, setShowPoster] = useState(intro);
  const [failed, setFailed] = useState(false);
  const file = prefixBasePath('/release-mail/' + roadmapFilm.id);

  function play() {
    const player = video.current;
    if (!player) return;
    setShowPoster(false);
    player.focus();
    // Leave native controls available if the browser declines the first play request.
    void player.play().catch(() => {});
  }

  return (
    <RoadmapDialog className={styles.filmDialog} title={roadmapFilm.title} onClose={onClose}>
      <div className={intro ? styles.introPlayer : undefined}>
        <video
          ref={video}
          controls={!showPoster}
          playsInline
          preload="none"
          tabIndex={intro ? (showPoster ? -1 : 0) : undefined}
          aria-label={roadmapFilm.title + ' · Produktfilm'}
          poster={file + '.jpg'}
          src={file + '.mp4'}
          onError={() => setFailed(true)}
        />
        {showPoster && !failed && (
          <button type="button" className={styles.playFilm} onClick={play}>
            <span>
              <FiPlay aria-hidden="true" fill="currentColor" /> Film abspielen
            </span>
          </button>
        )}
      </div>
      {failed && <p role="alert">Der Film konnte nicht geladen werden.</p>}
      <div className={styles.filmMeta}>
        <span>{roadmapFilm.duration} · Mit Beispieldaten</span>
        {intro ? (
          <button type="button" className="pill-button is-primary" onClick={onClose}>
            Zur Roadmap <FiArrowRight aria-hidden="true" />
          </button>
        ) : (
          <a href={file + '.mp4'} download>
            Film herunterladen
          </a>
        )}
      </div>
    </RoadmapDialog>
  );
}
