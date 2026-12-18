/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/ban-ts-comment, @typescript-eslint/no-require-imports */
import type { NextApiRequest, NextApiResponse } from 'next';
import { resolveSharePointSiteUrl } from '@/utils/sharepointEnv';
import { getSharePointAuthHeaders, SharePointAuthContext } from '@/utils/spAuth';
import { normalizeSharePointStrategy } from '@/utils/sharePointStrategy';
import { isDirectoryPhotoRead, isProfilePictureFile } from '@/utils/sharePointPhotos';
import { getPrimaryCredentials } from '@/utils/userCredentials';
import {
  getInstanceConfigBySlug,
  getInstanceConfigFromRequest,
  INSTANCE_QUERY_PARAM,
} from '@/utils/instanceConfig';
import type { RoadmapInstanceConfig } from '@/types/roadmapInstance';
import { sharePointHttpsAgent, sharePointDispatcher } from '@/utils/httpsAgent';
import { requireUserSession } from '@/utils/apiAuth';
import {
  isAdminSessionAllowedForInstance,
  isReadSessionAllowedForInstance,
} from '@/utils/instanceAccessServer';
import { isTrustedInternalApiRequest } from '@/utils/internalApiAuth';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import {
  buildGlobalSharePointPeoplePickerInstance,
  isSharePointPeoplePickerPath,
  resolveSharePointPeoplePickerSourceSlug,
  SHAREPOINT_PEOPLE_PICKER_GLOBAL_SCOPE,
  SHAREPOINT_PEOPLE_PICKER_SCOPE_PARAM,
} from '@/utils/sharePointPeoplePickerSource';
import {
  extractSharePointDigest,
  getSharePointAuthFailureStatus,
  getSharePointWriteFailure,
  getSafeRequestDigest,
  isUsableSharePointContextInfoResponse,
  normalizeSharePointODataPayload,
} from '@/utils/sharePointOData';
import { ensureKerberosTicket } from '@/utils/kerberosTicket';

export const config = {
  api: {
    // The proxy must preserve binary attachment chunks byte-for-byte.
    bodyParser: false,
  },
};

// @ts-ignore child_process without node types in some build envs
const { execFile } = require('child_process');
const fsPromises = require('fs/promises');
const os = require('os');
const nodePath = require('path');

const quoteCurlConfigValue = (value: string): string =>
  `"${value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')}"`;

