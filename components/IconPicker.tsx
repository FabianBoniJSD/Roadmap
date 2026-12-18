import { useState } from 'react';
import { getAllIconNames, getIconByName, searchIcons } from '@/utils/reactIcons';
import styles from './admin/Editor.module.css';

type Props = { value: string; onChange: (name: string) => void };

export default function IconPicker({ value, onChange }: Props) {
  const [search, setSearch] = useState('');
  const names = search.trim() ? searchIcons(search) : getAllIconNames();
  return (
    <>
      <label htmlFor="icon">Symbol suchen</label>
      <input
        id="icon"
        type="search"
        placeholder="z. B. Cloud, Server oder User"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
        }}
      />
      <p className={styles.hint} role="status">
        {names.length ? names.length + ' Symbole' : 'Keine passenden Symbole.'}
        {value && ' · Ausgewählt ist ' + value}
      </p>
      <div className={styles.icons}>
        {names.map((name) => {
          const Icon = getIconByName(name);
          return (
            Icon && (
              <button
                type="button"
                key={name}
                title={name}
                aria-label={name}
                aria-pressed={name === value}
                onClick={() => onChange(name)}
              >
                <Icon size={20} aria-hidden="true" />
              </button>
            )
          );
        })}
      </div>
    </>
  );
}
