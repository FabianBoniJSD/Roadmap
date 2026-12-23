import Link from 'next/link';
import { useRouter } from 'next/router';
import { useMemo, useEffect, useState, useRef } from 'react';
import {
  ADMIN_SESSION_CHANGED_EVENT,
  getAdminSessionState,
  hasAdminAccessToCurrentInstance,
  hasValidAdminSession,
  logout,
} from '@/utils/auth';
import ColorModeToggle from '@/components/ColorModeToggle';
import { INSTANCE_QUERY_PARAM, INSTANCE_COOKIE_NAME } from '@/utils/instanceConfig';
import {
  FiArrowUpRight,
  FiBookOpen,
  FiGift,
  FiGrid,
  FiHelpCircle,
  FiHome,
  FiLayers,
  FiLogIn,
  FiLogOut,
  FiMenu,
  FiMessageSquare,
  FiSettings,
  FiUser,
  FiX,
} from 'react-icons/fi';
import type { IconType } from 'react-icons';
import ActivityIndicator from './ActivityIndicator';
import OrbitLauncher from './OrbitLauncher';
import RoadmapMark from './RoadmapMark';
import { useNewRelease } from './useNewRelease';
import { Portrait } from './ProjectPeople';
import { prefixBasePath } from '@/utils/nextBasePath';

type RouteKey =
  'home' | 'instances' | 'roadmap' | 'help' | 'docs' | 'admin' | 'feedback' | 'releases';

type SiteHeaderProps = {
  activeRoute?: RouteKey;
  brandLabel?: string;
  authenticated?: boolean;
  initialIsAdmin?: boolean;
  selectedInstanceSlug?: string;
};

const INSTANCE_CONTEXT_CHANGED_EVENT = 'roadmap-instance-changed';

const NAV_ITEMS: Array<{
  key: RouteKey;
  href: string;
  label: string;
  icon: IconType;
}> = [
  { key: 'home', href: '/landing', label: 'Übersicht', icon: FiHome },
  { key: 'instances', href: '/instances', label: 'Instanzen', icon: FiLayers },
  { key: 'roadmap', href: '/roadmap', label: 'Roadmap', icon: FiGrid },
  { key: 'feedback', href: '/feedback', label: 'Feedback', icon: FiMessageSquare },
];

const deriveRouteKey = (pathname: string): RouteKey => {
  if (pathname === '/' || pathname.startsWith('/landing')) return 'home';
  if (pathname.startsWith('/instances')) return 'instances';
  if (pathname.startsWith('/roadmap')) return 'roadmap';
  if (pathname.startsWith('/help') || pathname.startsWith('/support')) return 'help';
  if (pathname.startsWith('/docs')) return 'docs';
  if (pathname.startsWith('/feedback')) return 'feedback';
  if (pathname.startsWith('/release-notes')) return 'releases';
  if (pathname.startsWith('/admin')) return 'admin';
  return 'home';
};

