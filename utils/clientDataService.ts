/* eslint-disable @typescript-eslint/no-explicit-any, no-console */
import type { AsyncLocalStorage } from 'async_hooks';
import {
  AppSettings,
  Category,
  Project,
  ProjectLink,
  ProjectOrderByCategory,
  TeamMember,
} from '@/types';
import { SHAREPOINT_LIST_DEFINITIONS } from '@/utils/sharePointLists';
import { uploadAttachmentBytes } from '@/utils/attachmentUpload';
import { buildInstanceAwareUrl } from '@/utils/auth';
import { INSTANCE_COOKIE_NAME, INSTANCE_QUERY_PARAM } from '@/utils/instanceConfig';
import { prefixBasePath } from '@/utils/nextBasePath';
import { normalizeAllowedExternalUrl, requireAllowedExternalUrl } from '@/utils/safeUrl';
import { escapeODataStringLiteral } from '@/utils/odata';
import { getInternalApiBaseUrl, getInternalSharePointBaseUrl } from '@/utils/internalApiBaseUrl';
import {
  buildSharePointPeoplePickerRequest,
  parseSharePointPeoplePickerResponse,
} from '@/utils/sharePointPeoplePicker';
import { buildGlobalSharePointPeoplePickerProxyUrl } from '@/utils/sharePointPeoplePickerSource';
import { extractSharePointDigest } from '@/utils/sharePointOData';
import {
  directoryAccount,
  explicitAccount,
  normalizePersonName,
  projectDirectoryLogin,
} from '@/utils/projectPhotos';
import {
  photoAccountPriority,
  preferredPhotoAccounts,
  SP_PHOTO_PRIORITY,
} from '@/utils/photoAccounts';
import { directoryMail, findPhotoAccount, type PhotoProfile } from '@/utils/photoDirectory';
import { directoryPhotoUrl, sharePointPicturePath } from '@/utils/sharePointPhotos';
import { assertCategoryUnused } from '@/utils/categoryUsage';
import { projectState } from '@/utils/projectProgress';

type NodeRequireFn = typeof require;
type AsyncLocalStorageCtor = new <T>() => AsyncLocalStorage<T>;
let instanceContextStorage: AsyncLocalStorage<string | null> | null = null;
type ForwardedRequestHeaders = { authorization?: string; cookie?: string };
let requestHeadersContextStorage: AsyncLocalStorage<ForwardedRequestHeaders | null> | null = null;
let asyncLocalStorageCtor: AsyncLocalStorageCtor | null = null;

const nodeRequire = (): NodeRequireFn | null => {
  if (typeof window !== 'undefined') return null;
  try {
    // Use eval to avoid bundlers attempting to resolve this require on the client bundle.
    return eval('require') as NodeRequireFn;
  } catch {
    return null;
  }
};

const getAsyncLocalStorageCtor = (): AsyncLocalStorageCtor | null => {
  if (asyncLocalStorageCtor || typeof window !== 'undefined') return asyncLocalStorageCtor;

  const req = nodeRequire();
  if (!req) return null;

  try {
    const mod =
      (req('node:async_hooks') as { AsyncLocalStorage?: AsyncLocalStorageCtor }) ??
      (req('async_hooks') as { AsyncLocalStorage?: AsyncLocalStorageCtor });
    asyncLocalStorageCtor = mod?.AsyncLocalStorage ?? null;
  } catch (error) {
    console.warn('[clientDataService] AsyncLocalStorage unavailable', error);
    asyncLocalStorageCtor = null;
  }
  return asyncLocalStorageCtor;
};

const getInstanceContextStorage = (): AsyncLocalStorage<string | null> | null => {
  if (instanceContextStorage) return instanceContextStorage;
  const ctor = getAsyncLocalStorageCtor();
  if (!ctor) return null;
  instanceContextStorage = new ctor();
  return instanceContextStorage;
};

const getRequestHeadersContextStorage =
  (): AsyncLocalStorage<ForwardedRequestHeaders | null> | null => {
    if (requestHeadersContextStorage) return requestHeadersContextStorage;
    const ctor = getAsyncLocalStorageCtor();
    if (!ctor) return null;
    requestHeadersContextStorage = new ctor();
    return requestHeadersContextStorage;
  };

const readProjectUrl = (value: unknown) =>
  normalizeAllowedExternalUrl(
    value && typeof value === 'object' && 'Url' in value ? value.Url : value
  );

const readProjectLinks = (data: any): ProjectLink[] => {
  const items = data?.value ?? data?.d?.results;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    const url = readProjectUrl(item?.Url);
    const id = item?.Id ?? item?.ID;
    if (!url || id == null) return [];
    return [
      {
        id: String(id),
        title: item.Title || item.Url?.Description || url,
        url,
        projectId: item.ProjectId,
      },
    ];
  });
};

const SP_LISTS = {
  PROJECTS: 'Roadmap Projects',
  CATEGORIES: 'Roadmap Categories',
  SETTINGS: 'Roadmap Settings',
  TEAM_MEMBERS: 'Roadmap Team Members',
  PROJECT_LINKS: 'Roadmap Project Links',
  FIELD_TYPES: 'Roadmap Field Types',
  FIELDS: 'Roadmap Fields',
};

const SP_LIST_VARIANTS: Record<string, string[]> = {
  [SP_LISTS.PROJECTS]: [],
  [SP_LISTS.CATEGORIES]: [],
  [SP_LISTS.SETTINGS]: [],
  [SP_LISTS.FIELD_TYPES]: ['Roadmap FieldTypes'],
  [SP_LISTS.FIELDS]: [],
  [SP_LISTS.TEAM_MEMBERS]: [],
  [SP_LISTS.PROJECT_LINKS]: [],
};

const CATEGORY_ORDER_SETTING_KEY = 'categoryOrder';
const CATEGORY_ORDER_SETTING_DESCRIPTION = 'Persisted roadmap category order';
const PROJECT_ORDER_SETTING_KEY = 'projectOrderByCategory';
const PROJECT_ORDER_SETTING_DESCRIPTION = 'Persisted roadmap project order by category';

class ClientDataService {
  private listTitleCache: Record<string, string> = {};
  private listTitleInFlight: Record<string, Promise<string> | undefined> = {};
  private listFieldsCache: Record<string, Set<string>> = {};
  private listFieldTypeCache: Record<string, Record<string, string>> = {};
  private listFieldSchemaInFlight: Record<string, Promise<void> | undefined> = {};
  private requestDigestCache: Record<string, { value: string; expiration: number }> = {};
  private metadataCache: Record<string, string> = {};
  private validProjectFieldsCache: Record<string, string[]> = {};
  private appSettingsCache: Record<
    string,
    { expiresAt: number; values: AppSettings[] } | undefined
  > = {};
  private appSettingsInFlight: Record<string, Promise<AppSettings[]> | undefined> = {};

  private normalizeStringList(value: unknown): string[] {
    const normalizeEntry = (entry: unknown): string[] => {
      if (entry === undefined || entry === null) return [];

      if (Array.isArray(entry)) {
        return entry.flatMap((nestedEntry) => normalizeEntry(nestedEntry));
      }

      if (typeof entry === 'object') {
        const record = entry as Record<string, unknown>;
        const nestedResults = record.results ?? record.Results ?? record.value ?? record.Value;
        if (Array.isArray(nestedResults)) {
          return nestedResults.flatMap((nestedEntry) => normalizeEntry(nestedEntry));
        }

        const label =
          record.Label ??
          record.Title ??
          record.LookupValue ??
          record.Name ??
          record.value ??
          record.Value;
        if (label !== undefined && label !== null) return normalizeEntry(label);
      }

      return String(entry)
        .split(/;#|[;,\n]+/)
        .map((part) => part.trim())
        .filter(Boolean);
    };

    const normalized = normalizeEntry(value);
    return normalized.filter((entry, index, list) => list.indexOf(entry) === index);
  }

  private serializeStringList(value: unknown): string {
    return this.normalizeStringList(value).join('; ');
  }

  private formatStringListForSharePoint(
    value: unknown,
    fieldType?: string
  ): string | { __metadata: { type: string }; results: string[] } {
    const values = this.normalizeStringList(value);
    if (/multi/i.test(String(fieldType || ''))) {
      return {
        __metadata: { type: 'Collection(Edm.String)' },
        results: values,
      };
    }
    return values.join('; ');
  }

  private prepareFetch(url: string, init: RequestInit = {}) {
    const prepared: RequestInit = { ...init };
    const headers = new Headers(init.headers || {});
    let finalUrl = url;

    if (typeof window === 'undefined') {
      const forwarded = this.getForwardedRequestHeaders();
      if (forwarded?.authorization && !headers.has('authorization')) {
        headers.set('authorization', forwarded.authorization);
      }
      if (forwarded?.cookie && !headers.has('cookie')) {
        headers.set('cookie', forwarded.cookie);
      }
    }

    const activeSlug = this.getEffectiveInstanceSlug();
    if (activeSlug) {
      headers.set('x-roadmap-instance', activeSlug);
      const cookieValue = `${INSTANCE_COOKIE_NAME}=${activeSlug}`;
      const existingCookie = headers.get('cookie');
      if (existingCookie) {
        const segments = existingCookie
          .split(';')
          .map((segment) => segment.trim())
          .filter(Boolean)
          .filter((segment) => !segment.toLowerCase().startsWith(`${INSTANCE_COOKIE_NAME}=`));
        segments.push(cookieValue);
        headers.set('cookie', segments.join('; '));
      } else {
        headers.set('cookie', cookieValue);
      }

      try {
        const base =
          typeof window !== 'undefined' ? window.location.origin : getInternalApiBaseUrl();
        const urlObj = new URL(finalUrl, base);
        if (!urlObj.searchParams.has(INSTANCE_QUERY_PARAM)) {
          urlObj.searchParams.set(INSTANCE_QUERY_PARAM, activeSlug);
        }
        finalUrl = urlObj.toString();
      } catch {
        if (!finalUrl.includes(`${INSTANCE_QUERY_PARAM}=`)) {
          finalUrl += finalUrl.includes('?')
            ? `&${INSTANCE_QUERY_PARAM}=${encodeURIComponent(activeSlug)}`
            : `?${INSTANCE_QUERY_PARAM}=${encodeURIComponent(activeSlug)}`;
        }
      }
    }

    if (typeof window === 'undefined' && !/^https?:\/\//i.test(finalUrl)) {
      const base = getInternalApiBaseUrl();
      finalUrl = finalUrl.startsWith('/') ? `${base}${finalUrl}` : `${base}/${finalUrl}`;
    }

    if (typeof window === 'undefined') {
      // The verifier deliberately accepts only the dedicated internal key.
      // Never sign with JWT_SECRET: that produces signatures the receiver
      // rejects and obscures a deployment configuration error.
      const secret = String(process.env.INTERNAL_API_SECRET || '');
      if (secret.length < 32) {
        throw new Error(
          'INTERNAL_API_SECRET is required and must contain at least 32 characters for internal SharePoint requests.'
        );
      }
      const req = nodeRequire();
      if (req) {
        const { createHmac } = req('node:crypto') as typeof import('node:crypto');
        const timestamp = String(Date.now());
        const method = String(prepared.method || 'GET').toUpperCase();
        const parsedTarget = new URL(finalUrl);
        const apiIndex = parsedTarget.pathname.indexOf('/api/');
        const canonicalTarget = `${
          apiIndex >= 0 ? parsedTarget.pathname.slice(apiIndex) : parsedTarget.pathname
        }${parsedTarget.search}`;
        const signature = createHmac('sha256', secret)
          .update(`${timestamp}.${method}.${canonicalTarget}`)
          .digest('hex');
        headers.set('x-roadmap-internal-timestamp', timestamp);
        headers.set('x-roadmap-internal-signature', signature);
      }
    }

    prepared.headers = headers;
    return { url: finalUrl, init: prepared };
  }

  private async spFetch(url: string, init: RequestInit = {}): Promise<Response> {
    const { url: finalUrl, init: prepared } = this.prepareFetch(url, init);
    return fetch(finalUrl, prepared);
  }

  private getWebUrl(): string {
    if (typeof window === 'undefined') {
      return getInternalSharePointBaseUrl();
    }
    return prefixBasePath('/api/sharepoint');
  }

  private getActiveInstanceSlug(): string | null {
    const storage = getInstanceContextStorage();
    if (!storage) return null;
    return storage.getStore() ?? null;
  }

  private getForwardedRequestHeaders(): ForwardedRequestHeaders | null {
    const storage = getRequestHeadersContextStorage();
    if (!storage) return null;
    return storage.getStore() ?? null;
  }

  private getEffectiveInstanceSlug(): string | null {
    return this.getActiveInstanceSlug() ?? this.getClientInstanceSlugHint();
  }

  private getInstanceCacheKey(suffix?: string): string {
    const prefix = this.getEffectiveInstanceSlug() || '__default__';
    return suffix ? `${prefix}:${suffix}` : prefix;
  }

  private getDigestCacheKey(): string {
    return this.getInstanceCacheKey();
  }

  private clearAppSettingsCache(): void {
    const cacheKey = this.getInstanceCacheKey('app-settings');
    delete this.appSettingsCache[cacheKey];
    delete this.appSettingsInFlight[cacheKey];
  }

  private getClientInstanceSlugHint(): string | null {
    if (typeof window === 'undefined') return null;
    try {
      const slug = new URLSearchParams(window.location.search).get(INSTANCE_QUERY_PARAM);
      if (slug) return slug;
    } catch {
      /* ignore */
    }
    try {
      const cookies = document.cookie || '';
      const match = cookies.match(new RegExp(`(?:^|;\\s*)${INSTANCE_COOKIE_NAME}=([^;\\s]+)`, 'i'));
      if (match && match[1]) return decodeURIComponent(match[1]);
    } catch {
      /* ignore */
    }
    return null;
  }

  private extractUserProfilePropertyValue(raw: unknown, propertyKey: string): string | null {
    const normalizedKey = propertyKey.trim().toLowerCase();
    const directValue =
      (raw as { [key: string]: unknown } | null | undefined)?.[propertyKey] ??
      (raw as { d?: Record<string, unknown> } | null | undefined)?.d?.[propertyKey];
    if (typeof directValue === 'string' && directValue.trim()) {
      return directValue.trim();
    }

    type Profile = {
      UserProfileProperties?: unknown[] | { value?: unknown[]; results?: unknown[] };
    };
    const profile = raw as (Profile & { d?: Profile }) | null;
    const props = profile?.UserProfileProperties ?? profile?.d?.UserProfileProperties;
    const values = Array.isArray(props) ? props : (props?.value ?? props?.results);

    if (!Array.isArray(values)) return null;

    const match = values.find((entry) => {
      const key = String((entry as { Key?: unknown } | null | undefined)?.Key || '')
        .trim()
        .toLowerCase();
      return key === normalizedKey;
    }) as { Value?: unknown } | undefined;

    if (typeof match?.Value === 'string' && match.Value.trim()) {
      return match.Value.trim();
    }

    return null;
  }

  private extractResolvedUserAccountName(raw: unknown): string | null {
    return (
      this.extractUserProfilePropertyValue(raw, 'AccountName') ||
      this.extractUserProfilePropertyValue(raw, 'SPS-ClaimID') ||
      this.extractUserProfilePropertyValue(raw, 'SPS-UserPrincipalName')
    );
  }

  private extractResolvedUserPictureUrl(raw: unknown): string | null {
    return (
      this.extractUserProfilePropertyValue(raw, 'PictureUrl') ||
      this.extractUserProfilePropertyValue(raw, 'PictureURL')
    );
  }

  private async resolveSiteUserLoginNameByEmail(email: string): Promise<string | null> {
    const trimmedEmail = String(email || '').trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) return null;

    const webUrl = this.getWebUrl();
    const escapedEmail = this.escapeODataStringLiteral(trimmedEmail);
    const endpoint = `${webUrl}/_api/web/siteusers/getByEmail('${escapedEmail}')?$select=LoginName`;

    const fetchPayload = async (accept: string): Promise<unknown> => {
      const response = await this.spFetch(endpoint, {
        method: 'GET',
        headers: { Accept: accept },
        credentials: 'same-origin',
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        if (/InvalidClientQuery|Invalid argument/i.test(text)) {
          throw new Error('invalid-query');
        }
        return null;
      }

      const text = await response.text().catch(() => '');
      if (!text) return null;

      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    };

    try {
      const raw = await fetchPayload('application/json;odata=nometadata');
      const loginName =
        (raw as { LoginName?: unknown } | null | undefined)?.LoginName ??
        (raw as { d?: { LoginName?: unknown } } | null | undefined)?.d?.LoginName;
      return typeof loginName === 'string' && loginName.trim() ? loginName.trim() : null;
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'invalid-query') {
        return null;
      }
    }

    try {
      const raw = await fetchPayload('application/json;odata=verbose');
      const loginName =
        (raw as { LoginName?: unknown } | null | undefined)?.LoginName ??
        (raw as { d?: { LoginName?: unknown } } | null | undefined)?.d?.LoginName;
      return typeof loginName === 'string' && loginName.trim() ? loginName.trim() : null;
    } catch {
      return null;
    }
  }

  async withInstance<T>(slug: string | null | undefined, fn: () => Promise<T> | T): Promise<T> {
    const storage = getInstanceContextStorage();
    const callback = () => Promise.resolve(fn());
    if (!storage) {
      return await callback();
    }
    return await storage.run(slug ?? null, callback);
  }

  async withRequestHeaders<T>(
    requestHeaders: ForwardedRequestHeaders | null | undefined,
    fn: () => Promise<T> | T
  ): Promise<T> {
    const storage = getRequestHeadersContextStorage();
    const callback = () => Promise.resolve(fn());
    if (!storage) {
      return await callback();
    }

    const normalized: ForwardedRequestHeaders = {};
    if (requestHeaders?.authorization) {
      normalized.authorization = String(requestHeaders.authorization);
    }
    if (requestHeaders?.cookie) {
      normalized.cookie = String(requestHeaders.cookie);
    }

    return await storage.run(normalized, callback);
  }

