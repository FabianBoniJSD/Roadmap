import { NextApiRequest, NextApiResponse } from 'next';
import { withActivityAudit } from '@/utils/auditLog';
import { clientDataService } from '@/utils/clientDataService';
import { normalizeTeamMembers, withProjectPhotos } from '@/utils/projectPhotos';
import { requireUserSession } from '@/utils/apiAuth';
import {
  isAdminSessionAllowedForInstance,
  isReadSessionAllowedForInstance,
} from '@/utils/instanceAccessServer';
import { getInstanceConfigFromRequest } from '@/utils/instanceConfig';
import { invalidateRoadmapDataCache } from '@/utils/roadmapData';
import type { Project } from '@/types';
import type { RoadmapInstanceConfig } from '@/types/roadmapInstance';
import { getSampleProjectById, isSampleDataInstance } from '@/utils/sampleInstanceData';
import { sanitizeProjectRichTextFields } from '@/utils/richText';
import { getMirroredProjectById, parseMirroredProjectId } from '@/utils/instanceMirroring';
import { requireAllowedExternalUrl, UnsafeExternalUrlError } from '@/utils/safeUrl';

const normalizeProjectLinks = (value: unknown): Array<{ title: string; url: string }> => {
  if (!Array.isArray(value)) return [];
  return value
    .map((link) => {
      if (!link || typeof link !== 'object') return null;
      const record = link as Record<string, unknown>;
      const title = typeof record.title === 'string' ? record.title.trim() : '';
      const rawUrl = typeof record.url === 'string' ? record.url.trim() : '';
      if (!title || !rawUrl) return null;
      return { title, url: requireAllowedExternalUrl(rawUrl) };
    })
    .filter((link): link is { title: string; url: string } => Boolean(link));
};

const omitProjectRelations = (value: unknown): Record<string, unknown> => {
  const record =
    value && typeof value === 'object' ? { ...(value as Record<string, unknown>) } : {};
  delete record.teamMembers;
  delete record.links;
  return record;
};

const syncProjectRelations = async (
  instanceSlug: string,
  forwardedHeaders: { authorization?: string; cookie?: string },
  projectId: string,
  teamMembers: ReturnType<typeof normalizeTeamMembers>,
  links: Array<{ title: string; url: string }>
) => {
  await clientDataService.withRequestHeaders(forwardedHeaders, () =>
    clientDataService.withInstance(instanceSlug, async () => {
      await clientDataService.deleteTeamMembersForProject(projectId);
      for (const member of teamMembers) {
        await clientDataService.createTeamMember({
          name: member.name,
          role: member.role,
          userIdentifier: member.userIdentifier,
          projectId,
        });
      }

      await clientDataService.deleteProjectLinks(projectId);
      for (const link of links) {
        await clientDataService.createProjectLink({
          title: link.title,
          url: link.url,
          projectId,
        });
      }
    })
  );
};

async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  const allowed = ['GET', 'PUT', 'DELETE'];
  if (!allowed.includes(req.method || '')) {
    res.setHeader('Allow', allowed);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  // Report expired sign-ins before looking up an instance or a project.
  // The detail page uses this status to resume the same project after login.
  const session = await requireUserSession(req).catch(() => null);
  if (!session) return res.status(401).json({ error: 'Unauthorized' });

  const { id } = req.query;
  let instance: RoadmapInstanceConfig | null = null;
  try {
    instance = await getInstanceConfigFromRequest(req);
  } catch (error) {
    console.error('[api/projects/[id]] failed to resolve instance', error);
    return res.status(500).json({ error: 'Failed to resolve roadmap instance' });
  }
  if (!instance) {
    return res.status(404).json({ error: 'No roadmap instance configured for this request' });
  }

  const forwardedHeaders = {
    authorization:
      typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
    cookie: typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined,
  };

  if (typeof id !== 'string') {
    return res.status(400).json({ error: 'Invalid project ID' });
  }

  const mirroredId = parseMirroredProjectId(id);

  // GET - Fetch a single project
  if (req.method === 'GET') {
    try {
      if (
        !(await isReadSessionAllowedForInstance({
          session,
          instance,
          requestHeaders: forwardedHeaders,
        }))
      ) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      const project = mirroredId
        ? await getMirroredProjectById({
            targetInstance: instance,
            mirroredId: id,
            forwardedHeaders,
          })
        : isSampleDataInstance(instance)
          ? getSampleProjectById(id)
          : await clientDataService.withRequestHeaders(forwardedHeaders, () =>
              clientDataService.withInstance(instance.slug, () =>
                clientDataService.getProjectById(id)
              )
            );

      if (!project) {
        return res.status(404).json({ error: 'Project not found' });
      }

      res
        .status(200)
        .json(
          isSampleDataInstance(instance) && !mirroredId
            ? project
            : withProjectPhotos(project, instance.slug)
        );
    } catch (error) {
      console.error('Error fetching project:', error);
      res.status(500).json({ error: 'Failed to fetch project' });
    }
  }
  // PUT - Update a project
  else if (req.method === 'PUT') {
    try {
      if (mirroredId) {
        return res.status(409).json({ error: 'Mirrored projects are read-only' });
      }

      if (isSampleDataInstance(instance)) {
        return res.status(501).json({ error: 'Sample data instance is read-only' });
      }

      if (
        !(await isAdminSessionAllowedForInstance({
          session,
          instance,
          requestHeaders: forwardedHeaders,
        }))
      ) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      const teamMembers = normalizeTeamMembers(req.body?.teamMembers);
      const links = normalizeProjectLinks(req.body?.links);
      const projectData = sanitizeProjectRichTextFields(
        omitProjectRelations(req.body) as Partial<Project>
      );

      await clientDataService.withRequestHeaders(forwardedHeaders, () =>
        clientDataService.withInstance(instance.slug, () =>
          clientDataService.updateProject(id, projectData as Partial<Project>)
        )
      );

      await syncProjectRelations(instance.slug, forwardedHeaders, id, teamMembers, links);

      const updatedProject = await clientDataService.withRequestHeaders(forwardedHeaders, () =>
        clientDataService.withInstance(instance.slug, () => clientDataService.getProjectById(id))
      );

      invalidateRoadmapDataCache();
      res.status(200).json(updatedProject ?? { success: true });
    } catch (error) {
      if (error instanceof UnsafeExternalUrlError) {
        return res.status(400).json({ error: error.message });
      }
      console.error('Error updating project:', error);
      res.status(500).json({ error: 'Failed to update project' });
    }
  }
  // DELETE - Delete a project
  else if (req.method === 'DELETE') {
    try {
      if (mirroredId) {
        return res.status(409).json({ error: 'Mirrored projects are read-only' });
      }

      if (isSampleDataInstance(instance)) {
        return res.status(501).json({ error: 'Sample data instance is read-only' });
      }

      if (
        !(await isAdminSessionAllowedForInstance({
          session,
          instance,
          requestHeaders: forwardedHeaders,
        }))
      ) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      await clientDataService.withRequestHeaders(forwardedHeaders, () =>
        clientDataService.withInstance(instance.slug, () => clientDataService.deleteProject(id))
      );
      invalidateRoadmapDataCache();
      res.status(200).json({ success: true });
    } catch (error) {
      console.error('Error deleting project:', error);
      res.status(500).json({ error: 'Failed to delete project' });
    }
  }
}

export default withActivityAudit(handler);
