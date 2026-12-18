import { useState } from 'react';
import RoadmapDialog from '@/components/RoadmapDialog';
import { instanceUrl } from './AdminData';
import type { DeleteTarget } from './AdminLists';
import styles from './Dashboard.module.css';

type Usage = { projects: number; children: number };

export default function DeleteDialog({
  target,
  instance,
  slug,
  usage,
  onClose,
  onDeleted,
  review,
}: {
  target: DeleteTarget;
  instance: string;
  slug: string;
  usage?: Usage;
  onClose: () => void;
  onDeleted: () => void;
  review: (reload: boolean) => void;
}) {
  const category = target.kind === 'category';
  const label = category ? 'Kategorie' : 'Projekt';
  const name = category ? target.item.name : target.item.title;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState<Usage | null>(null);
  const assigned = conflict || usage;
  const blocked = category && (!assigned || assigned.projects > 0 || assigned.children > 0);

  async function remove() {
    if (blocked || pending || (!category && target.item.isReadOnlyMirror)) return;
    setPending(true);
    setError('');
    const path = category ? '/api/categories/' : '/api/projects/';
    try {
      const response = await fetch(instanceUrl(slug, path + encodeURIComponent(target.item.id)), {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (category && response.status === 409) {
        const current = await response.json();
        setConflict({ projects: current.projects, children: current.children });
        setError('Die Zuordnungen haben sich inzwischen geändert.');
        return;
      }
      if (!response.ok) throw new Error();
      onDeleted();
    } catch {
      setError(
        category
          ? 'Die Zuordnung konnte nicht geprüft oder die Kategorie nicht gelöscht werden. Bitte erneut versuchen.'
          : 'Projekt konnte nicht gelöscht werden. Bitte erneut versuchen.'
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <RoadmapDialog
      title={blocked ? 'Kategorie wird benötigt' : label + ' löschen?'}
      onClose={() => {
        if (!pending) onClose();
      }}
      footer={
        <>
          <button type="button" className="plain-action" disabled={pending} onClick={onClose}>
            Abbrechen
          </button>
          {blocked ? (
            assigned?.projects > 0 && (
              <button
                type="button"
                className="pill-button is-primary"
                onClick={() => review(Boolean(conflict))}
              >
                Projekte ansehen
              </button>
            )
          ) : (
            <button
              type="button"
              className={`pill-button ${styles.destructive}`}
              disabled={pending}
              onClick={remove}
            >
              {pending ? 'Wird gelöscht …' : label + ' löschen'}
            </button>
          )}
        </>
      }
    >
      <p>
        <strong>{name}</strong> · {instance}
      </p>
      {blocked ? (
        <div className={styles.detail}>
          {!assigned && (
            <p>Lade die Projekte erneut, um ihre Zuordnung vor dem Löschen zu prüfen.</p>
          )}
          {assigned?.projects > 0 && (
            <p>
              {assigned.projects}{' '}
              {assigned.projects === 1 ? 'Projekt verwendet' : 'Projekte verwenden'} diese
              Kategorie. Wähle zuerst in den betroffenen Projekten eine andere Kategorie.
            </p>
          )}
          {assigned?.children > 0 && (
            <p>Verschiebe oder entferne zuerst die Unterkategorien ({assigned.children}).</p>
          )}
        </div>
      ) : (
        <p className={styles.detail}>
          Du entfernst {category ? 'diese Kategorie' : 'dieses Projekt'} aus der aktiven Instanz.
          Dieser Schritt lässt sich hier nicht rückgängig machen.
        </p>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </RoadmapDialog>
  );
}