  async requestDigest(): Promise<string> {
    return this.getRequestDigest();
  }

  async sharePointFetch(url: string, init: RequestInit = {}): Promise<Response> {
    return this.spFetch(url, init);
  }

  // Resolve actual list title by trying preferred and known variants, cache per instance slug
  async resolveListTitle(preferred: string, variants: string[] = []): Promise<string> {
    const cacheKey = this.getInstanceCacheKey(preferred);
    if (this.listTitleCache[cacheKey]) return this.listTitleCache[cacheKey];
    const existing = this.listTitleInFlight[cacheKey];
    if (existing) return existing;

    const request = (async () => {
      const normalizedPreferred = preferred.trim();
      const definition = SHAREPOINT_LIST_DEFINITIONS.find((def) => {
        const names = [def.key, def.title, ...(def.aliases || [])].filter(Boolean);
        return names.some(
          (name) => name.trim().toLowerCase() === normalizedPreferred.toLowerCase()
        );
      });
      const generatedNames = definition
        ? [definition.title, definition.key, ...(definition.aliases || [])].filter(Boolean)
        : [];
      const autoSpaced = normalizedPreferred.replace(/([a-z])([A-Z])/g, '$1 $2');
      const candidates = Array.from(
        new Set([normalizedPreferred, autoSpaced, ...variants, ...generatedNames].filter(Boolean))
      );
      const webUrl = this.getWebUrl();
      for (const name of candidates) {
        try {
          const url = `${webUrl}/_api/web/lists/getByTitle('${name}')?$select=Title&$top=1`;
          const response = await this.spFetch(url, {
            headers: { Accept: 'application/json;odata=nometadata' },
          });
          if (response.ok) {
            this.listTitleCache[cacheKey] = name;
            return name;
          }
        } catch {
          /* ignore and try next */
        }
      }
      return preferred;
    })();
    this.listTitleInFlight[cacheKey] = request;
    try {
      return await request;
    } finally {
      if (this.listTitleInFlight[cacheKey] === request) {
        delete this.listTitleInFlight[cacheKey];
      }
    }
  }