const SiteHeader: React.FC<SiteHeaderProps> = ({
  activeRoute,
  brandLabel,
  authenticated,
  initialIsAdmin,
  selectedInstanceSlug,
}) => {
  const router = useRouter();
  const pathname = router.pathname || '';
  const currentRoute = activeRoute ?? deriveRouteKey(pathname);
  const querySlug = useMemo(() => {
    const raw = router.query?.[INSTANCE_QUERY_PARAM];
    return Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
  }, [router.query]);

  const [cookieSlug, setCookieSlug] = useState<string>('');
  const [showAdminLink, setShowAdminLink] = useState(Boolean(initialIsAdmin));
  const [account, setAccount] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  const signedIn = authenticated ?? Boolean(account);
  const newRelease = useNewRelease(signedIn && currentRoute !== 'releases');

  useEffect(() => setMobileOpen(false), [router.asPath]);
  useEffect(() => {
    if (!mobileOpen) return;
    const closeOutside = (event: Event) => {
      if (!header.current?.contains(event.target as Node)) setMobileOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const updateCookieSlug = () => {
      try {
        const cookies = document.cookie || '';
        const match = cookies.match(
          new RegExp(`(?:^|;\\s*)${INSTANCE_COOKIE_NAME}=([^;\\s]+)`, 'i')
        );
        setCookieSlug(match?.[1] ? decodeURIComponent(match[1]) : '');
      } catch {
        setCookieSlug('');
      }
    };

    updateCookieSlug();
    window.addEventListener('focus', updateCookieSlug);
    window.addEventListener(ADMIN_SESSION_CHANGED_EVENT, updateCookieSlug);
    window.addEventListener(INSTANCE_CONTEXT_CHANGED_EVENT, updateCookieSlug);

    return () => {
      window.removeEventListener('focus', updateCookieSlug);
      window.removeEventListener(ADMIN_SESSION_CHANGED_EVENT, updateCookieSlug);
      window.removeEventListener(INSTANCE_CONTEXT_CHANGED_EVENT, updateCookieSlug);
    };
  }, [router.asPath]);

  const instanceSlug = selectedInstanceSlug ?? (querySlug || cookieSlug || '');
  const maybeQuery = instanceSlug ? { [INSTANCE_QUERY_PARAM]: instanceSlug } : undefined;
  const hasAdminHref = Boolean(instanceSlug);
  const brandHref = maybeQuery ? { pathname: '/landing', query: maybeQuery } : '/landing';

  useEffect(() => {
    let cancelled = false;
    const readAccount = async () => {
      const session = await getAdminSessionState();
      if (!cancelled) setAccount(session?.authenticated ? session.username || 'Angemeldet' : '');
    };
    void readAccount();
    window.addEventListener(ADMIN_SESSION_CHANGED_EVENT, readAccount);
    return () => {
      cancelled = true;
      window.removeEventListener(ADMIN_SESSION_CHANGED_EVENT, readAccount);
    };
  }, [router.pathname]);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      if (initialIsAdmin !== undefined) {
        if (!cancelled) setShowAdminLink(initialIsAdmin);
        return;
      }
      if (currentRoute === 'admin' && pathname !== '/admin/login') {
        if (!cancelled) setShowAdminLink(hasAdminHref);
        return;
      }

      if (!hasAdminHref) {
        if (!cancelled) setShowAdminLink(false);
        return;
      }

      try {
        const [hasSession, hasInstanceAdminAccess] = await Promise.all([
          hasValidAdminSession(),
          hasAdminAccessToCurrentInstance(),
        ]);
        if (!cancelled) setShowAdminLink(Boolean(hasSession && hasInstanceAdminAccess));
      } catch {
        if (!cancelled) setShowAdminLink(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [currentRoute, hasAdminHref, initialIsAdmin, pathname, instanceSlug]);

  const navLink = ({ key, href, label, icon: Icon }: (typeof NAV_ITEMS)[number]) => (
    <Link
      key={href}
      href={maybeQuery ? { pathname: href, query: maybeQuery } : href}
      className="ds-nav-link"
      aria-current={currentRoute === key ? 'page' : undefined}
      onClick={() => setMobileOpen(false)}
    >
      <Icon aria-hidden="true" />
      {label}
      {key === 'releases' && newRelease && (
        <span className="site-release-dot" role="img" aria-label="Neue Updates verfügbar" />
      )}
    </Link>
  );

  return (
    <header className="site-navigation" ref={header} data-open={mobileOpen}>
      <Link className="site-wordmark" href={brandHref}>
        <RoadmapMark />
        <span>
          {brandLabel ?? 'Roadmap'}
          <small>Kanton Basel-Stadt</small>
        </span>
      </Link>

      <ColorModeToggle />
      <button
        className="site-menu-toggle"
        type="button"
        ref={menuButton}
        aria-controls="site-menu"
        aria-expanded={mobileOpen}
        aria-label={mobileOpen ? 'Menü schliessen' : 'Menü öffnen'}
        onClick={() => setMobileOpen((open) => !open)}
      >
        {mobileOpen ? <FiX /> : <FiMenu />}
        {newRelease && !mobileOpen && <span className="site-release-dot" aria-hidden="true" />}
      </button>

      <div id="site-menu" className="site-menu">
        <nav className="ds-nav" aria-label="Hauptnavigation">
          {NAV_ITEMS.filter(
            (item) => item.key !== 'roadmap' || currentRoute === 'roadmap' || Boolean(instanceSlug)
          )
            .filter((item) => item.key !== 'feedback' || signedIn)
            .map(navLink)}
          {hasAdminHref &&
            showAdminLink &&
            navLink({ key: 'admin', href: '/admin', label: 'Adminbereich', icon: FiSettings })}
          <div className="site-nav-separator" />
          {signedIn &&
            navLink({
              key: 'releases',
              href: '/release-notes',
              label: 'Was ist neu?',
              icon: FiGift,
            })}
          {navLink({ key: 'help', href: '/help', label: 'Hilfe', icon: FiHelpCircle })}
          {navLink({ key: 'docs', href: '/docs', label: 'Dokumentation', icon: FiBookOpen })}
          <OrbitLauncher inline />
        </nav>
        <div className="site-profile">
          <Link
            href="/instances"
            className="site-account"
            title={account || (signedIn ? 'Meine Instanzen' : 'Bei der Instanzübersicht anmelden')}
          >
            {account && signedIn && instanceSlug ? (
              <span aria-hidden="true" className="site-portrait">
                <Portrait
                  key={account}
                  person={{
                    name: account,
                    imageUrl:
                      prefixBasePath('/api/user-photo') +
                      '?' +
                      new URLSearchParams({
                        self: '1',
                        size: 'S',
                        [INSTANCE_QUERY_PARAM]: instanceSlug,
                      }),
                  }}
                />
              </span>
            ) : signedIn ? (
              <FiUser aria-hidden="true" />
            ) : (
              <FiLogIn aria-hidden="true" />
            )}
            <span>{account || (signedIn ? 'Mein Konto' : 'Anmelden')}</span>
            <FiArrowUpRight aria-hidden="true" />
          </Link>
          {signedIn && (
            <button type="button" className="ds-nav-link site-logout" onClick={logout}>
              <FiLogOut aria-hidden="true" />
              Abmelden
            </button>
          )}
        </div>
      </div>
      {signedIn && instanceSlug && (
        <ActivityIndicator
          key={instanceSlug}
          instanceSlug={instanceSlug}
          onOpen={() => setMobileOpen(false)}
        />
      )}
    </header>
  );
};

export default SiteHeader;
