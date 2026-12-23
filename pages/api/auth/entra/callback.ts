import type { NextApiRequest, NextApiResponse } from 'next';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import { rememberPhotoGrant } from '@/utils/graphPhoto';
import { rememberReleaseAccount } from '@/utils/releaseRecipients';
import prisma from '@/lib/prisma';
import {
  exchangeCodeForTokens,
  fetchGraphMe,
  fetchGraphMyGroupDisplayNames,
  validateEntraIdToken,
} from '@roadmap/entra-sso/core';
import {
  buildSetCookie,
  getEntraRedirectUri,
  parseCookies,
  shouldUseSecureCookies,
  type EntraRedirectEnv,
} from '@roadmap/entra-sso/next';
import { isEntraUserAllowed } from '@/utils/entraSso';
import {
  getJwtSecret,
  getSessionAudience,
  getSessionIssuer,
  getSessionTtlSeconds,
  getSessionVersion,
  normalizeLocalReturnUrl,
} from '@/utils/sessionSecurity';

function entraSsoEnabled(): boolean {
  try {
    getJwtSecret();
    return Boolean(
      process.env.ENTRA_TENANT_ID && process.env.ENTRA_CLIENT_ID && process.env.ENTRA_CLIENT_SECRET
    );
  } catch {
    return false;
  }
}

const COOKIE_STATE = 'entra_state';
const COOKIE_NONCE = 'entra_nonce';
const COOKIE_VERIFIER = 'entra_pkce_verifier';
const COOKIE_RETURN_URL = 'entra_return_url';
const COOKIE_POPUP = 'entra_popup';
const COOKIE_ADMIN_TOKEN = 'roadmap-admin-token';

const serializeInlineJson = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

