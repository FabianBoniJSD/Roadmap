import { prefixBasePath } from './nextBasePath';
import { roadmapFilm } from './releaseNotes';

const shown = new Set<string>();
type IntroStorage = Record<'localStorage' | 'sessionStorage', Pick<Storage, 'getItem' | 'setItem'>>;

// Share the introduction across the public preview, sign-in and instance changes.
export function claimRoadmapIntro(browser: IntroStorage, filmId: string = roadmapFilm.id): boolean {
  const key = 'roadmap.intro:' + prefixBasePath('/') + filmId;
  for (const storage of ['localStorage', 'sessionStorage'] as const) {
    try {
      const store = browser[storage];
      if (store.getItem(key)) return false;
      store.setItem(key, '1');
      return true;
    } catch {
      // A browser can deny access to storage or allow reads but reject writes.
    }
  }
  if (shown.has(key)) return false;
  shown.add(key);
  return true;
}
