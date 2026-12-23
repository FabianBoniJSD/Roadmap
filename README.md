# SharePoint Roadmap (Next.js 15)

SharePoint-backed roadmap application built with Next.js 15 (pages router), TypeScript, Tailwind CSS, and PM2. It integrates with SharePoint via resilient fetch fallbacks and supports Kerberos (SPNEGO), tightly scoped delegated access, and optional basic auth.

## Tech Stack

- Next.js 15 (pages router), React 18, TypeScript
- Tailwind CSS for styling
- SharePoint REST with custom fetch fallback
- Prisma (included, optional) and PM2 for process management

## Architecture

- **API pattern**: Next.js API route → `utils/clientDataService` → `/api/sharepoint` proxy → SharePoint REST.
- **Data layer**: `clientDataService` handles SharePoint access (OData nometadata → verbose → Atom XML cascade, field probing, caching).
- **SharePoint lists**: `Roadmap Projects`, `Roadmap Categories`, `Roadmap Settings`, `Roadmap Team Members`, `Roadmap Project Links`.
- **Category normalization**: trim and collapse values like `7.0` → `7` across API and client data service.
- **Quarter → date derivation**: shared helper maps Q1–Q4 to start/end ISO dates; do not change logic.
- **Authorization**: exact Entra/UPN/on-prem identities plus live SharePoint role checks; display names never grant access.
- **Rate limits**: shared, persistent Prisma buckets for public APIs.

## Setup

1. **Requirements**: Node 22.20.0 and Yarn 1.22.22. Run `corepack enable` if Yarn isn't available yet.
2. **Install**: `yarn install --frozen-lockfile`.
3. **Env**: copy `.env.example` to `.env` and set values. Key vars:
   - `NEXT_PUBLIC_DEPLOYMENT_ENV` (`dev`|`production`)
   - `INTERNAL_API_BASE_URL` (absolute server URL for SSR fetches)
   - `PUBLIC_PROJECTS_API_KEYS` (comma-separated keys for `/api/public/projects`; `ROADMAP_API_KEY` is supported as a single-key alias and can come from GitHub Secrets)
   - `SP_STRATEGY` (deprecated for proxy; Kerberos is the hardcoded default)
   - `SP_USE_CURL` (deprecated; Kerberos proxy uses curl unconditionally)
   - `NEXT_PUBLIC_BASE_PATH_DEV` / `NEXT_PUBLIC_BASE_PATH_PROD` (reverse proxy base paths)
   - SharePoint site/web URLs and credentials for the active strategy (see `utils/sharepointEnv.ts`).
4. **Run dev**: `yarn dev` (port 3000, Turbo mode enabled via `next dev --turbo`).
5. **Build**: `yarn build`; **start**: `yarn start`.

### Local PostgreSQL with Docker

Start a PostgreSQL 16 development database with the Prisma baseline schema and the sample roadmap seed:

```bash
docker compose up -d --build
```

Use this connection string in `.env`:

```dotenv
DATABASE_URL="postgresql://roadmap:roadmap_dev@localhost:5433/roadmap?schema=public"
```

The seed creates the `sample` instance, sample feedback including one completed feature, and votes. Its `sampleData` feature serves the development categories and projects from `utils/sampleInstanceData.ts`. Initialization runs only for a new Docker volume. To deliberately recreate the database from scratch, run `docker compose down -v` before starting it again. The database name, user, password, and host port can be overridden with `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_PORT`.

## Auth Modes

- **kerberos**: Server proxy uses `curl --negotiate` (hardcoded; no `SP_USE_CURL` flag required).
- **basic**: Basic auth header (only if your SharePoint supports it).
- **delegated**: forward authenticated user context when the surrounding setup supports it.

## Development Workflow

- Lint: `yarn lint` (fix: `yarn lint:fix`).
- Format: `yarn format` (check: `yarn format:check`).
- Security audit: `yarn security:audit`.
- Prisma: `yarn prisma:generate | migrate | deploy | studio | seed`.
- Sensitive diagnostics are disabled by default and forbidden in production.
- PM2 ops: `yarn pm2:restart | yarn pm2:stop | yarn pm2:logs | yarn pm2:status` (see `ecosystem.config.js`).

## Implementation Documentation

