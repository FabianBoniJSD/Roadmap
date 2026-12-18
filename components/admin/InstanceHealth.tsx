import { useState } from 'react';
import RoadmapDialog from '@/components/RoadmapDialog';
import type { RoadmapInstanceSummary } from '@/types/roadmapInstance';
import {
  instanceStatus,
  instanceCounts,
  statusLabels,
  type InstanceStatus,
} from '@/utils/instanceStatus';
import { prefixBasePath } from '@/utils/nextBasePath';
import styles from './Instances.module.css';

export type HealthFilter = InstanceStatus | 'all';

export function InstanceFilters({
  instances,
  filter,
  select,
}: {
  instances: RoadmapInstanceSummary[];
  filter: HealthFilter;
  select: (filter: HealthFilter) => void;
}) {
  const counts = instanceCounts(instances);
  const labels = { all: 'Alle Instanzen', ...statusLabels };
  return (
    <div className={styles.counts} role="group" aria-label="Nach Status filtern">
      {(Object.keys(labels) as HealthFilter[]).map((key) => (
        <button key={key} type="button" aria-pressed={filter === key} onClick={() => select(key)}>
          <span>{labels[key]}</span>
          <strong>{counts[key]}</strong>
        </button>
      ))}
    </div>
  );
}

export function InstanceBadge({ health }: { health: RoadmapInstanceSummary['health'] }) {
  const { status, reason } = instanceStatus(health);
  return (
    <div className={styles.status}>
      <span className={styles.badge} data-state={status}>
        {statusLabels[status]}
      </span>
      {reason && <span>{reason}</span>}
    </div>
  );
}

export function CheckInstance({
  instance,
  onChecked,
}: {
  instance: RoadmapInstanceSummary;
  onChecked: (checked: RoadmapInstanceSummary) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const close = () => {
    if (!busy) setOpen(false);
  };
  const check = async () => {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(
        prefixBasePath('/api/instances/' + encodeURIComponent(instance.slug) + '/health'),
        { method: 'POST', credentials: 'same-origin' }
      );
      if (!response.ok) throw Error('health');
      const data = await response.json();
      if (data?.instance?.slug !== instance.slug) throw Error('instance');
      setOpen(false);
      onChecked(data.instance);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="pill-button is-primary"
        disabled={busy}
        onClick={() => {
          setError(false);
          setOpen(true);
        }}
      >
        {instanceStatus(instance.health).status === 'unknown' ? 'Jetzt prüfen' : 'Erneut prüfen'}
      </button>
      {open && (
        <RoadmapDialog
          title="SharePoint prüfen und ergänzen?"
          onClose={close}
          footer={
            <>
              <button className="plain-action" type="button" disabled={busy} onClick={close}>
                Abbrechen
              </button>
              <button
                className="pill-button is-primary"
                type="button"
                disabled={busy}
                onClick={check}
              >
                {busy ? 'Prüfung läuft …' : 'Prüfen und ergänzen'}
              </button>
            </>
          }
        >
          <p>
            Die Prüfung für <strong>«{instance.displayName}»</strong> kann fehlende Listen und
            Spalten in SharePoint anlegen und vorhandene Spalten anpassen.
          </p>
          <p className={styles.notice}>
            Für den Berechtigungstest wird eine temporäre Liste erstellt und anschliessend wieder
            gelöscht.
          </p>
          {error && (
            <p className={styles.error} role="alert">
              Die Prüfung konnte nicht abgeschlossen werden. Bitte prüfe die Verbindung und versuche
              es erneut.
            </p>
          )}
        </RoadmapDialog>
      )}
    </>
  );
}
