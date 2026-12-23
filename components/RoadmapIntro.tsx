import { useEffect, useState } from 'react';
import { claimRoadmapIntro } from '@/utils/roadmapIntro';
import ReleaseFilmDialog from './ReleaseFilmDialog';

export default function RoadmapIntro() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function showWhenVisible() {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', showWhenVisible);
      if (claimRoadmapIntro(window)) setOpen(true);
    }

    document.addEventListener('visibilitychange', showWhenVisible);
    showWhenVisible();
    return () => document.removeEventListener('visibilitychange', showWhenVisible);
  }, []);

  return open ? <ReleaseFilmDialog intro onClose={() => setOpen(false)} /> : null;
}
