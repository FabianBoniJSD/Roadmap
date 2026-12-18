import { categoryAccentStyle } from '@/utils/categoryUtils';
import { FiCheck, FiLayers } from 'react-icons/fi';
import type { Category } from '@/types';
import { getIconByName } from '@/utils/reactIcons';
import { toggleChoice } from '@/utils/roadmapView';

export type CategorySelectionProps = {
  categories: Category[];
  selected: string[] | null;
  onChange: (categories: string[] | null) => void;
};

export default function CategorySidebar({
  categories,
  selected,
  onChange,
}: CategorySelectionProps) {
  const all = categories.map((c) => c.id);
  const active = selected ?? all;

  return (
    <section className="category-picker" aria-label="Bereiche auswählen">
      <div className="panel-heading">
        <h2>
          <FiLayers aria-hidden="true" />
          Bereiche
        </h2>
        {all.length > 0 && (
          <button
            type="button"
            className="plain-action"
            onClick={() => onChange(selected === null ? [] : null)}
          >
            {selected === null ? 'Alle abwählen' : 'Alle auswählen'}
          </button>
        )}
      </div>
      <div className="category-options">
        {categories.map((category) => {
          const checked = active.includes(category.id);
          const Icon = getIconByName(category.icon) || FiLayers;
          return (
            <button
              key={category.id}
              type="button"
              style={categoryAccentStyle(category.color)}
              aria-pressed={checked}
              onClick={() => {
                const next = toggleChoice(active, category.id);
                onChange(next.length === all.length ? null : next);
              }}
            >
              <Icon aria-hidden="true" />
              <span>{category.name}</span>
              <span className="category-check" aria-hidden="true">
                {checked && <FiCheck />}
              </span>
            </button>
          );
        })}
        {!all.length && <p>Keine Bereiche vorhanden.</p>}
      </div>
    </section>
  );
}
