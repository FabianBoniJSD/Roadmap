import {
  FiBookOpen,
  FiCompass,
  FiEdit3,
  FiFilter,
  FiFolder,
  FiHelpCircle,
  FiLayers,
  FiLifeBuoy,
  FiSettings,
  FiShield,
  FiSliders,
  FiTool,
} from 'react-icons/fi';
import type { Guide } from './GuideLinks';

export const topics = {
  tour: {
    title: 'Erste Schritte',
    description: 'Schritt für Schritt mit Beispielprojekten üben',
    href: '/help/erste-schritte',
    icon: FiCompass,
    keywords: 'Tour Einstieg Anleitung Übungen Grundlagen Zeitstrahl',
  },
  find: {
    title: 'Projekte finden und vergleichen',
    description: 'Suche und Filter kombinieren',
    href: '/help/projekte-ansehen',
    icon: FiFilter,
    keywords:
      'Roadmap lesen Zeitstrahl Kacheln Zeitraum Wochen Quartale Jahr Monat Ansicht teilen Link Excel',
  },
  report: {
    title: 'Projekte melden',
    description: 'Ein Vorhaben ergänzen oder korrigieren',
    href: '/help/projekte-melden',
    icon: FiEdit3,
    keywords: 'Projekt Daten Fehler Änderung Kontakt Feedback Feature Wunsch',
  },
  faq: {
    title: 'Häufige Fragen',
    description: 'Fehlende Projekte, Zugang und Anmeldung klären',
    href: '/help/faq',
    icon: FiHelpCircle,
    keywords: 'FAQ Probleme Lösungen Login Microsoft Suchergebnisse Filter Störung',
  },
  admin: {
    title: 'Administration',
    description: 'Leitfaden für Instanz-Admins',
    href: '/help/admin',
    icon: FiTool,
    keywords: 'Dashboard Verwalten Adminbereich',
  },
  projects: {
    title: 'Projekte verwalten',
    description: 'Projekte anlegen, aktualisieren und entfernen',
    href: '/help/admin/projekte-verwalten',
    icon: FiSliders,
    keywords: 'Admin Pflichtfelder Spiegelung löschen SharePoint Kurzzeit Langzeit',
  },
  categories: {
    title: 'Kategorien verwalten',
    description: 'Bereiche, Farben und Symbole zuordnen',
    href: '/help/admin/kategorien-verwalten',
    icon: FiFolder,
    keywords: 'Admin Kategorie Namen Icon ändern löschen',
  },
  design: {
    title: 'Einstellungen und Design',
    description: 'Titel und Akzentfarbe der Instanz ändern',
    href: '/help/admin/einstellungen-und-design',
    icon: FiSettings,
    keywords: 'Admin Farbverlauf gradientFrom gradientTo siteTitle Farben Hell Dunkel Modus',
  },
  roles: {
    title: 'Rechte und Zugang',
    description: 'Leserechte und Admin-Rollen prüfen',
    href: '/help/admin/rechte-und-zugang',
    icon: FiShield,
    keywords: 'Berechtigung Microsoft SSO anmelden Superadmin Zugriff instanz',
  },
  support: {
    title: 'Support kontaktieren',
    description: 'Zugriffsprobleme oder Störungen melden',
    href: '/support',
    icon: FiLifeBuoy,
    keywords: 'Hilfe Support Kontakt Fehler Nachricht E-Mail Ticket Orbit',
  },
  docs: {
    title: 'Dokumentation',
    description: 'Technische Grundlagen und Schnittstellen',
    href: '/docs',
    icon: FiBookOpen,
    keywords: 'API Installation Konfiguration',
  },
} satisfies Record<string, Guide & { keywords: string }>;

export const openRoadmap: Guide = {
  title: 'Roadmap öffnen',
  description: 'Zu deinen freigegebenen Projekten',
  href: '/roadmap',
  icon: FiLayers,
};
export const adminTopics = [topics.projects, topics.categories, topics.design, topics.roles];

export function findTopics(query: string) {
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss');
  const words = normalize(query).trim().split(/\s+/);
  return Object.values(topics).filter(({ title, description, keywords }) => {
    const haystack = normalize([title, description, keywords].join(' '));
    return words.every((word) => haystack.includes(word));
  });
}
