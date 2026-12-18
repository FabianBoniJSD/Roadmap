import styles from './Editor.module.css';

type Props = {
  label: string;
  dirty: boolean;
  saving: boolean;
  cancel: () => void;
  issues?: Record<string, string>;
  failure?: string;
};

export function focusField(id: string) {
  const field = document.getElementById(id);
  if (!field) return;
  const panel = field.closest('details');
  if (panel) panel.open = true;
  field.focus({ preventScroll: true });
  field.scrollIntoView({ block: 'center' });
}

export default function SaveBar({ label, dirty, saving, cancel, issues = {}, failure }: Props) {
  const fields = Object.keys(issues);
  return (
    <div className={styles.bar}>
      <div className={styles.summary} role="status">
        {failure ? (
          <span className={styles.error}>{failure}</span>
        ) : saving ? (
          'Speichere Änderungen …'
        ) : (
          <>
            <span>{dirty ? 'Ungespeichert' : 'Keine Änderungen'}</span>
            {fields.length > 0 && (
              <button type="button" onClick={() => focusField(fields[0])}>
                {fields.length === 1 ? '1 Angabe prüfen' : fields.length + ' Angaben prüfen'}
              </button>
            )}
          </>
        )}
      </div>
      <button type="button" disabled={saving} onClick={cancel}>
        Abbrechen
      </button>
      <button type="submit" disabled={saving}>
        {saving ? 'Speichern …' : label}
      </button>
    </div>
  );
}
