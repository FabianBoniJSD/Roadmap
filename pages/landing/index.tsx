import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect } from 'react';
import type { GetServerSideProps } from 'next';
import RoadmapAbout from '@/components/RoadmapAbout';
import SiteHeader from '@/components/SiteHeader';
import SampleRoadmap from '@/components/SampleRoadmap';
import Roadmap from '@/components/Roadmap';
import OverviewPicker from '@/components/OverviewPicker';
import {
  ADMIN_SESSION_CHANGED_EVENT,
  getAdminSessionState,
  refreshSessionOnFocus,
} from '@/utils/auth';
import { extractAdminSessionFromHeaders } from '@/utils/apiAuth';
import { readableInstanceRecords } from '@/utils/instanceSelection';
import { isAdminSessionAllowedForInstance } from '@/utils/instanceAccessServer';
import {
  INSTANCE_COOKIE_NAME,
  INSTANCE_QUERY_PARAM,
  mapInstanceRecord,
  setInstanceCookieHeader,
} from '@/utils/instanceConfig';
import { getRoadmapDataSnapshot, type RoadmapDataSnapshot } from '@/utils/roadmapData';
import { clientDataService } from '@/utils/clientDataService';
import { isSampleDataInstance } from '@/utils/sampleInstanceData';
import {
  chooseOverviewInstance,
  showOverviewSample,
  OVERVIEW_SAMPLE_SETTING,
  type OverviewOption,
} from '@/utils/overview';

interface OverviewProps {
  viewer: string | null;
  options: OverviewOption[];
  selected: string;
  isAdmin: boolean;
  preview?: boolean;
  snapshot?: RoadmapDataSnapshot;
  failed?: boolean;
}

export const getServerSideProps: GetServerSideProps<OverviewProps> = async (ctx) => {
  ctx.res.setHeader('Cache-Control', 'private, no-store');
  ctx.res.setHeader('Vary', 'Cookie, Authorization');

  const { authorization, cookie } = ctx.req.headers;
  const forwardedHeaders = { authorization, cookie };
  const session = await extractAdminSessionFromHeaders(forwardedHeaders);
  const props: OverviewProps = {
    viewer: session ? session.displayName || session.username || 'Angemeldet' : null,
    options: [],
    selected: '',
    isAdmin: false,
  };
  if (!session) return { props: { ...props, preview: true } };

  try {
    const records = await readableInstanceRecords(session, forwardedHeaders);
    const instances = records.map(mapInstanceRecord);
    props.options = instances.map((instance) => ({
      slug: instance.slug,
      displayName: instance.displayName || instance.slug,
      sample: isSampleDataInstance(instance),
    }));
    const raw = ctx.query[INSTANCE_QUERY_PARAM];
    const requested = Array.isArray(raw) ? raw[0] : raw;
    const choice = chooseOverviewInstance(
      props.options,
      requested,
      ctx.req.cookies[INSTANCE_COOKIE_NAME]
    );
    // Keep a stale or unauthorised URL out of the global instance cookie and all child links.
    if (raw && raw !== choice?.slug) {
      return {
        redirect: {
          permanent: false,
          destination: choice
            ? '/landing?' + INSTANCE_QUERY_PARAM + '=' + encodeURIComponent(choice.slug)
            : '/landing',
        },
      };
    }
    const instance = instances.find((option) => option.slug === choice?.slug);
    if (!instance) return { props };

    props.selected = instance.slug;
    ctx.res.setHeader('Set-Cookie', setInstanceCookieHeader(instance.slug));
    const [isAdmin, preview] = await Promise.all([
      isAdminSessionAllowedForInstance({ session, instance, requestHeaders: forwardedHeaders }),
      isSampleDataInstance(instance) ||
        clientDataService.withRequestHeaders(forwardedHeaders, () =>
          clientDataService.withInstance(instance.slug, async () =>
            // The settings API can run in a different worker with a separate cache.
            showOverviewSample(
              await clientDataService.getSettingByKey(OVERVIEW_SAMPLE_SETTING, {
                forceRefresh: true,
              })
            )
          )
        ),
    ]);
    props.isAdmin = isAdmin;
    if (preview) return { props: { ...props, preview: true } };

    const { snapshot } = await getRoadmapDataSnapshot({ instance, forwardedHeaders });
    return { props: { ...props, snapshot } };
  } catch (error) {
    console.error(
      '[overview] failed to load roadmap',
      error instanceof Error ? error.name : 'UnknownError'
    );
    return { props: { ...props, failed: true } };
  }
};

export default function LandingPage({
  viewer,
  options,
  selected,
  isAdmin,
  preview,
  snapshot,
  failed,
}: OverviewProps) {
  const router = useRouter();
  // The public sign-in link opens another tab. Re-evaluate on return so neither
  // demo projects nor the previous account's data linger across session changes.
  useEffect(() => {
    let active = true;
    const sync = async (event: Event) => {
      const session = await (event.type === 'focus'
        ? refreshSessionOnFocus()
        : getAdminSessionState(true));
      const account = session?.authenticated ? session.username || 'Angemeldet' : null;
      if (active && account !== viewer) {
        active = false;
        router.reload();
      }
    };
    window.addEventListener('focus', sync);
    window.addEventListener(ADMIN_SESSION_CHANGED_EVENT, sync);
    return () => {
      active = false;
      window.removeEventListener('focus', sync);
      window.removeEventListener(ADMIN_SESSION_CHANGED_EVENT, sync);
    };
  }, [router, viewer]);

  const picker =
    options.length > 0 ? <OverviewPicker options={options} selected={selected} /> : undefined;

  return (
    <>
      <Head>
        <title>Projektübersicht | JSDoIT Roadmap</title>
      </Head>
      <div className="ds-page-shell">
        <SiteHeader
          activeRoute="home"
          authenticated={viewer !== null}
          initialIsAdmin={isAdmin}
          selectedInstanceSlug={selected}
        />
        <main>
          {preview ? (
            <SampleRoadmap key={selected} overviewPicker={picker} instanceSlug={selected} />
          ) : snapshot ? (
            <Roadmap
              key={selected}
              overviewPicker={picker}
              initialProjects={snapshot.projects}
              initialCategories={snapshot.categories}
              initialProjectOrderByCategory={snapshot.projectOrderByCategory}
              initialTheme={snapshot.theme}
              initialInstanceSlug={selected}
              initialIsAdmin={isAdmin}
            />
          ) : (
            <section className="workspace-state">
              <h1>Projektübersicht</h1>
              {picker}
              {failed ? (
                <>
                  <p role="alert">Die Roadmap konnte nicht geladen werden.</p>
                  <button
                    type="button"
                    className="pill-button is-primary"
                    onClick={() => router.reload()}
                  >
                    Erneut versuchen
                  </button>
                </>
              ) : picker ? (
                <p>Wähle eine freigegebene Roadmap für deine Übersicht.</p>
              ) : (
                <>
                  <p>Für dein Konto ist noch keine Roadmap freigegeben.</p>
                  <Link className="pill-button is-primary" href="/instances">
                    Zu den Instanzen
                  </Link>
                </>
              )}
            </section>
          )}
        </main>
        <RoadmapAbout authenticated={viewer !== null} />
      </div>
    </>
  );
}
