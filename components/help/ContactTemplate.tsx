import { useRef, useState } from 'react';
import { FiCheck, FiCopy } from 'react-icons/fi';
import styles from './ContactTemplate.module.css';

export function ContactTemplate({ lines }: { lines: string[] }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState<'ready' | 'copied' | 'selected'>('ready');
  const template = lines.map((line) => line + ': ').join('\n');

  async function copy() {
    try {
      await navigator.clipboard.writeText(template);
      setStatus('copied');
    } catch {
      if (!field.current) return;
      field.current.focus();
      field.current.select();
      setStatus('selected');
    }
  }
  return (
    <div className={styles.template}>
      <textarea
        ref={field}
        value={template}
        aria-label="Kopiervorlage für deine Nachricht"
        readOnly
        rows={lines.length}
      />
      <div>
        <button type="button" onClick={copy} className="pill-button is-primary">
          {status === 'copied' ? <FiCheck aria-hidden="true" /> : <FiCopy aria-hidden="true" />}{' '}
          Vorlage kopieren
        </button>
        <span role="status">
          {status === 'copied'
            ? 'Kopiert'
            : status === 'selected'
              ? 'Text markiert. Wähle «Kopieren» auf deinem Gerät.'
              : ''}
        </span>
      </div>
    </div>
  );
}
