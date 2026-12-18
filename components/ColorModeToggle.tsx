import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { FiMoon, FiSun } from 'react-icons/fi';
import {
  applyColorMode,
  DEFAULT_COLOR_MODE,
  getActiveColorMode,
  type ColorMode,
} from '@/utils/colorMode';

const ColorModeToggle = ({ className }: { className?: string }) => {
  const [mode, setMode] = useState<ColorMode>(DEFAULT_COLOR_MODE);

  useEffect(() => {
    setMode(getActiveColorMode());
  }, []);

  const select = (next: ColorMode) => {
    applyColorMode(next);
    setMode(next);
  };

  const compactLabel = mode === 'dark' ? 'Heller Modus' : 'Dunkler Modus';

  return (
    <div role="group" aria-label="Farbmodus" className={clsx('ds-color-mode-toggle', className)}>
      <button
        type="button"
        aria-label="Heller Modus"
        title="Heller Modus"
        aria-pressed={mode === 'light'}
        onClick={() => select('light')}
      >
        <FiSun aria-hidden="true" />
        Hell
      </button>
      <button
        type="button"
        aria-label="Dunkler Modus"
        title="Dunkler Modus"
        aria-pressed={mode === 'dark'}
        onClick={() => select('dark')}
      >
        <FiMoon aria-hidden="true" />
        Dunkel
      </button>
      <button
        type="button"
        aria-label={compactLabel}
        title={compactLabel}
        className="compact-color-mode"
        onClick={() => select(mode === 'dark' ? 'light' : 'dark')}
      >
        {mode === 'light' ? <FiMoon aria-hidden="true" /> : <FiSun aria-hidden="true" />}
      </button>
    </div>
  );
};

export default ColorModeToggle;