async function prepareCurlCredentialConfig(
  originalArgs: string[],
  credentials?: string
): Promise<{ args: string[]; cleanup: () => Promise<void> }> {
  if (credentials === undefined) {
    return { args: [...originalArgs], cleanup: async () => undefined };
  }

  const directory = await fsPromises.mkdtemp(nodePath.join(os.tmpdir(), 'roadmap-curl-'));
  const configPath = nodePath.join(directory, 'credentials.conf');
  await fsPromises.writeFile(configPath, `user = ${quoteCurlConfigValue(credentials)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  await fsPromises.chmod(directory, 0o700).catch(() => undefined);

  return {
    args: ['--config', configPath, ...originalArgs],
    cleanup: () => fsPromises.rm(directory, { recursive: true, force: true }),
  };
}

async function runCurl(
  args: string[],
  options: {
    timeout?: number;
    input?: Buffer | string;
    maxBuffer?: number;
    credentials?: string;
  } = {}
): Promise<{ stdout: string; stderr: string }> {
  const { timeout = 20000, input, maxBuffer = 50 * 1024 * 1024, credentials } = options;
  const prepared = await prepareCurlCredentialConfig(args, credentials);
  try {
    return await new Promise((resolve, reject) => {
      const child = execFile(
        'curl',
        prepared.args,
        { timeout, maxBuffer },
        (err: any, stdout: string, stderr: string) => {
          if (err) return reject(Object.assign(err, { stderr }));
          resolve({ stdout, stderr });
        }
      );
      if (input !== undefined && input !== null && child && child.stdin) {
        child.stdin.on('error', () => {
          /* ignore broken pipe */
        });
        child.stdin.end(input);
      }
    });
  } finally {
    await prepared.cleanup();
  }
}

async function runCurlBuffer(
  args: string[],
  options: {
    timeout?: number;
    input?: Buffer | string;
    maxBuffer?: number;
    credentials?: string;
  } = {}
): Promise<{ stdout: Buffer; stderr: string }> {
  const { timeout = 20000, input, maxBuffer = 50 * 1024 * 1024, credentials } = options;
  const prepared = await prepareCurlCredentialConfig(args, credentials);
  try {
    return await new Promise((resolve, reject) => {
      const child = execFile(
        'curl',
        prepared.args,
        { timeout, maxBuffer, encoding: 'buffer' as BufferEncoding },
        (err: any, stdout: Buffer | string, stderr: Buffer | string) => {
          const stdoutBuffer = Buffer.isBuffer(stdout) ? stdout : Buffer.from(String(stdout || ''));
          const stderrText = Buffer.isBuffer(stderr)
            ? stderr.toString('utf8')
            : String(stderr || '');
          if (err) return reject(Object.assign(err, { stderr: stderrText }));
          resolve({ stdout: stdoutBuffer, stderr: stderrText });
        }
      );
      if (input !== undefined && input !== null && child && child.stdin) {
        child.stdin.on('error', () => {
          /* ignore broken pipe */
        });
        child.stdin.end(input);
      }
    });
  } finally {
    await prepared.cleanup();
  }
}

// Simple in-memory cache for curl mode GET responses
interface CurlCacheEntry {
  expires: number;
  payload: any;
}
const curlCache: Record<string, CurlCacheEntry> = {};
type CurlAuthScheme = 'negotiate' | 'ntlm';
const kerberos401FailuresByTarget: Record<string, number> = {};
const ntlmPreferredTargets: Record<string, true> = {};

const getTargetAuthScope = (targetUrl: string) => {
  const trimmed = String(targetUrl || '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/(?:_api|_layouts)\/.*$/i, '').replace(/\/+$/, '');
};

const getKerberosFailureKey = (instanceSlug: string, targetUrl: string) =>
  `${instanceSlug}|${getTargetAuthScope(targetUrl) || targetUrl}`;

const getNtlmFallbackThreshold = () => {
  const raw = process.env.SP_KERBEROS_NTLM_FALLBACK_AFTER_401S;
  const parsed = Number.parseInt(String(raw || ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  if (process.env.SP_PROXY_DEBUG === 'true') return parsed;
  return 1;
};

const getKerberosFailureCount = (instanceSlug: string, targetUrl: string) => {
  const key = getKerberosFailureKey(instanceSlug, targetUrl);
  return kerberos401FailuresByTarget[key] || 0;
};

const incrementKerberosFailureCount = (instanceSlug: string, targetUrl: string) => {
  const key = getKerberosFailureKey(instanceSlug, targetUrl);
  const next = (kerberos401FailuresByTarget[key] || 0) + 1;
  kerberos401FailuresByTarget[key] = next;
  return next;
};

const resetKerberosFailureCount = (instanceSlug: string, targetUrl: string) => {
  const key = getKerberosFailureKey(instanceSlug, targetUrl);
  delete kerberos401FailuresByTarget[key];
};

const prefersNtlm = (instanceSlug: string, targetUrl: string) => {
  const key = getKerberosFailureKey(instanceSlug, targetUrl);
  return ntlmPreferredTargets[key] === true;
};

const setPreferredCurlAuthScheme = (
  instanceSlug: string,
  targetUrl: string,
  authScheme: CurlAuthScheme
) => {
  const key = getKerberosFailureKey(instanceSlug, targetUrl);
  if (authScheme === 'ntlm') {
    ntlmPreferredTargets[key] = true;
    return;
  }
  delete ntlmPreferredTargets[key];
};

const invalidateCurlCache = () => {
  for (const k of Object.keys(curlCache)) delete curlCache[k];
};

const applyNoCacheHeaders = (res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  const maybeRemovable = res as NextApiResponse & { removeHeader?: (name: string) => void };
  if (typeof maybeRemovable.removeHeader === 'function') {
    maybeRemovable.removeHeader('etag');
  }
};

// Whitelisted lists for safety
const ALLOWED_LISTS = new Set([
  'Roadmap Projects',
  'Roadmap Documents',
  'Roadmap Categories',
  'Roadmap Settings',
  'Roadmap FieldTypes',
  'Roadmap Field Types',
  'Roadmap Fields',
  'Roadmap Team Members',
  'Roadmap Project Links',
]);

const decodeSharePointArg = (value: string): string => {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    /* ignore decode errors */
  }
  return decoded.replace(/''/g, "'");
};

const isAllowedRoadmapAttachmentPath = (serverRelativePathRaw: string): boolean => {
  const decodedPath = decodeSharePointArg(serverRelativePathRaw).replace(/\\/g, '/').toLowerCase();

  if (!decodedPath.includes('/attachments')) return false;

  for (const title of ALLOWED_LISTS) {
    const lower = title.toLowerCase();
    const compact = lower.replace(/\s+/g, '');
    if (
      decodedPath.includes(`/lists/${lower}`) ||
      decodedPath.includes(`/lists/${compact}`) ||
      decodedPath.includes(`/lists/${lower.replace(/\s+/g, '%20')}`)
    ) {
      return true;
    }
  }

  return false;
};

const isAllowedRoadmapDocumentLibraryPath = (serverRelativePathRaw: string): boolean => {
  const decodedPath = decodeSharePointArg(serverRelativePathRaw).replace(/\\/g, '/').toLowerCase();
  const segments = decodedPath.split('/');
  if (segments.includes('..') || segments.includes('.')) return false;
  return segments.some((part) => part === 'roadmap documents' || part === 'roadmapdocuments');
};

// Allow /_api/contextinfo for digest retrieval
export function isAllowedPath(path: string, method = 'GET', trustedInternal = false) {
  // Normalize trailing slashes (except root) so /_api/contextinfo/ is treated like /_api/contextinfo
  const cleaned = path.endsWith('/') ? path.replace(/\/+$/, '') : path;
  if (cleaned === '/_api/contextinfo') return true;
  // Allow querying basic web metadata (title/template) for compatibility checks
  if (cleaned === '/_api/web') return true;
  // Allow current user lookup for authentication checks
  if (cleaned === '/_api/web/currentuser') return true;
  // Allow current user's SharePoint groups (needed for Owners membership checks)
  if (cleaned === '/_api/web/currentuser/Groups') return true;
  // Allow querying the site's associated owners group (Id/Title)
  if (cleaned === '/_api/web/AssociatedOwnerGroup') return true;

  // Allow membership checks for scoped admin site groups only.
  // This is used for instance authorization when Entra group claims are missing.
  // Restrict to group names admin-* or superadmin to avoid enabling general group enumeration.
  const siteGroupMatch = cleaned.match(
    /^\/\_api\/web\/sitegroups\/getByName\('([^']+)'\)(?:\/users)?$/i
  );
  if (siteGroupMatch && siteGroupMatch[1]) {
    let rawTitle = siteGroupMatch[1];
    try {
      rawTitle = decodeURIComponent(rawTitle);
    } catch {
      /* ignore */
    }
    const normalizedTitle = String(rawTitle).replace(/''/g, "'").trim().toLowerCase();
    if (normalizedTitle === 'superadmin' || normalizedTitle.startsWith('admin-')) {
      return true;
    }
    return false;
  }
  // Allow People Picker API used by admin search
  if (
    /^\/_api\/SP\.UI\.ApplicationPages\.ClientPeoplePickerWebServiceInterface\.clientPeoplePickerSearchUser$/i.test(
      cleaned
    )
  )
    return true;
  // Allow SharePoint User Profiles properties lookup
  if (/^\/_api\/SP\.UserProfiles\.PeopleManager\/GetPropertiesFor\(/i.test(cleaned)) return true;
  // Allow userphoto handler for profile images
  if (/^\/_layouts\/15\/userphoto\.aspx/i.test(cleaned)) return true;
  // Allow direct profile picture library URLs returned by SharePoint user profiles
  if (isProfilePictureFile(cleaned)) return method === 'GET' || method === 'HEAD';
  // Allow People Picker API used by admin user search
  if (
    /^\/_api\/SP\.UI\.ApplicationPages\.ClientPeoplePickerWebServiceInterface\.clientPeoplePickerSearchUser$/i.test(
      cleaned
    )
  )
    return true;
  if (cleaned === '/_api/web/ensureuser') return trustedInternal && method === 'POST';
  if (/^\/_api\/web\/siteusers(?:\/getByEmail\('[^']+'\))?$/i.test(cleaned)) return true;
  if (/^\/_api\/web\/getuserbyid\(\d+\)(?:\/groups)?$/i.test(cleaned)) return true;

  // Allow attachment operations by server-relative URL, but only inside whitelisted Roadmap list paths.
  // OData string literals escape an apostrophe by doubling it.
  const folderByServerRelativeUrlMatch = cleaned.match(
    /^\/_api\/web\/GetFolderByServerRelativeUrl\('((?:[^']|'')+)'\)(?:(?:\/Folders\/add\('([^']+)'\))|\/Files)?$/i
  );
  if (folderByServerRelativeUrlMatch?.[1]) {
    return (
      isAllowedRoadmapAttachmentPath(folderByServerRelativeUrlMatch[1]) ||
      isAllowedRoadmapDocumentLibraryPath(folderByServerRelativeUrlMatch[1])
    );
  }

  const folderFilesAddMatch = cleaned.match(
    /^\/\_api\/web\/GetFolderByServerRelativeUrl\('((?:[^']|'')+)'\)\/Files\/add\(url='((?:[^'/]|'')+)',overwrite=(?:true|false)\)$/i
  );
  if (folderFilesAddMatch?.[1]) {
    return (
      isAllowedRoadmapAttachmentPath(folderFilesAddMatch[1]) ||
      isAllowedRoadmapDocumentLibraryPath(folderFilesAddMatch[1])
    );
  }

  const fileByServerRelativeUrlMatch = cleaned.match(
    /^\/\_api\/web\/GetFileByServerRelativeUrl\('((?:[^']|'')+)'\)(?:\/(?:\$value|ListItemAllFields|StartUpload\([^)]*\)|ContinueUpload\([^)]*\)|FinishUpload\([^)]*\)))?$/i
  );
  if (fileByServerRelativeUrlMatch?.[1]) {
    return (
      isAllowedRoadmapAttachmentPath(fileByServerRelativeUrlMatch[1]) ||
      isAllowedRoadmapDocumentLibraryPath(fileByServerRelativeUrlMatch[1])
    );
  }

  if (cleaned === '/_api/web/lists') return trustedInternal && method === 'POST';
  if (/^\/_api\/web\/lists\(guid'[0-9a-f-]{36}'\)$/i.test(cleaned)) {
    return trustedInternal && method === 'POST';
  }
  if (!cleaned.startsWith('/_api/web/lists/getByTitle')) return false;
  const match = cleaned.match(/^\/_api\/web\/lists\/getByTitle\('([^']+)'\)(.*)$/i);
  if (!match) return false;
  const rawTitle = match[1];
  let decodedTitle = rawTitle;
  try {
    decodedTitle = decodeURIComponent(rawTitle);
  } catch {
    /* ignore decode errors */
  }
  const operation = match[2] || '';
  const isPermissionProbe = /^RoadmapHealthProbe_[a-z0-9]+$/i.test(decodedTitle);
  if (!ALLOWED_LISTS.has(decodedTitle) && !ALLOWED_LISTS.has(rawTitle)) {
    // Permission probes are created and deleted only by signed internal provisioning calls.
    // They must never expose list subresources or become available through browser requests.
    return (
      trustedInternal &&
      (method === 'GET' || method === 'POST') &&
      isPermissionProbe &&
      operation === ''
    );
  }
  return (
    operation === '' ||
    /^\/items(?:\(\d+\))?$/i.test(operation) ||
    /^\/fields$/i.test(operation) ||
    /^\/fields\(guid'[0-9a-f-]{36}'\)$/i.test(operation) ||
    /^\/fields\/getByInternalNameOrTitle\('[^']+'\)$/i.test(operation) ||
    /^\/fields\/CreateFieldAsXml$/i.test(operation) ||
    /^\/RootFolder(?:\/Properties)?$/i.test(operation)
  );
}

// Basic in-process digest cache (optional, improves performance for writes)
interface DigestCacheEntry {
  value: string;
  expires: number;
}
const digestCache: Record<string, DigestCacheEntry> = {};
const normalizeDigestKey = (site: string) => site.replace(/\/+$/, '').toLowerCase();

async function getDigest(site: string, auth: SharePointAuthContext): Promise<string> {
  const cacheKey = normalizeDigestKey(site);
  const now = Date.now();
  const cached = digestCache[cacheKey];
  if (cached && cached.expires > now) return cached.value;
  const url = site.replace(/\/$/, '') + '/_api/contextinfo';
  const headers: Record<string, string> = {
    Accept: 'application/json;odata=nometadata',
    'Content-Length': '0',
    ...auth.headers,
  };
  const makeFetchOpts = () => ({
    method: 'POST',
    headers,
    // @ts-ignore undici fetch supports dispatcher
    dispatcher: sharePointDispatcher ?? undefined,
    // @ts-ignore optional legacy agent
    agent: sharePointHttpsAgent,
  });
  const r = await fetch(url, makeFetchOpts() as any);
  if (!r.ok) throw new Error('Failed to get contextinfo');
  const j = await r.json();
  const digest = extractSharePointDigest(j);
  if (!digest) throw new Error('SharePoint contextinfo did not contain a FormDigestValue');
  digestCache[cacheKey] = {
    value: digest.value,
    expires: now + Math.max(1, digest.timeoutSeconds - 60) * 1000,
  };
  return digestCache[cacheKey].value;
}

const bufferToArrayBuffer = (buf: Buffer): ArrayBuffer => {
  const copy = new Uint8Array(buf.length);
  copy.set(buf);
  return copy.buffer;
};

export async function readRawBodyBuffer(req: NextApiRequest, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req as any as AsyncIterable<unknown>) {
    let buffer: Buffer;
    if (typeof chunk === 'string') {
      buffer = Buffer.from(chunk);
    } else if (chunk instanceof Uint8Array) {
      buffer = Buffer.from(chunk);
    } else if (chunk) {
      buffer = Buffer.from(chunk as ArrayBufferLike);
    } else {
      continue;
    }
    total += buffer.byteLength;
    if (total > maxBytes) {
      throw new Error('sharepoint-proxy-body-too-large');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks as unknown as readonly Uint8Array[]);
}

const buildSharePointTargetUrl = (site: string, fullPath: string): string => {
  const normalizedSite = site.replace(/\/+$/, '');
  if (/^https?:\/\//i.test(fullPath)) return fullPath;

  try {
    const siteUrl = new URL(normalizedSite);
    const sitePath = siteUrl.pathname.replace(/\/+$/, '');
    const encodedSitePath = encodeURI(sitePath);
    const requestPath = fullPath.split('?')[0] || '';
    const hasSitePrefix =
      Boolean(sitePath) &&
      (requestPath === sitePath ||
        requestPath.startsWith(`${sitePath}/`) ||
        requestPath === encodedSitePath ||
        requestPath.startsWith(`${encodedSitePath}/`));

    if (hasSitePrefix || isProfilePictureFile(requestPath)) {
      return `${siteUrl.origin}${fullPath}`;
    }
  } catch {
    /* ignore malformed site URLs */
  }

  return normalizedSite + fullPath;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  let instance: RoadmapInstanceConfig | null = null;
  try {
    instance = await getInstanceConfigFromRequest(req);
  } catch (error) {
    console.error('[sharepoint proxy] failed to resolve roadmap instance', error);
    return res.status(500).json({ error: 'Failed to resolve roadmap instance' });
  }
  if (!instance) {
    return res.status(404).json({ error: 'No roadmap instance configured for this request' });
  }

  const requestMethod = String(req.method || 'GET').toUpperCase();
  if (requestMethod === 'OPTIONS') {
    res.setHeader('Allow', ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const trustedInternalRequest = isTrustedInternalApiRequest(req);
  if (!trustedInternalRequest) {
    try {
      const session = await requireUserSession(req);
      const checkAccess = ['GET', 'HEAD'].includes(requestMethod)
        ? isReadSessionAllowedForInstance
        : isAdminSessionAllowedForInstance;
      const allowed = await checkAccess({
        session,
        instance,
        requestHeaders: {
          authorization:
            typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
          cookie: typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
        },
      });
      if (!allowed) return res.status(403).json({ error: 'Forbidden' });
    } catch {
      return res.status(401).json({ error: 'Unauthorized' });
    }
  }

  res.setHeader('X-Roadmap-Instance', instance.slug);

  const segments = (req.query.sp as string[] | undefined) || [];
  const apiPath = '/' + segments.join('/');
  const requestedPeoplePickerScope = Array.isArray(req.query[SHAREPOINT_PEOPLE_PICKER_SCOPE_PARAM])
    ? req.query[SHAREPOINT_PEOPLE_PICKER_SCOPE_PARAM][0]
    : req.query[SHAREPOINT_PEOPLE_PICKER_SCOPE_PARAM];
  const usesGlobalPeoplePickerConnection =
    (isSharePointPeoplePickerPath(apiPath) ||
      isDirectoryPhotoRead(apiPath, requestMethod, trustedInternalRequest)) &&
    requestedPeoplePickerScope === SHAREPOINT_PEOPLE_PICKER_GLOBAL_SCOPE;
  let connectionInstance = instance;
  try {
    if (usesGlobalPeoplePickerConnection) {
      const hasConfiguredSite = Boolean(String(process.env.SP_PEOPLE_PICKER_SITE_URL || '').trim());
      let sourceInstance = instance;
      let sourceLabel = 'configured-site';
      if (!hasConfiguredSite) {
        const sourceSlug = resolveSharePointPeoplePickerSourceSlug(instance.slug);
        const resolvedSource =
          sourceSlug === instance.slug ? instance : await getInstanceConfigBySlug(sourceSlug);
        if (!resolvedSource) {
          throw new Error(`Configured People Picker source instance not found: ${sourceSlug}`);
        }
        sourceInstance = resolvedSource;
        sourceLabel = resolvedSource.slug;
      }
      connectionInstance = buildGlobalSharePointPeoplePickerInstance(sourceInstance);
      res.setHeader('X-SharePoint-People-Picker-Context', 'global');
      res.setHeader('X-SharePoint-People-Picker-Source', sourceLabel);
    }
  } catch (error) {
    console.error('[sharepoint proxy] invalid global People Picker connection', {
      error: error instanceof Error ? error.message : String(error),
    });
    return res.status(503).json({ error: 'SharePoint People Picker is not configured' });
  }
  const site = resolveSharePointSiteUrl(connectionInstance);
  const qIndex = req.url?.indexOf('?') ?? -1;
  // Preserve raw encoded query string; earlier decoding attempts may trigger 'Invalid argument' before request
  let query = '';
  if (qIndex >= 0 && req.url) {
    const rawQuery = req.url.substring(qIndex + 1);
    const filtered = rawQuery.split('&').filter((segment) => {
      if (!segment) return false;
      const key = segment.split('=')[0];
      return (
        key !== INSTANCE_QUERY_PARAM &&
        key !== encodeURIComponent(SHAREPOINT_PEOPLE_PICKER_SCOPE_PARAM)
      );
    });
    query = filtered.length ? `?${filtered.join('&')}` : '';
  }
  // Next.js catch-all params decode path segments; re-encode to keep valid URL semantics.
  const encodedApiPath = encodeURI(apiPath);
  let fullPath = encodedApiPath + query;
  // Some on-prem SharePoint builds reject /items/ (trailing slash) before query params; normalize to /items
  fullPath = fullPath.replace(/\/items\/\?/, '/items?');
  // Optionally decode %24 (encoded $) in OData system query option names (e.g. %24select -> $select)
  // Controlled via SP_DECODE_DOLLAR to allow experimentation without redeploy.
  // @ts-ignore
  if (process.env.SP_DECODE_DOLLAR === 'true') {
    fullPath = fullPath.replace(/%24([a-zA-Z]+)/g, (_m, g1) => '$' + g1);
  }
  // Use runtime env flag only if available (avoid type issues in certain build analyzers)
  // @ts-ignore
  if (typeof process !== 'undefined' && process.env && process.env.SP_PROXY_DEBUG === 'true') {
    // eslint-disable-next-line no-console
    console.debug('[sharepoint proxy] original url:', req.url, '-> decoded fullPath:', fullPath);
  }

  // /_api/web is allowed read-only (compatibility probe); block non-GET/HEAD for safety.
  if (apiPath === '/_api/web' && req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(400).json({ error: 'Path not allowed' });
  }

  if (!isAllowedPath(apiPath, requestMethod, trustedInternalRequest)) {
    return res.status(400).json({ error: 'Path not allowed' });
  }

  let rawRequestBody: Buffer | null = null;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(requestMethod)) {
    const configuredLimit = Number.parseInt(String(process.env.SP_PROXY_MAX_BODY_BYTES || ''), 10);
    const maxBodyBytes =
      Number.isSafeInteger(configuredLimit) && configuredLimit > 0
        ? configuredLimit
        : 30 * 1024 * 1024;
    try {
      rawRequestBody = await readRawBodyBuffer(req, maxBodyBytes);
    } catch (error) {
      if (error instanceof Error && error.message === 'sharepoint-proxy-body-too-large') {
        return res.status(413).json({ error: 'SharePoint proxy payload is too large' });
      }
      throw error;
    }
  }

  applyNoCacheHeaders(res);

  try {
    const strategy = normalizeSharePointStrategy(
      connectionInstance.sharePoint.strategy,
      process.env.SP_STRATEGY
    );
    const useCurlKerberos = strategy === 'kerberos';
    const effectiveCredentials = getPrimaryCredentials();
    const caPath = (
      connectionInstance.sharePoint.trustedCaPath ||
      process.env.SP_TRUSTED_CA_PATH ||
      ''
    ).trim();
    const delegatedUserCandidates = [
      req.headers['x-remote-user'],
      req.headers['remote-user'],
      req.headers['x-forwarded-user'],
      req.headers['x-authenticated-user'],
    ];
    const delegatedUser = delegatedUserCandidates
      .map((v) => (Array.isArray(v) ? v[0] : v))
      .find((v) => typeof v === 'string' && v.trim()) as string | undefined;
    const trustedProxyAddresses = new Set(
      String(process.env.TRUSTED_PROXY_ADDRESSES || '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    );
    const delegatedProxyTrusted =
      process.env.SP_TRUST_DELEGATED_PROXY === 'true' &&
      trustedProxyAddresses.has(req.socket.remoteAddress || '');

    if (strategy === 'delegated' && !delegatedProxyTrusted) {
      return res.status(503).json({ error: 'Delegated authentication is disabled' });
    }
    if (strategy === 'delegated' && !delegatedUser) {
      return res.status(401).json({ error: 'Delegated identity missing' });
    }
    if (strategy === 'delegated' && delegatedUser) {
      res.setHeader('x-sp-delegated-user', delegatedUser);
    }

    const allowCurlFallbackToFetch = process.env.SP_CURL_FALLBACK_TO_FETCH === 'true';

    // Kerberos/SPNEGO via curl (default for kerberos strategy).
    if (useCurlKerberos) {
      // Negotiate uses the process Kerberos identity. Explicit service credentials
      // are reserved for NTLM fallback; passing them to curl --negotiate breaks SSPI
      // authentication on Windows even when the process already has a valid ticket.
      const serviceUserRaw = (effectiveCredentials?.username || '').trim();
      const serviceUser = serviceUserRaw.replace(/\\+/g, '\\');
      const servicePass = effectiveCredentials?.password || '';
      let kerberosTicketIssue: 'kerberos-ticket-unavailable' | null = null;
      if (process.platform === 'linux' && serviceUser && servicePass) {
        try {
          await ensureKerberosTicket({
            username: serviceUser,
            password: servicePass,
            realmHint: process.env.SP_KERBEROS_REALM || process.env.SP_ONPREM_DOMAIN,
          });
        } catch (error) {
          kerberosTicketIssue = 'kerberos-ticket-unavailable';
          // Do not log credentials, the principal, or kinit output.
          console.error('[sharepoint proxy] Kerberos ticket initialization failed', {
            instance: connectionInstance.slug,
            reason: error instanceof Error ? error.message : 'unknown error',
          });
        }
      }
      if (process.env.SP_PROXY_DEBUG === 'true') {
        // eslint-disable-next-line no-console
        console.info('[sharepoint proxy] kerberos identity', {
          instance: connectionInstance.slug,
          userNormalized: serviceUser !== serviceUserRaw,
          credentialMode: serviceUser ? 'env-service-user' : 'process-identity',
          passwordConfigured: Boolean(servicePass),
        });
      }
      const ntlmCredentials = serviceUser ? `${serviceUser}:${servicePass}` : ':';
      const credentialsForScheme = (authScheme: CurlAuthScheme) =>
        authScheme === 'negotiate' ? ':' : ntlmCredentials;
      const targetUrl = buildSharePointTargetUrl(site, fullPath);
      const clientAccept =
        typeof req.headers['accept'] === 'string'
          ? req.headers['accept']
          : 'application/json;odata=nometadata';
      const cacheSeconds = parseInt(process.env.SP_CURL_CACHE_SECONDS || '60', 10);
      const cacheKey = 'GET:' + targetUrl + '|' + clientAccept;
      if (req.method === 'GET' && cacheSeconds > 0) {
        const ent = curlCache[cacheKey];
        if (ent && ent.expires > Date.now()) {
          return res.status(200).json(ent.payload);
        }
      }
      // Handle non-GET. Treat HEAD as safe (no digest) and not a write.
      if (req.method !== 'GET') {
        const isContextInfo = /_api\/contextinfo/i.test(fullPath);
        const method = req.method.toUpperCase();
        if (method === 'HEAD') {
          const headArgs: string[] = [
            '-sS',
            '--negotiate',
            '--noproxy',
            '*',
            '-I',
            '-H',
            `Accept: ${clientAccept}`,
            targetUrl,
          ];
          if (caPath) headArgs.unshift('--cacert', caPath);
          if (process.env.SP_CURL_VERBOSE === 'true') headArgs.unshift('-v');
          try {
            await runCurl(headArgs, { timeout: 15000, credentials: ':' });
            res.setHeader('x-sp-proxy-mode', 'curl');
            return res.status(200).json({ ok: true });
          } catch (e: any) {
            return res.status(502).json({ error: 'SharePoint request failed' });
          }
        }
        // Prepare common args
        const ntlmFallbackEnabled = process.env.SP_CURL_NTLM_FALLBACK !== 'false';
        const canUseNtlmFallback =
          ntlmFallbackEnabled && serviceUser && servicePass && !allowCurlFallbackToFetch;
        const makeCurlArgs = (authScheme: CurlAuthScheme, targetMethod: string) => {
          const args: string[] = [
            '-sS',
            authScheme === 'ntlm' ? '--ntlm' : '--negotiate',
            '--noproxy',
            '*',
            '-X',
            targetMethod,
            '-w',
            '\n__SP_HTTP_STATUS__:%{http_code}',
            '-H',
            `Accept: ${clientAccept}`,
          ];
          if (caPath) args.unshift('--cacert', caPath);
          if (process.env.SP_CURL_VERBOSE === 'true') args.unshift('-v');
          return args;
        };
        const extractCurlStatusAndBody = (
          rawOutput: string
        ): { statusCode: number; payloadText: string } => {
          const marker = '\n__SP_HTTP_STATUS__:';
          const idx = rawOutput.lastIndexOf(marker);
          if (idx < 0) return { statusCode: 0, payloadText: rawOutput };
          const payloadText = rawOutput.slice(0, idx);
          const codeRaw = rawOutput.slice(idx + marker.length).trim();
          const parsedCode = Number.parseInt(codeRaw, 10);
          return {
            statusCode: Number.isFinite(parsedCode) ? parsedCode : 0,
            payloadText,
          };
        };
        const parseWritePayload = (rawOutput: string): any => {
          const trimmed = String(rawOutput || '')
            .replace(/^\uFEFF/, '')
            .trimStart();
          try {
            return JSON.parse(trimmed);
          } catch {
            return rawOutput;
          }
        };
        const summarizePayload = (payload: any): string => {
          if (typeof payload === 'string') return payload.trim().substring(0, 160);
          try {
            return JSON.stringify(payload).substring(0, 160);
          } catch {
            return '<no-body>';
          }
        };
        const detectWriteAuthFailure = (
          payload: any,
          statusCode: number
        ): { status: number; snippet: string } | null => {
          if (statusCode === 401 || statusCode === 403) {
            return {
              status: statusCode,
              snippet: summarizePayload(payload) || `http ${statusCode}`,
            };
          }
          if (typeof payload === 'string') {
            const trimmed = payload.trim();
            if (/<html/i.test(trimmed) && /401/i.test(trimmed)) {
              return { status: 401, snippet: trimmed.substring(0, 160) };
            }
            if (/^401\s+unauthorized$/i.test(trimmed)) {
              return { status: 401, snippet: trimmed.substring(0, 160) };
            }
            if (/^403\s+forbidden$/i.test(trimmed)) {
              return { status: 403, snippet: trimmed.substring(0, 160) };
            }
          }
          if (payload && typeof payload === 'object') {
            const msg =
              payload?.error?.message?.value ||
              payload?.['odata.error']?.message?.value ||
              payload?.error_description ||
              payload?.error?.message ||
              payload?.error;
            const msgText = typeof msg === 'string' ? msg : '';
            if (/access denied|forbidden/i.test(msgText)) {
              return { status: 403, snippet: summarizePayload(payload) };
            }
            if (/unauthori|not authorized|authentication/i.test(msgText)) {
              return { status: 401, snippet: summarizePayload(payload) };
            }
          }
          return null;
        };
        const runWriteCurl = async (
          authScheme: CurlAuthScheme,
          args: string[],
          input?: Buffer | string
        ) => {
          const output = await runCurl(args, {
            timeout: 20000,
            input,
            credentials: credentialsForScheme(authScheme),
          });
          const status = extractCurlStatusAndBody(output.stdout);
          const payload = parseWritePayload(status.payloadText);
          const redirectFailure = getSharePointWriteFailure(status.statusCode, payload);
          return {
            authScheme,
            output,
            status,
            payload,
            authFailure:
              detectWriteAuthFailure(payload, status.statusCode) ??
              (redirectFailure?.reason === 'redirect'
                ? { status: 401, snippet: `http ${status.statusCode} redirect` }
                : null),
          };
        };

        // Reuse the caller's digest when available. Provisioning already obtains
        // one, so this avoids a contextinfo round-trip for every list/field write.
        let formDigest = isContextInfo
          ? null
          : getSafeRequestDigest(req.headers['x-requestdigest']);
        if (!isContextInfo && !formDigest) {
          const buildContextInfoArgs = (authScheme: CurlAuthScheme) => {
            const ciArgs = makeCurlArgs(authScheme, 'POST');
            ciArgs.push('-H', 'Accept: application/json;odata=nometadata');
            ciArgs.push(targetUrl.replace(fullPath, '') + '/_api/contextinfo');
            ciArgs.push('-H', 'Content-Length: 0');
            return ciArgs;
          };
          try {
            let ciAttempt = await runWriteCurl('negotiate', buildContextInfoArgs('negotiate'));
            if (ciAttempt.authFailure?.status === 401 && canUseNtlmFallback) {
              if (process.env.SP_PROXY_DEBUG === 'true') {
                console.warn('[sharepoint proxy] contextinfo negotiate 401; trying NTLM fallback', {
                  instance: connectionInstance.slug,
                  targetUrl,
                });
              }
              ciAttempt = await runWriteCurl('ntlm', buildContextInfoArgs('ntlm'));
              if (!ciAttempt.authFailure) {
                res.setHeader('x-sp-curl-auth', 'ntlm-fallback');
              }
            }
            try {
              const digest = extractSharePointDigest(JSON.parse(ciAttempt.status.payloadText));
              formDigest = digest?.value || null;
            } catch {
              formDigest = null;
            }
          } catch {
            // ignore; will attempt without digest (likely fails)
          }
        }

        // Honor client method overrides and headers
        const hdrs: string[] = [];
        const reqContentType =
          typeof req.headers['content-type'] === 'string'
            ? req.headers['content-type']
            : 'application/json;odata=verbose';
        hdrs.push('-H', `Content-Type: ${reqContentType}`);
        if (formDigest) hdrs.push('-H', `X-RequestDigest: ${formDigest}`);
        const xHttpMethod = (req.headers['x-http-method'] ||
          req.headers['x-http-method-override']) as string | undefined;
        if (xHttpMethod) hdrs.push('-H', `X-HTTP-Method: ${xHttpMethod}`);
        const ifMatch = req.headers['if-match'] as string | undefined;
        if (ifMatch) hdrs.push('-H', `IF-MATCH: ${ifMatch}`);

        // Body handling (support binary uploads)
        let bodyBuffer: Buffer | null = rawRequestBody;
        let bodyString: string | null = null;
        if (!bodyBuffer && req.body !== undefined && req.body !== null) {
          if (Buffer.isBuffer(req.body)) {
            bodyBuffer = req.body as Buffer;
          } else if (typeof req.body === 'string') {
            if (/application\/octet-stream/i.test(reqContentType)) {
              bodyBuffer = Buffer.from(req.body, 'binary');
            } else {
              bodyString = req.body;
            }
          } else if (req.body instanceof ArrayBuffer) {
            bodyBuffer = Buffer.from(req.body);
          } else if (
            typeof req.body === 'object' &&
            (req.body as { type?: string; data?: number[] }).type === 'Buffer' &&
            Array.isArray((req.body as { data?: number[] }).data)
          ) {
            bodyBuffer = Buffer.from((req.body as { data: number[] }).data);
          } else {
            try {
              bodyString = JSON.stringify(req.body);
            } catch {
              bodyString = String(req.body);
            }
          }
        }

        const shouldSendBody =
          method === 'POST' || method === 'PATCH' || method === 'MERGE' || method === 'DELETE';
        const dataArgs: string[] = [];
        if (shouldSendBody) {
          if (bodyBuffer) {
            dataArgs.push('--data-binary', '@-');
          } else {
            dataArgs.push('--data', bodyString ?? '');
          }
        }

        const buildWriteArgs = (authScheme: CurlAuthScheme) => [
          ...makeCurlArgs(authScheme, method),
          ...hdrs,
          ...dataArgs,
          targetUrl,
        ];
        try {
          const primaryWriteAuthScheme: CurlAuthScheme =
            canUseNtlmFallback && prefersNtlm(connectionInstance.slug, targetUrl)
              ? 'ntlm'
              : 'negotiate';
          let writeAttempt = await runWriteCurl(
            primaryWriteAuthScheme,
            buildWriteArgs(primaryWriteAuthScheme),
            bodyBuffer ?? bodyString ?? undefined
          );
          if (writeAttempt.authFailure?.status === 401 && canUseNtlmFallback) {
            const secondaryWriteAuthScheme: CurlAuthScheme =
              primaryWriteAuthScheme === 'ntlm' ? 'negotiate' : 'ntlm';
            if (process.env.SP_PROXY_DEBUG === 'true') {
              console.warn('[sharepoint proxy] write auth failed; trying secondary scheme', {
                instance: connectionInstance.slug,
                targetUrl,
                method,
                primaryAuthScheme: primaryWriteAuthScheme,
                secondaryAuthScheme: secondaryWriteAuthScheme,
              });
            }
            writeAttempt = await runWriteCurl(
              secondaryWriteAuthScheme,
              buildWriteArgs(secondaryWriteAuthScheme),
              bodyBuffer ?? bodyString ?? undefined
            );
            if (!writeAttempt.authFailure) {
              setPreferredCurlAuthScheme(
                connectionInstance.slug,
                targetUrl,
                secondaryWriteAuthScheme
              );
              res.setHeader(
                'x-sp-curl-auth',
                secondaryWriteAuthScheme === 'ntlm' ? 'ntlm-fallback' : 'negotiate-recovery'
              );
              if (process.env.SP_PROXY_DEBUG === 'true') {
                console.warn('[sharepoint proxy] write secondary auth succeeded', {
                  instance: connectionInstance.slug,
                  targetUrl,
                  method,
                  authScheme: secondaryWriteAuthScheme,
                });
              }
            }
          } else if (!writeAttempt.authFailure) {
            setPreferredCurlAuthScheme(connectionInstance.slug, targetUrl, primaryWriteAuthScheme);
          }

          if (writeAttempt.authFailure) {
            return res.status(writeAttempt.authFailure.status).json({
              error: writeAttempt.authFailure.status === 403 ? 'Forbidden' : 'Unauthorized',
              upstreamStatus: writeAttempt.status.statusCode,
              authScheme: writeAttempt.authScheme,
              reason: kerberosTicketIssue || undefined,
            });
          }

          const contextInfoDigest = isContextInfo
            ? extractSharePointDigest(writeAttempt.payload)
            : null;
          const writeFailure = getSharePointWriteFailure(
            writeAttempt.status.statusCode,
            writeAttempt.payload
          );
          const contextInfoHasUsablePayloadWithoutStatus =
            isContextInfo &&
            writeAttempt.status.statusCode === 0 &&
            isUsableSharePointContextInfoResponse(
              writeAttempt.status.statusCode,
              writeAttempt.payload
            );
          if (writeFailure && !contextInfoHasUsablePayloadWithoutStatus) {
            const responseStatus =
              writeFailure.reason === 'http-error' && writeFailure.upstreamStatus >= 400
                ? writeFailure.upstreamStatus
                : 502;
            return res.status(responseStatus).json({
              error: 'SharePoint write failed',
              upstreamStatus: writeFailure.upstreamStatus,
              reason: writeFailure.reason,
            });
          }
          if (isContextInfo && !contextInfoDigest) {
            return res.status(502).json({
              error: 'SharePoint contextinfo returned no valid digest',
              upstreamStatus: writeAttempt.status.statusCode,
              reason: 'invalid-contextinfo',
            });
          }

          const parsed = normalizeSharePointODataPayload(
            writeAttempt.payload,
            /odata=nometadata/i.test(clientAccept)
          );
          res.setHeader('x-sp-proxy-mode', 'curl');
          invalidateCurlCache();
          return res.status(200).json(parsed);
        } catch (e: any) {
          return res.status(502).json({ error: 'SharePoint request failed' });
        }
      }
      const makeReadCurlArgs = (authScheme: 'negotiate' | 'ntlm'): string[] => {
        const args = [
          '-sS',
          authScheme === 'ntlm' ? '--ntlm' : '--negotiate',
          '--noproxy',
          '*',
          '--connect-timeout',
          '5',
          '--retry',
          '1',
          '-w',
          '\n__SP_HTTP_STATUS__:%{http_code}',
          '-H',
          `Accept: ${clientAccept}`,
          targetUrl,
        ];
        if (caPath) args.unshift('--cacert', caPath);
        if (process.env.SP_CURL_VERBOSE === 'true') args.unshift('-v');
        return args;
      };

      const wantsBinaryRequest =
        isProfilePictureFile(apiPath) ||
        /^\/_layouts\/15\/userphoto\.aspx$/i.test(apiPath) ||
        /\/\$value(?:$|\?)/i.test(apiPath) ||
        /\/AttachmentFiles\//i.test(apiPath) ||
        /\/GetFileByServerRelativeUrl\(/i.test(apiPath) ||
        /\/GetFileByServerRelativePath\(/i.test(apiPath);

      const curlBinaryStatusMarker = '\n__SP_HTTP_STATUS__:';
      const curlBinaryContentTypeMarker = '\n__SP_CONTENT_TYPE__:';
      const curlBinaryContentLengthMarker = '\n__SP_CONTENT_LENGTH__:';

      const extractCurlBinaryStatusAndBody = (rawOutput: Buffer) => {
        const statusIdx = rawOutput.lastIndexOf(curlBinaryStatusMarker);
        const contentTypeIdx = rawOutput.lastIndexOf(curlBinaryContentTypeMarker);
        const contentLengthIdx = rawOutput.lastIndexOf(curlBinaryContentLengthMarker);

        if (
          statusIdx < 0 ||
          contentTypeIdx < 0 ||
          contentLengthIdx < 0 ||
          !(statusIdx < contentTypeIdx && contentTypeIdx < contentLengthIdx)
        ) {
          return {
            statusCode: 0,
            payloadBuffer: rawOutput,
            payloadText: rawOutput.toString('utf8'),
            contentType: '',
            contentLength: null as number | null,
          };
        }

        const payloadBuffer = rawOutput.subarray(0, statusIdx);
        const statusCodeRaw = rawOutput
          .subarray(statusIdx + Buffer.byteLength(curlBinaryStatusMarker), contentTypeIdx)
          .toString('utf8')
          .trim();
        const contentType = rawOutput
          .subarray(
            contentTypeIdx + Buffer.byteLength(curlBinaryContentTypeMarker),
            contentLengthIdx
          )
          .toString('utf8')
          .trim();
        const contentLengthRaw = rawOutput
          .subarray(contentLengthIdx + Buffer.byteLength(curlBinaryContentLengthMarker))
          .toString('utf8')
          .trim();
        const parsedStatusCode = Number.parseInt(statusCodeRaw, 10);
        const parsedContentLength = Number.parseInt(contentLengthRaw, 10);

        return {
          statusCode: Number.isFinite(parsedStatusCode) ? parsedStatusCode : 0,
          payloadBuffer,
          payloadText: payloadBuffer.toString('utf8'),
          contentType,
          contentLength: Number.isFinite(parsedContentLength) ? parsedContentLength : null,
        };
      };

      const parseCurlPayload = (rawOutput: string): any => {
        const rawTrimmed = String(rawOutput || '')
          .replace(/^\uFEFF/, '')
          .trimStart();
        let parsed: any = null;

        // Attempt JSON parse first if looks like JSON (object or array). Some farms prepend a BOM.
        if (rawTrimmed.startsWith('{') || rawTrimmed.startsWith('[')) {
          try {
            parsed = JSON.parse(rawTrimmed);
          } catch {
            /* ignore */
          }
        }

        if (!parsed) {
          // Atom/XML -> lightweight normalization (Ids + Title + selected fields if present)
          if (/^\s*<\?xml/.test(rawOutput) && /<m:properties/i.test(rawOutput)) {
            try {
              const entries = rawOutput.match(/<m:properties>[\s\S]*?<\/m:properties>/g) || [];
              const items: Record<string, any>[] = [];
              for (const block of entries) {
                const idMatch =
                  block.match(/<d:Id[^>]*>([^<]+)<\/d:Id>/i) ||
                  block.match(/<d:ID[^>]*>([^<]+)<\/d:ID>/i);
                const titleMatch = block.match(/<d:Title>([\s\S]*?)<\/d:Title>/i);
                const item: any = {
                  Id: idMatch
                    ? /^\d+$/.test(idMatch[1].trim())
                      ? parseInt(idMatch[1], 10)
                      : idMatch[1].trim()
                    : undefined,
                  Title: titleMatch ? titleMatch[1] : '',
                };
                const fieldMatches =
                  block.match(/<d:([A-Za-z0-9_]+)[^>]*>([\s\S]*?)<\/d:\1>/g) || [];
                for (const fm of fieldMatches) {
                  const m = fm.match(/<d:([A-Za-z0-9_]+)[^>]*>([\s\S]*?)<\/d:\1>/);
                  if (!m) continue;
                  const name = m[1];
                  if (name === 'Id' || name === 'ID' || name === 'Title') continue;
                  const value = m[2];
                  if (!/[<>]/.test(value)) item[name] = value;
                }
                items.push(item);
              }
              parsed = { d: { results: items } };
            } catch {
              /* ignore */
            }
          }
        }

        if (!parsed) parsed = rawOutput;
        return parsed;
      };

      const extractCurlStatusAndBody = (
        rawOutput: string
      ): { statusCode: number; payloadText: string } => {
        const marker = '\n__SP_HTTP_STATUS__:';
        const idx = rawOutput.lastIndexOf(marker);
        if (idx < 0) return { statusCode: 0, payloadText: rawOutput };

        const payloadText = rawOutput.slice(0, idx);
        const codeRaw = rawOutput.slice(idx + marker.length).trim();
        const parsedCode = Number.parseInt(codeRaw, 10);
        return {
          statusCode: Number.isFinite(parsedCode) ? parsedCode : 0,
          payloadText,
        };
      };

      const payloadSnippet = (payload: any): string => {
        if (typeof payload === 'string') return payload.trim().substring(0, 160);
        try {
          return JSON.stringify(payload).substring(0, 160);
        } catch {
          return '<no-body>';
        }
      };

      const detectCurlAuthFailure = (
        payload: any,
        statusCode: number
      ): { status: number; snippet: string } | null => {
        if (statusCode >= 400) {
          const authStatus = getSharePointAuthFailureStatus(statusCode);
          return authStatus
            ? { status: authStatus, snippet: payloadSnippet(payload) || `http ${statusCode}` }
            : null;
        }

        if (statusCode >= 300 && statusCode < 400 && typeof payload === 'string') {
          const redirectLooksLikeLogin = /(login|authenticate|signin|sign in)/i.test(payload);
          if (redirectLooksLikeLogin) {
            return { status: 401, snippet: payloadSnippet(payload) || `http ${statusCode}` };
          }
        }

        if (typeof payload === 'string') {
          const trimmed = payload.trim();
          const isHtml401 = /<html/i.test(trimmed) && /401/i.test(trimmed);
          const isPlain401 = /^401\s+unauthorized$/i.test(trimmed);
          const isForbidden = /^403\s+forbidden$/i.test(trimmed);
          if (isHtml401 || isPlain401) return { status: 401, snippet: trimmed.substring(0, 160) };
          if (isForbidden) return { status: 403, snippet: trimmed.substring(0, 160) };
        }

        if (payload && typeof payload === 'object') {
          const p: any = payload;
          const msg =
            p?.error?.message?.value ||
            p?.['odata.error']?.message?.value ||
            p?.error_description ||
            p?.error?.message ||
            p?.error;
          const msgText = typeof msg === 'string' ? msg : '';
          if (/access denied|forbidden/i.test(msgText)) {
            return { status: 403, snippet: payloadSnippet(payload) };
          }
          if (/unauthori|not authorized|authentication/i.test(msgText)) {
            return { status: 401, snippet: payloadSnippet(payload) };
          }
        }

        return null;
      };

      const executeReadCurl = async (authScheme: CurlAuthScheme) => {
        if (wantsBinaryRequest) {
          const args = makeReadCurlArgs(authScheme);
          const writeMarkerIndex = args.indexOf('\n__SP_HTTP_STATUS__:%{http_code}');
          if (writeMarkerIndex >= 0) {
            args[writeMarkerIndex] =
              '\n__SP_HTTP_STATUS__:%{http_code}\n__SP_CONTENT_TYPE__:%{content_type}\n__SP_CONTENT_LENGTH__:%{size_download}';
          }

          const output = await runCurlBuffer(args, {
            timeout: 15000,
            credentials: credentialsForScheme(authScheme),
          });
          const status = extractCurlBinaryStatusAndBody(output.stdout);
          return {
            authScheme,
            output,
            status,
            payload: status.payloadBuffer,
            authFailure: detectCurlAuthFailure(status.payloadText, status.statusCode),
          };
        }

        const output = await runCurl(makeReadCurlArgs(authScheme), {
          timeout: 15000,
          credentials: credentialsForScheme(authScheme),
        });
        const status = extractCurlStatusAndBody(output.stdout);
        const payload = parseCurlPayload(status.payloadText);
        return {
          authScheme,
          output,
          status,
          payload,
          authFailure: detectCurlAuthFailure(payload, status.statusCode),
        };
      };

      const start = Date.now();
      const ntlmFallbackEnabled = process.env.SP_CURL_NTLM_FALLBACK !== 'false';
      const ntlmFallbackThreshold = getNtlmFallbackThreshold();
      const canUseNtlmFallback =
        ntlmFallbackEnabled && serviceUser && servicePass && !allowCurlFallbackToFetch;
      const primaryAuthScheme: CurlAuthScheme =
        canUseNtlmFallback && prefersNtlm(connectionInstance.slug, targetUrl)
          ? 'ntlm'
          : 'negotiate';

      const attempt = await executeReadCurl(primaryAuthScheme);
      let effectiveOutput = attempt.output;
      let negotiatedStatus = attempt.status;
      let normalized: any = attempt.payload;
      let currentAuthFailure = attempt.authFailure;
      let ntlmAttempted = primaryAuthScheme === 'ntlm';
      let ntlmFailureStatus: number | null = null;
      let ntlmFailureSnippet: string | null = null;
      let kerberosFailureCount = getKerberosFailureCount(connectionInstance.slug, targetUrl);

      if (primaryAuthScheme === 'negotiate') {
        if (currentAuthFailure?.status === 401) {
          kerberosFailureCount = incrementKerberosFailureCount(connectionInstance.slug, targetUrl);
        } else {
          resetKerberosFailureCount(connectionInstance.slug, targetUrl);
          kerberosFailureCount = 0;
          if (!currentAuthFailure)
            setPreferredCurlAuthScheme(connectionInstance.slug, targetUrl, 'negotiate');
        }
      } else if (!currentAuthFailure) {
        resetKerberosFailureCount(connectionInstance.slug, targetUrl);
        kerberosFailureCount = 0;
        setPreferredCurlAuthScheme(connectionInstance.slug, targetUrl, 'ntlm');
        res.setHeader('x-sp-curl-auth', 'ntlm-preferred');
      }

      const shouldTrySecondaryAuth =
        currentAuthFailure?.status === 401 &&
        (primaryAuthScheme === 'ntlm' ||
          (canUseNtlmFallback && kerberosFailureCount >= ntlmFallbackThreshold));

      if (shouldTrySecondaryAuth) {
        const secondaryAuthScheme: CurlAuthScheme =
          primaryAuthScheme === 'ntlm' ? 'negotiate' : 'ntlm';

        if (secondaryAuthScheme === 'ntlm') {
          ntlmAttempted = true;
          if (process.env.SP_PROXY_DEBUG === 'true') {
            console.warn('[sharepoint proxy] curl kerberos 401; trying NTLM fallback', {
              instance: connectionInstance.slug,
              targetUrl,
              kerberosFailureCount,
              fallbackThreshold: ntlmFallbackThreshold,
            });
          }
        } else if (process.env.SP_PROXY_DEBUG === 'true') {
          console.warn('[sharepoint proxy] preferred NTLM failed; retrying negotiate', {
            instance: connectionInstance.slug,
            targetUrl,
          });
        }

        try {
          const secondaryAttempt = await executeReadCurl(secondaryAuthScheme);
          const secondaryFailure = secondaryAttempt.authFailure;
          if (!secondaryFailure) {
            normalized = secondaryAttempt.payload;
            effectiveOutput = secondaryAttempt.output;
            negotiatedStatus = secondaryAttempt.status;
            currentAuthFailure = null;

            if (secondaryAuthScheme === 'ntlm') {
              res.setHeader('x-sp-curl-auth', 'ntlm-fallback');
              resetKerberosFailureCount(connectionInstance.slug, targetUrl);
              kerberosFailureCount = 0;
              setPreferredCurlAuthScheme(connectionInstance.slug, targetUrl, 'ntlm');
              if (process.env.SP_PROXY_DEBUG === 'true') {
                console.warn('[sharepoint proxy] curl kerberos 401; NTLM fallback succeeded', {
                  instance: connectionInstance.slug,
                  targetUrl,
                  kerberosFailureCount,
                });
              }
            } else {
              setPreferredCurlAuthScheme(connectionInstance.slug, targetUrl, 'negotiate');
              if (process.env.SP_PROXY_DEBUG === 'true') {
                console.warn('[sharepoint proxy] negotiate recovery succeeded after NTLM failure', {
                  instance: connectionInstance.slug,
                  targetUrl,
                });
              }
            }
          } else {
            currentAuthFailure = secondaryFailure;
            if (secondaryAuthScheme === 'ntlm') {
              ntlmFailureStatus = secondaryFailure.status;
              ntlmFailureSnippet = secondaryFailure.snippet;
              if (process.env.SP_PROXY_DEBUG === 'true') {
                console.warn('[sharepoint proxy] NTLM fallback failed', {
                  instance: connectionInstance.slug,
                  targetUrl,
                  status: secondaryFailure.status,
                  snippet: secondaryFailure.snippet,
                  kerberosFailureCount,
                });
              }
            } else {
              setPreferredCurlAuthScheme(connectionInstance.slug, targetUrl, 'negotiate');
            }
          }
        } catch {
          if (secondaryAuthScheme === 'ntlm') {
            if (process.env.SP_PROXY_DEBUG === 'true') {
              console.warn('[sharepoint proxy] NTLM fallback execution failed', {
                instance: connectionInstance.slug,
                targetUrl,
                kerberosFailureCount,
              });
            }
          } else if (process.env.SP_PROXY_DEBUG === 'true') {
            console.warn('[sharepoint proxy] negotiate recovery execution failed', {
              instance: connectionInstance.slug,
              targetUrl,
            });
          }
        }
      } else if (
        currentAuthFailure?.status === 401 &&
        canUseNtlmFallback &&
        primaryAuthScheme === 'negotiate' &&
        process.env.SP_PROXY_DEBUG === 'true'
      ) {
        console.warn('[sharepoint proxy] kerberos 401 observed; NTLM fallback deferred', {
          instance: connectionInstance.slug,
          targetUrl,
          kerberosFailureCount,
          fallbackThreshold: ntlmFallbackThreshold,
        });
      }

      const duration = Date.now() - start;

      const finalAuthFailure = detectCurlAuthFailure(
        wantsBinaryRequest && Buffer.isBuffer(normalized)
          ? negotiatedStatus.payloadText
          : normalized,
        negotiatedStatus.statusCode
      );
      if (finalAuthFailure) {
        const status = finalAuthFailure.status;
        if (status === 401 && allowCurlFallbackToFetch) {
          res.setHeader('x-sp-proxy-mode', 'curl-fallback-to-fetch');
          console.warn(
            '[sharepoint proxy] curl kerberos unauthorized, falling back to fetch auth',
            {
              instance: connectionInstance.slug,
              targetUrl,
              strategy,
            }
          );
        } else {
          return res.status(status).json({
            error: status === 403 ? 'Forbidden' : 'Unauthorized',
            upstreamStatus: negotiatedStatus.statusCode,
            reason: kerberosTicketIssue || undefined,
          });
        }
      }
      if (res.getHeader('x-sp-proxy-mode') === 'curl-fallback-to-fetch') {
        // Continue below into fetch-based auth path.
      } else {
        if (negotiatedStatus.statusCode >= 400) {
          res.setHeader('x-sp-proxy-mode', 'curl');
          res.setHeader('x-sp-proxy-ms', String(duration));
          const upstreamPayload = wantsBinaryRequest
            ? negotiatedStatus.payloadText
            : normalizeSharePointODataPayload(normalized, /odata=nometadata/i.test(clientAccept));
          if (typeof upstreamPayload === 'string') {
            return res.status(negotiatedStatus.statusCode).send(upstreamPayload);
          }
          return res.status(negotiatedStatus.statusCode).json(upstreamPayload);
        }

        if (wantsBinaryRequest && Buffer.isBuffer(normalized)) {
          const negotiatedContentType =
            'contentType' in negotiatedStatus ? negotiatedStatus.contentType : undefined;
          const negotiatedContentLength =
            'contentLength' in negotiatedStatus ? negotiatedStatus.contentLength : undefined;
          const contentType =
            typeof negotiatedContentType === 'string' && negotiatedContentType.trim()
              ? negotiatedContentType.trim()
              : 'application/octet-stream';
          const contentLength =
            typeof negotiatedContentLength === 'number' && negotiatedContentLength >= 0
              ? String(negotiatedContentLength)
              : null;

          res.setHeader('x-sp-proxy-mode', 'curl');
          res.setHeader('x-sp-proxy-ms', String(duration));
          res.setHeader('Content-Type', contentType);
          if (contentLength) {
            res.setHeader('Content-Length', contentLength);
          }
          return res.status(200).send(normalized);
        }

        // Shape response to look like native SharePoint depending on Accept header
        const wantsNoMeta = /odata=nometadata/i.test(clientAccept);
        const bodyToSend = normalizeSharePointODataPayload(normalized, wantsNoMeta);
        // Provide minimal telemetry via headers
        res.setHeader('x-sp-proxy-mode', 'curl');
        res.setHeader('x-sp-proxy-ms', String(duration));
        if (req.method === 'GET' && cacheSeconds > 0) {
          curlCache[cacheKey] = { expires: Date.now() + cacheSeconds * 1000, payload: bodyToSend };
        }
        return res.status(200).json(bodyToSend);
      }
    }

    let authContext: SharePointAuthContext | null = null;
    let authHeaders: Record<string, string> = {};

    if (strategy === 'delegated') {
      const incomingAuthorization =
        typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
      if (!/^Negotiate\s+\S+/i.test(incomingAuthorization)) {
        return res.status(401).json({
          error: 'Delegated auth material missing',
        });
      }
      authHeaders = {
        Authorization: incomingAuthorization,
      };
      res.setHeader('x-sp-proxy-mode', 'delegated');
    } else {
      authContext = await getSharePointAuthHeaders(connectionInstance);
      authHeaders = authContext.headers;
    }

    const targetUrl = buildSharePointTargetUrl(site, fullPath);

    const method = req.method || 'GET';
    const isWrite = ['POST', 'PATCH', 'MERGE', 'PUT', 'DELETE'].includes(method);
    const prepareRequestBody = (rawBuffer?: Buffer | null): BodyInit | undefined => {
      if (!isWrite) return undefined;
      if (rawBuffer && rawBuffer.length) return bufferToArrayBuffer(rawBuffer);
      const incoming = req.body as unknown;
      if (incoming == null) return undefined;
      if (typeof incoming === 'string') return incoming;
      if (Buffer.isBuffer(incoming)) return bufferToArrayBuffer(incoming);
      if (incoming instanceof Uint8Array) return incoming as unknown as BodyInit;
      if (incoming instanceof ArrayBuffer) return incoming as unknown as BodyInit;
      if (
        typeof incoming === 'object' &&
        (incoming as { type?: string; data?: number[] }).type === 'Buffer' &&
        Array.isArray((incoming as { data?: number[] }).data)
      ) {
        return bufferToArrayBuffer(Buffer.from((incoming as { data: number[] }).data));
      }
      try {
        return JSON.stringify(incoming);
      } catch (err) {
        console.warn(
          '[sharepoint proxy] failed to stringify request body, sending empty payload',
          err
        );
        return undefined;
      }
    };
    const preparedBody = prepareRequestBody(rawRequestBody);
    // Forward client's Accept when possible to preserve expected payload shape (nometadata vs verbose)
    const clientAccept = req.headers['accept'];
    const wantsBinary =
      isProfilePictureFile(apiPath) ||
      /^\/_layouts\/15\/userphoto\.aspx$/i.test(apiPath) ||
      /\/\$value(?:$|\?)/i.test(apiPath) ||
      /\/AttachmentFiles\//i.test(apiPath) ||
      /\/GetFileByServerRelativeUrl\(/i.test(apiPath) ||
      /\/GetFileByServerRelativePath\(/i.test(apiPath);
    const headers: Record<string, string> = {
      Accept: wantsBinary
        ? '*/*'
        : typeof clientAccept === 'string'
          ? clientAccept
          : 'application/json;odata=nometadata',
      // Prefer incoming Content-Type for compatibility with OData verbose when bodies include __metadata
      'Content-Type':
        typeof req.headers['content-type'] === 'string'
          ? String(req.headers['content-type'])
          : 'application/json;odata=verbose',
      ...authHeaders,
    };
    if (typeof req.headers.range === 'string' && req.headers.range.trim()) {
      headers.Range = req.headers.range;
    }

    if (isWrite && apiPath !== '/_api/contextinfo') {
      const incomingDigest = getSafeRequestDigest(req.headers['x-requestdigest']);
      if (incomingDigest) {
        headers['X-RequestDigest'] = incomingDigest;
      } else {
        try {
          headers['X-RequestDigest'] = await getDigest(
            site,
            authContext || { headers: authHeaders }
          );
        } catch (e) {
          console.warn('Digest retrieval failed', e);
        }
      }
      // Support MERGE (update) if client sets X-HTTP-Method header externally (we could map here if needed)
      if (method === 'PATCH') {
        headers['IF-MATCH'] = '*';
        headers['X-HTTP-Method'] = 'MERGE';
      }
      // Forward client-provided X-HTTP-Method/IF-MATCH for POST-based overrides (MERGE/DELETE)
      const xhm = req.headers['x-http-method'] as string | undefined;
      if (xhm) headers['X-HTTP-Method'] = xhm;
      const ifm = req.headers['if-match'] as string | undefined;
      if (ifm) headers['IF-MATCH'] = ifm;
    }

    const effectiveMethod = method === 'PATCH' ? 'POST' : method;
    const logOutgoingHeaders = (h: Record<string, string>) => {
      if (process.env.SP_PROXY_DEBUG !== 'true') return;
      const redacted: Record<string, string> = {};
      Object.entries(h).forEach(([key, value]) => {
        if (key.toLowerCase() === 'authorization' && typeof value === 'string') {
          redacted[key] = value.substring(0, 16) + '…';
        } else if (key.toLowerCase() === 'cookie' && typeof value === 'string') {
          redacted[key] = value
            .split(';')
            .map((part) => {
              const [name] = part.split('=');
              return `${name}=***`;
            })
            .join(';');
        } else {
          redacted[key] = value;
        }
      });
      // eslint-disable-next-line no-console
      console.debug('[sharepoint proxy] outgoing headers', redacted);
    };

    const sendSharePointRequest = async (acceptOverride?: string): Promise<Response> => {
      const h = { ...headers };
      if (acceptOverride) h['Accept'] = acceptOverride;
      logOutgoingHeaders(h);
      return fetch(targetUrl, {
        method: effectiveMethod,
        headers: h,
        body: preparedBody,
        redirect: isWrite ? 'manual' : 'follow',
        // @ts-ignore undici dispatcher (may be root cause for 'Invalid argument' in some builds; keep but could disable via env)
        dispatcher:
          process.env.SP_DISABLE_DISPATCHER === 'true'
            ? undefined
            : (sharePointDispatcher ?? undefined),
        // @ts-ignore optional legacy agent
        agent: sharePointHttpsAgent,
      });
    };

    let spResp: Response;
    try {
      spResp = await sendSharePointRequest();
    } catch (primaryErr: any) {
      const msg = String(primaryErr?.message || '').toLowerCase();
      const isInvalidArg = msg.includes('invalid argument');
      if (isInvalidArg) {
        // Retry with Atom Accept which worked manually for user

        console.warn(
          '[sharepoint proxy] primary fetch threw Invalid argument; retrying with application/atom+xml'
        );
        spResp = await sendSharePointRequest(
          'application/atom+xml,application/json;q=0.9,*/*;q=0.8'
        );
      } else {
        throw primaryErr;
      }
    }

    const ct = spResp.headers.get('content-type') || '';
    const msts = spResp.headers.get('microsoftsharepointteamservices');
    const disposition = spResp.headers.get('content-disposition');
    const forceBinaryResponse =
      wantsBinary || Boolean(disposition) || /\/\$value(?:$|\?)/i.test(apiPath);
    if (spResp.ok && forceBinaryResponse) {
      const length = spResp.headers.get('content-length');
      const contentRange = spResp.headers.get('content-range');
      const acceptRanges = spResp.headers.get('accept-ranges');
      if (msts) res.setHeader('microsoftsharepointteamservices', msts);
      if (ct) res.setHeader('Content-Type', ct);
      if (disposition) res.setHeader('Content-Disposition', disposition);
      if (length) res.setHeader('Content-Length', length);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
      res.status(spResp.status);
      if (!spResp.body) return res.end();
      await pipeline(Readable.fromWeb(spResp.body as any), res);
      return;
    }
    const buffer = Buffer.from(await spResp.arrayBuffer());
    if (msts) res.setHeader('microsoftsharepointteamservices', msts);
    if (spResp.status === 401 || spResp.status === 403) {
      console.error('[sharepoint proxy] authorization rejected', { status: spResp.status });
    }
    if (!spResp.ok) {
      const responseStatus = spResp.status >= 300 && spResp.status < 400 ? 502 : spResp.status;
      return res.status(responseStatus).json({
        error:
          spResp.status === 401
            ? 'Unauthorized'
            : spResp.status === 403
              ? 'Forbidden'
              : 'SharePoint request failed',
        upstreamStatus: spResp.status,
      });
    }
    const rawResponseText = buffer.toString('utf8');
    if (isWrite) {
      const writeFailure = getSharePointWriteFailure(spResp.status, rawResponseText);
      if (writeFailure) {
        return res.status(502).json({
          error: 'SharePoint write failed',
          upstreamStatus: writeFailure.upstreamStatus,
          reason: writeFailure.reason,
        });
      }
      invalidateCurlCache();
    }
    const isJson = /application\/json|text\/json/i.test(ct);
    const isXml = /application\/atom\+xml|text\/xml|application\/xml/i.test(ct);
    const isText = /^text\//i.test(ct) && !isXml && !isJson;
    if (forceBinaryResponse || (!isJson && !isXml && !isText)) {
      const length = spResp.headers.get('content-length');
      if (ct) res.setHeader('Content-Type', ct);
      if (disposition) res.setHeader('Content-Disposition', disposition);
      if (length) res.setHeader('Content-Length', length);
      return res.status(spResp.status).send(buffer);
    }

    const raw = rawResponseText;
    if (isText && !isJson && !isXml) {
      if (ct) res.setHeader('Content-Type', ct);
      return res.status(spResp.status).send(raw);
    }

    let payload: any = raw;
    if (isJson) {
      try {
        payload = JSON.parse(raw);
      } catch {
        /* swallow */
      }
    } else if (isXml) {
      try {
        const ids: any[] = [];
        const matches = raw.match(/<m:properties>[\s\S]*?<\/m:properties>/g) || [];
        for (const block of matches) {
          const idMatch =
            block.match(/<d:Id[^>]*>([^<]+)<\/d:Id>/i) ||
            block.match(/<d:ID[^>]*>([^<]+)<\/d:ID>/i);
          const titleMatch = block.match(/<d:Title>([\s\S]*?)<\/d:Title>/i);
          ids.push({
            Id: idMatch ? idMatch[1] : undefined,
            Title: titleMatch ? titleMatch[1] : '',
          });
        }
        payload = { d: { results: ids } };
      } catch {
        /* ignore */
      }
    }
    const wantsNoMetadata =
      typeof clientAccept === 'string' && /odata=nometadata/i.test(clientAccept);
    res.status(spResp.status).json(normalizeSharePointODataPayload(payload, wantsNoMetadata));
  } catch (err: any) {
    const cause: any = err?.cause || {};
    const diagnostic = {
      code: (err as any).code,
      causeCode: cause.code,
    };
    console.error('[sharepoint proxy] network/fetch error', diagnostic);
    res.status(502).json({ error: 'SharePoint proxy request failed' });
  }
}
