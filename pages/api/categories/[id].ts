import { NextApiRequest, NextApiResponse } from 'next';
import { withActivityAudit } from '@/utils/auditLog';
import { clientDataService } from '@/utils/clientDataService';
import { CategoryInUseError } from '@/utils/categoryUsage';
import { requireUserSession } from '@/utils/apiAuth';
import {
  isAdminSessionAllowedForInstance,
  isReadSessionAllowedForInstance,
} from '@/utils/instanceAccessServer';
import { getInstanceConfigFromRequest } from '@/utils/instanceConfig';
import { invalidateRoadmapDataCache } from '@/utils/roadmapData';
import type { RoadmapInstanceConfig } from '@/types/roadmapInstance';

async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { id } = req.query;
  let instance: RoadmapInstanceConfig | null = null;
  try {
    instance = await getInstanceConfigFromRequest(req);
  } catch {
    console.error('[api/categories/[id]] failed to resolve instance');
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
    return res.status(400).json({ error: 'Invalid category ID' });
  }

  // GET - Fetch a single category
  if (req.method === 'GET') {
    try {
      const session = await requireUserSession(req);
      if (
        !(await isReadSessionAllowedForInstance({
          session,
          instance,
          requestHeaders: forwardedHeaders,
        }))
      ) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      // Use clientDataService directly
      const category = await clientDataService.withInstance(instance.slug, () =>
        clientDataService.getCategoryById(id)
      );

      if (!category) {
        return res.status(404).json({ error: 'Category not found' });
      }

      res.status(200).json(category);
    } catch {
      console.error('Error fetching category');
      res.status(500).json({ error: 'Failed to fetch category' });
    }
  }
  // PUT - Update a category
  else if (req.method === 'PUT') {
    try {
      const session = await requireUserSession(req);

      if (
        !(await isAdminSessionAllowedForInstance({
          session,
          instance,
          requestHeaders: forwardedHeaders,
        }))
      ) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      const { name, color, icon } = req.body;

      if (!name || !color || !icon) {
        return res.status(400).json({ error: 'Name, color, and icon are required' });
      }

      // Use clientDataService directly
      await clientDataService.withInstance(instance.slug, () =>
        clientDataService.updateCategory(id, { name, color, icon })
      );

      // Fetch the updated category to return
      const updatedCategory = await clientDataService.withInstance(instance.slug, () =>
        clientDataService.getCategoryById(id)
      );

      invalidateRoadmapDataCache(instance.slug);
      res.status(200).json(updatedCategory);
    } catch {
      console.error('Error updating category');
      res.status(500).json({ error: 'Failed to update category' });
    }
  }
  // DELETE - Delete a category
  else if (req.method === 'DELETE') {
    if (!/^[1-9]\d*$/.test(id)) return res.status(400).json({ error: 'Invalid category ID' });
    try {
      const session = await requireUserSession(req);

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
        clientDataService.withInstance(instance.slug, () => clientDataService.deleteCategory(id))
      );

      invalidateRoadmapDataCache(instance.slug);
      res.status(204).end();
    } catch (error) {
      if (error instanceof CategoryInUseError) {
        return res.status(409).json({
          error: error.message,
          projects: error.projects,
          children: error.children,
        });
      }
      console.error('Error deleting category');
      res.status(500).json({ error: 'Failed to delete category' });
    }
  } else {
    res.setHeader('Allow', ['GET', 'PUT', 'DELETE']);
    res.status(405).end(`Method ${req.method} Not Allowed`);
  }
}

export default withActivityAudit(handler);
