import { useRef, useState } from 'react';
import {
  FiArrowLeft,
  FiArrowRight,
  FiCheck,
  FiCheckCircle,
  FiHelpCircle,
  FiRefreshCw,
} from 'react-icons/fi';
import { checkAnswers, initialAnswers, lessons, portal, type TourAnswers } from '@/utils/guideTour';
import { projectProgress } from '@/utils/roadmapTimeline';
import { HelpArt } from './HelpArt';
import { TourExercises } from './TourExercises';
import styles from './RoadmapTour.module.css';

function feedback(
  lesson: (typeof lessons)[number],
  answers: TourAnswers,
  result: ReturnType<typeof checkAnswers>
) {
  const { selected, results, correct } = result;
  switch (lesson.id) {
    case 'timeline':
      if (!selected) return '';
      return correct.timeline
        ? '«' +
            selected.title +
            '» läuft von Q1 bis Q4 und ist zu ' +
            projectProgress(selected) +
            ' % fertig.'
        : 'Dieser Balken reicht von ' +
            selected.startQuarter +
            ' bis ' +
            selected.endQuarter +
            '. Versuche es noch einmal.';
    case 'search':
      if (correct.search) return 'Gefunden! Nur «' + portal.title + '» ist noch sichtbar.';
      if (!results.some((p) => p.id === portal.id))
        return 'Das Portal fehlt. Entferne einen Filter oder ändere die Suche.';
      return '';
    case 'pointer':
      if (!answers.lead) return '';
      return correct.pointer
        ? 'Stimmt! ' + portal.projektleitung + ' leitet das Projekt.'
        : 'Schau in der Projektkarte noch einmal nach, wer das Team leitet.';
    case 'tiles':
      return correct.tiles ? 'Geschafft! Beide Projekte sind auch in der Kachelansicht dabei.' : '';
  }
}

export default function RoadmapTour({ onPractice }: { onPractice: () => void }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState(initialAnswers);
  const [showHint, setShowHint] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const tour = useRef<HTMLElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const result = checkAnswers(answers, Date.now());
  const { correct, solved } = result;
  const complete = solved === lessons.length;
  const lesson = lessons[step];
  const message = lesson ? feedback(lesson, answers, result) : '';
  const last = step === lessons.length - 1;
  const firstOpen = lessons.findIndex(({ id }) => !correct[id]);

  function revealFeedback() {
    requestAnimationFrame(() => {
      const bar = controls.current;
      if (bar && bar.getBoundingClientRect().bottom > window.innerHeight)
        bar.scrollIntoView({ block: 'nearest' });
    });
  }

  function goTo(index: number) {
    setStep(index);
    setShowHint(false);
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      if (tour.current && tour.current.getBoundingClientRect().top < 0)
        tour.current.scrollIntoView({ block: 'start' });
    });
  }

  return (
    <section className={styles.tour} ref={tour} aria-label="Interaktive Anleitung">
      <nav aria-label="Schritte der Anleitung">
        <ol className={styles.track}>
          {lessons.map(({ id, label }, index) => (
            <li key={id}>
              <button
                type="button"
                aria-current={step === index ? 'step' : undefined}
                aria-label={
                  'Schritt ' + (index + 1) + ', ' + label + (correct[id] ? ', gelöst' : '')
                }
                onClick={() => goTo(index)}
                data-solved={correct[id]}
              >
                <span>{correct[id] ? <FiCheck aria-hidden="true" /> : index + 1}</span>
                {label}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      {lesson ? (
        <div className={styles.workspace}>
          <div className={styles.lesson}>
            <div className={styles.counter}>
              <span>
                Schritt {step + 1} von {lessons.length}
              </span>
              <span aria-live="polite">
                <FiCheckCircle aria-hidden="true" /> {solved} gelöst
              </span>
            </div>
            <HelpArt key={lesson.id} motif={lesson.id} className={styles.art} />
            <div>
              <h2 tabIndex={-1} ref={heading}>
                {lesson.title}
              </h2>
              <p>{lesson.text}</p>
            </div>
          </div>
          <div className={styles.exercise}>
            <div className={styles.task}>
              <h3>{lesson.question}</h3>
              <p>{lesson.action}</p>
            </div>
            <TourExercises
              key={lesson.id}
              lesson={lesson.id}
              answers={answers}
              results={result.results}
              onAnswer={(patch) => {
                setAnswers((current) => ({ ...current, ...patch }));
                setShowHint(false);
                // Keep the search field in view while typing, especially with a mobile keyboard.
                if (lesson.id !== 'search') revealFeedback();
              }}
            />
            <div className={styles.feedback} role="status" data-correct={correct[lesson.id]}>
              {showHint ? (
                <span id="guide-hint">{lesson.hint}</span>
              ) : (
                message && (
                  <>
                    {correct[lesson.id] && <FiCheckCircle aria-hidden="true" />}
                    <span>{message}</span>
                  </>
                )
              )}
            </div>
            <div ref={controls} className={styles.controls}>
              {step > 0 && (
                <button
                  type="button"
                  className="circle-button"
                  title="Zurück"
                  aria-label="Vorheriger Schritt"
                  onClick={() => goTo(step - 1)}
                >
                  <FiArrowLeft aria-hidden="true" />
                </button>
              )}
              {!correct[lesson.id] && (
                <button
                  type="button"
                  className="plain-action"
                  aria-expanded={showHint}
                  aria-controls={showHint ? 'guide-hint' : undefined}
                  onClick={() => {
                    setShowHint(!showHint);
                    if (!showHint) revealFeedback();
                  }}
                >
                  <FiHelpCircle aria-hidden="true" />
                  Tipp
                </button>
              )}
              <button
                type="button"
                className={correct[lesson.id] ? 'pill-button is-primary' : 'pill-button'}
                disabled={last && firstOpen === step}
                onClick={() => goTo(complete ? lessons.length : last ? firstOpen : step + 1)}
              >
                {complete || (last && firstOpen === step)
                  ? 'Abschliessen'
                  : last
                    ? 'Offene Aufgabe'
                    : correct[lesson.id]
                      ? 'Weiter'
                      : 'Überspringen'}
                <FiArrowRight aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.finish}>
          <HelpArt motif="done" className={styles.art} />
          <div>
            <h2 tabIndex={-1} ref={heading}>
              Alle {solved} Aufgaben gelöst!
            </h2>
            <p>
              Du kannst jetzt Projekte finden, ihre Laufzeit ablesen und die Teams vergleichen.
              Probiere als Nächstes deine eigene Auswahl mit den Beispieldaten aus.
            </p>
            <div>
              <button type="button" className="pill-button" onClick={onPractice}>
                Frei üben <FiArrowRight aria-hidden="true" />
              </button>
              <button
                type="button"
                className="plain-action"
                onClick={() => {
                  setAnswers(initialAnswers());
                  goTo(0);
                }}
              >
                <FiRefreshCw aria-hidden="true" /> Neu starten
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
