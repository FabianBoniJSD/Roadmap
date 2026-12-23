import type { Project } from '@/types';

type Progress = Pick<Project, 'status' | 'fortschritt'>;

// The project status is authoritative, including for older lists with a stale
// percentage. The phase "Abschluss" alone does not imply completion.
export function projectProgress({ status, fortschritt }: Progress): number | null {
  if (status === 'completed') return 100;
  return Number.isFinite(fortschritt) ? Math.max(0, Math.min(100, fortschritt)) : null;
}

export function projectState(rawStatus: unknown, rawProgress: unknown): Progress {
  const value = String(rawStatus || '')
    .trim()
    .toLowerCase();
  const status = (
    value === 'abgeschlossen' ? 'completed' : value || 'planned'
  ) as Project['status'];
  return {
    status,
    fortschritt: projectProgress({ status, fortschritt: Number(rawProgress) }) ?? 0,
  };
}
