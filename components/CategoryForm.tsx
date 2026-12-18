import { categoryAccentStyle } from '@/utils/categoryUtils';
import { getIconByName } from '@/utils/reactIcons';
import SaveBar, { focusField } from './admin/SaveBar';
import { useUnsavedChanges } from './admin/useUnsavedChanges';
import styles from './admin/Editor.module.css';
import React, { useState } from 'react';
import { Category } from '../types';
import IconPicker from './IconPicker';
import ColorPicker from './ColorPicker';

interface CategoryFormProps {
  category?: Category;
  onSave: (categoryData: Omit<Category, 'id'>) => Promise<void> | void;
  onCancel: () => void;
}

const CategoryForm: React.FC<CategoryFormProps> = ({ category, onSave, onCancel }) => {
  const [name, setName] = useState(category?.name || '');
  const [color, setColor] = useState(category?.color || '#4299e1');
  const [icon, setIcon] = useState(category?.icon || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [attempted, setAttempted] = useState(false);
  const { dirty, cancel } = useUnsavedChanges({ name, color, icon }, isSubmitting, onCancel);
  const Icon = getIconByName(icon);
  const issues: Record<string, string> = {};
  if (!name.trim()) issues.name = 'Gib einen Kategorienamen ein.';
  if (!/^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(color))
    issues.color = 'Gib eine Farbe wie #4299e1 ein.';
  if (!icon) issues.icon = 'Wähle ein Symbol aus.';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError('');
    setAttempted(true);
    const first = Object.keys(issues)[0];
    if (first) {
      focusField(first);
      return;
    }
    setIsSubmitting(true);
    try {
      await onSave({
        name: name.trim(),
        color,
        icon,
        parentId: category?.parentId,
        isSubcategory: category?.isSubcategory,
      });
    } catch {
      setError('Speichern fehlgeschlagen. Deine Eingaben bleiben erhalten.');
    } finally {
      setIsSubmitting(false);
    }
  };
  return (
    <form noValidate onSubmit={handleSubmit} className={styles.form} onChange={() => setError('')}>
      <fieldset className={styles.content} disabled={isSubmitting}>
        <div className={styles.stack}>
          <div>
            <label htmlFor="name">Kategoriename</label>
            <input
              id="name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Bezeichnung der Kategorie"
              required
            />
            {attempted && issues.name && (
              <p className={styles.error} role="alert">
                {issues.name}
              </p>
            )}
          </div>
          <fieldset>
            <legend>Farbe</legend>
            <ColorPicker value={color} onChange={setColor} />
            {attempted && issues.color && (
              <p className={styles.error} role="alert">
                {issues.color}
              </p>
            )}
          </fieldset>
          <div>
            <h2>Vorschau</h2>
            <div className={styles.preview} style={categoryAccentStyle(color)}>
              {Icon && <Icon size={20} aria-hidden="true" />}
              {name.trim() || 'Kategoriename'}
            </div>
            <IconPicker value={icon} onChange={setIcon} />
            {attempted && issues.icon && (
              <p className={styles.error} role="alert">
                {issues.icon}
              </p>
            )}
          </div>
        </div>
      </fieldset>
      <SaveBar
        dirty={dirty}
        saving={isSubmitting}
        label="Speichern"
        cancel={cancel}
        issues={issues}
        failure={error}
      />
    </form>
  );
};
export default CategoryForm;
