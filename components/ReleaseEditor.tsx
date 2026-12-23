import { useNavigationGuard } from './admin/useUnsavedChanges';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FiArrowLeft, FiEye, FiMail, FiMonitor, FiPlayCircle } from 'react-icons/fi';
import { prefixBasePath } from '@/utils/nextBasePath';
import {
  releaseGroups,
  releaseLimits,
  roadmapFilm,
  validateRelease,
  type EditorialEntry,
  type ReleaseDetails,
  type ReleaseMailPreview,
} from '@/utils/releaseNotes';
import RoadmapDialog from './RoadmapDialog';
import ReleaseArticle from './ReleaseArticle';
import ReleaseFilmDialog from './ReleaseFilmDialog';
import styles from './ReleaseNotes.module.css';

export type EditTarget =
  | { action: 'edit'; item?: EditorialEntry }
  | { action: 'withdraw' | 'delete' | 'retry-mail'; item: EditorialEntry };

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
  const [article, setArticle] = useState<ReleaseDetails | null>(null);
  const [includeFilm, setIncludeFilm] = useState(false);
  const [watchFilm, setWatchFilm] = useState(false);
  const preview = useMemo(
    () => (article && includeFilm ? { ...article, mailFilm: roadmapFilm.id } : article),
    [article, includeFilm]
  );
  const [mail, setMail] = useState<ReleaseMailPreview | null>(null);
  const [showMail, setShowMail] = useState(false);
  const creationKey = useRef<string>();
  const submitting = useRef(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const alertRef = useRef<HTMLParagraphElement>(null);
  const live = Boolean(item?.publishedAt);
  const dirty = JSON.stringify(fields) !== JSON.stringify(initialFields(item));
  const confirmation = action !== 'edit';
  const retry = action === 'retry-mail';
  const first = !live && !item?.firstPublishedAt;
  const sending = first && mail?.enabled && mail.count > 0;
  const remove = action === 'delete';

  useNavigationGuard(dirty);

  useEffect(() => {
    if (error) alertRef.current?.focus();
  }, [error]);

  useEffect(() => {
    if (!first || !preview) return;
    const request = new AbortController();
    async function load() {
      try {
        const response = await fetch(prefixBasePath('/api/admin/release-mail-preview'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entry: preview }),
          signal: request.signal,
        });
        const data = await response.json();
        if (request.signal.aborted) return;
        if (response.ok) setMail(data);
        else setError(data.error || 'Die E-Mail-Vorschau konnte nicht geladen werden.');
      } catch {
        if (!request.signal.aborted)
          setError('Die E-Mail-Vorschau konnte nicht geladen werden. Öffne die Vorschau erneut.');
      }
    }
    void load();
    return () => request.abort();
  }, [first, preview]);

  const dismiss = () => {
    if (!saving && (!dirty || window.confirm('Ungespeicherte Änderungen verwerfen?'))) onDismiss();
  };

  const submit = async (
    intent: 'save' | 'publish' | 'correct' | 'withdraw' | 'delete' | 'retry-mail',
    entry?: ReleaseDetails
  ) => {
    if (submitting.current) return;
    submitting.current = true;
    setError('');
    setSaving(true);
    try {
      const method =
        intent === 'delete'
          ? 'DELETE'
          : intent === 'withdraw' || intent === 'retry-mail'
            ? 'PATCH'
            : item
              ? 'PUT'
              : 'POST';
      if (!item) creationKey.current ??= window.crypto?.randomUUID?.();
      const response = await fetch(prefixBasePath('/api/admin/release-notes'), {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: item?.id,
          revision: item?.revision,
          intent,
          entry,
          creationKey: creationKey.current,
          ...(intent === 'publish' && first && mail ? { notify: sending } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Das Update konnte nicht gespeichert werden.');
        return;
      }
      const messages = {
        save: 'Entwurf gespeichert.',
        publish: sending
          ? 'Update veröffentlicht. Der E-Mail-Versand wurde gestartet.'
          : 'Das Update ist jetzt für alle angemeldeten Personen sichtbar.',
        'retry-mail': 'Der erneute Versand wurde gestartet.',
        correct: 'Die Änderungen sind veröffentlicht.',
        withdraw: 'Das Update ist wieder ein Entwurf.',
        delete: 'Entwurf gelöscht.',
      };
      onSaved(messages[intent], data.item || null);
    } catch {
      setError('Die Verbindung ist unterbrochen. Deine Eingaben bleiben hier erhalten.');
    } finally {
      submitting.current = false;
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
    if (publish) setArticle(result.data);
    else void submit('save', result.data);
  };

  const title = retry
    ? 'Versand erneut starten?'
    : confirmation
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
        confirmation ? (
          <>
            <button type="button" className="plain-action" disabled={saving} onClick={dismiss}>
              Abbrechen
            </button>
            <button
              type="button"
              disabled={saving}
              className={retry ? 'pill-button is-primary' : `pill-button ${styles.danger}`}
              onClick={() => submit(action)}
            >
              {retry ? 'Erneut senden' : remove ? 'Entwurf löschen' : 'Zurückziehen'}
            </button>
          </>
        ) : preview ? (
          <>
            <button
              type="button"
              disabled={saving}
              className={`plain-action ${styles.previewBack}`}
              aria-label="Bearbeiten"
              onClick={() => {
                setArticle(null);
                setMail(null);
                setShowMail(false);
                setError('');
              }}
            >
              <FiArrowLeft aria-hidden="true" /> <span>Bearbeiten</span>
            </button>
            <button
              type="button"
              disabled={saving || (first && !mail)}
              className="pill-button is-primary"
              onClick={() => submit(live ? 'correct' : 'publish', preview)}
            >
              {saving
                ? 'Speichert …'
                : live
                  ? 'Änderungen veröffentlichen'
                  : sending
                    ? 'Veröffentlichen und senden'
                    : 'Veröffentlichen'}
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
      {confirmation ? (
        <p>
          {retry
            ? 'Wir senden die ursprüngliche E-Mail zu «' +
              item.title +
              '» erneut an die Adressen mit fehlgeschlagenem Versand. Bestätigte und unklare Zustellungen bleiben ausgenommen.'
            : remove
              ? `Der Entwurf «${item.title}» wird endgültig gelöscht.`
              : `«${item.title}» verschwindet für alle Instanzen aus «Was ist neu?». Der Text bleibt als Entwurf erhalten. Ausstehende E-Mails werden gestoppt. Bereits übergebene E-Mails lassen sich nicht zurückholen.`}
        </p>
      ) : preview ? (
        <div className={styles.preview}>
          {first ? (
            <>
              <div className={styles.previewSwitch} role="group" aria-label="Vorschau auswählen">
                <button type="button" aria-pressed={!showMail} onClick={() => setShowMail(false)}>
                  <FiMonitor aria-hidden="true" /> Roadmap
                </button>
                <button
                  type="button"
                  aria-pressed={showMail}
                  disabled={!mail}
                  onClick={() => setShowMail(true)}
                >
                  <FiMail aria-hidden="true" /> E-Mail
                </button>
              </div>
              <p role="status">
                {!mail
                  ? error
                    ? 'Zum erneuten Laden wähle «Bearbeiten» und dann «Vorschau».'
                    : 'Empfänger werden ermittelt …'
                  : !mail.enabled
                    ? 'Der E-Mail-Versand ist in dieser Umgebung deaktiviert. Das Update erscheint nur in der Roadmap.'
                    : !mail.count
                      ? 'Keine gültige E-Mail-Adresse gefunden. Das Update erscheint nur in der Roadmap.'
                      : mail.count === 1
                        ? 'Beim Veröffentlichen erhält eine Person eine E-Mail.'
                        : mail.count + ' Personen erhalten je eine E-Mail.'}
                {mail?.enabled && mail.unresolved > 0 && (
                  <span>
                    {mail.unresolved === 1
                      ? 'Eine Kontokennung ohne E-Mail-Adresse.'
                      : mail.unresolved + ' Kontokennungen ohne E-Mail-Adresse.'}
                  </span>
                )}
              </p>
              <div className={styles.filmOption}>
                <label>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={includeFilm}
                    disabled={saving}
                    onChange={(event) => {
                      setError('');
                      setMail(null);
                      setIncludeFilm(event.target.checked);
                      setShowMail(true);
                    }}
                  />
                  Film in die E-Mail einbetten
                </label>
                <button type="button" onClick={() => setWatchFilm(true)} disabled={saving}>
                  <FiPlayCircle aria-hidden="true" />
                  {roadmapFilm.title} · {roadmapFilm.duration}
                </button>
              </div>
              {watchFilm && <ReleaseFilmDialog onClose={() => setWatchFilm(false)} />}
            </>
          ) : (
            <p>
              {live
                ? 'Die Korrektur ist sofort für alle angemeldeten Personen sichtbar. Es gibt keinen neuen Hinweis und keine weitere E-Mail.'
                : 'Dieses Update war bereits veröffentlicht. Es wird keine weitere E-Mail verschickt.'}
            </p>
          )}
          {showMail ? (
            mail && (
              <div className={styles.mailPreview}>
                {mail.from && <span>Von {mail.from}</span>}
                <strong>{mail.subject}</strong>
                <span>«Anna» ist ein Beispiel. Ohne Vornamen steht hier «Hallo».</span>
                <iframe title="E-Mail-Vorschau" sandbox="" srcDoc={mail.html} />
              </div>
            )
          ) : (
            <ReleaseArticle entry={preview} />
          )}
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
