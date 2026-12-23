import { prefixBasePath, resolveNextBasePathFromEnvLike } from './nextBasePath';

export function releaseAddress(value: unknown): string | null {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) return null;
  const address = value.trim().toLowerCase();
  if (!address || address.length > 254 || address.includes('#ext#')) return null;
  const [local, domain, extra] = address.split('@');
  if (!local || !domain || extra !== undefined || local.length > 64) return null;
  if (!/^[a-z0-9_+'%-]+(?:\.[a-z0-9_+'%-]+)*$/.test(local)) return null;
  const labels = domain.split('.');
  return labels.length > 1 &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    ? address
    : null;
}

type MailEnvironment = Record<string, string | undefined>;

export function releaseMailConfig(env: MailEnvironment = process.env) {
  const origin = env.APP_ORIGIN?.split(',')[0].trim() || env.ENTRA_REDIRECT_URI?.trim();
  const host = env.RELEASE_SMTP_HOST?.trim() || 'mail.bs.ch';
  const port = Number(env.RELEASE_SMTP_PORT?.trim() || 25);
  const from = env.RELEASE_MAIL_FROM?.trim() || 'no-reply-roadmap@jsd.bs.ch';
  const flag = env.RELEASE_MAIL_ENABLED?.trim().toLowerCase();
  if (!origin || !releaseAddress(from) || !Number.isInteger(port) || port < 1 || port > 65535)
    return null;
  if (!/^[a-z0-9.-]+$/i.test(host)) return null;
  try {
    // Never trust Host, Origin or URLs submitted by the editor for email links.
    const url = new URL(origin);
    if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return null;
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (flag ? flag !== 'true' : env.NODE_ENV !== 'production' || local) return null;
    const path = prefixBasePath('/release-notes', resolveNextBasePathFromEnvLike(env));
    return { host, port, from, url: url.origin + path };
  } catch {
    return null;
  }
}
export type ReleaseMailConfig = NonNullable<ReturnType<typeof releaseMailConfig>>;
