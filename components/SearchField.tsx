import { useRef } from 'react';
import { FiSearch, FiX } from 'react-icons/fi';

export default function SearchField({
  value,
  onChange,
  label = 'Projekte suchen',
}: {
  value: string;
  onChange: (q: string) => void;
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="project-search" role="search" aria-label={label}>
      <label>
        <span>
          <FiSearch aria-hidden="true" />
        </span>
        <input
          type="search"
          aria-label={label}
          ref={input}
          placeholder={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      {value && (
        <button
          type="button"
          aria-label="Suche löschen"
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
        >
          <FiX />
        </button>
      )}
    </div>
  );
}
