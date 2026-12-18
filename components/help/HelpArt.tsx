import clsx from 'clsx';
import styles from './HelpArt.module.css';

export type Motif =
  'timeline' | 'search' | 'pointer' | 'tiles' | 'compass' | 'done' | 'plane' | 'lock';

// Each set shares one image, so moving between lessons doesn't fetch another illustration.
export function HelpArt({ motif, className }: { motif: Motif; className?: string }) {
  return <span className={clsx(styles.object, styles[motif], className)} aria-hidden="true" />;
}
