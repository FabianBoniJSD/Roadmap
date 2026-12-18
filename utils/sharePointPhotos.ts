import {
  SHAREPOINT_PEOPLE_PICKER_SCOPE_PARAM,
  SHAREPOINT_PEOPLE_PICKER_GLOBAL_SCOPE,
} from './sharePointPeoplePickerSource';

// Only signed requests from the photo API may select the configured directory
// connection for these read-only paths. Never take a server URL from a profile.
export function isDirectoryPhotoRead(path: string, method: string, trusted: boolean) {
  return (
    trusted &&
    method === 'GET' &&
    (isProfilePictureFile(path) ||
      /^\/_layouts\/15\/userphoto\.aspx$/i.test(path) ||
      /^\/_api\/SP\.UserProfiles\.PeopleManager\/GetPropertiesFor\(accountName=@v\)$/i.test(path))
  );
}

export function directoryPhotoUrl(url: string) {
  return (
    url +
    (url.includes('?') ? '&' : '?') +
    SHAREPOINT_PEOPLE_PICKER_SCOPE_PARAM +
    '=' +
    SHAREPOINT_PEOPLE_PICKER_GLOBAL_SCOPE
  );
}

export function photoTargets(path: string | null, accountName: string, size: string) {
  const targets = new Set<string>();
  if (path) targets.add(path);
  if (accountName) {
    targets.add(photoHandlerPath(accountName, size));
    // Some on-premise handlers accept the original network login but reject its claims wrapper.
    const bare = accountName.replace(/^i:0#\.(?:w\||f\|membership\|)/i, '');
    if (bare && bare !== accountName) targets.add(photoHandlerPath(bare, size));
  }
  return targets;
}

// Only server-relative SharePoint photo paths are sent to the configured proxy.
// A profile's PictureUrl can name a different host. Never forward credentials to it.
export function isProfilePictureFile(path: string) {
  try {
    const decoded = decodeURIComponent(path);
    return (
      !/[\\?#%\u0000-\u001f]/.test(decoded) &&
      !decoded.split('/').some((part) => part === '..' || part === '.') &&
      /^\/(?:[^/]+\/)*User Photos\/Profile Pictures\/[^/]+\.(?:jpe?g|png|gif|webp)$/i.test(decoded)
    );
  } catch {
    return false;
  }
}

export function photoHandlerPath(account: string, size = 'L') {
  return '/_layouts/15/userphoto.aspx?size=' + size + '&accountname=' + encodeURIComponent(account);
}

export function sharePointPicturePath(value?: string | null) {
  if (!value || value.length > 2048) return null;
  try {
    const url = new URL(value, 'https://sharepoint.invalid');
    if (!['https:', 'http:'].includes(url.protocol)) return null;
    if (isProfilePictureFile(url.pathname)) return url.pathname;
    if (!/\/_layouts\/15\/userphoto\.aspx$/i.test(url.pathname)) return null;

    let account = '';
    let size = 'L';
    url.searchParams.forEach((item, key) => {
      if (key.toLowerCase() === 'accountname') account = item.trim();
      if (key.toLowerCase() === 'size' && /^[sml]$/i.test(item)) size = item.toUpperCase();
    });
    return account ? photoHandlerPath(account, size) : null;
  } catch {
    return null;
  }
}

export function profileImageType(bytes: Uint8Array) {
  // A login page or an error envelope may have HTTP status 200. Some proxies
  // return a valid image as application/octet-stream.
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b)) return 'image/png';
  const header = String.fromCharCode(...bytes.subarray(0, 12));
  if (/^GIF8[79]a/.test(header)) return 'image/gif';
  if (header.startsWith('RIFF') && header.endsWith('WEBP')) return 'image/webp';
  return null;
}
