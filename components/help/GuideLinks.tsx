import { FiArrowUpRight } from 'react-icons/fi';
import type { IconType } from 'react-icons';
import { HelpLink } from '../HelpLayout';
import styles from './GuideLinks.module.css';

export type Guide = {
  title: string;
  href: string;
  description?: string;
  icon: IconType;
};

export function GuideLinks({
  items,
  label = 'Weitere Anleitungen',
}: {
  items: Guide[];
  label?: string;
}) {
  return (
    <nav aria-label={label} className={styles.links}>
      {items.map(({ title, href, description, icon: Icon }) => (
        <HelpLink key={href} href={href}>
          <Icon aria-hidden="true" />
          <span>
            {title}
            {description && <small>{description}</small>}
          </span>
          <FiArrowUpRight aria-hidden="true" />
        </HelpLink>
      ))}
    </nav>
  );
}
