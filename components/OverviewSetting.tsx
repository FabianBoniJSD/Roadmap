import { useState } from 'react';
import type { AppSettings } from '@/types';
import { buildInstanceAwareUrl } from '@/utils/auth';
import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import { OVERVIEW_SAMPLE_SETTING, showOverviewSample } from '@/utils/overview';

export default function OverviewSetting({
  instanceSlug,
  setting,
  onSave,
}: {
  instanceSlug: string;
  setting?: AppSettings;
  onSave: (saved: AppSettings) => void;
}) {
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const checked = showOverviewSample(setting);

  async function change(value: boolean) {
    if (!instanceSlug || status === 'saving') return;
    setStatus('saving');
    try {
      const path = setting ? '/api/settings/' + encodeURIComponent(setting.id) : '/api/settings';
      const response = await fetch(
        buildInstanceAwareUrl(
          path + '?' + INSTANCE_QUERY_PARAM + '=' + encodeURIComponent(instanceSlug)
        ),
        {
          method: setting ? 'PUT' : 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            key: OVERVIEW_SAMPLE_SETTING,
            description: 'Beispieldaten in der Projektübersicht anzeigen',
            value: String(value),
          }),
        }
      );
      if (!response.ok) throw new Error();
      const saved: AppSettings = await response.json();
      if (!saved?.id || saved.key !== OVERVIEW_SAMPLE_SETTING || saved.value !== String(value))
        throw new Error();
      onSave(saved);
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  }

  return (
    <section className="overview-setting">
      <label>
        <input
          type="checkbox"
          role="switch"
          aria-describedby="overview-setting-note"
          checked={checked}
          onChange={(event) => void change(event.currentTarget.checked)}
          disabled={!instanceSlug || status === 'saving'}
        />
        Beispieldaten in der Projektübersicht anzeigen
      </label>
      <p id="overview-setting-note">
        Angemeldete Personen sehen für diese Instanz fünf Beispielprojekte. Die Roadmap selbst zeigt
        weiterhin die Projekte aus SharePoint. Gäste sehen immer die Vorschau.
      </p>
      <span role="status">
        {status === 'saving' && 'Wird gespeichert …'}
        {status === 'saved' && (checked ? 'Vorschau aktiviert.' : 'Vorschau deaktiviert.')}
        {status === 'error' && 'Änderung fehlgeschlagen. Bitte erneut versuchen.'}
      </span>
    </section>
  );
}
