import { useState } from 'react';
import { FiUserMinus } from 'react-icons/fi';
import RoadmapDialog from '@/components/RoadmapDialog';
import SharePointUserPicker from '@/components/SharePointUserPicker';
import { instanceUrl, LoadState, useAdminList } from './AdminData';
import styles from './Dashboard.module.css';

type Change = { action: 'add' | 'remove'; name: string; account: string };

export default function AdminAccess({ slug, instance }: { slug: string; instance: string }) {
  const url = instanceUrl(slug, '/api/instance-admin-users');
  const adminList = useAdminList<string>(url, 'users');
  const [change, setChange] = useState<Change | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const adding = change?.action === 'add';

  function choose(next: Change | null) {
    if (pending) return;
    setError('');
    setNotice('');
    setChange(next);
  }

  async function confirm() {
    if (!change || pending) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch(url, {
        method: adding ? 'POST' : 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: change.account }),
      });
      if (!response.ok) throw new Error();
      const payload = await response.json();
      if (!Array.isArray(payload?.users)) throw new Error();
      adminList.setItems(payload.users);
      setNotice(
        adding
          ? `${change.name} hat jetzt Adminrechte für ${instance}.`
          : `Der direkte Eintrag für ${change.name} wurde entfernt.`
      );
      setChange(null);
    } catch {
      setError('Die Rechte konnten nicht geändert werden. Bitte erneut versuchen.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={styles.section}>
      <h2>Instanz-Admins</h2>
      <p>
        Diese Personen können Projekte, Kategorien, Rechte und Einstellungen in «{instance}»
        verwalten. Über Gruppen vergebene Rechte bleiben separat bestehen.
      </p>
      {!adminList.items ? (
        <LoadState resource={adminList} label="Instanz-Admins" />
      ) : (
        <>
          <div className={styles.picker}>
            <SharePointUserPicker
              instanceSlug={slug}
              disabled={pending || !slug}
              placeholder="Benutzer als Instanz-Admin suchen …"
              onSelect={(user) =>
                choose({ action: 'add', account: user.value, name: user.label || user.value })
              }
            />
          </div>
          {notice && (
            <p role="status" className={styles.success}>
              {notice}
            </p>
          )}
          {!adminList.items.length && <p>Noch keine zusätzlichen Instanz-Admins eingetragen.</p>}
          {adminList.items.map((account) => (
            <div className={styles.listRow} key={account}>
              <strong>{account}</strong>
              <button
                className="plain-action"
                type="button"
                aria-label={`Adminrecht entfernen · ${account}`}
                onClick={() => choose({ action: 'remove', account, name: account })}
              >
                <FiUserMinus aria-hidden="true" /> Entfernen
              </button>
            </div>
          ))}
        </>
      )}
      {change && (
        <RoadmapDialog
          title={adding ? 'Adminrecht vergeben?' : 'Adminrecht entfernen?'}
          onClose={() => choose(null)}
          footer={
            <>
              <button
                className="plain-action"
                type="button"
                disabled={pending}
                onClick={() => choose(null)}
              >
                Abbrechen
              </button>
              <button
                className="pill-button is-primary"
                type="button"
                disabled={pending}
                onClick={confirm}
              >
                {pending ? 'Speichert …' : adding ? 'Adminrecht vergeben' : 'Adminrecht entfernen'}
              </button>
            </>
          }
        >
          <p>
            <strong>{change.name}</strong>
            {change.name !== change.account && <> ({change.account})</>}
          </p>
          <p className={styles.detail}>
            {adding
              ? `Das Konto darf danach alle Projekte, Kategorien, Rechte und Einstellungen in «${instance}» verwalten.`
              : `Der direkte Adminzugriff auf «${instance}» wird entfernt. Gruppenrechte bleiben erhalten.`}
          </p>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
        </RoadmapDialog>
      )}
    </section>
  );
}
