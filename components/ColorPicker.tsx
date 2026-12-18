import styles from './admin/Editor.module.css';

const colors = [
  '#4299e1',
  '#9f7aea',
  '#f56565',
  '#48bb78',
  '#ed8936',
  '#ecc94b',
  '#38b2ac',
  '#f687b3',
  '#a0aec0',
];

export default function ColorPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (color: string) => void;
}) {
  const expanded = value.replace(/^#([a-f\d])([a-f\d])([a-f\d])$/i, '#$1$1$2$2$3$3');
  return (
    <div className={styles.swatches}>
      {colors.map((color) => (
        <button
          type="button"
          key={color}
          aria-label={'Farbe ' + color}
          title={color}
          aria-pressed={color === expanded.toLowerCase()}
          style={{ backgroundColor: color }}
          onClick={() => onChange(color)}
        />
      ))}
      <div className={styles.append}>
        <input
          type="color"
          aria-label="Eigene Farbe auswählen"
          value={/^#[a-f\d]{6}$/i.test(expanded) ? expanded : '#808080'}
          onChange={(event) => onChange(event.target.value)}
        />
        <input
          id="color"
          type="text"
          aria-label="Farbwert"
          placeholder="#RRGGBB"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required
        />
      </div>
    </div>
  );
}
