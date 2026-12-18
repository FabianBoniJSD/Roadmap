import { useNavigationGuard } from './admin/useUnsavedChanges';
import { useEffect, useRef, useState } from 'react';
import { FiArrowLeft, FiEye } from 'react-icons/fi';
import { prefixBasePath } from '@/utils/nextBasePath';
import {
  releaseGroups,
  releaseLimits,
  validateRelease,
  type EditorialEntry,
  type ReleaseDetails,
} from '@/utils/releaseNotes';
import RoadmapDialog from './RoadmapDialog';
import ReleaseArticle from './ReleaseArticle';
import styles from './ReleaseNotes.module.css';

export type EditTarget =
  | { action: 'edit'; item?: EditorialEntry }
  | { action: 'withdraw' | 'delete'; item: EditorialEntry };

const initialFields = (item?: EditorialEntry) => ({
  title: item?.title || '',
  version: item?.version || '',
  releasedOn: item?.releasedOn || '',
  added: item?.added.join('\n') || '',
  changed: item?.changed.join('\n') || '',
  fixed: item?.fixed.join('\n') || '',
});

const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

type Props = {
  target: EditTarget;
  onDismiss: () => void;
  onSaved: (message: string, item: EditorialEntry | null) => void;
};

export default function ReleaseEditor({ target, onDismiss, onSaved }: Props) {
  const { item, action } = target;
  const [fields, setFields] = useState(() => initialFields(item));
  const [preview, setPreview] = useState<ReleaseDetails | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const alertRef = useRef<HTMLParagraphElement>(null);
  const live = Boolean(item?.publishedAt);
  const dirty = JSON.stringify(fields) !== JSON.stringify(initialFields(item));
  const destructive = action !== 'edit';
  const remove = action === 'delete';

  useNavigationGuard(dirty);

  useEffect(() => {
    if (error) alertRef.current?.focus();
  }, [error]);

  const dismiss = () => {
    if (!saving && (!dirty || window.confirm('Ungespeicherte Änderungen verwerfen?'))) onDismiss();
  };

  const submit = async (
    intent: 'save' | 'publish' | 'correct' | 'withdraw' | 'delete',
    entry?: ReleaseDetails
  ) => {
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      const method =
        intent === 'delete' ? 'DELETE' : intent === 'withdraw' ? 'PATCH' : item ? 'PUT' : 'POST';
      const response = await fetch(prefixBasePath('/api/admin/release-notes'), {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item?.id, revision: item?.revision, intent, entry }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Das Update konnte nicht gespeichert werden.');
        return;
      }
      const messages = {
        save: 'Entwurf gespeichert.',
        publish: 'Das Update ist jetzt für alle angemeldeten Personen sichtbar.',
        correct: 'Die Änderungen sind veröffentlicht.',
        withdraw: 'Das Update ist wieder ein Entwurf.',
        delete: 'Entwurf gelöscht.',
      };
      onSaved(messages[intent], data.item || null);
    } catch {
      setError('Die Verbindung ist unterbrochen. Deine Eingaben bleiben hier erhalten.');
    } finally {
      setSaving(false);
    }
  };

  const prepare = (publish: boolean) => {
    const result = validateRelease(
      {
        ...fields,
        added: lines(fields.added),
        changed: lines(fields.changed),
        fixed: lines(fields.fixed),
      },
      publish
    );
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setError('');
    if (publish) setPreview(result.data);
    else void submit('save', result.data);
  };

  const title = destructive
    ? remove
      ? 'Entwurf löschen?'
      : 'Update zurückziehen?'
    : preview
      ? 'Vorschau'
      : item
        ? 'Update bearbeiten'
        : 'Neues Update';

  return (
    <RoadmapDialog
      key={preview ? 'preview' : 'form'}
      title={title}
      onClose={dismiss}
      footer={
        destructive ? (
          <>
            <button type="button" className="plain-action" disabled={saving} onClick={dismiss}>
              Abbrechen
            </button>
            <button
              type="button"
              disabled={saving}
              className={`pill-button ${styles.danger}`}
              onClick={() => submit(action)}
            >
              {remove ? 'Entwurf löschen' : 'Zurückziehen'}
            </button>
          </>
        ) : preview ? (
          <>
            <button
              type="button"
              disabled={saving}
              className="plain-action"
              onClick={() => {
                setPreview(null);
                setError('');
              }}
            >
              <FiArrowLeft aria-hidden="true" /> Bearbeiten
            </button>
            <button
              type="button"
              disabled={saving}
              className="pill-button is-primary"
              onClick={() => submit(live ? 'correct' : 'publish', preview)}
            >
              {saving ? 'Speichert …' : live ? 'Änderungen veröffentlichen' : 'Veröffentlichen'}
            </button>
          </>
        ) : (
          <>
            {!live ? (
              <button
                type="button"
                className="plain-action"
                disabled={saving}
                onClick={() => prepare(false)}
              >
                {saving ? 'Speichert …' : 'Entwurf speichern'}
              </button>
            ) : (
              <button type="button" className="plain-action" onClick={dismiss}>
                Abbrechen
              </button>
            )}
            <button
              type="button"
              disabled={saving || (live && !dirty)}
              className="pill-button is-primary"
              onClick={() => prepare(true)}
            >
              <FiEye aria-hidden="true" /> Vorschau
            </button>
          </>
        )
      }
    >
      {error && (
        <p role="alert" tabIndex={-1} ref={alertRef} className={styles.error}>
          {error}
        </p>
      )}
      {destructive ? (
        <p>
          {remove
            ? `Der Entwurf «${item.title}» wird endgültig gelöscht.`
            : `«${item.title}» verschwindet für alle Instanzen aus «Was ist neu?». Der Text bleibt als Entwurf erhalten.`}
        </p>
      ) : preview ? (
        <div className={styles.preview}>
          <p>
            {live
              ? 'Die Korrektur ist sofort für alle angemeldeten Personen sichtbar. Es erscheint kein neuer Hinweis.'
              : 'Nach dem Veröffentlichen sehen alle angemeldeten Personen dieses Update in «Was ist neu?».'}
          </p>
          <ReleaseArticle entry={preview} />
        </div>
      ) : (
        <fieldset
          className={styles.form}
          disabled={saving}
          onChange={() => {
            if (error) setError('');
          }}
        >
          <label>
            Titel
            <input
              value={fields.title}
              required
              maxLength={releaseLimits.title}
              placeholder="Was ändert sich für die Nutzer?"
              onChange={(e) => setFields({ ...fields, title: e.target.value })}
            />
          </label>
          <div>
            <label>
              Datum des Updates
              <input
                type="date"
                value={fields.releasedOn}
                onChange={(e) => setFields({ ...fields, releasedOn: e.target.value })}
              />
            </label>
            <label>
              Version (optional)
              <input
                value={fields.version}
                maxLength={releaseLimits.version}
                placeholder="z. B. 2.4.1"
                onChange={(e) => setFields({ ...fields, version: e.target.value })}
              />
            </label>
          </div>
          <p id="release-instructions">
            Eine Änderung pro Zeile. Bis zu 10 Zeilen je Abschnitt und 320 Zeichen je Zeile. Leere
            Abschnitte werden ausgeblendet.
          </p>
          {releaseGroups.map(({ key, label }) => (
            <label key={key}>
              {label}
              <textarea
                rows={2}
                aria-describedby="release-instructions"
                value={fields[key]}
                onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
              />
            </label>
          ))}
        </fieldset>
      )}
    </RoadmapDialog>
  );
}