function renderPopupResultHtml(args: { ok: boolean; username?: string; error?: string }) {
  const payload = args.ok
    ? { type: 'AUTH_SUCCESS', username: args.username || '' }
    : { type: 'AUTH_ERROR', error: args.error || 'SSO fehlgeschlagen' };

  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SSO</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 20px;">
  <p>${args.ok ? 'Anmeldung erfolgreich. Fenster wird geschlossen …' : 'Anmeldung fehlgeschlagen. Fenster wird geschlossen …'}</p>
  <script>
    try {
      if (window.opener) {
        window.opener.postMessage(${serializeInlineJson(payload)}, window.location.origin);
      }
    } catch (e) {
      // ignore
    }
    setTimeout(() => window.close(), 600);
  </script>
</body>
</html>`;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cookies = parseCookies(req.headers.cookie);
  const secure = shouldUseSecureCookies(req);

  const clearCookies = [
    buildSetCookie(COOKIE_STATE, '', { maxAgeSeconds: 0, httpOnly: true, sameSite: 'Lax', secure }),
    buildSetCookie(COOKIE_NONCE, '', { maxAgeSeconds: 0, httpOnly: true, sameSite: 'Lax', secure }),
    buildSetCookie(COOKIE_VERIFIER, '', {
      maxAgeSeconds: 0,
      httpOnly: true,
      sameSite: 'Lax',
      secure,
    }),
    buildSetCookie(COOKIE_RETURN_URL, '', {
      maxAgeSeconds: 0,
      httpOnly: true,
      sameSite: 'Lax',
      secure,
    }),
    buildSetCookie(COOKIE_POPUP, '', {
      maxAgeSeconds: 0,
      httpOnly: true,
      sameSite: 'Lax',
      secure,
    }),
  ];

  if (!entraSsoEnabled()) {
    res.setHeader('Set-Cookie', clearCookies);
    return res.status(400).send('Entra SSO is not configured');
  }

  const popup = cookies[COOKIE_POPUP] === '1';
  const returnUrl = normalizeLocalReturnUrl(cookies[COOKIE_RETURN_URL], '/admin');

  const error = typeof req.query.error === 'string' ? req.query.error : '';
  if (error) {
    res.setHeader('Set-Cookie', clearCookies);
    if (popup) {
      res.setHeader('Content-Type', 'text/html');
      return res
        .status(200)
        .send(renderPopupResultHtml({ ok: false, error: 'SSO-Anmeldung fehlgeschlagen' }));
    }
    const target = `/admin/login?returnUrl=${encodeURIComponent(returnUrl)}&error=${encodeURIComponent(
      'SSO-Anmeldung fehlgeschlagen'
    )}`;
    return res.redirect(302, target);
  }

  const code = typeof req.query.code === 'string' ? req.query.code : null;
  const state = typeof req.query.state === 'string' ? req.query.state : null;

  const expectedState = cookies[COOKIE_STATE] || null;
  const expectedNonce = cookies[COOKIE_NONCE] || null;
  const verifier = cookies[COOKIE_VERIFIER] || null;

  if (!code || !state || !expectedState || state !== expectedState || !expectedNonce || !verifier) {
    res.setHeader('Set-Cookie', clearCookies);
    const msg = 'Ungültiger Login-Callback (state/code)';
    if (popup) {
      res.setHeader('Content-Type', 'text/html');
      return res.status(200).send(renderPopupResultHtml({ ok: false, error: msg }));
    }
    return res.redirect(
      302,
      `/admin/login?returnUrl=${encodeURIComponent(returnUrl)}&error=${encodeURIComponent(msg)}`
    );
  }

  try {
    const tenantId = String(process.env.ENTRA_TENANT_ID);
    const clientId = String(process.env.ENTRA_CLIENT_ID);
    const clientSecret = String(process.env.ENTRA_CLIENT_SECRET);

    const redirectUri = getEntraRedirectUri({ req, env: process.env as EntraRedirectEnv });

    const tokens = await exchangeCodeForTokens({
      tenantId,
      clientId,
      clientSecret,
      redirectUri,
      code,
      codeVerifier: verifier,
    });

    if (!tokens.idToken) {
      throw new Error('Kein id_token erhalten');
    }
    const idTokenClaims = await validateEntraIdToken({
      idToken: tokens.idToken,
      tenantId,
      clientId,
      nonce: expectedNonce,
    });

    if (!tokens.accessToken) {
      throw new Error('Kein access_token erhalten (prüfe Scope User.Read)');
    }

    const me = await fetchGraphMe(tokens.accessToken);

    let groupNames: string[] = [];
    try {
      groupNames = await fetchGraphMyGroupDisplayNames(tokens.accessToken);
    } catch {
      // Not fatal: many tenants don't grant GroupMember.Read.All.
      console.warn('[entra] group fetch skipped/failed');
      groupNames = [];
    }

    if (groupNames.length === 0 && idTokenClaims) {
      const claimGroups = idTokenClaims.groups;
      if (Array.isArray(claimGroups)) {
        groupNames = claimGroups.filter(
          (g): g is string => typeof g === 'string' && g.trim().length > 0
        );
      }
    }

    const allowed = isEntraUserAllowed(me);

    if (!allowed) {
      throw new Error(
        'Nicht berechtigt. Der Entra-Benutzer konnte nicht eindeutig bestimmt werden.'
      );
    }

    const username = me.userPrincipalName || me.mail || 'unknown';
    const displayName = me.displayName || username;
    const departmentFromClaims =
      typeof idTokenClaims?.department === 'string' ? idTokenClaims.department : null;
    const resolvedDepartment =
      (typeof me.department === 'string' && me.department.trim() ? me.department : null) ||
      departmentFromClaims;

    const sessionTtlSeconds = getSessionTtlSeconds();
    const sessionId = randomUUID();
    const session = {
      username,
      displayName,
      isAdmin: false,
      source: 'entra',
      sessionVersion: getSessionVersion(),
      groups: groupNames,
      entra: {
        id: me.id,
        tenantId,
        upn: me.userPrincipalName,
        mail: me.mail,
        givenName: me.givenName,
        department: resolvedDepartment,
        onPremisesSamAccountName: me.onPremisesSamAccountName,
        onPremisesDomainName: me.onPremisesDomainName,
        onPremisesUserPrincipalName: me.onPremisesUserPrincipalName,
      },
    };
    const appToken = jwt.sign(session, getJwtSecret(), {
      algorithm: 'HS256',
      issuer: getSessionIssuer(),
      audience: getSessionAudience(),
      jwtid: sessionId,
      expiresIn: sessionTtlSeconds,
    });

    await prisma.$transaction([
      prisma.authSession.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
      prisma.authSession.create({
        data: {
          id: sessionId,
          userKey: me.id ? `${tenantId}:${me.id}`.toLowerCase() : username.toLowerCase(),
          expiresAt: new Date(Date.now() + sessionTtlSeconds * 1000),
        },
      }),
    ]);

    await rememberReleaseAccount({ ...session, jti: sessionId }, true);
    const expiresIn = Number((tokens.raw as { expires_in?: unknown })?.expires_in);
    rememberPhotoGrant(sessionId, tokens.accessToken, Math.min(expiresIn, sessionTtlSeconds));

    res.setHeader('Set-Cookie', [
      ...clearCookies,
      buildSetCookie(COOKIE_ADMIN_TOKEN, appToken, {
        maxAgeSeconds: sessionTtlSeconds,
        httpOnly: true,
        sameSite: 'Lax',
        secure,
      }),
    ]);

    if (popup) {
      res.setHeader('Content-Type', 'text/html');
      return res.status(200).send(renderPopupResultHtml({ ok: true, username: displayName }));
    }

    // Non-popup: the admin JWT is already set as a cookie, so return with a normal redirect.
    // This guarantees a full page load on the target route and avoids client-side hash timing.
    return res.redirect(302, returnUrl);
  } catch (e: unknown) {
    const msg = 'SSO-Anmeldung fehlgeschlagen';
    const errorType = e instanceof Error ? e.name : 'UnknownError';
    // OAuth, Graph and database details are server-only diagnostics.
    console.error('[entra] callback failed:', errorType);
    res.setHeader('Set-Cookie', clearCookies);
    if (popup) {
      res.setHeader('Content-Type', 'text/html');
      return res.status(200).send(renderPopupResultHtml({ ok: false, error: msg }));
    }
    return res.redirect(
      302,
      `/admin/login?returnUrl=${encodeURIComponent(returnUrl)}&error=${encodeURIComponent(msg)}`
    );
  }
}
