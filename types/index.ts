export interface Project {
  id: string;
  sourceProjectId?: string;
  title: string;
  /** 'short' = Kurzzeitprojekt, 'long' = normales (Langzeit) Projekt */
  projectType?: 'short' | 'long';
  category: string;
  categoryLabel?: string;
  startQuarter: string;
  endQuarter: string;
  description: string;
  status: 'planned' | 'in-progress' | 'completed' | 'paused' | 'cancelled';
  ProjectFields: string[];
  badges?: string[];
  /** Stable instance slugs used as explicit cross-instance publication targets. */
  mirrorTargetInstanceSlugs?: string[];
  isReadOnlyMirror?: boolean;
  mirrorSourceInstanceSlug?: string;
  mirrorSourceInstanceName?: string;
  projektleitung: string;
  projektleitungIdentifier?: string;
  projektleitungImageUrl?: string | null;
  /** Viewer scope for legacy entries containing several names in a single field. */
  photoInstanceSlug?: string;
  teamMembers?: TeamMember[];
  bisher: string;
  zukunft: string;
  fortschritt: number;
  geplante_umsetzung: string;
  budget: string;
  startDate: string; // Neues Feld für exaktes Startdatum
  endDate: string; // Neues Feld für exaktes Enddatum
  links?: { id: string; title: string; url: string }[]; // Neues Feld für Links
  // Optional neue Felder für phasenbasierten Fortschritt & Meilenstein
  projektphase?:
    'initialisierung' | 'konzept' | 'realisierung' | 'einführung' | 'einfuehrung' | 'abschluss';
  naechster_meilenstein?: string;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  icon: string;
  parentId?: string; // Added for subcategories support
  isSubcategory?: boolean; // Added for easier filtering
}

export type ProjectOrderByCategory = Record<string, string[]>;

export interface TeamMember {
  id?: string;
  name: string;
  role: string;
  userIdentifier?: string;
  imageUrl?: string | null;
  projectId?: string;
}

export interface Field {
  id: string;
  type: string;
  value: string;
  projectId: string;
}

export interface ProjectLink {
  id: string;
  title: string;
  url: string;
  projectId?: string;
}

export interface AppSettings {
  id: string;
  key: string;
  value: string;
  description?: string;
}

export interface InstanceBadgeOption {
  slug: string;
  displayName: string;
  badge: string;
  hasDirectAccess?: boolean;
}

export interface MirroringSourceFailure {
  slug: string;
  displayName: string;
}
