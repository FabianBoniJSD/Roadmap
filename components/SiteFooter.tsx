import Link from 'next/link';

const SiteFooter = () => (
  <footer className="site-footer-shell">
    <div>
      <span>© {new Date().getFullYear()} Justiz- und Sicherheitsdepartement Basel-Stadt</span>
      <nav aria-label="Weiterführende Links">
        <Link href="/help">Hilfe</Link>
        <Link href="/docs">Dokumentation</Link>
        <Link href="/support">Support</Link>
      </nav>
    </div>
  </footer>
);

export default SiteFooter;
