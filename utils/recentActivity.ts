export const RECENT_ACTIVITY_DAYS = 7;
const WINDOW_MS = RECENT_ACTIVITY_DAYS * 24 * 60 * 60 * 1000;

export function activityWindow(now = Date.now()) {
  return { gte: new Date(now - WINDOW_MS), lte: new Date(now) };
}

export function isRecentActivity(occurredAt: string, now = Date.now()): boolean {
  const timestamp = Date.parse(occurredAt);
  return timestamp >= now - WINDOW_MS && timestamp <= now;
}
