import { useNavigationGuard } from './useUnsavedChanges';
import { useState } from 'react';
import Link from 'next/link';
import { FiArrowUpRight, FiEdit3 } from 'react-icons/fi';
import OverviewSetting from '@/components/OverviewSetting';
import RichTextContent from '@/components/RichTextContent';
import RoadmapDialog from '@/components/RoadmapDialog';
import type { AppSettings } from '@/types';
import { INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import { OVERVIEW_SAMPLE_SETTING } from '@/utils/overview';
import { categoryAccentStyle } from '@/utils/categoryUtils';
import { instanceUrl, LoadState, useAdminList } from './AdminData';
import styles from './Dashboard.module.css';

const labels: Record<string, string> = {
  roadmapTitle: 'Titel der Roadmap',
  siteTitle: 'Titel der Roadmap',
  primaryColor: 'Hauptfarbe',
  accentColor: 'Akzentfarbe',
  gradientFrom: 'Zeitmarkierung',
  gradientTo: 'Bisherige Verlaufsfarbe',
};
const colors = new Set(['primaryColor', 'accentColor', 'gradientFrom', 'gradientTo']);
const reserved = new Set([OVERVIEW_SAMPLE_SETTING, 'categoryOrder', 'projectOrderByCategory']);
const label = (setting: AppSettings) =>
  Object.prototype.hasOwnProperty.call(labels, setting.key) ? labels[setting.key] : setting.key;

export default function AdminSettings({ slug }: { slug: string }) {
  const settings = useAdminList<AppSettings>(instanceUrl(slug, '/api/settings'));
  const [editing, setEditing] = useState<AppSettings | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useNavigationGuard(Boolean(editing && draft !== editing.value));
  if (!settings.items) return <LoadState label="Einstellungen" resource={settings} />;
  const overview = settings.items.find((item) => item.key === OVERVIEW_SAMPLE_SETTING);
  const other = settings.items.filter((item) => !reserved.has(item.key));
  const isColor = editing && colors.has(editing.key);
  const validColor = /^#[\da-f]{6}$/i.test(draft);

  function update(saved: AppSettings) {
    settings.setItems((items) => [...items.filter((item) => item.key !== saved.key), saved]);
  }
  function close() {
    if (
      !saving &&
      (draft === editing.value || window.confirm('Ungespeicherte Änderungen verwerfen?'))
    )
      setEditing(null);
  }
  async function save() {
    if (!draft.trim() || (isColor && !validColor) || saving) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch(
        instanceUrl(slug, '/api/settings/' + encodeURIComponent(editing.id)),
        {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...editing, value: draft.trim() }),
        }
      );
      if (!response.ok) throw new Error();
      const saved: AppSettings = await response.json();
      if (saved?.key !== editing.key || !saved.id) throw new Error();
      settings.setItems((items) => items.map((item) => (item.id === editing.id ? saved : item)));
      setNotice('«' + label(saved) + '» gespeichert.');
      setEditing(null);
    } catch {
      setError('Speichern fehlgeschlagen. Deine Eingabe bleibt erhalten. Bitte erneut versuchen.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={styles.section}>
      <h2>Projektübersicht</h2>
      <OverviewSetting instanceSlug={slug} setting={overview} onSave={update} />
      <div className={styles.listRow}>
        <div>
          <h3>Reihenfolge der Projekte und Kategorien</h3>
          <p>
            Öffne die Roadmap und verschiebe die Einträge mit den Griffen. Deaktiviere dazu zuerst
            alle Filter.
          </p>
        </div>
        <Link
          className="pill-button"
          href={{ pathname: '/roadmap', query: { [INSTANCE_QUERY_PARAM]: slug } }}
        >
          Zur Roadmap <FiArrowUpRight aria-hidden="true" />
        </Link>
      </div>
      {other.length > 0 && <h2>Weitere Einstellungen</h2>}
      {notice && (
        <p role="status" className={styles.success}>
          {notice}
        </p>
      )}
      {other.map((item) => (
        <div className={styles.listRow} key={item.id}>
          <div>
            <h3>{label(item)}</h3>
            {item.description && (
              <RichTextContent value={item.description} className={styles.detail} />
            )}
            <p className={styles.value}>
              {colors.has(item.key) && (
                <i
                  aria-hidden="true"
                  className={styles.swatch}
                  style={categoryAccentStyle(item.value)}
                />
              )}
              {item.value || 'Nicht gesetzt'}
            </p>
          </div>
          <button
            type="button"
            className="pill-button"
            aria-label={'Bearbeiten · ' + label(item)}
            onClick={() => {
              setEditing(item);
              setDraft(item.value || '');
              setError('');
              setNotice('');
            }}
          >
            <FiEdit3 aria-hidden="true" /> Bearbeiten
          </button>
        </div>
      ))}
      {editing && (
        <RoadmapDialog
          title={label(editing)}
          onClose={close}
          footer={
            <>
              <button type="button" className="plain-action" disabled={saving} onClick={close}>
                Abbrechen
              </button>
              <button
                type="submit"
                form="edit-setting"
                disabled={
                  saving || !draft.trim() || (isColor && !validColor) || draft === editing.value
                }
                className="pill-button is-primary"
              >
                {saving ? 'Speichert …' : 'Speichern'}
              </button>
            </>
          }
        >
          <form
            id="edit-setting"
            className={styles.editSetting}
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label htmlFor="setting-value">{label(editing)}</label>
            <div>
              {isColor && (
                <input
                  aria-label="Farbe auswählen"
                  type="color"
                  disabled={saving}
                  value={validColor ? draft : '#808080'}
                  onChange={(e) => {
                    setError('');
                    setDraft(e.target.value);
                  }}
                />
              )}
              <input
                id="setting-value"
                aria-invalid={isColor && !validColor}
                aria-describedby={isColor && !validColor ? 'color-hint' : undefined}
                required
                type="text"
                value={draft}
                disabled={saving}
                onChange={(e) => {
                  setError('');
                  setDraft(e.target.value);
                }}
              />
            </div>
            {isColor && !validColor && (
              <p id="color-hint" className={styles.error}>
                Gib eine Farbe mit sechs Stellen ein, etwa #4299e1.
              </p>
            )}
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
          </form>
        </RoadmapDialog>
      )}
    </section>
  );
}
