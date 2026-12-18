import { FiCode, FiCompass, FiGrid, FiTool } from 'react-icons/fi';
import type { IconType } from 'react-icons';
import type { Motif } from './HelpArt';

type Chapter = {
  title: string;
  icon: IconType;
  motif: Motif;
  entries: [label: string, href: string][];
};

export const chapters: Chapter[] = [
  {
    title: 'Erste Schritte',
    icon: FiCompass,
    motif: 'compass',
    entries: [
      ['Über die Roadmap', '/docs/erste-schritte'],
      ['Installation', '/docs/erste-schritte/installation'],
      ['Konfiguration', '/docs/erste-schritte/konfiguration'],
    ],
  },
  {
    title: 'Funktionen',
    icon: FiGrid,
    motif: 'tiles',
    entries: [
      ['Alle Funktionen', '/docs/funktionen'],
      ['Zeitstrahl und Kacheln', '/docs/funktionen/roadmap'],
      ['Projekte', '/docs/funktionen/projekte'],
      ['Kategorien', '/docs/funktionen/kategorien'],
      ['Feldtypen', '/docs/funktionen/feldtypen'],
    ],
  },
  {
    title: 'Administration',
    icon: FiTool,
    motif: 'lock',
    entries: [
      ['Admin-Anleitung', '/docs/admin'],
      ['Dashboard', '/docs/admin/dashboard'],
    ],
  },
  {
    title: 'API-Referenz',
    icon: FiCode,
    motif: 'pointer',
    entries: [
      ['Überblick', '/docs/api'],
      ['Projekte', '/docs/api/projekte'],
      ['Kategorien', '/docs/api/kategorien'],
      ['Feldtypen', '/docs/api/feldtypen'],
    ],
  },
];
