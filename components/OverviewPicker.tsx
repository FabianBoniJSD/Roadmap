import { useState } from 'react';
import { useRouter } from 'next/router';
import { FiChevronDown, FiLayers } from 'react-icons/fi';
import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import type { OverviewOption } from '@/utils/overview';

export default function OverviewPicker({
  options,
  selected,
}: {
  options: OverviewOption[];
  selected: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState('');
  const [failed, setFailed] = useState(false);
  const current = options.find((option) => option.slug === (pending || selected));

  async function selectRoadmap(slug: string) {
    if (!slug || slug === selected) return;
    setPending(slug);
    setFailed(false);
    // Preserve the calendar and layout. Search terms, people and categories belong to one roadmap.
    const { year, scale, view } = router.query;
    try {
      await router.push(
        {
          pathname: router.pathname,
          query: {
            [INSTANCE_QUERY_PARAM]: slug,
            ...(year ? { year } : {}),
            ...(scale ? { scale } : {}),
            ...(view ? { view } : {}),
          },
        },
        undefined,
        { scroll: false }
      );
    } catch {
      setFailed(true);
    } finally {
      setPending('');
    }
  }

  return (
    <>
      <label className="overview-picker" aria-busy={Boolean(pending)}>
        <FiLayers aria-hidden="true" />
        <span>{current?.displayName || 'Roadmap wählen'}</span>
        <FiChevronDown aria-hidden="true" />
        <select
          aria-label="Roadmap wählen"
          value={pending || selected}
          disabled={Boolean(pending)}
          onChange={(event) => void selectRoadmap(event.currentTarget.value)}
        >
          {!selected && (
            <option value="" disabled>
              Roadmap wählen
            </option>
          )}
          {options.map((option) => (
            <option key={option.slug} value={option.slug}>
              {option.displayName}
              {option.sample ? ' (Beispieldaten)' : ''}
            </option>
          ))}
        </select>
      </label>
      {pending && <span role="status">Wird geladen …</span>}
      {failed && <span role="alert">Wechsel fehlgeschlagen. Versuche es erneut.</span>}
    </>
  );
}
