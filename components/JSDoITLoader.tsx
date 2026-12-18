import clsx from 'clsx';
import type { CSSProperties } from 'react';
import RoadmapMark from './RoadmapMark';
import styles from './JSDoITLoader.module.css';

type JSDoITLoaderProps = {
  sizeRem?: number;
  cycleMs?: number;
  message?: string;
  className?: string;
  showGlow?: boolean;
};

export default function JSDoITLoader({
  sizeRem = 3,
  cycleMs = 1400,
  message = 'Daten werden geladen …',
  className,
  showGlow = true,
}: JSDoITLoaderProps) {
  return (
    <div
      className={clsx(styles.loader, showGlow && styles.pulse, className)}
      style={
        {
          '--size': Math.max(1, sizeRem) + 'rem',
          '--duration': Math.max(600, cycleMs) + 'ms',
        } as CSSProperties
      }
      role="status"
      aria-label={message || 'Ladevorgang'}
    >
      <RoadmapMark />
      {message && <span>{message}</span>}
    </div>
  );
}
