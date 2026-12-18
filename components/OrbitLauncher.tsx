import { FiArrowUpRight, FiMessageCircle } from 'react-icons/fi';
import { ORBIT_URL } from '@/utils/orbit';

const OrbitLauncher = ({ inline = false }: { inline?: boolean }) => (
  <a
    href={ORBIT_URL}
    target="_blank"
    rel="noopener noreferrer"
    className={inline ? 'ds-nav-link site-support' : 'orbit-launcher'}
    aria-label="Support in neuem Fenster öffnen"
  >
    <FiMessageCircle aria-hidden="true" />
    <span className={inline ? undefined : 'orbit-launcher-label'}>Support</span>
    {inline && <FiArrowUpRight aria-hidden="true" />}
  </a>
);

export default OrbitLauncher;
