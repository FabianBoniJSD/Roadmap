import Head from 'next/head';
import RoadmapAbout from '@/components/RoadmapAbout';
import { forceServerSideRendering } from '@/utils/serverRendering';
import SiteHeader from '@/components/SiteHeader';
import SampleRoadmap from '@/components/SampleRoadmap';

export const getServerSideProps = forceServerSideRendering;

export default function LandingPage() {
  return (
    <>
      <Head>
        <title>Projektübersicht | JSDoIT Roadmap</title>
      </Head>
      <div className="ds-page-shell">
        <SiteHeader activeRoute="home" />
        <main>
          <SampleRoadmap />
        </main>
        <RoadmapAbout />
      </div>
    </>
  );
}
