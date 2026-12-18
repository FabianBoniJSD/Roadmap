import type { AppSettings } from '@/types';

export const OVERVIEW_SAMPLE_SETTING = 'showSampleDataOnOverview';

export function showOverviewSample(setting?: Pick<AppSettings, 'value'> | null) {
  return setting?.value === 'true';
}

export type OverviewOption = {
  slug: string;
  displayName: string;
  sample: boolean;
};

// A dedicated demo instance can be opened explicitly. Never choose it as a
// fallback for a new user, a withdrawn permission, or an empty list of projects.
export function chooseOverviewInstance(
  options: OverviewOption[],
  requested?: string,
  remembered?: string
) {
  const find = (value?: string) =>
    value && options.find((option) => option.slug === value.trim().toLowerCase());
  return find(requested) || find(remembered) || options.find((option) => !option.sample) || null;
}
