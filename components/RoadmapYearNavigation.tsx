import { FiCalendar, FiChevronLeft, FiChevronRight } from 'react-icons/fi';

interface RoadmapYearNavigationProps {
  year: number;
  onYearChange: (year: number) => void;
}

export default function RoadmapYearNavigation({ year, onYearChange }: RoadmapYearNavigationProps) {
  const today = new Date().getFullYear();
  return (
    <div className="year-navigation" role="group" aria-label="Jahr auswählen">
      <button
        type="button"
        aria-label="Vorheriges Jahr"
        disabled={year <= 1000}
        onClick={() => onYearChange(year - 1)}
      >
        <FiChevronLeft />
      </button>
      <button
        type="button"
        aria-label={year === today ? 'Aktuelles Jahr ' + year : 'Zum aktuellen Jahr ' + today}
        title={year === today ? 'Aktuelles Jahr' : 'Zum aktuellen Jahr'}
        aria-disabled={year === today}
        onClick={() => {
          if (year !== today) onYearChange(today);
        }}
      >
        <FiCalendar aria-hidden="true" />
        {year}
      </button>
      <button
        type="button"
        aria-label="Nächstes Jahr"
        disabled={year >= 9999}
        onClick={() => onYearChange(year + 1)}
      >
        <FiChevronRight />
      </button>
    </div>
  );
}