- [`docs/CI_CD_PIPELINE_PORTING_SPEC.md`](docs/CI_CD_PIPELINE_PORTING_SPEC.md): LLM-ready contract for reproducing the repository's branch validation, security gates, protected self-hosted deployment, and sanitized mirror in another repository.
- [`docs/SSO_PORTING_SPEC.md`](docs/SSO_PORTING_SPEC.md): canonical, LLM-ready specification for reproducing the current Microsoft Entra SSO flow in another application.
- [`docs/ENTRA_SSO_IMPLEMENTATION.md`](docs/ENTRA_SSO_IMPLEMENTATION.md): architecture narrative and implementation history.
- [`docs/SECURITY_AUDIT_REPORT.md`](docs/SECURITY_AUDIT_REPORT.md): authoritative findings, remediations, residual external actions, and verification evidence.

## Support via Orbit

- The Support link in the roadmap navigation opens `https://orbit.jsd.bs.ch` in a separate tab. On small screens, open the menu to reach Support and recent activity.
- The local chat widget, polling, inbox and message handling have been retired. `/admin/support-chat` redirects to Orbit; legacy chat API routes return `410 Gone` without accessing the database or creating cookies.
- Historical chat tables and migrations are retained to preserve existing records. No chat data is forwarded to Orbit.

## Recent Activity

- Successful authenticated create, update, reorder, upload, vote, and delete requests are stored in `AuditEvent`; request bodies, headers, query values, and IP addresses are never copied into the audit record.
- The activity indicator polls every 15 seconds while the tab is visible. Its feed is authenticated, permission-checked, and limited to `visibility = instance` events for the active roadmap instance.
- Admin, support, and security events remain outside the shared instance feed. New deployments must apply the audit table with `yarn prisma:deploy` before restarting the application.

## Directory photos

- On existing sites, a superadmin can open **Instanzen verwalten**, then **Listen** and **Spalten aktualisieren** for **Roadmap Projects** and **Roadmap Team Members**. Review the proposed changes. Updating the whole schema can also touch unrelated fields. For a targeted rollout, add only the optional single-line text columns `ProjektleitungIdentifier` and `UserIdentifier`, respectively, with a maximum length of 255. Existing text names still work without these columns. Do not overwrite or recreate a populated list to add them.
- An instance admin can select the project lead in **Planung und Projektleitung** and members in **Team-Mitglieder**. Save and reopen to check the association. Free typing a different lead clears its previous association. Existing entries are never linked based on a partial name. No automatic backfill is run.
- The project picker and automatic portrait lookup prefer usernames starting with `sp`, then other regular usernames, then `u` as a fallback. They exclude `ajd` even if it is the only match. Prefixes are case-insensitive and apply to the username after any claims or domain prefix. For unresolved ties the first matching account in SharePoint order wins.
- A valid saved account takes priority. For a lead without one, the lookup checks matching team members before searching by name. Automatic photo selection leaves saved associations, the signed-in user's own portrait and access rights unchanged.
- The authorised `/api/user-photo` route tries the active site first. With a configured `SP_PEOPLE_PICKER_SITE_URL` or `SP_PEOPLE_PICKER_INSTANCE_SLUG`, it can retry the same account using the directory connection. The internal proxy accepts only the expected signed photo reads for this path. A profile URL never controls the upstream host. Mirrored projects omit the source account identifiers.
- For a missing portrait, inspect the response to that image request in the browser. `X-Roadmap-Photo-Status` reports `no-unique-account` (check the selected person), `not-found` (check the photo in SharePoint), `access-denied` (check service account access), `not-an-image` (for example an HTML login page), `unavailable` or `lookup-failed` (check connectivity and configuration). An HTTP 401 or 403 on the roadmap endpoint itself indicates a login or instance-access issue. Avoid sharing URLs, cookies or headers containing account details.

## Release notes

- The first visit to a visible roadmap opens the introduction with playback on demand. The browser remembers the film ID per app base path across sign-in and instance changes. If local storage is unavailable, the marker lasts for the tab session or, with all storage blocked, the current page. The embedded practice roadmap skips the introduction. **Film ansehen** in the project overview footer reopens the player.

- Signed-in users open **Was ist neu?** at `/release-notes` to see published changes across all instances. The date is the rollout day in Switzerland. Search includes versions, titles, years and change text.
- Database superadmins can open **Updates verwalten** at `/admin/release-notes`. Save drafts, enter one change per line under **Neu**, **Verbessert** or **Behoben**, confirm the rollout date, preview and publish. Drafts can have a future date. Publication requires a date no later than today in Europe/Zurich.
- Editing published text keeps the original notification timestamp. Withdrawing hides a note and turns it back into a draft. Only drafts can be deleted. Concurrent edits are checked using a revision number.
- The navigation dot compares the latest publication timestamp with a browser-local, per-account marker. Opening the visible updates page marks the current list as seen. No read history is sent to the server.
- Apply the reviewed Prisma migration with `yarn prisma:deploy` before restarting the application. The migration adds two **unpublished** drafts covering the roadmap overview and the administration and photo updates. Confirm the actual rollout dates and wording in the editor before publishing. Fresh Docker databases include the same migration.

