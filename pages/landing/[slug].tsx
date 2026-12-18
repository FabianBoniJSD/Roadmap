import { useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import type { GetServerSideProps } from 'next';
import prisma from '@/lib/prisma';
import styles from '@/components/Access.module.css';
import SiteHeader from '@/components/SiteHeader';
import { FiArrowRight, FiCheck, FiExternalLink } from 'react-icons/fi';

type LandingPreset = {
  title: string;
  subtitle: string;
  description: string;
  highlights: string[];
  sharePointUrl: string;
};

type LandingInstanceData = {
  slug: string;
  displayName: string;
  department: string | null;
  description: string | null;
  sharePointUrl: string;
  frontendTarget: string | null;
};

type LandingPageProps = {
  slug: string;
  preset: LandingPreset | null;
  instance: LandingInstanceData | null;
};

const appendInstanceQuery = (url: string, slug: string) => {
  if (!slug) return url;
  const [base, hash] = url.split('#');
  const separator = base.includes('?') ? '&' : '?';
  const withQuery = `${base}${separator}roadmapInstance=${encodeURIComponent(slug)}`;
  return hash ? `${withQuery}#${hash}` : withQuery;
};

const LANDING_PAGE_PRESETS: Record<string, LandingPreset> = {
  'jsd-projekte': {
    title: 'Roadmap Justiz- und Sicherheitsdepartement',
    subtitle: 'Strategische Initiativen im Überblick',
    description:
      'Transparenz über alle laufenden Vorhaben des Justiz- und Sicherheitsdepartements. Planungsstände, Abhängigkeiten und Verantwortlichkeiten auf einer Seite.',
    highlights: [
      'Quartals- und Monatsplanung für alle Projekte',
      'Filter nach Kategorien, Status und verantwortlichen Teams',
      'Direkte Links zu SharePoint-Dokumenten und Ansprechpartnern',
    ],
    sharePointUrl: 'https://spi.intranet.bs.ch/jsd/Projekte',
  },
  'bdm-projekte': {
    title: 'Roadmap Bau- und Verkehrsdepartement (BDM)',
    subtitle: 'Projekte koordinieren und priorisieren',
    description:
      'Alle digitalen und organisatorischen Initiativen des BDM auf einen Blick. Nutzen Sie die Roadmap, um Absprachen zu erleichtern und Fortschritte zu verfolgen.',
    highlights: [
      'Aktuelle Roadmap inklusive Budget- und Statusinformationen',
      'Einheitliche Sicht für Projektleitungen und Steuerungsgremien',
      'Einbindung der betrieblichen Teams über SharePoint Links',
    ],
    sharePointUrl: 'https://spi.intranet.bs.ch/bdm/Projekte',
  },
  'kapo-projekte': {
    title: 'Roadmap Kantonspolizei Basel-Stadt',
    subtitle: 'Digitale Einsatz- und Verwaltungsprojekte',
    description:
      'Vom Pilot bis zum Roll-out: Die Roadmap der Kantonspolizei zeigt, welche Projekte die Einsatzfähigkeit und Zusammenarbeit verbessern.',
    highlights: [
      'Statusmeldungen für alle Roadmap-Initiativen',
      'Schwerpunkt: operative Digitalisierung und Infrastruktur',
      'Transparente Kommunikation gegenüber Führung und Teams',
    ],
    sharePointUrl: 'https://spi.intranet.bs.ch/kapo/Projekte',
  },
  'jsd-it-projekte': {
    title: 'Roadmap IT + Digital (JSD)',
    subtitle: 'Technologische Meilensteine planen',
    description:
      'Die IT + Digital Roadmap bündelt technische Projekte, Plattform-Updates und Integrationen des Justiz- und Sicherheitsdepartements.',
    highlights: [
      'Priorisierte Roadmap für IT- und Digitalinitiativen',
      'Synchronisation mit Fachbereichen und Betrieb',
      'Direkter Zugang zu Dokumentation und Ansprechpartnern',
    ],
    sharePointUrl: 'https://spi.intranet.bs.ch/jsd/it/Projekte',
  },
  'jsd-stab-projekte': {
    title: 'Roadmap Stab JSD',
    subtitle: 'Koordination und Steuerung',
    description:
      'Der Stab des Justiz- und Sicherheitsdepartements begleitet alle Projekte mit zentraler Bedeutung. Nutzen Sie die Roadmap als Lagebild.',
    highlights: [
      'Transparenz für Leitung und Stabsbereiche',
      'Projektfortschritt und nächste Meilensteine im Blick',
      'Verzahnung mit Programmen der übrigen Organisationseinheiten',
    ],
    sharePointUrl: 'https://spi.intranet.bs.ch/jsd/Stab/Projekte',
  },
};

const isRecord = (value: unknown): Record<string, unknown> | undefined => {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
};

const toTrimmedString = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const firstStringFromArray = (value: unknown): string | null => {
  if (!Array.isArray(value)) return null;
  for (const entry of value) {
    const candidate = toTrimmedString(entry);
    if (candidate) return candidate;
  }
  return null;
};

const parseMetadata = (settingsJson?: string | null): Record<string, unknown> | undefined => {
  if (!settingsJson) return undefined;
  try {
    const parsed = JSON.parse(settingsJson);
    return isRecord(parsed?.metadata) || isRecord(parsed) || undefined;
  } catch {
    return undefined;
  }
};

const buildTargetFromHost = (hostValue: string | null, path?: string | null): string | null => {
  if (!hostValue) return null;
  const trimmedHost = hostValue.replace(/^\s+|\s+$/g, '');
  if (!trimmedHost) return null;
  const protocolMatch = /^https?:\/\//i.test(trimmedHost);
  const host = protocolMatch ? trimmedHost : `https://${trimmedHost}`;
  if (!path) return host;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  if (path.startsWith('/')) return `${host}${path}`;
  return `${host}/${path}`;
};

const resolveFrontendTarget = (settingsJson: string | null, hosts: string[]): string | null => {
  const metadata = parseMetadata(settingsJson);
  const frontendConfig = isRecord(metadata?.frontend);
  const directUrl = toTrimmedString(metadata?.frontendUrl) || toTrimmedString(frontendConfig?.url);
  if (directUrl) {
    return directUrl;
  }
  const hostCandidate =
    toTrimmedString(metadata?.frontendHost) ||
    firstStringFromArray(metadata?.frontendHosts) ||
    toTrimmedString(frontendConfig?.host) ||
    hosts[0] ||
    null;
  if (!hostCandidate) return null;
  const pathCandidate =
    toTrimmedString(metadata?.frontendPath) || toTrimmedString(frontendConfig?.path) || null;
  return buildTargetFromHost(hostCandidate, pathCandidate);
};

const LandingPage = ({ slug, preset, instance }: LandingPageProps) => {
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const title = instance?.displayName ?? preset?.title ?? 'Roadmap Übersicht';
  const subtitle =
    instance?.department ?? preset?.subtitle ?? 'Gemeinsame Planung und Transparenz schaffen';
  const description =
    instance?.description ??
    preset?.description ??
    'Die Roadmap bündelt Projekte, macht Fortschritte sichtbar und erleichtert die Abstimmung zwischen allen Beteiligten.';
  const sharePointUrl = preset?.sharePointUrl ?? instance?.sharePointUrl ?? null;
  const highlights = preset?.highlights ?? [
    'Projekte nach Status, Zeitraum und Kategorie filtern',
    'Aktuelle Fortschrittsmeldungen im Team teilen',
    'Direkter Zugriff auf Dokumente und Ansprechpartner',
  ];

  const redirectTarget = instance?.frontendTarget ?? null;

  const handleStart = async () => {
    if (!instance) return;
    try {
      setStarting(true);
      setError(null);
      const target = redirectTarget || '/roadmap';
      window.location.href = appendInstanceQuery(target, instance.slug);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unbekannter Fehler';
      setError(message);
      setStarting(false);
    }
  };

  return (
    <>
      <Head>
        <title>{`${title} | Roadmap Landing`}</title>
      </Head>
      <div className="ds-page-shell">
        <SiteHeader activeRoute="instances" />
        <main className={styles.main}>
          <div className={styles.welcome}>
            <section className={styles.form}>
              <p>{subtitle}</p>
              <h1>{title}</h1>
              <p>{description}</p>
              {instance && (
                <button
                  className="pill-button is-primary"
                  type="button"
                  onClick={handleStart}
                  disabled={starting}
                >
                  {starting ? 'Weiterleitung …' : 'Roadmap starten'}
                  <FiArrowRight aria-hidden="true" />
                </button>
              )}
              {error && <p role="alert">{error}</p>}
            </section>
            <section className={styles.information}>
              <h2>In dieser Roadmap</h2>
              <ul>
                {highlights.map((highlight) => (
                  <li key={highlight}>
                    <FiCheck aria-hidden="true" />
                    {highlight}
                  </li>
                ))}
              </ul>
              {sharePointUrl && (
                <a href={sharePointUrl} className="pill-button" target="_blank" rel="noreferrer">
                  SharePoint öffnen
                  <FiExternalLink aria-hidden="true" />
                </a>
              )}
            </section>
            <section className={styles.information}>
              <h2>Kontakt und Hilfe</h2>
              <div className={styles.links}>
                <Link href="/help/erste-schritte">Erste Schritte</Link>
                <Link href="/feedback">Feedback geben</Link>
                <Link href="/support">Support kontaktieren</Link>
                <a href="mailto:roadmap@jsd.bs.ch">roadmap@jsd.bs.ch</a>
              </div>
            </section>
          </div>
        </main>
        <footer className="dashboard-footer">
          <Link href="/instances">Alle Instanzen</Link>
          <span>{instance?.slug || slug}</span>
        </footer>
      </div>
    </>
  );
};

export const getServerSideProps: GetServerSideProps<LandingPageProps> = async ({ params }) => {
  const slugParam = params?.slug;
  const slug =
    typeof slugParam === 'string' ? slugParam : Array.isArray(slugParam) ? slugParam[0] : null;
  if (!slug) {
    return { notFound: true };
  }

  const record = await prisma.roadmapInstance.findFirst({
    where: { landingPage: slug },
    include: { hosts: true },
  });

  const instance: LandingInstanceData | null = record
    ? {
        slug: record.slug,
        displayName: record.displayName,
        department: record.department ?? null,
        description: record.description ?? null,
        sharePointUrl: (record.sharePointSiteUrlProd || record.sharePointSiteUrlDev).replace(
          /\/$/,
          ''
        ),
        frontendTarget: resolveFrontendTarget(
          record.settingsJson ?? null,
          record.hosts.map((host) => host.host)
        ),
      }
    : null;

  const preset = LANDING_PAGE_PRESETS[slug] ?? null;

  if (!instance && !preset) {
    return { notFound: true };
  }

  return {
    props: {
      slug,
      preset,
      instance,
    },
  };
};

export default LandingPage;
