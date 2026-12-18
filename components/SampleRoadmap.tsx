import Roadmap from './Roadmap';
import { getSampleCategories, getSampleProjects } from '@/utils/sampleInstanceData';
import { DEFAULT_THEME } from '@/utils/theme';

const projects = getSampleProjects();
const categories = getSampleCategories();
const order = {};

export default function SampleRoadmap({
  embedded = false,
  overviewPicker,
  instanceSlug,
}: {
  embedded?: boolean;
  overviewPicker?: React.ReactNode;
  instanceSlug?: string;
}) {
  return (
    <Roadmap
      preview
      overviewPicker={overviewPicker}
      initialInstanceSlug={instanceSlug}
      embedded={embedded}
      initialProjects={projects}
      initialCategories={categories}
      initialProjectOrderByCategory={order}
      initialTheme={DEFAULT_THEME}
      initialIsAdmin={false}
    />
  );
}
