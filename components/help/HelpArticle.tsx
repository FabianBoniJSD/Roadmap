import type { ReactNode } from 'react';
import { FiArrowDownRight, FiArrowUpRight, FiPlus } from 'react-icons/fi';
import HelpLayout, { HelpLink } from '../HelpLayout';
import { HelpArt, type Motif } from './HelpArt';
import { GuideLinks, type Guide } from './GuideLinks';
import styles from './HelpArticle.module.css';

type Section = { id: string; title: string; body: ReactNode };

type Props = {
  title: string;
  description: string;
  motif: Motif;
  sections: Section[];
  admin?: boolean;
  actions?: ReactNode;
  related?: Guide[];
};

export function ArticleAction({ href, children }: { href: string; children: ReactNode }) {
  return (
    <HelpLink className="pill-button is-primary" href={href}>
      {children}
      <FiArrowUpRight aria-hidden="true" />
    </HelpLink>
  );
}

export function HelpArticle({
  title,
  description,
  motif,
  sections,
  actions,
  admin,
  related,
}: Props) {
  return (
    <HelpLayout title={title} description={description} actions={actions} admin={admin}>
      <div className={styles.layout}>
        <nav className={styles.contents} aria-label="Auf dieser Seite">
          <HelpArt motif={motif} className={styles.art} />
          <div>
            {sections.map(({ id, title }) => (
              <a key={id} href={'#' + id}>
                {title}
                <FiArrowDownRight aria-hidden="true" />
              </a>
            ))}
          </div>
        </nav>
        <div className={styles.sections}>
          {sections.map(({ id, title, body }) => (
            <section key={id} aria-labelledby={id}>
              <h2 id={id} tabIndex={-1}>
                {title}
              </h2>
              {body}
            </section>
          ))}
        </div>
      </div>
      {related?.length > 0 && <GuideLinks items={related} />}
    </HelpLayout>
  );
}

type Entry = [string, ReactNode];

export function Instructions({ items }: { items: Entry[] }) {
  return (
    <ol className={styles.instructions}>
      {items.map(([name, text], index) => (
        <li key={name}>
          <span aria-hidden="true">{index + 1}</span>
          <div>
            <h3>{name}</h3>
            <p>{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Explanations({ items }: { items: Entry[] }) {
  return (
    <dl className={styles.explanations}>
      {items.map(([name, text]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Answers({ items }: { items: Entry[] }) {
  return (
    <div className={styles.answers}>
      {items.map(([question, answer]) => (
        <details key={question}>
          <summary>
            {question}
            <FiPlus aria-hidden="true" />
          </summary>
          <div>{answer}</div>
        </details>
      ))}
    </div>
  );
}