### Email announcements

- **Vorschau** shows both the web entry and a sample email with the number of distinct addresses. **Veröffentlichen und senden** publishes the update and queues an individual message for each address. The email links to that entry after sign-in. The personal greeting uses the Microsoft given name when available. Shared addresses and accounts without a known first name get a neutral greeting.
- In the first publication preview, **Film in die E-Mail einbetten** adds an animated thumbnail and a text link to the one-minute product film. The switch starts off. The adjacent play button opens the film without sending anything. The choice applies to this announcement and its retries. Reopening a saved draft starts a new preview.
- The film link opens the player over **Was ist neu?** after sign-in. Closing the player keeps the selected update. Only the GIF is included in the message. The MP4 and poster are static demo assets in `public/release-mail`. They can be requested directly, so use sample data only. Keep published assets available under their original versioned names for earlier links.
- The server uses signed-in Microsoft profiles, active superadmin accounts, direct instance permissions and account identifiers recorded by authenticated sessions and feedback actions. Aliases resolve to the Microsoft mailbox where known. No addresses come from free text, project contacts, groups or a hard-coded distribution list. Older opaque account IDs need the user's next authenticated visit to supply an address. Unresolved identifiers are counted separately.
- Apply `20261223120000_release_mail` before deploying the new bundle. It marks existing publications as already announced. Deployments, drafts, edits, corrections and republishing the same entry never start an announcement. Withdrawing stops outstanding work. The original publication text is kept for retries.
- Delivery defaults to `no-reply-roadmap@jsd.bs.ch` via `mail.bs.ch` on port 25 without SMTP authentication. The relay must allow the application host. STARTTLS is used when available. Set `RELEASE_SMTP_HOST`, `RELEASE_SMTP_PORT` and `RELEASE_MAIL_FROM` to override. Links use the first configured `APP_ORIGIN` and the deployment base path. Set `RELEASE_MAIL_ENABLED=false` to disable delivery. By default only production with a non-local origin sends. For development, use an isolated test relay and synthetic accounts before explicitly enabling delivery.
- The Node server polls the PostgreSQL queue every 30 seconds and attempts delivery immediately after publication. Temporary failures back off for 1, 5 and 30 minutes. The status counts messages accepted by the relay. **Fehlgeschlagene erneut senden** only retries definite failures. A lost acknowledgement is marked **ohne Bestätigung** and needs a relay log check before further action. The queue clears the address and given name after acceptance, cancellation or an uncertain outcome.
- On the application host, run `NODE_ENV=production node --env-file=.env --import tsx scripts/smoke-test-release-smtp.ts` for a handshake check. It never submits an address or message. Relay permission and final delivery require an actual publication.

## Conventions and Guardrails

- Use `clientDataService` for new APIs; add new fields only to `candidateFields` (probing handles validity).
- Do not alter the OData/XML fallback cascade or quarter derivation logic.
- Avoid hardcoding SharePoint URLs; use `resolveSharePointSiteUrl()` / `clientDataService.getWebUrl()`.
- Join related lists client-side via `ProjectId` (see `getAllProjects()` pattern).
- Admin pages wrap components with `withAdminAuth` HOC.

## Deployment Notes

- PM2 runs the built app on port 3000 (see `ecosystem.config.js`).
- Build output lives in `.next`; keep it out of version control.
- Production data is stored in PostgreSQL, never inside the runner checkout. Set its connection string through the protected `DATABASE_URL` secret.
- Production deployment requires a protected GitHub `production` environment and a dedicated, non-root Linux runner account named `roadmap`.
- Untrusted branch builds run on GitHub-hosted runners without production secrets. Production secrets are materialized only in the protected deployment job with mode `0600`.
- Required Microsoft Entra SSO GitHub Environment Secrets are documented in [`docs/ENTRA_SSO_IMPLEMENTATION.md`](docs/ENTRA_SSO_IMPLEMENTATION.md#cicd-und-deployment).

## Troubleshooting

- **Auth failures**: verify site URLs and credentials; for Kerberos ensure the server process has a valid SPNEGO/Kerberos context (proxy uses curl negotiate).
- **Field select errors**: rely on field probing; if adding fields, append to `candidateFields` only.
- **Categories mismatch**: ensure normalization logic is applied when writing new code.

## Security

- Never commit real secrets. `.env` and `.env.*.local` are git-ignored; keep example values non-sensitive.
