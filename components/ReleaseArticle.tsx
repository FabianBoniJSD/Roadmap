import { FiCheck, FiPlus, FiTrendingUp } from 'react-icons/fi';
import { formatReleaseDate, releaseGroups, type ReleaseDetails } from '@/utils/releaseNotes';
import styles from './ReleaseNotes.module.css';

const symbols = { added: FiPlus, changed: FiTrendingUp, fixed: FiCheck };

export default function ReleaseArticle({
  id,
  entry,
  unread = false,
}: {
  id?: string;
  entry: ReleaseDetails;
  unread?: boolean;
}) {
  return (
    <article id={id} className={styles.article}>
      <div className={styles.date}>
        {entry.releasedOn ? (
          <time dateTime={entry.releasedOn}>{formatReleaseDate(entry.releasedOn)}</time>
        ) : (
          <span>Datum noch offen</span>
        )}
        {entry.version && <span>Version {entry.version}</span>}
        {unread && <strong>Ungelesen</strong>}
      </div>
      <div className={styles.body}>
        <h2>{entry.title || 'Titel des Updates'}</h2>
        {releaseGroups.map(({ key, label }) => {
          const Icon = symbols[key];
          return (
            entry[key].length > 0 && (
              <section key={key}>
                <h3>
                  <Icon aria-hidden="true" />
                  {label}
                </h3>
                <ul>
                  {entry[key].map((text, i) => (
                    <li key={i}>{text}</li>
                  ))}
                </ul>
              </section>
            )
          );
        })}
      </div>
    </article>
  );
}