  private async ensureListFieldSchema(listName: string): Promise<void> {
    const cacheKey = this.getInstanceCacheKey(listName);
    if (this.listFieldsCache[cacheKey] && this.listFieldTypeCache[cacheKey]) return;
    const existing = this.listFieldSchemaInFlight[cacheKey];
    if (existing) return existing;

    const request = (async () => {
      try {
        const webUrl = this.getWebUrl();
        const resolvedName = await this.resolveListTitle(
          listName,
          SP_LIST_VARIANTS[listName] || []
        );
        const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedName}')/fields?$select=InternalName,TypeAsString`;
        let response = await this.spFetch(endpoint, {
          headers: { Accept: 'application/json;odata=nometadata' },
        });
        if (!response.ok) {
          response = await this.spFetch(endpoint, {
            headers: { Accept: 'application/json;odata=verbose' },
          });
          if (!response.ok) throw new Error('Failed to read list field schema');
        }
        const data = await response.json();
        const fields: any[] = data?.value || data?.d?.results || [];
        const names = new Set<string>();
        const types: Record<string, string> = {};
        for (const field of fields) {
          const name = String(field?.InternalName || '');
          if (!name) continue;
          names.add(name);
          types[name] = String(field?.TypeAsString || '');
        }
        // A transient error or empty payload must not disable optional account
        // fields for every later request handled by this process.
        if (names.size) {
          this.listFieldsCache[cacheKey] = names;
          this.listFieldTypeCache[cacheKey] = types;
        }
      } catch (error) {
        console.warn('[clientDataService] Could not fetch field schema for list', listName, error);
      }
    })();
    this.listFieldSchemaInFlight[cacheKey] = request;
    try {
      await request;
    } finally {
      if (this.listFieldSchemaInFlight[cacheKey] === request) {
        delete this.listFieldSchemaInFlight[cacheKey];
      }
    }
  }

  async getListFieldNames(listName: string): Promise<Set<string>> {
    await this.ensureListFieldSchema(listName);
    return this.listFieldsCache[this.getInstanceCacheKey(listName)] || new Set();
  }

  async getListFieldTypes(listName: string): Promise<Record<string, string>> {
    await this.ensureListFieldSchema(listName);
    return this.listFieldTypeCache[this.getInstanceCacheKey(listName)] || {};
  }

  invalidateListSchemaCache(listName?: string): void {
    const instancePrefix = `${this.getInstanceCacheKey()}:`;
    if (listName) {
      const cacheKey = this.getInstanceCacheKey(listName);
      delete this.listFieldsCache[cacheKey];
      delete this.listFieldTypeCache[cacheKey];
      delete this.listFieldSchemaInFlight[cacheKey];
      return;
    }

    for (const cacheKey of Object.keys(this.listFieldsCache)) {
      if (cacheKey.startsWith(instancePrefix)) delete this.listFieldsCache[cacheKey];
    }
    for (const cacheKey of Object.keys(this.listFieldTypeCache)) {
      if (cacheKey.startsWith(instancePrefix)) delete this.listFieldTypeCache[cacheKey];
    }
    for (const cacheKey of Object.keys(this.listFieldSchemaInFlight)) {
      if (cacheKey.startsWith(instancePrefix)) delete this.listFieldSchemaInFlight[cacheKey];
    }
  }

  private async getRequestDigest(): Promise<string> {
    // Check if we have a cached digest that's still valid
    const cacheKey = this.getDigestCacheKey();
    const now = Date.now();
    const cached = this.requestDigestCache[cacheKey];
    if (cached && cached.expiration > now) {
      return cached.value;
    }

    try {
      const webUrl = this.getWebUrl();
      const endpoint = `${webUrl}/_api/contextinfo`;

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=nometadata',
        },
        credentials: 'same-origin',
      });

      if (!response.ok) {
        const proxyError = (await response.json().catch(() => null)) as {
          upstreamStatus?: unknown;
          reason?: unknown;
        } | null;
        const diagnostics = [
          Number.isFinite(Number(proxyError?.upstreamStatus))
            ? `upstream=${Number(proxyError?.upstreamStatus)}`
            : null,
          typeof proxyError?.reason === 'string' ? `reason=${proxyError.reason}` : null,
        ].filter(Boolean);
        console.error('Request Digest Error Response:', {
          status: response.status,
          statusText: response.statusText,
          upstreamStatus: proxyError?.upstreamStatus,
          reason: proxyError?.reason,
        });
        throw new Error(
          `Failed to get request digest: ${response.statusText}${diagnostics.length ? ` (${diagnostics.join(', ')})` : ''}`
        );
      }

      const data = await response.json();
      const digest = extractSharePointDigest(data);
      if (!digest) {
        throw new Error('Failed to get request digest: response contained no valid digest');
      }
      const digestValue = digest.value;
      const expiresIn = digest.timeoutSeconds * 1000;

      // Cache the digest
      this.requestDigestCache[cacheKey] = {
        value: digestValue,
        expiration: now + expiresIn - 60000, // Subtract 1 minute for safety
      };

      return digestValue;
    } catch (error) {
      console.error('Error getting request digest:', error);
      throw error;
    }
  }

  private async fetchFromSharePoint(
    listName: string,
    select: string = '*',
    { requireComplete = false, filter = '' } = {}
  ): Promise<any[]> {
    const resolvedName = await this.resolveListTitle(listName, SP_LIST_VARIANTS[listName] || []);
    const webUrl = this.getWebUrl(); // '/api/sharepoint'
    const endpoint =
      `${webUrl}/_api/web/lists/getByTitle('${escapeODataStringLiteral(resolvedName)}')/items?$select=${select}&$top=5000` +
      (filter ? '&$filter=' + encodeURIComponent(filter) : '');
    const MAX_PAGES = 100;

    const toProxyPageUrl = (nextLink: unknown): string | null => {
      if (nextLink == null) return null;
      if (typeof nextLink !== 'string' || !nextLink.trim()) {
        if (requireComplete) throw new Error('Invalid SharePoint continuation');
        return null;
      }
      const decoded = nextLink.replace(/&amp;/g, '&');
      const apiIndex = decoded.toLowerCase().indexOf('/_api/');
      if (apiIndex >= 0) {
        return `${webUrl}${decoded.slice(apiIndex)}`;
      }
      if (decoded.startsWith('_api/')) {
        return `${webUrl}/${decoded}`;
      }
      if (decoded.startsWith('/_api/')) {
        return `${webUrl}${decoded}`;
      }
      if (requireComplete) throw new Error('Unrecognised SharePoint continuation');
      return null;
    };

    const parseJsonPage = (data: any): { items: any[]; nextUrl: string | null } => {
      if (requireComplete && ![data?.value, data?.d?.results, data?.d].some(Array.isArray)) {
        throw new Error('No SharePoint collection returned');
      }
      const items = Array.isArray(data?.value)
        ? data.value
        : Array.isArray(data?.d?.results)
          ? data.d.results
          : Array.isArray(data?.d)
            ? data.d
            : [];
      const nextLink =
        data?.['@odata.nextLink'] ?? data?.['odata.nextLink'] ?? data?.d?.__next ?? null;
      return { items, nextUrl: toProxyPageUrl(nextLink) };
    };

    const fetchRemainingJsonPages = async (firstData: any, accept: string): Promise<any[]> => {
      const firstPage = parseJsonPage(firstData);
      const items = [...firstPage.items];
      let nextUrl = firstPage.nextUrl;
      let pageCount = 1;

      while (nextUrl && pageCount < MAX_PAGES) {
        const pageResponse = await this.spFetch(nextUrl, {
          headers: { Accept: accept },
        });
        if (!pageResponse.ok) {
          throw new Error(`SharePoint pagination failed: ${pageResponse.statusText}`);
        }
        const page = parseJsonPage(await pageResponse.json());
        items.push(...page.items);
        nextUrl = page.nextUrl;
        pageCount += 1;
      }

      if (nextUrl) {
        throw new Error(`SharePoint pagination exceeded ${MAX_PAGES} pages`);
      }
      return items;
    };

    const parseAtom = (xml: string): { items: any[]; nextUrl: string | null } => {
      try {
        const parser = new DOMParser();
        const doc = parser.parseFromString(xml, 'application/xml');
        if (requireComplete && doc.documentElement?.localName !== 'feed') {
          throw new Error('No SharePoint feed returned');
        }
        const entries = Array.from(doc.getElementsByTagName('entry'));
        const items = entries.map((entry) => {
          const props = entry.getElementsByTagNameNS(
            'http://schemas.microsoft.com/ado/2007/08/dataservices/metadata',
            'properties'
          )[0];
          const item: any = {};
          if (props) {
            Array.from(props.children).forEach((child: any) => {
              const name = child.localName; // d:Title -> Title
              const text = child.textContent || '';
              // Prefer Id over ID, normalize both
              if (name === 'ID' && !item.Id) item.Id = text;
              item[name] = text;
            });
          }
          return item;
        });
        const nextLink = Array.from(doc.getElementsByTagName('link')).find(
          (link) => link.getAttribute('rel') === 'next'
        );
        return {
          items,
          nextUrl: toProxyPageUrl(nextLink?.getAttribute('href')),
        };
      } catch (e) {
        console.error('[clientDataService] Atom parse failed', e);
        if (requireComplete) throw e;
        return { items: [], nextUrl: null };
      }
    };

    try {
      // 1) First attempt: modern lightweight JSON
      let response = await this.spFetch(endpoint, {
        headers: { Accept: 'application/json;odata=nometadata' },
      });
      if (!response.ok) {
        const firstText = await response.text();
        const invalid = /InvalidClientQuery|Invalid argument/i.test(firstText);
        if (invalid) {
          // 2) Second attempt: verbose JSON (older SP2013+ requirement)
          response = await this.spFetch(endpoint, {
            headers: { Accept: 'application/json;odata=verbose' },
          });
          if (!response.ok) {
            const secondText = await response.text();
            const stillInvalid = /InvalidClientQuery|Invalid argument/i.test(secondText);
            if (stillInvalid) {
              // 3) Third attempt: Atom (some legacy farms only answer with Atom for $select)
              const atomResp = await this.spFetch(endpoint, {
                headers: { Accept: 'application/atom+xml' },
              });
              if (atomResp.ok) {
                const firstPage = parseAtom(await atomResp.text());
                const items = [...firstPage.items];
                let nextUrl = firstPage.nextUrl;
                let pageCount = 1;
                while (nextUrl && pageCount < MAX_PAGES) {
                  const pageResponse = await this.spFetch(nextUrl, {
                    headers: { Accept: 'application/atom+xml' },
                  });
                  if (!pageResponse.ok) {
                    throw new Error(
                      `SharePoint Atom pagination failed: ${pageResponse.statusText}`
                    );
                  }
                  const page = parseAtom(await pageResponse.text());
                  items.push(...page.items);
                  nextUrl = page.nextUrl;
                  pageCount += 1;
                }
                if (nextUrl) {
                  throw new Error(`SharePoint Atom pagination exceeded ${MAX_PAGES} pages`);
                }
                console.warn('[clientDataService] Fallback to Atom XML succeeded', {
                  count: items.length,
                  list: listName,
                });
                return items;
              } else {
                await atomResp.body?.cancel().catch(() => undefined);
                console.error('SharePoint API Error Response (atom fallback):', {
                  status: atomResp.status,
                  statusText: atomResp.statusText,
                });
                throw new Error(`SharePoint request failed (atom): ${atomResp.statusText}`);
              }
            } else {
              console.error('SharePoint API Error Response (verbose retry):', {
                status: response.status,
                statusText: response.statusText,
              });
              throw new Error(`SharePoint request failed: ${response.statusText}`);
            }
          }
          // Verbose success path
          try {
            const dataVerbose = await response.json();
            return await fetchRemainingJsonPages(dataVerbose, 'application/json;odata=verbose');
          } catch (e) {
            console.error('[clientDataService] Verbose JSON parse error', e);
            throw e;
          }
        } else {
          console.error('SharePoint API Error Response (first attempt):', {
            status: response.status,
            statusText: response.statusText,
          });
          throw new Error(`SharePoint request failed: ${response.statusText}`);
        }
      }
      // Lightweight JSON success (but some farms still return verbose shape with 200)
      const data = await response.json();
      return await fetchRemainingJsonPages(data, 'application/json;odata=nometadata');
    } catch (error) {
      console.error(`Error fetching from SharePoint list ${listName}:`, error);
      throw error;
    }
  }

  // Helper method to get the correct metadata type for a list
  private async getListMetadata(listName: string): Promise<string> {
    const cacheKey = this.getInstanceCacheKey(listName);
    // Check if we have the metadata type cached
    if (this.metadataCache[cacheKey]) {
      return this.metadataCache[cacheKey];
    }

    try {
      const resolvedName = await this.resolveListTitle(listName, SP_LIST_VARIANTS[listName] || []);
      const webUrl = this.getWebUrl();
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedName}')?$select=ListItemEntityTypeFullName`;

      const response = await this.spFetch(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/json;odata=nometadata',
        },
        credentials: 'same-origin',
      });

      if (!response.ok) {
        console.error('List Metadata Error Response:', {
          status: response.status,
          statusText: response.statusText,
        });
        throw new Error(`Failed to get list metadata: ${response.statusText}`);
      }

      const data = await response.json();
      const metadataType = data.ListItemEntityTypeFullName;

      // Cache the result
      this.metadataCache[cacheKey] = metadataType;

      return metadataType;
    } catch (error) {
      console.error(`Error getting metadata for list ${listName}:`, error);
      // Fallback to the standard format
      const fallbackType = `SP.Data.${listName}ListItem`;
      this.metadataCache[cacheKey] = fallbackType;
      return fallbackType;
    }
  }

  // PROJECT OPERATIONS
  async getAllProjects({
    includePhotoIdentifiers = false,
    preserveProjectDates = false,
  } = {}): Promise<Project[]> {
    const candidateFields = [
      'Title',
      'ProjectType',
      'Category',
      'StartQuarter',
      'EndQuarter',
      'Description',
      'Status',
      'Projektleitung',
      ...(includePhotoIdentifiers ? ['ProjektleitungIdentifier'] : []),
      'Bisher',
      'Zukunft',
      'Fortschritt',
      'GeplantUmsetzung',
      'Budget',
      'StartDate',
      'EndDate',
      'ProjectFields',
      'Badges',
      'ProjectBadges',
      'MirrorTargetInstanceSlugs',
      'Projektphase',
      'NaechsterMeilenstein',
    ];

    const buildSelect = (fields: string[]) => {
      const unique = Array.from(new Set(['Id', ...fields]));
      return unique.join(',');
    };
    const getSelectableProjectFields = (fields: string[], knownFieldNames: Set<string>) => {
      if (knownFieldNames.size === 0) return fields.slice();
      return fields.filter((field) => knownFieldNames.has(field));
    };
    // Determine the available category field name (supports variants like Bereich/Bereiche)
    const resolvedProjects = await this.resolveListTitle(SP_LISTS.PROJECTS, ['Roadmap Projects']);
    const [listFieldNames, listFieldTypes] = await Promise.all([
      this.getListFieldNames(resolvedProjects),
      this.getListFieldTypes(resolvedProjects),
    ]);
    const selectableCandidateFields = getSelectableProjectFields(
      candidateFields,
      listFieldNames
    ).filter(
      (field) =>
        field !== 'ProjektleitungIdentifier' || listFieldTypes.ProjektleitungIdentifier === 'Text'
    );
    const categoryFieldCandidates = ['Category', 'Bereich', 'Bereiche'];
    const categoryFieldName = categoryFieldCandidates.find((f) => listFieldNames.has(f)) || null;
    const categoryIsLookup = categoryFieldName
      ? /^lookup/i.test(String(listFieldTypes[categoryFieldName] || ''))
      : false;
    const categorySelectFields = Array.from(
      new Set(['Id', ...(categoryFieldName ? [categoryFieldName] : [])])
    );
    const pickCategoryValue = (source: any): any => {
      if (!source || typeof source !== 'object') return undefined;
      for (const key of categoryFieldCandidates) {
        const value = source[key];
        if (value !== undefined && value !== null) return value;
      }
      if (source.category !== undefined && source.category !== null) return source.category;
      return undefined;
    };
    const normalizeCategoryValue = (value: any): string => {
      if (value === undefined || value === null) return '';
      if (typeof value === 'number') return String(value);
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) return '';
        if (/^\d+(?:\.\d+)?$/.test(trimmed)) return String(parseInt(trimmed, 10));
        return trimmed;
      }
      if (Array.isArray(value)) {
        for (const entry of value) {
          const normalized = normalizeCategoryValue(entry);
          if (normalized) return normalized;
        }
        return '';
      }
      if (typeof value === 'object') {
        const obj: any = value;
        if (Array.isArray(obj.results)) {
          for (const nested of obj.results) {
            const normalized = normalizeCategoryValue(nested);
            if (normalized) return normalized;
          }
        }
        const possibleKeys = [
          'Id',
          'ID',
          'Value',
          'LookupId',
          'lookupId',
          'LookupValue',
          'lookupValue',
          'Title',
          'Name',
        ];
        for (const key of possibleKeys) {
          if (obj[key] !== undefined && obj[key] !== null) {
            const normalized = normalizeCategoryValue(obj[key]);
            if (normalized) return normalized;
          }
        }
      }
      return '';
    };
    const getNormalizedCategoryFromEntity = (entity: any): string => {
      const primary = normalizeCategoryValue(pickCategoryValue(entity));
      if (primary) return primary;
      return normalizeCategoryValue(entity?.category);
    };
    const webUrl = this.getWebUrl();
    const baseItemsUrl = `${webUrl}/_api/web/lists/getByTitle('${resolvedProjects}')/items`;

    const fetchItems = async (
      selectFields: string[]
    ): Promise<any[] | { error: string; body?: string; status?: number }> => {
      const sel = buildSelect(selectFields);
      const params = new URLSearchParams();
      params.set('$select', sel);
      if (categoryFieldName && categoryIsLookup) params.set('$expand', categoryFieldName);
      params.set('$orderby', 'Id desc');
      params.set('$top', '5000');
      const endpoint = `${baseItemsUrl}?${params.toString()}`;
      let resp = await this.spFetch(endpoint, {
        headers: { Accept: 'application/json;odata=nometadata' },
      });
      let bodyText: string | null = null;
      if (!resp.ok) {
        bodyText = await resp.text();
        const invalid = /InvalidClientQuery|Invalid argument/i.test(bodyText);
        if (invalid) {
          // Retry verbose
          resp = await this.spFetch(endpoint, {
            headers: { Accept: 'application/json;odata=verbose' },
          });
          if (!resp.ok) {
            const second = await resp.text();
            return { error: 'http', body: second, status: resp.status };
          }
          try {
            const dataVerbose = await resp.json();
            return dataVerbose?.d?.results || [];
          } catch (e: any) {
            return { error: 'parse', body: e?.message };
          }
        } else {
          return { error: 'http', body: bodyText, status: resp.status };
        }
      }
      try {
        const json = await resp.json();
        if (Array.isArray(json?.value)) return json.value;
        if (Array.isArray(json?.d?.results)) return json.d.results;
        return [];
      } catch (e: any) {
        return { error: 'parse', body: e?.message };
      }
    };

    // Attempt full fetch first (use cached successful set if we already probed)
    const projectFieldsCacheKey = this.getInstanceCacheKey('project-fields');
    const cachedProjectFields = this.validProjectFieldsCache[projectFieldsCacheKey];
    let fieldsToUse = cachedProjectFields
      ? getSelectableProjectFields(cachedProjectFields, listFieldNames)
      : selectableCandidateFields.slice();
    if (!fieldsToUse.includes('Title')) fieldsToUse.unshift('Title');
    if (cachedProjectFields && fieldsToUse.length !== cachedProjectFields.length) {
      this.validProjectFieldsCache[projectFieldsCacheKey] = fieldsToUse;
    }
    let initialResult = await fetchItems(fieldsToUse);

    // Detect InvalidClientQueryException / invalid argument / unknown field errors
    const isInvalidArg = (r: any) => {
      if (!(r && typeof r === 'object' && 'error' in r && r.error === 'http')) return false;
      const body = String((r as any).body || '');
      const status = Number((r as any).status || 0);
      // SharePoint often returns messages like:
      // "The property 'StartQuarter' does not exist on type..." or "The field or property..."
      // Older farms may also emit "PropertyNotFoundException"
      const fieldErr =
        /InvalidClientQuery|Invalid argument|does not exist|PropertyNotFound|The field or property|Could not find a property named/i.test(
          body
        );
      return fieldErr || status === 400; // treat generic 400 on first attempt as a bad $select
    };

    if (isInvalidArg(initialResult)) {
      console.warn(
        '[clientDataService] Full select failed, probing individual fields to isolate invalid ones'
      );
      const valid: string[] = [];
      for (const f of selectableCandidateFields) {
        const testRes = await fetchItems(['Id', f]); // builder adds Id again but harmless
        if (Array.isArray(testRes)) {
          valid.push(f);
        } else if (isInvalidArg(testRes)) {
          console.warn(`[clientDataService] Field excluded due to invalid query: ${f}`);
        } else {
          console.warn(`[clientDataService] Field ${f} excluded due to unexpected error`, {
            status: 'status' in testRes ? testRes.status : undefined,
            type: testRes.error,
          });
        }
      }
      // Always ensure required base fields present
      if (!valid.includes('Title')) valid.unshift('Title');
      this.validProjectFieldsCache[projectFieldsCacheKey] = valid;
      fieldsToUse = valid;
      initialResult = await fetchItems(fieldsToUse);
    }

    if (!Array.isArray(initialResult)) {
      console.error('Error fetching projects (after fallback if any):', {
        status: initialResult.status,
        type: initialResult.error,
      });
      // Final defensive fallback using generic helper (handles Atom/XML etc.)
      try {
        const minimal = await this.fetchFromSharePoint(resolvedProjects, buildSelect(fieldsToUse));
        initialResult = Array.isArray(minimal) ? minimal : [];
      } catch (e) {
        console.warn('[clientDataService] minimal project fetch also failed', e);
        return [];
      }
    }

    let items = initialResult;

    // If we got an empty array (possible Atom-minimal normalization), try generic helper as a second chance
    if (Array.isArray(items) && items.length === 0) {
      try {
        const alt = await this.fetchFromSharePoint(resolvedProjects, buildSelect(fieldsToUse));
        if (Array.isArray(alt) && alt.length > 0) items = alt;
      } catch {
        /* ignore */
      }
    }

    // Final ultra-minimal fallback: Id,Title only
    if (Array.isArray(items) && items.length === 0) {
      try {
        const minimal = await this.fetchFromSharePoint(resolvedProjects, 'Id,Title');
        if (Array.isArray(minimal) && minimal.length > 0) {
          items = minimal.map((m: any) => ({
            Id: m.Id,
            Title: m.Title,
            Category: '',
            StartQuarter: 'Q1',
            EndQuarter: 'Q1',
            Description: '',
            Status: 'planned',
            Projektleitung: '',
            Bisher: '',
            Zukunft: '',
            Fortschritt: 0,
            GeplantUmsetzung: '',
            Budget: '',
            StartDate: '',
            EndDate: '',
            ProjectFields: [],
            Badges: [],
          }));
        }
      } catch {
        /* ignore */
      }
    }

    // Category recovery runs only when the main projection genuinely omitted
    // every category value; the normal path no longer performs a duplicate read.
    const needsCategoryRecovery =
      Array.isArray(items) &&
      items.length > 0 &&
      items.every((it) => {
        const v = it.Category ?? it.Bereich ?? it.Bereiche;
        return v === undefined || v === null || String(v).trim() === '';
      });
    if (needsCategoryRecovery) {
      try {
        const catOnly = await this.fetchFromSharePoint(
          resolvedProjects,
          categorySelectFields.join(',')
        );
        if (Array.isArray(catOnly) && catOnly.length > 0) {
          const catMap: Record<string, string> = {};
          for (const c of catOnly) {
            const idStr = (c.Id ?? c.ID ?? '').toString();
            const normalized = normalizeCategoryValue(pickCategoryValue(c));
            if (normalized) {
              catMap[idStr] = normalized;
            }
          }
          if (Object.keys(catMap).length) {
            for (const it of items) {
              const idStr = (it.Id ?? it.ID ?? '').toString();
              if (idStr && (!it.Category || String(it.Category).trim() === '')) {
                if (catMap[idStr]) it.Category = catMap[idStr];
              }
            }
            if ((process as any)?.env?.NEXT_PUBLIC_DEBUG_EXPOSE === '1') {
              console.warn('[clientDataService] Applied category recovery fetch', {
                count: Object.keys(catMap).length,
              });
            }
          }
        }
      } catch (recErr) {
        console.warn('[clientDataService] Category recovery fetch failed', recErr);
      }
    }
    // Dynamic detection of alternative category field if current selection produced only empty categories
    const shouldProbeAltCategory =
      Array.isArray(items) &&
      items.length > 0 &&
      items.every((it) => {
        return !getNormalizedCategoryFromEntity(it);
      });
    if (shouldProbeAltCategory) {
      try {
        // Fetch list fields (InternalName + Title) to discover any custom category field naming (e.g., 'Kategorie')
        const webUrl2 = this.getWebUrl();
        const fieldsEndpoint = `${webUrl2}/_api/web/lists/getByTitle('${resolvedProjects}')/fields?$select=InternalName,Title`;
        let fResp = await this.spFetch(fieldsEndpoint, {
          headers: { Accept: 'application/json;odata=nometadata' },
        });
        if (!fResp.ok) {
          // retry verbose
          fResp = await this.spFetch(fieldsEndpoint, {
            headers: { Accept: 'application/json;odata=verbose' },
          });
        }
        if (fResp.ok) {
          const fJson = await fResp.json();
          const fieldArray: any[] = Array.isArray(fJson?.value)
            ? fJson.value
            : fJson?.d?.results || [];
          // Find candidate internal names containing category/kategorie/bereich not already selected
          const candidates: string[] = [];
          for (const f of fieldArray) {
            const internal = f.InternalName || f.internalName || '';
            const title = f.Title || f.title || '';
            if (
              /kategor|categor|bereich/i.test(internal) ||
              /kategor|categor|bereich/i.test(title)
            ) {
              if (!['Category'].includes(internal)) candidates.push(internal);
            }
          }
          if (candidates.length > 0) {
            const altCatField = candidates[0];
            if (!fieldsToUse.includes(altCatField)) {
              // Refetch including alternative category field
              const refetchFields = fieldsToUse.concat([altCatField]);
              const second = await fetchItems(refetchFields);
              if (Array.isArray(second) && second.length > 0) {
                items = second;
                this.validProjectFieldsCache[projectFieldsCacheKey] = refetchFields;
                // annotate items with Category if missing so downstream mapping picks it up
                for (const it of items) {
                  if (
                    (it.Category === undefined || it.Category === '' || it.Category === null) &&
                    it[altCatField] !== undefined
                  ) {
                    const normalizedAlt = normalizeCategoryValue(it[altCatField]);
                    if (normalizedAlt) it.Category = normalizedAlt;
                  }
                }
              }
            }
          }
        }
      } catch (e) {
        console.warn('[clientDataService] Alternate category probe failed', e);
      }
    }

    const projects = items.map((item) => {
      if (
        (process as any)?.env?.NEXT_PUBLIC_DEBUG_EXPOSE === '1' &&
        typeof window !== 'undefined'
      ) {
        try {
          console.debug('[getAllProjects] raw item keys:', Object.keys(item));
        } catch {}
      }
      const projectFields = this.normalizeStringList(item.ProjectFields);
      const badges = this.normalizeStringList(item.Badges ?? item.ProjectBadges);
      const mirrorTargetInstanceSlugs = this.normalizeStringList(item.MirrorTargetInstanceSlugs);
      const normalizedCategory = getNormalizedCategoryFromEntity(item);
      if (normalizedCategory) item.Category = normalizedCategory;

      const project: Project = {
        id: item.Id?.toString?.() || String(item.Id),
        title: item.Title,
        projectType:
          item.ProjectType !== undefined && item.ProjectType !== null && String(item.ProjectType)
            ? String(item.ProjectType).toLowerCase() === 'short'
              ? 'short'
              : 'long'
            : 'long',
        category: normalizedCategory,
        startQuarter:
          item.StartQuarter !== undefined && item.StartQuarter !== null
            ? String(item.StartQuarter).replace(/(Q[1-4])\s+20\d{2}/, '$1')
            : '',
        endQuarter:
          item.EndQuarter !== undefined && item.EndQuarter !== null
            ? String(item.EndQuarter).replace(/(Q[1-4])\s+20\d{2}/, '$1')
            : '',
        description: item.Description || '',
        ...projectState(item.Status, item.Fortschritt),
        ProjectFields: projectFields,
        badges,
        mirrorTargetInstanceSlugs,
        projektleitung: item.Projektleitung || '',
        ...(includePhotoIdentifiers && directoryAccount(item.ProjektleitungIdentifier)
          ? { projektleitungIdentifier: directoryAccount(item.ProjektleitungIdentifier) }
          : {}),
        bisher: item.Bisher || '',
        zukunft: item.Zukunft || '',
        geplante_umsetzung: item.GeplantUmsetzung || '',
        budget: item.Budget || '',
        startDate:
          item.StartDate !== undefined && item.StartDate !== null ? String(item.StartDate) : '',
        endDate: item.EndDate !== undefined && item.EndDate !== null ? String(item.EndDate) : '',
        projektphase: (item.Projektphase
          ? String(item.Projektphase).toLowerCase()
          : undefined) as any,
        naechster_meilenstein: item.NaechsterMeilenstein || undefined,
        links: [],
        teamMembers: [],
      };
      if (preserveProjectDates) {
        // Do not invent a deadline for a quarter-only project on the admin dashboard.
        project.startQuarter = String(item.StartQuarter || '');
        project.endQuarter = String(item.EndQuarter || '');
        return project;
      }
      const derive = (q: string, end = false): string => {
        const year = new Date().getFullYear();
        switch (q) {
          case 'Q1':
            return end
              ? new Date(Date.UTC(year, 2, 31, 23, 59, 59)).toISOString()
              : new Date(Date.UTC(year, 0, 1)).toISOString();
          case 'Q2':
            return end
              ? new Date(Date.UTC(year, 5, 30, 23, 59, 59)).toISOString()
              : new Date(Date.UTC(year, 3, 1)).toISOString();
          case 'Q3':
            return end
              ? new Date(Date.UTC(year, 8, 30, 23, 59, 59)).toISOString()
              : new Date(Date.UTC(year, 6, 1)).toISOString();
          case 'Q4':
            return end
              ? new Date(Date.UTC(year, 11, 31, 23, 59, 59)).toISOString()
              : new Date(Date.UTC(year, 9, 1)).toISOString();
          default:
            return new Date(Date.UTC(year, 0, 1)).toISOString();
        }
      };
      if (!project.startDate) project.startDate = derive(project.startQuarter || 'Q1');
      if (!project.endDate)
        project.endDate = derive(project.endQuarter || project.startQuarter || 'Q1', true);
      return project;
    });
    try {
      const [allLinks, allTeam] = await Promise.all([
        this.fetchAllProjectLinks(),
        this.fetchTeamMembers(undefined, includePhotoIdentifiers),
      ]);
      const linksByProject: Record<string, ProjectLink[]> = {};
      allLinks.forEach((l) => {
        const pid = l.projectId || '';
        (linksByProject[pid] ||= []).push(l);
      });
      const teamByProject: Record<string, TeamMember[]> = {};
      allTeam.forEach((t) => {
        const pid = t.projectId || '';
        (teamByProject[pid] ||= []).push(t);
      });
      for (const p of projects) {
        p.links = linksByProject[p.id] || [];
        p.teamMembers = (teamByProject[p.id] || []).filter(
          (tm) => tm.name && (includePhotoIdentifiers || tm.name !== p.projektleitung)
        );
      }
    } catch (aggErr) {
      console.warn('[clientDataService] Aggregation failed', aggErr);
    }
    if ((process as any)?.env?.NEXT_PUBLIC_DEBUG_EXPOSE === '1' && typeof window !== 'undefined') {
      console.debug(
        '[getAllProjects] mapped sample:',
        projects.slice(0, 5).map((p) => ({ id: p.id, cat: p.category }))
      );
    }

    // Forced final category hydration: if every project still has empty category, perform a minimal refetch (Id,Category)
    if (projects.length > 0 && projects.every((p) => !p.category)) {
      try {
        const catHydrate = await this.fetchFromSharePoint(
          resolvedProjects,
          categorySelectFields.join(',')
        );
        if (Array.isArray(catHydrate) && catHydrate.length) {
          const cMap: Record<string, string> = {};
          for (const row of catHydrate) {
            const pid = (row.Id ?? row.ID ?? '').toString();
            const normalized = normalizeCategoryValue(pickCategoryValue(row));
            if (normalized) {
              cMap[pid] = normalized;
            }
          }
          if (Object.keys(cMap).length) {
            for (const p of projects) {
              if (!p.category && cMap[p.id]) p.category = cMap[p.id];
            }
            if (
              (process as any)?.env?.NEXT_PUBLIC_DEBUG_EXPOSE === '1' &&
              typeof window !== 'undefined'
            ) {
              console.warn('[getAllProjects] forced category hydration applied', {
                hydrated: Object.keys(cMap).length,
              });
            }
          }
        }
      } catch (fhErr) {
        console.warn('[clientDataService] forced category hydration failed', fhErr);
      }
    }
    return projects;
  }

  async getProjectById(id: string): Promise<Project | null> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedProjects = await this.resolveListTitle(SP_LISTS.PROJECTS, ['Roadmap Projects']);

      // Only include optional fields when the list supports them (older farms may not have them)
      let listFields: Set<string> | null = null;
      try {
        listFields = await this.getListFieldNames(resolvedProjects);
      } catch {
        listFields = null;
      }

      const baseSelectFields: string[] = [
        'Id',
        'Title',
        'Category',
        'StartQuarter',
        'EndQuarter',
        'Description',
        'Status',
        'Projektleitung',
        'Bisher',
        'Zukunft',
        'Fortschritt',
        'GeplantUmsetzung',
        'Budget',
        'StartDate',
        'EndDate',
        'ProjectFields',
      ];
      if (listFields?.has('ProjectType')) baseSelectFields.push('ProjectType');
      if (listFields?.has('ProjektleitungIdentifier'))
        baseSelectFields.push('ProjektleitungIdentifier');
      if (listFields?.has('Badges')) baseSelectFields.push('Badges');
      if (listFields?.has('ProjectBadges')) baseSelectFields.push('ProjectBadges');
      if (listFields?.has('MirrorTargetInstanceSlugs'))
        baseSelectFields.push('MirrorTargetInstanceSlugs');
      if (listFields?.has('Projektphase')) baseSelectFields.push('Projektphase');
      if (listFields?.has('NaechsterMeilenstein')) baseSelectFields.push('NaechsterMeilenstein');

      const selectFields = baseSelectFields.join(',');
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedProjects}')/items(${id})?$select=${selectFields}`;

      let response = await this.spFetch(endpoint, {
        method: 'GET',
        headers: { Accept: 'application/json;odata=nometadata' },
        credentials: 'same-origin',
      });
      if (!response.ok) {
        // Retry verbose then atom similar to bulk fetch
        const firstBody = await response.text();
        if (/InvalidClientQuery|Invalid argument/i.test(firstBody)) {
          response = await this.spFetch(endpoint, {
            method: 'GET',
            headers: { Accept: 'application/json;odata=verbose' },
            credentials: 'same-origin',
          });
          if (!response.ok) {
            await response.body?.cancel().catch(() => undefined);
            console.error('Project Fetch Error Response (verbose retry):', {
              status: response.status,
              statusText: response.statusText,
            });
            return null;
          }
          try {
            const verboseData = await response.json();
            const item = verboseData?.d || null;
            if (!item) return null;
            return await this.buildSingleProject(item, id);
          } catch (e) {
            console.error('Project verbose parse error', e);
            return null;
          }
        } else {
          console.error('Project Fetch Error Response:', {
            status: response.status,
            statusText: response.statusText,
          });
          return null;
        }
      }
      let item = await response.json();
      // If proxy returned minimal Atom-normalized shape (d.results array with only Id/Title), refetch without $select in verbose
      if (item && item.d && Array.isArray(item.d.results)) {
        const endpoint2 = `${webUrl}/_api/web/lists/getByTitle('${resolvedProjects}')/items(${id})`;
        const resp2 = await this.spFetch(endpoint2, {
          method: 'GET',
          headers: { Accept: 'application/json;odata=verbose' },
          credentials: 'same-origin',
        });
        if (resp2.ok) {
          const verbose = await resp2.json();
          item = verbose?.d || item;
        }
      }
      const built = await this.buildSingleProject(item, id);
      if (!built) return null;
      // If critical text fields are empty, merge from the bulk list as a fallback
      const needsMerge =
        !built.title ||
        !built.description ||
        !built.bisher ||
        !built.zukunft ||
        !built.geplante_umsetzung ||
        !built.budget ||
        !built.category ||
        !built.startQuarter ||
        !built.endQuarter;
      if (needsMerge) {
        try {
          const all = await this.getAllProjects({
            includePhotoIdentifiers: true,
            preserveProjectDates: true,
          });
          const fromList = all.find((p) => p.id === id);
          if (fromList) {
            if (
              !built.projektleitungIdentifier &&
              fromList.projektleitungIdentifier &&
              built.projektleitung === fromList.projektleitung
            ) {
              built.projektleitungIdentifier = fromList.projektleitungIdentifier;
            }
            built.title = built.title || fromList.title;
            built.category = built.category || fromList.category;
            built.startQuarter = built.startQuarter || fromList.startQuarter;
            built.endQuarter = built.endQuarter || fromList.endQuarter;
            built.status = built.status || fromList.status;
            built.description = built.description || fromList.description;
            built.bisher = built.bisher || fromList.bisher;
            built.zukunft = built.zukunft || fromList.zukunft;
            built.geplante_umsetzung = built.geplante_umsetzung || fromList.geplante_umsetzung;
            built.budget = built.budget || fromList.budget;
            if (!built.ProjectFields?.length && fromList.ProjectFields?.length)
              built.ProjectFields = fromList.ProjectFields;
            if (!built.badges?.length && fromList.badges?.length) built.badges = fromList.badges;
            if (
              !built.mirrorTargetInstanceSlugs?.length &&
              fromList.mirrorTargetInstanceSlugs?.length
            )
              built.mirrorTargetInstanceSlugs = fromList.mirrorTargetInstanceSlugs;
            if (!built.projektphase && fromList.projektphase)
              built.projektphase = fromList.projektphase;
            if (!built.naechster_meilenstein && fromList.naechster_meilenstein)
              built.naechster_meilenstein = fromList.naechster_meilenstein;
          }
        } catch {
          /* ignore */
        }
      }
      return built;
    } catch (error) {
      console.error(`Error fetching project ${id}:`, error);
      return null;
    }
  }

  // Helper to normalize a single project (shared by getProjectById fallbacks)
  private async buildSingleProject(item: any, id: string): Promise<Project | null> {
    if (!item) return null;
    const projectFields = this.normalizeStringList(item.ProjectFields);
    const badges = this.normalizeStringList(item.Badges ?? item.ProjectBadges);
    const mirrorTargetInstanceSlugs = this.normalizeStringList(item.MirrorTargetInstanceSlugs);

    const teamMembers = await this.getTeamMembersForProject(id);
    const links = await this.getProjectLinks(id);
    const project: Project = {
      id: item.Id?.toString?.() || id,
      title: item.Title,
      projectType:
        item.ProjectType !== undefined && item.ProjectType !== null && String(item.ProjectType)
          ? String(item.ProjectType).toLowerCase() === 'short'
            ? 'short'
            : 'long'
          : 'long',
      category: item.Category,
      startQuarter: item.StartQuarter,
      endQuarter: item.EndQuarter,
      description: item.Description || '',
      ...projectState(item.Status, item.Fortschritt),
      ProjectFields: projectFields,
      badges,
      mirrorTargetInstanceSlugs,
      projektleitung: item.Projektleitung || '',
      ...(directoryAccount(item.ProjektleitungIdentifier)
        ? { projektleitungIdentifier: directoryAccount(item.ProjektleitungIdentifier) }
        : {}),
      projektleitungImageUrl: null,
      teamMembers: teamMembers,
      bisher: item.Bisher || '',
      zukunft: item.Zukunft || '',
      geplante_umsetzung: item.GeplantUmsetzung || '',
      budget: item.Budget || '',
      startDate: item.StartDate || '',
      endDate: item.EndDate || '',
      projektphase: (item.Projektphase?.toLowerCase?.() || undefined) as any,
      naechster_meilenstein: item.NaechsterMeilenstein || undefined,
      links,
    };
    // derive dates from quarters if missing
    const derive = (q: string, end = false): string => {
      const year = new Date().getFullYear();
      switch (q) {
        case 'Q1':
          return end
            ? new Date(Date.UTC(year, 2, 31, 23, 59, 59)).toISOString()
            : new Date(Date.UTC(year, 0, 1)).toISOString();
        case 'Q2':
          return end
            ? new Date(Date.UTC(year, 5, 30, 23, 59, 59)).toISOString()
            : new Date(Date.UTC(year, 3, 1)).toISOString();
        case 'Q3':
          return end
            ? new Date(Date.UTC(year, 8, 30, 23, 59, 59)).toISOString()
            : new Date(Date.UTC(year, 6, 1)).toISOString();
        case 'Q4':
          return end
            ? new Date(Date.UTC(year, 11, 31, 23, 59, 59)).toISOString()
            : new Date(Date.UTC(year, 9, 1)).toISOString();
        default:
          return new Date(Date.UTC(year, 0, 1)).toISOString();
      }
    };
    if (!project.startDate) project.startDate = derive(project.startQuarter || 'Q1');
    if (!project.endDate)
      project.endDate = derive(project.endQuarter || project.startQuarter || 'Q1', true);

    return project;
  }

  async deleteProject(id: string): Promise<void> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedProjects = await this.resolveListTitle(
        SP_LISTS.PROJECTS,
        SP_LIST_VARIANTS[SP_LISTS.PROJECTS] || ['Roadmap Projects']
      );
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedProjects}')/items(${id})`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=verbose',
          'Content-Type': 'application/json;odata=verbose',
          'X-HTTP-Method': 'DELETE',
          'IF-MATCH': '*',
          'X-RequestDigest': requestDigest,
        },
        credentials: 'same-origin',
      });

      if (!response.ok) {
        console.error('Project Delete Error Response:', {
          status: response.status,
          statusText: response.statusText,
        });
        throw new Error(`Failed to delete project: ${response.statusText}`);
      }

      // Also delete related team members, fields, and links
      await this.deleteTeamMembersForProject(id);
      await this.deleteProjectLinks(id);
    } catch (error) {
      console.error(`Error deleting project ${id}:`, error);
      throw error;
    }
  }

  async updateProject(id: string, projectData: Partial<Project>): Promise<Project> {
    try {
      // Fetch existing project first to ensure we have all the data
      const existingProject = await this.getProjectById(id);

      if (!existingProject) {
        throw new Error(`Project with ID ${id} not found`);
      }

      // Get SharePoint environment details
      const webUrl = this.getWebUrl();
      const resolvedProjects = await this.resolveListTitle(SP_LISTS.PROJECTS, ['Roadmap Projects']);
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedProjects}')/items(${id})`;
      const requestDigest = await this.getRequestDigest();
      const itemType = await this.getListMetadata(resolvedProjects);

      const projectFieldsSource =
        projectData.ProjectFields !== undefined
          ? projectData.ProjectFields
          : existingProject.ProjectFields;
      const badgesSource =
        projectData.badges !== undefined ? projectData.badges : existingProject.badges;
      const mirrorTargetInstanceSlugsSource =
        projectData.mirrorTargetInstanceSlugs !== undefined
          ? projectData.mirrorTargetInstanceSlugs
          : existingProject.mirrorTargetInstanceSlugs;
      const projectFieldsValue = this.serializeStringList(projectFieldsSource);
      const state = projectState(
        projectData.status || existingProject.status,
        projectData.fortschritt ?? existingProject.fortschritt
      );

      // Create a clean request body with all fields included
      const body: any = {
        __metadata: { type: itemType },
        Title: projectData.title || existingProject.title || '',
        Category: projectData.category || existingProject.category || '', // may be removed if lookup (CategoryId)
        StartQuarter: projectData.startQuarter || existingProject.startQuarter || '',
        EndQuarter: projectData.endQuarter || existingProject.endQuarter || '',
        Description: projectData.description || existingProject.description || '',
        Status: state.status,
        Projektleitung: projectData.projektleitung ?? existingProject.projektleitung ?? '',
        Bisher: projectData.bisher ?? existingProject.bisher ?? '',
        Zukunft: projectData.zukunft ?? existingProject.zukunft ?? '',
        Fortschritt: state.fortschritt,
        GeplantUmsetzung:
          projectData.geplante_umsetzung ?? existingProject.geplante_umsetzung ?? '',
        Budget: projectData.budget ?? existingProject.budget ?? '',
        StartDate: projectData.startDate || existingProject.startDate || '',
        EndDate: projectData.endDate || existingProject.endDate || '',
        ProjectFields: projectFieldsValue,
      };

      // Conditionally include optional new fields if list supports them
      try {
        const fields = await this.getListFieldNames(resolvedProjects);
        const fieldTypes = await this.getListFieldTypes(resolvedProjects);
        if (fieldTypes.ProjektleitungIdentifier === 'Text') {
          if (
            projectData.projektleitungIdentifier !== undefined ||
            (projectData.projektleitung !== undefined &&
              projectData.projektleitung !== existingProject.projektleitung)
          ) {
            body.ProjektleitungIdentifier =
              directoryAccount(projectData.projektleitungIdentifier) || '';
          }
        }
        if (fields.has('ProjectFields')) {
          body['ProjectFields'] = this.formatStringListForSharePoint(
            projectFieldsSource,
            fieldTypes['ProjectFields']
          );
        }
        if (fields.has('ProjectType')) {
          const nextType = (projectData as any).projectType || (existingProject as any).projectType;
          if (nextType)
            body['ProjectType'] = String(nextType).toLowerCase() === 'short' ? 'short' : 'long';
        }
        if (fields.has('Badges')) {
          body['Badges'] = this.formatStringListForSharePoint(badgesSource, fieldTypes['Badges']);
        } else if (fields.has('ProjectBadges')) {
          body['ProjectBadges'] = this.formatStringListForSharePoint(
            badgesSource,
            fieldTypes['ProjectBadges']
          );
        }
        if (fields.has('MirrorTargetInstanceSlugs')) {
          body['MirrorTargetInstanceSlugs'] = this.formatStringListForSharePoint(
            mirrorTargetInstanceSlugsSource,
            fieldTypes['MirrorTargetInstanceSlugs']
          );
        }
        if (fields.has('Projektphase')) {
          const phaseRaw =
            (projectData as any).projektphase || (existingProject as any).projektphase || '';
          const phase = String(phaseRaw || '').toLowerCase();
          body['Projektphase'] = phase === 'einführung' ? 'einfuehrung' : phase;
        }
        if (fields.has('NaechsterMeilenstein')) {
          body['NaechsterMeilenstein'] =
            (projectData as any).naechster_meilenstein ||
            (existingProject as any).naechster_meilenstein ||
            '';
        }
        // Category handling: decide between CategoryId (lookup) vs Category (number/text)
        const catVal = projectData.category || existingProject.category || '';
        const num = parseInt(String(catVal).trim(), 10);
        if (!isNaN(num)) {
          let choseLookup = false;
          const catType = fieldTypes['Category'];
          // Prefer lookup if Category is a lookup-type (Lookup/LookupMulti)
          if (catType && /lookup/i.test(catType) && fields.has('CategoryId')) {
            body['CategoryId'] = num;
            delete body['Category'];
            choseLookup = true;
          }
          if (!choseLookup) {
            // Use Category for Number/Text-based columns and match type
            if (catType && /number/i.test(catType)) body['Category'] = num;
            else body['Category'] = String(num);
            delete body['CategoryId'];
          }
        }
      } catch {}

      // Send the update request to SharePoint
      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=verbose',
          'Content-Type': 'application/json;odata=verbose',
          'X-HTTP-Method': 'MERGE',
          'IF-MATCH': '*',
          'X-RequestDigest': requestDigest,
        },
        body: JSON.stringify(body),
        credentials: 'same-origin',
      });

      if (!response.ok) {
        console.error('SharePoint update failed:', {
          status: response.status,
          statusText: response.statusText,
        });
        throw new Error(`Failed to update project: ${response.statusText}`);
      }

      // Create the updated project object to return
      const updatedProject: Project = {
        ...existingProject,
        ...projectData,
        ...state,
        id,
        projectType: ((body as any).ProjectType ||
          (projectData as any).projectType ||
          (existingProject as any).projectType ||
          'long') as any,
        projektphase: ((body as any).Projektphase ||
          (projectData as any).projektphase ||
          (existingProject as any).projektphase) as any,
        naechster_meilenstein:
          (body as any).NaechsterMeilenstein ||
          (projectData as any).naechster_meilenstein ||
          (existingProject as any).naechster_meilenstein,
      } as Project;

      // Read-back minimal fields to confirm persistence (esp. Category)
      try {
        const verifyEndpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedProjects}')/items(${id})?$select=Id,Category`;
        const v = await this.spFetch(verifyEndpoint, {
          headers: { Accept: 'application/json;odata=nometadata' },
          credentials: 'same-origin',
        });
        if (!v.ok) {
          console.warn('[updateProject] read-back failed', { status: v.status });
        } else {
          const j = await v.json();
          let cat: any = j?.Category;
          if (cat && typeof cat === 'object') cat = cat.Id ?? cat.ID ?? '';
          if (cat !== undefined && cat !== null) updatedProject.category = String(cat).trim();
        }
      } catch (vbErr) {
        console.warn('[updateProject] read-back threw', vbErr);
      }

      // Return the updated project
      return updatedProject;
    } catch (error) {
      console.error(`Error updating project ${id}:`, error);
      throw error;
    }
  }

  async createProject(projectData: Omit<Project, 'id'>): Promise<Project> {
    try {
      // Erstellen Sie ein neues Projekt-Objekt mit einer temporären ID
      // Die tatsächliche ID wird von SharePoint beim Speichern generiert
      const newProject: Project = {
        ...projectData,
        id: 'new', // Diese ID wird von saveProject ersetzt
        links: projectData.links || [],
      };

      // Die saveProject-Methode verwenden, um das neue Projekt zu speichern
      return await this.saveProject(newProject);
    } catch (error) {
      console.error('Error creating project:', error);
      throw error;
    }
  }

  private parseStoredCategoryOrder(value?: string | null): string[] {
    if (!value) return [];

    try {
      const parsed = JSON.parse(value);
      if (!Array.isArray(parsed)) return [];

      return parsed
        .map((entry) =>
          typeof entry === 'string' || typeof entry === 'number' ? String(entry) : ''
        )
        .map((entry) => entry.trim())
        .filter(Boolean)
        .filter((entry, index, list) => list.indexOf(entry) === index);
    } catch {
      return [];
    }
  }

  private normalizeOrderedIds(ids: readonly string[]): string[] {
    return ids
      .map((id) => String(id || '').trim())
      .filter(Boolean)
      .filter((id, index, list) => list.indexOf(id) === index);
  }

  private parseStoredProjectOrderByCategory(value?: string | null): ProjectOrderByCategory {
    if (!value) return {};

    try {
      const parsed = JSON.parse(value);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {};
      }

      const normalized: ProjectOrderByCategory = {};
      for (const [categoryId, orderedIds] of Object.entries(parsed as Record<string, unknown>)) {
        const normalizedCategoryId = String(categoryId || '').trim();
        if (!normalizedCategoryId || !Array.isArray(orderedIds)) {
          continue;
        }

        const normalizedIds = this.normalizeOrderedIds(
          orderedIds.filter(
            (entry): entry is string => typeof entry === 'string' || typeof entry === 'number'
          ) as string[]
        );

        if (normalizedIds.length > 0) {
          normalized[normalizedCategoryId] = normalizedIds;
        }
      }

      return normalized;
    } catch {
      return {};
    }
  }

  private applyStoredCategoryOrder(categories: Category[], orderedIds: string[]): Category[] {
    if (!orderedIds.length || categories.length <= 1) {
      return categories;
    }

    const orderIndex = new Map<string, number>();
    orderedIds.forEach((id, index) => {
      if (!orderIndex.has(id)) {
        orderIndex.set(id, index);
      }
    });

    const originalIndex = new Map<string, number>();
    categories.forEach((category, index) => {
      originalIndex.set(category.id, index);
    });

    return [...categories].sort((left, right) => {
      const leftOrder = orderIndex.get(left.id);
      const rightOrder = orderIndex.get(right.id);

      if (leftOrder !== undefined && rightOrder !== undefined) {
        return leftOrder - rightOrder;
      }

      if (leftOrder !== undefined) return -1;
      if (rightOrder !== undefined) return 1;

      return (originalIndex.get(left.id) ?? 0) - (originalIndex.get(right.id) ?? 0);
    });
  }

  async updateCategoryOrder(orderedCategoryIds: string[]): Promise<string[]> {
    const normalizedIds = this.normalizeOrderedIds(orderedCategoryIds);

    const payload = JSON.stringify(normalizedIds);
    const existingSetting = await this.getSettingByKey(CATEGORY_ORDER_SETTING_KEY);

    if (existingSetting) {
      await this.updateSetting({
        ...existingSetting,
        value: payload,
        description: existingSetting.description || CATEGORY_ORDER_SETTING_DESCRIPTION,
      });
      return normalizedIds;
    }

    await this.createSetting({
      key: CATEGORY_ORDER_SETTING_KEY,
      value: payload,
      description: CATEGORY_ORDER_SETTING_DESCRIPTION,
    });

    return normalizedIds;
  }

  async getProjectOrderByCategory(): Promise<ProjectOrderByCategory> {
    const setting = await this.getSettingByKey(PROJECT_ORDER_SETTING_KEY);
    return this.parseStoredProjectOrderByCategory(setting?.value);
  }

  async updateProjectOrderByCategory(
    projectOrderByCategory: ProjectOrderByCategory
  ): Promise<ProjectOrderByCategory> {
    const normalizedOrder: ProjectOrderByCategory = {};

    for (const [categoryId, orderedIds] of Object.entries(projectOrderByCategory || {})) {
      const normalizedCategoryId = String(categoryId || '').trim();
      if (!normalizedCategoryId) {
        continue;
      }

      const normalizedIds = this.normalizeOrderedIds(orderedIds);
      if (normalizedIds.length > 0) {
        normalizedOrder[normalizedCategoryId] = normalizedIds;
      }
    }

    const payload = JSON.stringify(normalizedOrder);
    const existingSetting = await this.getSettingByKey(PROJECT_ORDER_SETTING_KEY);

    if (existingSetting) {
      await this.updateSetting({
        ...existingSetting,
        value: payload,
        description: existingSetting.description || PROJECT_ORDER_SETTING_DESCRIPTION,
      });
      return normalizedOrder;
    }

    await this.createSetting({
      key: PROJECT_ORDER_SETTING_KEY,
      value: payload,
      description: PROJECT_ORDER_SETTING_DESCRIPTION,
    });

    return normalizedOrder;
  }

  // CATEGORY OPERATIONS
  async createCategory(categoryData: Omit<Category, 'id'>): Promise<Category> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedCategories = await this.resolveListTitle(SP_LISTS.CATEGORIES, [
        'Roadmap Categories',
      ]);
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedCategories}')/items`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      // Get the correct metadata type
      const itemType = await this.getListMetadata(resolvedCategories);

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=verbose',
          'Content-Type': 'application/json;odata=verbose',
          'X-RequestDigest': requestDigest,
        },
        body: JSON.stringify({
          __metadata: { type: itemType },
          Title: categoryData.name,
          Color: categoryData.color,
          Icon: categoryData.icon,
          ParentCategoryId: categoryData.parentId,
          IsSubcategory: categoryData.isSubcategory,
        }),
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to create category: ${response.statusText}`);
      }

      const newItem = await response.json();
      const d = newItem?.d || newItem;
      const newId = d?.Id ?? d?.ID ?? d?.id;
      return {
        id: String(newId),
        name: categoryData.name,
        color: categoryData.color,
        icon: categoryData.icon,
        parentId: categoryData.parentId,
        isSubcategory: categoryData.isSubcategory,
      };
    } catch (error) {
      console.error('Error creating category:', error);
      throw error;
    }
  }

  async updateCategory(id: string, categoryData: Partial<Category>): Promise<Category> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedCategories = await this.resolveListTitle(SP_LISTS.CATEGORIES, [
        'Roadmap Categories',
      ]);
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedCategories}')/items(${id})`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      // Get the correct metadata type
      const itemType = await this.getListMetadata(resolvedCategories);

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=verbose',
          'Content-Type': 'application/json;odata=verbose',
          'X-HTTP-Method': 'MERGE',
          'IF-MATCH': '*',
          'X-RequestDigest': requestDigest,
        },
        body: JSON.stringify({
          __metadata: { type: itemType },
          Title: categoryData.name,
          Color: categoryData.color,
          Icon: categoryData.icon,
          ParentCategoryId: categoryData.parentId,
          IsSubcategory: categoryData.isSubcategory,
        }),
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to update category: ${response.statusText}`);
      }

      // Return the updated category
      return {
        id,
        name: categoryData.name || '',
        color: categoryData.color || '',
        icon: categoryData.icon || '',
        parentId: categoryData.parentId,
        isSubcategory: categoryData.isSubcategory,
      };
    } catch (error) {
      console.error(`Error updating category ${id}:`, error);
      throw error;
    }
  }

  async getAllCategories(): Promise<Category[]> {
    try {
      const resolvedCategories = await this.resolveListTitle(SP_LISTS.CATEGORIES, [
        'Roadmap Categories',
      ]);
      let items = await this.fetchFromSharePoint(
        resolvedCategories,
        'Id,Title,Color,Icon,ParentCategoryId,IsSubcategory'
      );
      if (!Array.isArray(items) || items.length === 0) {
        let listItemCount: number | null = null;
        try {
          const webUrl = this.getWebUrl();
          const probeEndpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedCategories}')?$select=ItemCount`;
          const probeResp = await this.spFetch(probeEndpoint, {
            headers: { Accept: 'application/json;odata=nometadata' },
          });
          if (probeResp.ok) {
            const probeData = await probeResp.json();
            const raw =
              probeData?.ItemCount ??
              probeData?.d?.ItemCount ??
              probeData?.value?.[0]?.ItemCount ??
              probeData?.d?.results?.[0]?.ItemCount;
            const parsed = Number(raw);
            if (!Number.isNaN(parsed)) listItemCount = parsed;
          }
        } catch {
          /* ignore diagnostics errors */
        }

        // Some farms respond with an empty payload for larger field selects; retry minimal projection.
        try {
          const retryItems = await this.fetchFromSharePoint(resolvedCategories, 'Id,Title');
          if (Array.isArray(retryItems) && retryItems.length > 0) {
            console.warn('[clientDataService] getAllCategories recovered via minimal select', {
              resolvedCategories,
              initialCount: Array.isArray(items) ? items.length : 0,
              retryCount: retryItems.length,
              listItemCount,
            });
            items = retryItems;
          } else {
            console.warn(
              '[clientDataService] getAllCategories returned no items for list resolved as',
              resolvedCategories,
              { listItemCount }
            );
          }
        } catch {
          console.warn(
            '[clientDataService] getAllCategories returned no items for list resolved as',
            resolvedCategories,
            { listItemCount }
          );
        }
      }

      const categories = items.map((item) => {
        const parentRaw =
          item.ParentCategoryId ?? item.ParentCategoryID ?? item.ParentId ?? item.ParentCategory;
        let parentId: string | undefined;
        if (parentRaw !== undefined && parentRaw !== null) {
          if (typeof parentRaw === 'object') {
            const obj: any = parentRaw;
            if (obj.Id !== undefined && obj.Id !== null) parentId = String(obj.Id);
            else if (obj.ID !== undefined && obj.ID !== null) parentId = String(obj.ID);
          } else {
            parentId = String(parentRaw);
          }
          if (parentId) {
            parentId = parentId.trim();
            if (/^\d+(?:\.\d+)?$/.test(parentId)) parentId = String(parseInt(parentId, 10));
            if (!parentId) parentId = undefined;
          }
        }

        return {
          id: item.Id.toString(),
          name: item.Title,
          color: item.Color,
          icon: item.Icon || '',
          parentId,
          isSubcategory: item.IsSubcategory === true,
        };
      });

      const orderSetting = await this.getSettingByKey(CATEGORY_ORDER_SETTING_KEY);
      return this.applyStoredCategoryOrder(
        categories,
        this.parseStoredCategoryOrder(orderSetting?.value)
      );
    } catch (error) {
      console.error('Error fetching categories:', error);
      return [];
    }
  }

  async getCategoryById(id: string): Promise<Category | null> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedCategories = await this.resolveListTitle(
        SP_LISTS.CATEGORIES,
        SP_LIST_VARIANTS[SP_LISTS.CATEGORIES] || ['Roadmap Categories']
      );
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedCategories}')/items(${id})?$select=Id,Title,Color,Icon,ParentCategoryId,IsSubcategory`;

      const response = await this.spFetch(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/json;odata=nometadata',
        },
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch category: ${response.statusText}`);
      }

      const item = await response.json();

      return {
        id: item.Id.toString(),
        name: item.Title,
        color: item.Color,
        icon: item.Icon || '',
        parentId: item.ParentCategoryId ? item.ParentCategoryId.toString() : undefined,
        isSubcategory: item.IsSubcategory === true,
      };
    } catch (error) {
      console.error(`Error fetching category ${id}:`, error);
      return null;
    }
  }

  // PROJECT LINKS OPERATIONS
  async getProjectLinks(projectId: string): Promise<ProjectLink[]> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedLinks = await this.resolveListTitle(SP_LISTS.PROJECT_LINKS, [
        'Roadmap Project Links',
      ]);
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedLinks}')/items?$filter=ProjectId eq '${projectId}'&$select=Id,Title,Url,ProjectId`;

      const response = await this.spFetch(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/json;odata=nometadata',
        },
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch project links: ${response.statusText}`);
      }

      return readProjectLinks(await response.json());
    } catch (error) {
      console.error(`Error fetching links for project ${projectId}:`, error);
      return [];
    }
  }

  // Bulk helpers
  private async fetchAllProjectLinks(): Promise<ProjectLink[]> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedLinks = await this.resolveListTitle(SP_LISTS.PROJECT_LINKS, [
        'Roadmap Project Links',
      ]);
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedLinks}')/items?$select=Id,Title,Url,ProjectId&$top=5000`;
      const response = await this.spFetch(endpoint, {
        headers: { Accept: 'application/json;odata=nometadata' },
      });
      if (!response.ok) return [];
      return readProjectLinks(await response.json());
    } catch {
      return [];
    }
  }
  // Older SharePoint lists only have the display name. They keep working
  // without a schema update. Omit the login from public exports and mirrors.
  private async fetchTeamMembers(
    projectId: string | undefined,
    includePhotoIdentifiers: boolean
  ): Promise<TeamMember[]> {
    try {
      const list = await this.resolveListTitle(
        SP_LISTS.TEAM_MEMBERS,
        SP_LIST_VARIANTS[SP_LISTS.TEAM_MEMBERS] || ['Roadmap Team Members']
      );
      const withLogin =
        includePhotoIdentifiers && (await this.getListFieldTypes(list)).UserIdentifier === 'Text';
      const select = 'Id,Title,Role,ProjectId' + (withLogin ? ',UserIdentifier' : '');
      const items = await this.fetchFromSharePoint(list, select, {
        filter:
          projectId === undefined
            ? ''
            : "ProjectId eq '" + escapeODataStringLiteral(projectId) + "'",
      });
      return items.map((item: any) => ({
        id: item.Id?.toString() || '',
        name: item.Title || '',
        role: item.Role || 'Teammitglied',
        projectId: item.ProjectId || projectId || '',
        ...(withLogin && typeof item.UserIdentifier === 'string' && item.UserIdentifier.trim()
          ? { userIdentifier: item.UserIdentifier.trim() }
          : {}),
      }));
    } catch {
      return [];
    }
  }

  async deleteCategory(categoryId: string): Promise<void> {
    if (!/^[1-9]\d*$/.test(categoryId)) throw new Error('Invalid category ID');
    const [categories, projects] = await Promise.all([
      this.resolveListTitle(SP_LISTS.CATEGORIES, ['Roadmap Categories']),
      this.resolveListTitle(SP_LISTS.PROJECTS, ['Roadmap Projects']),
    ]);
    // The roadmap renderer tolerates partial data. Deletes require complete, paginated
    // reads of the owning lists, without mirrors or cached dashboard data.
    const [names, types, categoryNames] = await Promise.all([
      this.getListFieldNames(projects),
      this.getListFieldTypes(projects),
      this.getListFieldNames(categories),
    ]);
    const fields = Array.from(names)
      .filter((name) => /^(Category|Bereich|Bereiche|Kategorie|Kategorien)$/i.test(name))
      .map((name) => (/^lookup/i.test(types[name] || '') ? name + 'Id' : name));
    if (!fields.length || !categoryNames.size) throw new Error('Cannot verify category usage');
    const parent = ['ParentCategoryId', 'ParentCategoryID', 'ParentId'].find((name) =>
      categoryNames.has(name)
    );
    const [categoryRows, projectRows] = await Promise.all([
      this.fetchFromSharePoint(categories, parent ? 'Id,Title,' + parent : 'Id,Title', {
        requireComplete: true,
      }),
      this.fetchFromSharePoint(projects, ['Id', ...fields].join(','), { requireComplete: true }),
    ]);
    assertCategoryUnused(categoryId, categoryRows, parent, projectRows, fields);
    try {
      const webUrl = this.getWebUrl();
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${categories}')/items(${categoryId})`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=nometadata',
          'X-HTTP-Method': 'DELETE',
          'IF-MATCH': '*',
          'X-RequestDigest': requestDigest,
        },
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to delete category: ${response.statusText}`);
      }
    } catch (error) {
      console.error(`Error deleting category ${categoryId}:`, error);
      throw error;
    }
  }

  private async buildProjectLinkBody(listName: string, link: Omit<ProjectLink, 'id'>) {
    const url = requireAllowedExternalUrl(link.url);
    const [itemType, fields] = await Promise.all([
      this.getListMetadata(listName),
      this.getListFieldTypes(listName),
    ]);
    // Provisioned lists use a hyperlink field. Older lists can store plain text.
    const textField = /^(text|note)$/i.test(fields.Url || '');
    return {
      __metadata: { type: itemType },
      Title: link.title,
      Url: textField
        ? url
        : { __metadata: { type: 'SP.FieldUrlValue' }, Url: url, Description: link.title },
      ProjectId: link.projectId,
    };
  }

  async createProjectLink(link: Omit<ProjectLink, 'id'>): Promise<ProjectLink> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedLinks = await this.resolveListTitle(
        SP_LISTS.PROJECT_LINKS,
        SP_LIST_VARIANTS[SP_LISTS.PROJECT_LINKS] || ['Roadmap Project Links']
      );
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedLinks}')/items`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      const requestBody = await this.buildProjectLinkBody(resolvedLinks, link);

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=verbose',
          'Content-Type': 'application/json;odata=verbose',
          'X-RequestDigest': requestDigest,
        },
        body: JSON.stringify(requestBody),
        credentials: 'same-origin',
      });

      if (!response.ok) {
        console.error('SharePoint project-link creation failed:', {
          status: response.status,
          statusText: response.statusText,
        });
        throw new Error(`Failed to create project link: ${response.statusText}`);
      }

      const newItem = await response.json();
      const d = newItem?.d || newItem;
      return {
        id: (d?.Id ?? d?.ID ?? '').toString(),
        title: d?.Title || link.title,
        url: readProjectUrl(d?.Url) ?? requireAllowedExternalUrl(link.url),
        projectId: d?.ProjectId || link.projectId,
      };
    } catch (error) {
      console.error('Error creating project link:', error);
      throw error;
    }
  }

  async updateProjectLink(link: ProjectLink): Promise<ProjectLink> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedLinks = await this.resolveListTitle(
        SP_LISTS.PROJECT_LINKS,
        SP_LIST_VARIANTS[SP_LISTS.PROJECT_LINKS] || ['Roadmap Project Links']
      );
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedLinks}')/items(${link.id})`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      const requestBody = await this.buildProjectLinkBody(resolvedLinks, link);

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=nometadata',
          'Content-Type': 'application/json;odata=verbose',
          'X-HTTP-Method': 'MERGE',
          'IF-MATCH': '*',
          'X-RequestDigest': requestDigest,
        },
        body: JSON.stringify(requestBody),
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to update project link: ${response.statusText}`);
      }

      return link;
    } catch (error) {
      console.error(`Error updating project link ${link.id}:`, error);
      throw error;
    }
  }

  async deleteProjectLink(linkId: string): Promise<void> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedLinks = await this.resolveListTitle(
        SP_LISTS.PROJECT_LINKS,
        SP_LIST_VARIANTS[SP_LISTS.PROJECT_LINKS] || ['Roadmap Project Links']
      );
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedLinks}')/items(${linkId})`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=verbose',
          'X-HTTP-Method': 'DELETE',
          'IF-MATCH': '*',
          'X-RequestDigest': requestDigest,
        },
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to delete project link: ${response.statusText}`);
      }
    } catch (error) {
      console.error(`Error deleting project link ${linkId}:`, error);
      throw error;
    }
  }

  async deleteProjectLinks(projectId: string): Promise<void> {
    try {
      // Get all links for the project
      const links = await this.getProjectLinks(projectId);

      // Delete links in parallel to reduce latency
      await Promise.all(links.map((link) => this.deleteProjectLink(link.id)));
    } catch (error) {
      console.error(`Error deleting links for project ${projectId}:`, error);
      throw error;
    }
  }

  async saveProject(project: Project): Promise<Project> {
    const cleanFields = (fields: string | string[] | undefined): string => {
      if (!fields) return '';

      if (Array.isArray(fields)) {
        return fields
          .map((field) => String(field).trim())
          .filter(Boolean)
          .join('; ');
      }

      // If it's a string, clean it up
      const fieldStr = String(fields);

      // If it already contains semicolons or commas, assume it's already formatted
      if (fieldStr.includes(';') || fieldStr.includes(',')) {
        return fieldStr
          .split(/[;,]/)
          .map((item) => item.trim())
          .filter(Boolean)
          .join('; ');
      }

      // Otherwise, treat it as a single field
      return fieldStr.trim();
    };

    try {
      const webUrl = this.getWebUrl();
      const isNewProject = !project.id || project.id === 'new';

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      // Resolve actual list title and get the correct metadata type
      const resolvedProjects = await this.resolveListTitle(SP_LISTS.PROJECTS, ['Roadmap Projects']);
      const itemType = await this.getListMetadata(resolvedProjects);

      // Clone project to avoid modifying the original
      const projectData = { ...project, ...projectState(project.status, project.fortschritt) };

      // Store links separately
      const links = projectData.links || [];
      delete projectData.links;

      // Store team members separately
      const _teamMembers = projectData.teamMembers || [];
      delete projectData.teamMembers;

      // Prepare the endpoint and method
      const endpoint = isNewProject
        ? `${webUrl}/_api/web/lists/getByTitle('${resolvedProjects}')/items`
        : `${webUrl}/_api/web/lists/getByTitle('${resolvedProjects}')/items(${project.id})`;

      const method = isNewProject ? 'POST' : 'POST'; // POST for both, but with different headers for update

      // Prepare headers
      const headers: Record<string, string> = {
        Accept: 'application/json;odata=verbose',
        'Content-Type': 'application/json;odata=verbose',
        'X-RequestDigest': requestDigest,
      };

      // Add additional headers for update
      if (!isNewProject) {
        headers['X-HTTP-Method'] = 'MERGE';
        headers['IF-MATCH'] = '*';
      }

      // Prepare the request body
      const body: any = {
        __metadata: { type: itemType },
        Title: projectData.title,
        Category: projectData.category, // will be replaced by CategoryId if lookup detected
        StartQuarter: projectData.startQuarter,
        EndQuarter: projectData.endQuarter,
        Description: projectData.description,
        Status: projectData.status,
        Projektleitung: projectData.projektleitung,
        Bisher: projectData.bisher,
        Zukunft: projectData.zukunft,
        Fortschritt: projectData.fortschritt,
        GeplantUmsetzung: projectData.geplante_umsetzung,
        Budget: projectData.budget,
        StartDate: projectData.startDate,
        EndDate: projectData.endDate,
        ProjectFields: this.serializeStringList(projectData.ProjectFields),
      };

      try {
        const fields = await this.getListFieldNames(resolvedProjects);
        const fieldTypes = await this.getListFieldTypes(resolvedProjects);
        if (fieldTypes.ProjektleitungIdentifier === 'Text') {
          body.ProjektleitungIdentifier =
            directoryAccount(projectData.projektleitungIdentifier) || '';
        }
        if (fields.has('ProjectFields')) {
          body['ProjectFields'] = this.formatStringListForSharePoint(
            projectData.ProjectFields,
            fieldTypes['ProjectFields']
          );
        }
        if (fields.has('ProjectType')) {
          const pt = (projectData as any).projectType;
          if (pt) body['ProjectType'] = String(pt).toLowerCase() === 'short' ? 'short' : 'long';
        }
        if (fields.has('Badges')) {
          body['Badges'] = this.formatStringListForSharePoint(
            (projectData as any).badges,
            fieldTypes['Badges']
          );
        } else if (fields.has('ProjectBadges')) {
          body['ProjectBadges'] = this.formatStringListForSharePoint(
            (projectData as any).badges,
            fieldTypes['ProjectBadges']
          );
        }
        if (fields.has('MirrorTargetInstanceSlugs')) {
          body['MirrorTargetInstanceSlugs'] = this.formatStringListForSharePoint(
            projectData.mirrorTargetInstanceSlugs,
            fieldTypes['MirrorTargetInstanceSlugs']
          );
        }
        if (fields.has('Projektphase')) {
          const phaseRaw = (projectData as any).projektphase || '';
          const phase = String(phaseRaw || '').toLowerCase();
          body['Projektphase'] = phase === 'einführung' ? 'einfuehrung' : phase;
        }
        if (fields.has('NaechsterMeilenstein')) {
          body['NaechsterMeilenstein'] = (projectData as any).naechster_meilenstein || '';
        }
        const catVal = projectData.category || '';
        const num = parseInt(String(catVal).trim(), 10);
        if (!isNaN(num)) {
          let choseLookup = false;
          const catType = fieldTypes['Category'];
          if (catType && /lookup/i.test(catType) && fields.has('CategoryId')) {
            body['CategoryId'] = num;
            delete body['Category'];
            choseLookup = true;
          }
          if (!choseLookup) {
            if (catType && /number/i.test(catType)) body['Category'] = num;
            else body['Category'] = String(num);
            delete body['CategoryId'];
          }
        }
      } catch {}

      // Send the request
      const response = await this.spFetch(endpoint, {
        method,
        headers,
        body: JSON.stringify(body),
        credentials: 'same-origin',
      });

      if (!response.ok) {
        console.error('Project Save Error Response:', {
          status: response.status,
          statusText: response.statusText,
        });
        throw new Error(`Failed to save project: ${response.statusText}`);
      }

      // Get the saved project data
      let savedProject: Project;

      if (isNewProject) {
        const newItem = await response.json();
        const d = newItem?.d || newItem;
        const newId = d?.Id ?? d?.ID ?? d?.id;
        savedProject = {
          ...projectData,
          id: String(newId),
          links: [],
          teamMembers: [],
          projectType: (body as any).ProjectType || (projectData as any).projectType || 'long',
          projektphase: (body as any).Projektphase || (projectData as any).projektphase,
          naechster_meilenstein:
            (body as any).NaechsterMeilenstein || (projectData as any).naechster_meilenstein,
        };
      } else {
        savedProject = {
          ...projectData,
          id: project.id,
          links: [],
          teamMembers: [],
          projectType: (body as any).ProjectType || (projectData as any).projectType || 'long',
          projektphase: (body as any).Projektphase || (projectData as any).projektphase,
          naechster_meilenstein:
            (body as any).NaechsterMeilenstein || (projectData as any).naechster_meilenstein,
        };
      }

      // Handle links
      if (links && links.length > 0) {
        // Delete existing links
        await this.deleteProjectLinks(savedProject.id);
        // Create new links in parallel
        await Promise.all(
          links.map((link) =>
            this.createProjectLink({
              title: link.title,
              url: link.url,
              projectId: savedProject.id,
            })
          )
        );
        savedProject.links = links;
      }

      // Read-back minimal fields (Id,Category) to confirm persistence
      try {
        const verifyEndpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedProjects}')/items(${savedProject.id})?$select=Id,Category`;
        const v = await this.spFetch(verifyEndpoint, {
          headers: { Accept: 'application/json;odata=nometadata' },
          credentials: 'same-origin',
        });
        if (!v.ok) {
          console.warn('[saveProject] read-back failed', { status: v.status });
        } else {
          const j = await v.json();
          let cat: any = j?.Category;
          if (cat && typeof cat === 'object') cat = cat.Id ?? cat.ID ?? '';
          if (cat !== undefined && cat !== null) savedProject.category = String(cat).trim();
        }
      } catch (vbErr) {
        console.warn('[saveProject] read-back threw', vbErr);
      }

      return savedProject;
    } catch (error) {
      console.error('Error saving project:', error);
      throw error;
    }
  }

  private async readPhotoProfile(
    account: string,
    directory: boolean
  ): Promise<PhotoProfile | null> {
    const encoded = encodeURIComponent("'" + escapeODataStringLiteral(account) + "'");
    const url =
      this.getWebUrl() +
      '/_api/SP.UserProfiles.PeopleManager/GetPropertiesFor(accountName=@v)?@v=' +
      encoded;
    try {
      const response = await this.spFetch(directory ? directoryPhotoUrl(url) : url, {
        headers: { Accept: 'application/json;odata=verbose' },
        credentials: 'same-origin',
      });
      if (!response.ok) {
        await response.body?.cancel();
        return null;
      }
      const data = await response.json();
      const property = (name: string) => this.extractUserProfilePropertyValue(data, name);
      const accountName = this.extractResolvedUserAccountName(data);
      const path = sharePointPicturePath(this.extractResolvedUserPictureUrl(data));
      if (!accountName && !path) return null;
      return {
        accountName: accountName || account,
        path,
        fullName: [property('FirstName'), property('LastName')].filter(Boolean).join(' '),
        upn: directoryMail(property('SPS-UserPrincipalName')),
        workEmail: directoryMail(property('WorkEmail') || property('Email')),
        hidden: property('SPS-HideFromAddressLists')?.toLowerCase() === 'true',
      };
    } catch {
      // The photo handler can still work if profile properties are restricted.
      return null;
    }
  }

  async resolvePhotoTarget(
    person: string,
    directory = false,
    subject: 'project' | 'self' = 'project'
  ): Promise<{ accountName: string; path: string | null; upn?: string } | null> {
    const profiles = new Map<string, Promise<PhotoProfile | null>>();
    const profile = (account: string) => {
      if (!profiles.has(account)) profiles.set(account, this.readPhotoProfile(account, directory));
      return profiles.get(account)!;
    };
    const explicit = directory ? person : explicitAccount(person);
    const entry = explicit
      ? null
      : await findPhotoAccount(person, (q) => this.searchUsers(q), profile);
    let login = explicit || entry?.account;
    if (!login) return null;

    let upn = entry?.email;
    if (!directory && login.includes('@') && !login.includes('|')) {
      // Older records can store just an email. The local site's account can
      // be a secondary login, so also check exact matches in the directory.
      const email = directoryMail(login);
      if (!email) return null;
      const siteLogin = await this.resolveSiteUserLoginNameByEmail(login);
      const matches = siteLogin ? [siteLogin] : [];
      if (
        !siteLogin ||
        (subject === 'project' && photoAccountPriority(siteLogin) < SP_PHOTO_PRIORITY)
      ) {
        const results = await this.searchUsers(login).catch(() => []);
        for (const person of results) {
          if (directoryMail(person.email) !== email) continue;
          const identifier =
            subject === 'project'
              ? projectDirectoryLogin(person)
              : directoryAccount(person.userIdentifier);
          if (identifier) matches.push(identifier);
        }
      }
      if (matches.length) {
        const [chosen] =
          subject === 'self' ? matches : preferredPhotoAccounts(matches, (account) => account);
        if (!chosen) return null;
        login = subject === 'self' ? chosen : directoryAccount(chosen) || email;
        upn = email;
      }
    }
    if (subject === 'project' && !photoAccountPriority(login)) return null;
    const isMail = login.includes('@') && !login.includes('|');
    const accounts = new Set([
      ...(!login.includes('|') && login.includes('\\') ? ['i:0#.w|' + login] : []),
      ...(isMail ? ['i:0#.f|membership|' + login] : []),
      login,
    ]);
    let fallback = login;
    for (const account of accounts) {
      const resolved = await profile(account);
      if (!resolved) continue;
      // Do not retry the original email with the photo handler if SharePoint
      // just identified it as an excluded account.
      if (subject === 'project' && !photoAccountPriority(resolved.accountName)) return null;
      fallback = resolved.accountName;
      upn = resolved.upn || resolved.workEmail || upn;
      // Once the directory has identified this account, retrying a different
      // spelling of the same login cannot supply a missing directory picture.
      if (resolved.path || (directory && (resolved.upn || resolved.workEmail)))
        return { path: resolved.path, accountName: fallback, ...(upn && { upn }) };
    }
    return { accountName: fallback, path: null, ...(upn && { upn }) };
  }

  async getTeamMembersForProject(projectId: string): Promise<TeamMember[]> {
    return this.fetchTeamMembers(projectId, true);
  }

  async deleteTeamMembersForProject(projectId: string): Promise<void> {
    try {
      // Get all team members for the project
      const teamMembers = await this.getTeamMembersForProject(projectId);

      // Delete team members in parallel
      await Promise.all(teamMembers.filter((m) => m.id).map((m) => this.deleteTeamMember(m.id!)));
    } catch (error) {
      console.error(`Error deleting team members for project ${projectId}:`, error);
      throw error;
    }
  }

  async createTeamMember(teamMemberData: {
    name: string;
    userIdentifier?: string;
    role: string;
    projectId: string;
  }): Promise<TeamMember> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedMembers = await this.resolveListTitle(
        SP_LISTS.TEAM_MEMBERS,
        SP_LIST_VARIANTS[SP_LISTS.TEAM_MEMBERS] || ['Roadmap Team Members']
      );
      const identifier =
        teamMemberData.userIdentifier &&
        (await this.getListFieldTypes(resolvedMembers)).UserIdentifier === 'Text'
          ? teamMemberData.userIdentifier
          : null;
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedMembers}')/items`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      // Get the correct metadata type
      const itemType = await this.getListMetadata(resolvedMembers);

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=verbose',
          'Content-Type': 'application/json;odata=verbose',
          'X-RequestDigest': requestDigest,
        },
        body: JSON.stringify({
          __metadata: { type: itemType },
          Title: teamMemberData.name,
          ...(identifier ? { UserIdentifier: identifier } : {}),
          Role: teamMemberData.role,
          ProjectId: teamMemberData.projectId,
        }),
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to create team member: ${response.statusText}`);
      }

      const newItem = await response.json();
      const d2 = newItem?.d || newItem;
      return {
        id: String(d2?.Id ?? d2?.ID ?? d2?.id),
        name: teamMemberData.name,
        ...(identifier ? { userIdentifier: identifier } : {}),
        role: teamMemberData.role,
        projectId: teamMemberData.projectId,
      };
    } catch (error) {
      console.error('Error creating team member:', error);
      throw error;
    }
  }

  async deleteTeamMember(memberId: string): Promise<void> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedMembers = await this.resolveListTitle(
        SP_LISTS.TEAM_MEMBERS,
        SP_LIST_VARIANTS[SP_LISTS.TEAM_MEMBERS] || ['Roadmap Team Members']
      );
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedMembers}')/items(${memberId})`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=verbose',
          'X-HTTP-Method': 'DELETE',
          'IF-MATCH': '*',
          'X-RequestDigest': requestDigest,
        },
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to delete team member: ${response.statusText}`);
      }
    } catch (error) {
      console.error(`Error deleting team member ${memberId}:`, error);
      throw error;
    }
  }

  // SETTINGS OPERATIONS
  async createSetting(settingData: {
    key: string;
    value: string;
    description?: string;
  }): Promise<AppSettings> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedSettings = await this.resolveListTitle(SP_LISTS.SETTINGS, ['Roadmap Settings']);
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedSettings}')/items`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      // Get the correct metadata type
      const itemType = await this.getListMetadata(resolvedSettings);

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=nometadata',
          'Content-Type': 'application/json;odata=verbose',
          'X-RequestDigest': requestDigest,
        },
        body: JSON.stringify({
          __metadata: { type: itemType },
          Title: settingData.key,
          Value: settingData.value,
          Description: settingData.description || '',
        }),
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to create setting: ${response.statusText}`);
      }

      const responseBody = await response.json();
      const newItem = responseBody?.d ?? responseBody;
      const id = newItem?.Id ?? newItem?.ID ?? newItem?.id;
      this.clearAppSettingsCache();
      if (id == null || !String(id).trim()) {
        throw new Error('SharePoint did not return the new setting ID');
      }
      return {
        id: String(id),
        key: settingData.key,
        value: settingData.value,
        description: settingData.description,
      };
    } catch (error) {
      console.error('Error creating setting:', error);
      throw error;
    }
  }

  async getAppSettings({ forceRefresh = false } = {}): Promise<AppSettings[]> {
    const cacheKey = this.getInstanceCacheKey('app-settings');
    const cached = this.appSettingsCache[cacheKey];
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) return cached.values;
    const existing = this.appSettingsInFlight[cacheKey];
    if (existing) return existing;

    const request = (async () => {
      try {
        const resolvedSettings = await this.resolveListTitle(SP_LISTS.SETTINGS, [
          'Roadmap Settings',
        ]);
        const items = await this.fetchFromSharePoint(
          resolvedSettings,
          'Id,Title,Value,Description'
        );
        return items.map((item) => ({
          id: item.Id.toString(),
          key: item.Title,
          value: item.Value || '',
          description: item.Description,
        }));
      } catch (error) {
        console.error('Error fetching app settings:', error);
        return [];
      }
    })();
    this.appSettingsInFlight[cacheKey] = request;
    try {
      const values = await request;
      // A write can invalidate a pending read while SharePoint is responding.
      if (this.appSettingsInFlight[cacheKey] !== request) return values;
      this.appSettingsCache[cacheKey] = {
        values,
        expiresAt:
          Date.now() +
          Math.max(
            5_000,
            Number.parseInt(process.env.ROADMAP_APP_SETTINGS_CACHE_TTL_MS || '60000', 10) || 60_000
          ),
      };
      return values;
    } finally {
      if (this.appSettingsInFlight[cacheKey] === request) {
        delete this.appSettingsInFlight[cacheKey];
      }
    }
  }

  async getSettingByKey(
    key: string,
    options?: { forceRefresh?: boolean }
  ): Promise<AppSettings | null> {
    const settings = await this.getAppSettings(options);
    return settings.find((setting) => setting.key === key) || null;
  }

  async updateSetting(setting: AppSettings): Promise<AppSettings> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedSettings = await this.resolveListTitle(SP_LISTS.SETTINGS, ['Roadmap Settings']);
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedSettings}')/items(${setting.id})`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      // Get the correct metadata type
      const itemType = await this.getListMetadata(resolvedSettings);

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=nometadata',
          'Content-Type': 'application/json;odata=verbose',
          'X-HTTP-Method': 'MERGE',
          'IF-MATCH': '*',
          'X-RequestDigest': requestDigest,
        },
        body: JSON.stringify({
          __metadata: { type: itemType },
          Title: setting.key,
          Value: setting.value,
          Description: setting.description || '',
        }),
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to update setting: ${response.statusText}`);
      }

      this.clearAppSettingsCache();
      // Return the updated setting
      return setting;
    } catch (error) {
      console.error(`Error updating setting ${setting.id}:`, error);
      throw error;
    }
  }

  async deleteSetting(id: string): Promise<void> {
    try {
      const webUrl = this.getWebUrl();
      const resolvedSettings = await this.resolveListTitle(SP_LISTS.SETTINGS, ['Roadmap Settings']);
      const endpoint = `${webUrl}/_api/web/lists/getByTitle('${resolvedSettings}')/items(${id})`;

      // Get request digest for write operations
      const requestDigest = await this.getRequestDigest();

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=nometadata',
          'X-HTTP-Method': 'DELETE',
          'IF-MATCH': '*',
          'X-RequestDigest': requestDigest,
        },
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to delete setting: ${response.statusText}`);
      }
      this.clearAppSettingsCache();
    } catch (error) {
      console.error(`Error deleting setting ${id}:`, error);
      throw error;
    }
  }

  async isCurrentUserAdmin(): Promise<boolean> {
    try {
      const webUrl = this.getWebUrl();

      // Check if user is a Site Collection Administrator
      const userEndpoint = `${webUrl}/_api/web/currentuser`;
      const userResponse = await this.spFetch(userEndpoint, {
        method: 'GET',
        headers: { Accept: 'application/json;odata=nometadata' },
        credentials: 'same-origin',
      });

      if (!userResponse.ok) {
        throw new Error(`Failed to get current user: ${userResponse.statusText}`);
      }

      const userData = await userResponse.json();
      if (userData.IsSiteAdmin === true || userData?.d?.IsSiteAdmin === true) {
        return true;
      }

      // Fallback: Check membership in the site's Associated Owners group
      const ownerGroupResp = await this.spFetch(
        `${webUrl}/_api/web/AssociatedOwnerGroup?$select=Id,Title`,
        {
          headers: { Accept: 'application/json;odata=nometadata' },
          credentials: 'same-origin',
        }
      );

      if (!ownerGroupResp.ok) {
        // Heuristic fallback: check group titles for "owner", "besitzer", or "Roadmapadmin"
        const groupsHeuristic = await this.spFetch(
          `${webUrl}/_api/web/currentuser/Groups?$select=Id,Title`,
          {
            headers: { Accept: 'application/json;odata=nometadata' },
            credentials: 'same-origin',
          }
        );

        if (groupsHeuristic.ok) {
          const gj = await groupsHeuristic.json();
          const titles: string[] = (gj?.value || gj?.d?.results || [])
            .map((g: any) => String(g.Title || ''))
            .filter(Boolean);
          const matchOwner = titles.some((t) => /\b(owner|besitzer|roadmapadmin)\b/i.test(t));
          if (matchOwner) return true;
        }
        return false;
      }

      const ownerGroup = await ownerGroupResp.json();
      const ownerId: number | undefined = ownerGroup?.Id ?? ownerGroup?.d?.Id;
      const ownerTitle: string | undefined = ownerGroup?.Title ?? ownerGroup?.d?.Title;

      if (!ownerId && !ownerTitle) return false;

      // Fetch current user's groups and check membership against owners group
      const groupsResp = await this.spFetch(
        `${webUrl}/_api/web/currentuser/Groups?$select=Id,Title`,
        {
          headers: { Accept: 'application/json;odata=nometadata' },
          credentials: 'same-origin',
        }
      );

      if (!groupsResp.ok) return false;

      const groups = await groupsResp.json();
      const entries: any[] = (groups?.value || groups?.d?.results || []) as any[];

      return entries.some(
        (g) =>
          (ownerId && g.Id === ownerId) || (ownerTitle && String(g.Title) === String(ownerTitle))
      );
    } catch (error) {
      console.error('Error checking admin status:', error);
      return false;
    }
  }

  private normalizeIdentifier(value: unknown): string {
    if (typeof value !== 'string') return '';
    return value.trim().toLowerCase();
  }

  private escapeODataStringLiteral(value: string): string {
    return value.replace(/'/g, "''");
  }

  private decodeXmlText(value: string): string {
    return value
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");
  }

  private extractAtomProperties(xml: string): Array<Record<string, unknown>> {
    if (!xml || typeof xml !== 'string') return [];
    if (!/\<m:properties\>/i.test(xml)) return [];

    const blocks = xml.match(/<m:properties>[\s\S]*?<\/m:properties>/gi) || [];
    const out: Array<Record<string, unknown>> = [];
    for (const block of blocks) {
      const item: Record<string, unknown> = {};
      const fields = block.match(/<d:([A-Za-z0-9_]+)(?:\s+[^>]*)?>([\s\S]*?)<\/d:\1>/g) || [];
      for (const field of fields) {
        const m = field.match(/<d:([A-Za-z0-9_]+)(?:\s+[^>]*)?>([\s\S]*?)<\/d:\1>/);
        if (!m) continue;
        const name = m[1];
        const rawValue = m[2] ?? '';
        if (/[<>]/.test(rawValue)) continue;
        item[name] = this.decodeXmlText(String(rawValue));
      }
      if (Object.keys(item).length > 0) out.push(item);
    }
    return out;
  }

  private extractSharePointUsersArray(raw: unknown): Array<Record<string, unknown>> {
    if (typeof raw === 'string') {
      // The SharePoint proxy may return Atom/XML as a JSON string.
      // It may also (incorrectly) return JSON encoded as a string; try to decode it.
      const trimmed = raw.replace(/^\uFEFF/, '').trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          return this.extractSharePointUsersArray(parsed);
        } catch {
          /* ignore */
        }
      }
      return this.extractAtomProperties(raw);
    }
    if (Array.isArray(raw)) {
      return raw.filter((v): v is Record<string, unknown> => !!v && typeof v === 'object');
    }
    if (!raw || typeof raw !== 'object') return [];
    const obj = raw as Record<string, unknown>;
    const value = obj['value'];
    if (Array.isArray(value)) {
      return value.filter((v): v is Record<string, unknown> => !!v && typeof v === 'object');
    }
    const d = obj['d'];
    if (d && typeof d === 'object') {
      const dObj = d as Record<string, unknown>;
      const results = dObj['results'];
      if (Array.isArray(results)) {
        return results.filter((v): v is Record<string, unknown> => !!v && typeof v === 'object');
      }
    }
    return [];
  }

  /**
   * Checks whether a user is a member of the given SharePoint site group.
   * This uses the server-side SharePoint proxy (service account) and compares by Email/LoginName.
   */
  async isUserInSharePointGroupByTitle(
    groupTitle: string,
    identifiers: {
      username?: string | null;
      upn?: string | null;
      mail?: string | null;
      onPremisesUserPrincipalName?: string | null;
      onPremisesAccountName?: string | null;
    }
  ): Promise<boolean> {
    try {
      const webUrl = this.getWebUrl();
      const escaped = this.escapeODataStringLiteral(groupTitle);
      const endpoint = `${webUrl}/_api/web/sitegroups/getByName('${escaped}')/users?$select=Email,LoginName,Title`;

      const candidates = Array.from(
        new Set(
          [
            identifiers.username,
            identifiers.upn,
            identifiers.mail,
            identifiers.onPremisesUserPrincipalName,
            identifiers.onPremisesAccountName,
          ]
            .map((v) => this.normalizeIdentifier(v))
            .filter(Boolean)
        )
      );
      if (candidates.length === 0) return false;

      const fetchPayload = async (url: string, accept: string): Promise<unknown> => {
        const resp = await this.spFetch(url, {
          method: 'GET',
          headers: { Accept: accept },
          credentials: 'same-origin',
        });
        if (!resp.ok) {
          const text = await resp.text().catch(() => '');
          const invalid = /InvalidClientQuery|Invalid argument/i.test(text);
          if (invalid) throw new Error('invalid-query');
          throw new Error(`SharePoint group fetch failed: ${resp.status}`);
        }
        const text = await resp.text().catch(() => '');
        if (!text) return {};
        try {
          const first = JSON.parse(text);
          if (typeof first === 'string') {
            const inner = first.replace(/^\uFEFF/, '').trim();
            if (inner.startsWith('{') || inner.startsWith('[')) {
              try {
                return JSON.parse(inner);
              } catch {
                return first;
              }
            }
          }
          return first;
        } catch {
          return text;
        }
      };

      const fetchAny = async (url: string): Promise<unknown> => {
        try {
          return await fetchPayload(url, 'application/json;odata=nometadata');
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : '';
          if (msg === 'invalid-query') {
            return await fetchPayload(url, 'application/json;odata=verbose');
          }
          throw e;
        }
      };

      const raw = await fetchAny(endpoint);

      const users = this.extractSharePointUsersArray(raw);

      const normalizeLogin = (login: string): string[] => {
        const normalized = this.normalizeIdentifier(login);
        if (!normalized) return [];
        const pipeParts = normalized
          .split('|')
          .map((p) => p.trim())
          .filter(Boolean);
        const finalClaimValue = pipeParts.length > 1 ? pipeParts[pipeParts.length - 1] : '';
        return Array.from(new Set([normalized, finalClaimValue].filter(Boolean)));
      };

      const matchesDirectEntry = (u: Record<string, unknown>): boolean => {
        const email =
          typeof (u as any).Email === 'string' ? this.normalizeIdentifier((u as any).Email) : '';
        const login = typeof (u as any).LoginName === 'string' ? String((u as any).LoginName) : '';
        const logins = login ? normalizeLogin(login) : [];
        if (email && candidates.includes(email)) return true;
        if (logins.some((l) => candidates.includes(l))) return true;

        return false;
      };

      if (users.length > 0) {
        for (const u of users) {
          if (matchesDirectEntry(u)) return true;
        }
      }

      // Transitive membership fallback:
      // If the site group contains AD security groups, SharePoint can still treat the user as a member.
      // Querying the user's Groups collection avoids enumerating the group's members.
      const emailCandidate =
        (typeof identifiers.mail === 'string' && identifiers.mail.includes('@')
          ? identifiers.mail
          : null) ||
        (typeof identifiers.upn === 'string' && identifiers.upn.includes('@')
          ? identifiers.upn
          : null) ||
        candidates.find((c) => c.includes('@')) ||
        null;
      const tryParseId = (rawValue: unknown): number | null => {
        if (typeof rawValue === 'number' && Number.isFinite(rawValue)) return rawValue;
        if (typeof rawValue === 'string') {
          const n = parseInt(rawValue, 10);
          return Number.isFinite(n) ? n : null;
        }
        return null;
      };

      const tryEnsureUser = async (logonName: string): Promise<number | null> => {
        if (!logonName) return null;
        const payload = JSON.stringify({ logonName });
        const readId = (raw: unknown): number | null => {
          return tryParseId((raw as any)?.Id) ?? tryParseId((raw as any)?.d?.Id);
        };

        const ensureUrl = `${webUrl}/_api/web/ensureuser`;
        try {
          const resp = await this.spFetch(ensureUrl, {
            method: 'POST',
            headers: {
              Accept: 'application/json;odata=nometadata',
              'Content-Type': 'application/json;odata=verbose',
            },
            body: payload,
            credentials: 'same-origin',
          });
          if (resp.ok) {
            const text = await resp.text().catch(() => '');
            if (!text) return null;
            try {
              return readId(JSON.parse(text));
            } catch {
              return null;
            }
          }
        } catch {
          /* ignore */
        }

        try {
          const resp = await this.spFetch(ensureUrl, {
            method: 'POST',
            headers: {
              Accept: 'application/json;odata=verbose',
              'Content-Type': 'application/json;odata=verbose',
            },
            body: payload,
            credentials: 'same-origin',
          });
          if (!resp.ok) return null;
          const text = await resp.text().catch(() => '');
          if (!text) return null;
          try {
            return readId(JSON.parse(text));
          } catch {
            return null;
          }
        } catch {
          return null;
        }
      };

      const resolveUserId = async (): Promise<number | null> => {
        // 1) getByEmail (most reliable when available)
        if (emailCandidate) {
          const escapedEmail = this.escapeODataStringLiteral(emailCandidate);
          const byEmailUrl = `${webUrl}/_api/web/siteusers/getByEmail('${escapedEmail}')?$select=Id`;
          try {
            const rawByEmail = await fetchAny(byEmailUrl);
            const id =
              tryParseId((rawByEmail as any)?.Id) ?? tryParseId((rawByEmail as any)?.d?.Id);
            if (id) return id;
          } catch {
            // ignore and continue
          }
        }

        // 2) Ensure user by exact known login identifiers.
        const ensureCandidates = Array.from(
          new Set(
            [
              identifiers.upn,
              identifiers.mail,
              identifiers.username,
              identifiers.onPremisesUserPrincipalName,
              identifiers.onPremisesAccountName,
              emailCandidate,
              ...candidates,
              ...(emailCandidate ? [`i:0#.f|membership|${emailCandidate}`] : []),
            ]
              .map((v) => (typeof v === 'string' ? v.trim() : ''))
              .filter(Boolean)
          )
        );

        for (const candidate of ensureCandidates) {
          const ensured = await tryEnsureUser(candidate);
          if (ensured) return ensured;
        }

        // 3) Last fallback: list site users without filter and match exact identifiers locally.
        try {
          const allUsersUrl = `${webUrl}/_api/web/siteusers?$select=Id,Email,LoginName,Title`;
          const rawUsers = await fetchAny(allUsersUrl);
          const allUsers = this.extractSharePointUsersArray(rawUsers);
          const matched = allUsers.find((u) => matchesDirectEntry(u));
          if (matched) {
            const id = tryParseId((matched as any)?.Id);
            if (id) return id;
          }
        } catch {
          /* ignore */
        }

        return null;
      };

      const id = await resolveUserId();
      if (!id) return false;

      const groupsUrl = `${webUrl}/_api/web/getuserbyid(${id})/groups?$select=Title`;
      const rawGroups = await fetchAny(groupsUrl);
      const groups = this.extractSharePointUsersArray(rawGroups);
      const wanted = this.normalizeIdentifier(groupTitle);
      return groups.some((g: any) => this.normalizeIdentifier(g?.Title) === wanted);
    } catch (error) {
      console.error('[clientDataService] group membership check failed', error);
      return false;
    }
  }

  async resolveUserDepartmentFromSharePoint(identifiers: {
    username?: string | null;
    upn?: string | null;
    mail?: string | null;
    onPremisesUserPrincipalName?: string | null;
    onPremisesAccountName?: string | null;
  }): Promise<string | null> {
    try {
      const webUrl = this.getWebUrl();
      const candidates = Array.from(
        new Set(
          [
            identifiers.username,
            identifiers.upn,
            identifiers.mail,
            identifiers.onPremisesUserPrincipalName,
            identifiers.onPremisesAccountName,
          ]
            .map((v) => (typeof v === 'string' ? v.trim() : ''))
            .filter(Boolean)
        )
      );

      const exactOnPremLogins = Array.from(
        new Set(
          [identifiers.onPremisesUserPrincipalName, identifiers.onPremisesAccountName]
            .map((v) => (typeof v === 'string' ? v.trim() : ''))
            .filter(Boolean)
            .flatMap((value) => [value, value.includes('\\') ? `i:0#.w|${value}` : value])
        )
      );

      const emailCandidate =
        (typeof identifiers.mail === 'string' && identifiers.mail.includes('@')
          ? identifiers.mail.trim()
          : null) ||
        (typeof identifiers.upn === 'string' && identifiers.upn.includes('@')
          ? identifiers.upn.trim()
          : null) ||
        null;

      const parseDepartment = (raw: unknown): string | null => {
        const direct =
          (raw as any)?.Department ??
          (raw as any)?.department ??
          (raw as any)?.d?.Department ??
          (raw as any)?.d?.department;
        if (typeof direct === 'string' && direct.trim()) return direct.trim();

        const values =
          (raw as any)?.UserProfileProperties?.value ||
          (raw as any)?.d?.UserProfileProperties?.results ||
          [];
        if (Array.isArray(values)) {
          const match = values.find((entry) => {
            const key = String((entry as any)?.Key || '')
              .trim()
              .toLowerCase();
            return key === 'department';
          });
          const value = (match as any)?.Value;
          if (typeof value === 'string' && value.trim()) return value.trim();
        }

        return null;
      };

      const fetchPayload = async (url: string, accept: string): Promise<unknown> => {
        const resp = await this.spFetch(url, {
          method: 'GET',
          headers: { Accept: accept },
          credentials: 'same-origin',
        });
        if (!resp.ok) {
          const text = await resp.text().catch(() => '');
          const invalid = /InvalidClientQuery|Invalid argument/i.test(text);
          if (invalid) throw new Error('invalid-query');
          throw new Error(`SharePoint department fetch failed: ${resp.status}`);
        }
        const text = await resp.text().catch(() => '');
        if (!text) return {};
        try {
          const first = JSON.parse(text);
          if (typeof first === 'string') {
            const inner = first.replace(/^\uFEFF/, '').trim();
            if (inner.startsWith('{') || inner.startsWith('[')) {
              try {
                return JSON.parse(inner);
              } catch {
                return first;
              }
            }
          }
          return first;
        } catch {
          return text;
        }
      };

      const fetchAny = async (url: string): Promise<unknown> => {
        try {
          return await fetchPayload(url, 'application/json;odata=nometadata');
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : '';
          if (msg === 'invalid-query') {
            return await fetchPayload(url, 'application/json;odata=verbose');
          }
          throw e;
        }
      };

      const tryParseId = (rawValue: unknown): number | null => {
        if (typeof rawValue === 'number' && Number.isFinite(rawValue)) return rawValue;
        if (typeof rawValue === 'string') {
          const n = parseInt(rawValue, 10);
          return Number.isFinite(n) ? n : null;
        }
        return null;
      };

      const tryEnsureUser = async (logonName: string): Promise<number | null> => {
        if (!logonName) return null;
        const payload = JSON.stringify({ logonName });
        const readId = (raw: unknown): number | null => {
          return tryParseId((raw as any)?.Id) ?? tryParseId((raw as any)?.d?.Id);
        };

        const ensureUrl = `${webUrl}/_api/web/ensureuser`;
        try {
          const resp = await this.spFetch(ensureUrl, {
            method: 'POST',
            headers: {
              Accept: 'application/json;odata=nometadata',
              'Content-Type': 'application/json;odata=verbose',
            },
            body: payload,
            credentials: 'same-origin',
          });
          if (resp.ok) {
            const text = await resp.text().catch(() => '');
            if (!text) return null;
            try {
              return readId(JSON.parse(text));
            } catch {
              return null;
            }
          }
        } catch {
          /* ignore */
        }

        try {
          const resp = await this.spFetch(ensureUrl, {
            method: 'POST',
            headers: {
              Accept: 'application/json;odata=verbose',
              'Content-Type': 'application/json;odata=verbose',
            },
            body: payload,
            credentials: 'same-origin',
          });
          if (!resp.ok) return null;
          const text = await resp.text().catch(() => '');
          if (!text) return null;
          try {
            return readId(JSON.parse(text));
          } catch {
            return null;
          }
        } catch {
          return null;
        }
      };

      const tryUserById = async (id: number): Promise<string | null> => {
        if (!id) return null;
        const byIdUrl = `${webUrl}/_api/web/getuserbyid(${id})?$select=Id,Email,LoginName,Title,Department`;
        try {
          const raw = await fetchAny(byIdUrl);
          return parseDepartment(raw);
        } catch {
          return null;
        }
      };

      const ensureCandidates = Array.from(
        new Set(
          [
            identifiers.upn,
            identifiers.mail,
            identifiers.username,
            ...candidates,
            ...exactOnPremLogins,
            ...(emailCandidate ? [`i:0#.f|membership|${emailCandidate}`] : []),
          ]
            .map((v) => (typeof v === 'string' ? v.trim() : ''))
            .filter(Boolean)
        )
      );

      for (const candidate of ensureCandidates) {
        const id = await tryEnsureUser(candidate);
        if (!id) continue;
        const dept = await tryUserById(id);
        if (dept) return dept;
      }

      const peopleManagerCandidates = Array.from(
        new Set(
          [
            ...ensureCandidates,
            ...exactOnPremLogins,
            ...(emailCandidate ? [`i:0#.f|membership|${emailCandidate}`] : []),
            ...(typeof identifiers.username === 'string' && identifiers.username.includes('\\')
              ? [`i:0#.w|${identifiers.username.trim()}`]
              : []),
          ]
            .map((v) => (typeof v === 'string' ? v.trim() : ''))
            .filter(Boolean)
        )
      );

      for (const loginName of peopleManagerCandidates) {
        const escapedLogin = this.escapeODataStringLiteral(loginName);
        const peopleManagerUrl = `${webUrl}/_api/SP.UserProfiles.PeopleManager/GetPropertiesFor(accountName=@v)?@v='${escapedLogin}'`;
        try {
          const raw = await fetchAny(peopleManagerUrl);
          const dept = parseDepartment(raw);
          if (dept) return dept;
        } catch {
          /* ignore */
        }
      }

      if (emailCandidate) {
        const escapedEmail = this.escapeODataStringLiteral(emailCandidate);
        const byEmailUrl = `${webUrl}/_api/web/siteusers/getByEmail('${escapedEmail}')?$select=Id,Email,LoginName,Title,Department`;
        try {
          const rawByEmail = await fetchAny(byEmailUrl);
          const dept = parseDepartment(rawByEmail);
          if (dept) return dept;
        } catch {
          /* ignore */
        }
      }

      return null;
    } catch {
      return null;
    }
  }

  /**
   * Debug helper: checks group existence and tries to resolve a user by email, then checks
   * whether that user is a direct member of the SharePoint site group.
   *
   * Returns only booleans/counts to avoid leaking other users.
   */
  async debugSharePointGroupMembershipByTitle(opts: {
    groupTitle: string;
    identifiers: { username?: string | null; upn?: string | null; mail?: string | null };
  }): Promise<{
    web?: { title?: string; url?: string };
    group: {
      title: string;
      exists: boolean;
      status?: number;
      proxyMode?: string;
      proxyInstance?: string;
      error?: { raw?: string; code?: string; detail?: string };
    };
    members?: {
      count: number;
      principalTypes: Record<string, number>;
      debug?: {
        status?: number;
        proxyMode?: string;
        contentType?: string;
        payloadType?: 'object' | 'string' | 'empty' | 'unknown';
        rawLength?: number;
        hasValueArray?: boolean;
        hasDResultsArray?: boolean;
        atomPropertiesBlocks?: number;
      };
    };
  }> {
    const title = String(opts.groupTitle || '');
    const webUrl = this.getWebUrl();
    const escaped = this.escapeODataStringLiteral(title);
    const groupBase = `${webUrl}/_api/web/sitegroups/getByName('${escaped}')`;

    const out: {
      web?: { title?: string; url?: string };
      group: {
        title: string;
        exists: boolean;
        status?: number;
        proxyMode?: string;
        proxyInstance?: string;
        error?: { raw?: string; code?: string; detail?: string };
      };
      members?: {
        count: number;
        principalTypes: Record<string, number>;
        debug?: {
          status?: number;
          proxyMode?: string;
          contentType?: string;
          payloadType?: 'object' | 'string' | 'empty' | 'unknown';
          rawLength?: number;
          hasValueArray?: boolean;
          hasDResultsArray?: boolean;
          atomPropertiesBlocks?: number;
        };
      };
    } = {
      group: { title, exists: false },
    };

    try {
      // Identify web (helps detect wrong instance/site)
      try {
        const w = await this.spFetch(`${webUrl}/_api/web?$select=Title,Url`, {
          headers: { Accept: 'application/json;odata=nometadata' },
          credentials: 'same-origin',
        });
        if (w.ok) {
          const j = await w.json().catch(() => ({}));
          out.web = {
            title:
              typeof j?.Title === 'string'
                ? j.Title
                : typeof j?.d?.Title === 'string'
                  ? j.d.Title
                  : undefined,
            url:
              typeof j?.Url === 'string'
                ? j.Url
                : typeof j?.d?.Url === 'string'
                  ? j.d.Url
                  : undefined,
          };
        }
      } catch {
        /* ignore */
      }

      // Check group exists
      const g = await this.spFetch(`${groupBase}?$select=Id,Title`, {
        headers: { Accept: 'application/json;odata=nometadata' },
        credentials: 'same-origin',
      });
      out.group.status = g.status;
      out.group.proxyMode = g.headers.get('x-sp-proxy-mode') || undefined;
      out.group.proxyInstance = g.headers.get('x-roadmap-instance') || undefined;
      if (!g.ok) {
        try {
          const raw = await g.text().catch(() => '');
          const trimmed = String(raw || '').trim();
          if (trimmed) {
            let code: string | undefined;
            let detail: string | undefined;
            try {
              const parsed = JSON.parse(trimmed) as any;
              code = typeof parsed?.error === 'string' ? parsed.error : undefined;
              detail = typeof parsed?.detail === 'string' ? parsed.detail : undefined;
            } catch {
              /* ignore */
            }
            out.group.error = {
              raw: trimmed.length > 1000 ? trimmed.slice(0, 1000) + '…' : trimmed,
              code,
              detail,
            };
          }
        } catch {
          /* ignore */
        }
        return out;
      }
      out.group.exists = true;

      // Fetch members (counts only)
      const membersResp = await this.spFetch(`${groupBase}/users?$select=Id,PrincipalType`, {
        headers: { Accept: 'application/json;odata=nometadata' },
        credentials: 'same-origin',
      });
      if (membersResp.ok) {
        const text = await membersResp.text().catch(() => '');
        let parsed: unknown = text;
        if (text) {
          const trimmed = text.replace(/^\uFEFF/, '').trimStart();
          if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('"')) {
            try {
              parsed = JSON.parse(trimmed);
              if (typeof parsed === 'string') {
                const inner = parsed.replace(/^\uFEFF/, '').trimStart();
                if (inner.startsWith('{') || inner.startsWith('[')) {
                  try {
                    parsed = JSON.parse(inner);
                  } catch {
                    /* keep string */
                  }
                }
              }
            } catch {
              parsed = text;
            }
          }
        }

        const arr =
          typeof parsed === 'string'
            ? this.extractAtomProperties(parsed)
            : Array.isArray(parsed)
              ? parsed
              : Array.isArray((parsed as any)?.value)
                ? (parsed as any).value
                : Array.isArray((parsed as any)?.d?.results)
                  ? (parsed as any).d.results
                  : [];
        const principalTypes: Record<string, number> = {};
        for (const entry of arr) {
          const pt = entry && typeof entry === 'object' ? (entry as any).PrincipalType : undefined;
          const key = pt === undefined || pt === null ? 'unknown' : String(pt);
          principalTypes[key] = (principalTypes[key] || 0) + 1;
        }
        out.members = {
          count: Array.isArray(arr) ? arr.length : 0,
          principalTypes,
          debug: {
            status: membersResp.status,
            proxyMode: membersResp.headers.get('x-sp-proxy-mode') || undefined,
            contentType: membersResp.headers.get('content-type') || undefined,
            payloadType: !text
              ? 'empty'
              : typeof parsed === 'string'
                ? 'string'
                : parsed && typeof parsed === 'object'
                  ? 'object'
                  : 'unknown',
            rawLength: typeof text === 'string' ? text.length : undefined,
            hasValueArray:
              parsed && typeof parsed === 'object' ? Array.isArray((parsed as any)?.value) : false,
            hasDResultsArray:
              parsed && typeof parsed === 'object'
                ? Array.isArray((parsed as any)?.d?.results)
                : false,
            atomPropertiesBlocks:
              typeof parsed === 'string'
                ? (parsed.match(/<m:properties>/gi) || []).length
                : undefined,
          },
        };
      }

      return out;
    } catch {
      // Keep it safe/quiet: return what we have.
      return out;
    }
  }

  // Add this method to the ClientDataService class

  async searchUsers(query: string): Promise<(TeamMember & { email?: string })[]> {
    try {
      const trimmedQuery = query.trim();
      if (!trimmedQuery || trimmedQuery.length < 2) {
        return [];
      }

      if (typeof window !== 'undefined') {
        const params = new URLSearchParams({ query: trimmedQuery });
        const response = await fetch(
          buildInstanceAwareUrl(`/api/sharepoint-user-search?${params}`),
          {
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
          }
        );

        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(payload?.error || `Failed to search users: ${response.statusText}`);
        }

        const users = Array.isArray(payload?.users) ? payload.users : [];
        return users.map((item: any) => ({
          id: item.loginName || item.email || item.value || `user-${Date.now()}`,
          name: item.displayName || item.label || '',
          role: 'Teammitglied',
          email: item.email || '',
          userIdentifier: item.loginName || item.value || '',
          imageUrl: null,
        }));
      }

      const webUrl = this.getWebUrl();

      const endpoint = buildGlobalSharePointPeoplePickerProxyUrl(webUrl);

      const searchRequest = buildSharePointPeoplePickerRequest(trimmedQuery);

      const response = await this.spFetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json;odata=verbose',
          'Content-Type': 'application/json;odata=verbose',
        },
        body: JSON.stringify(searchRequest),
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`Failed to search users: ${response.statusText}`);
      }

      const data = await response.json();
      const clientPeoplePickerData = parseSharePointPeoplePickerResponse(data);

      if (clientPeoplePickerData === null) {
        console.warn('[clientDataService.searchUsers] unexpected People Picker payload shape', {
          payloadType: Array.isArray(data) ? 'array' : typeof data,
          topLevelKeys:
            data && typeof data === 'object' ? Object.keys(data as Record<string, unknown>) : [],
          hasDObject: Boolean(data?.d && typeof data.d === 'object'),
          nestedKeys:
            data?.d && typeof data.d === 'object'
              ? Object.keys(data.d as Record<string, unknown>)
              : [],
        });
      }

      // Map user data to TeamMember format
      const peoplePickerUsers = (clientPeoplePickerData || []).map((item: any) => {
        const displayName = normalizePersonName(String(item.DisplayText || ''));
        return {
          id: item.Key || item.EntityData?.SPUserID || `user-${Date.now()}`,
          name: displayName,
          role: 'Teammitglied', // Default role
          email: item.EntityData?.Email || '',
          userIdentifier: item.Key || '',
          imageUrl: null,
        };
      });
      return peoplePickerUsers.filter((user) => user.name.trim());
    } catch (error) {
      console.error('Error searching users:', error);
      if (typeof window === 'undefined') throw error;
      return [];
    }
  }

  // ATTACHMENTS
  async listAttachments(
    projectId: string
  ): Promise<Array<{ DocumentId: string; FileName: string; ServerRelativeUrl: string }>> {
    try {
      const url = buildInstanceAwareUrl(`/api/attachments/${encodeURIComponent(projectId)}`);
      const r = await this.spFetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (!r.ok) return [];
      const data = await r.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  async uploadAttachment(
    projectId: string,
    file: File,
    opts?: { onProgress?: (pct: number) => void; signal?: AbortSignal; maxBytes?: number }
  ): Promise<{ ok: boolean; error?: string; aborted?: boolean }> {
    const maxSize = opts?.maxBytes;
    const allowed = [
      /\.pdf$/i,
      /\.docx?$/i,
      /\.xlsx?$/i,
      /\.pptx?$/i,
      /\.png$/i,
      /\.jpe?g$/i,
      /\.txt$/i,
      /\.csv$/i,
      /\.zip$/i,
    ];
    if (maxSize && file.size > maxSize) {
      return { ok: false, error: 'Die Datei überschreitet die maximale Dateigrösse.' };
    }
    if (file.size <= 0) return { ok: false, error: 'Leere Dateien sind nicht erlaubt' };
    if (!allowed.some((rx) => rx.test(file.name)))
      return { ok: false, error: 'Dateityp nicht erlaubt' };

    try {
      const url = buildInstanceAwareUrl(
        `/api/attachments/${encodeURIComponent(projectId)}?name=${encodeURIComponent(file.name)}&totalSize=${file.size}`
      );
      await uploadAttachmentBytes(url, file, opts);
      return { ok: true };
    } catch (e: any) {
      if (e?.name === 'AbortError')
        return { ok: false, aborted: true, error: 'Upload abgebrochen' };
      return { ok: false, error: e?.message || 'Upload fehlgeschlagen' };
    }
  }

  async deleteAttachment(projectId: string, documentId: string): Promise<boolean> {
    const url = buildInstanceAwareUrl(
      `/api/attachments/${encodeURIComponent(projectId)}?documentId=${encodeURIComponent(documentId)}`
    );
    try {
      const r = await this.spFetch(url, { method: 'DELETE' });
      return r.ok;
    } catch {
      return false;
    }
  }
}

// Create a singleton instance
export const clientDataService = new ClientDataService();
