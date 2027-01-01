import { requireAdmin } from '../_lib/auth.js';
import { handleBlogStatus } from '../_lib/blogStatus.js';
import { getWholesaleConfig, saveWholesaleConfig } from '../_lib/wholesaleRepo.js';

export default async function handler(req: any, res: any) {
  if (req.query?.scope === 'blog') {
    return handleBlogStatus(req, res);
  }
  if (req.method === 'GET') {
    try {
      const config = await getWholesaleConfig();
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
      return res.status(200).json({ success: true, config });
    } catch (error: unknown) {
      console.error('wholesale/settings GET:', error);
      const msg = error instanceof Error ? error.message : String(error);
      return res.status(500).json({ success: false, error: msg });
    }
  }

  if (req.method === 'PUT' || req.method === 'PATCH') {
    try {
      await requireAdmin(req);
      const body = req.body || {};
      const incoming = body.config && typeof body.config === 'object' ? body.config : body;
      const config = await saveWholesaleConfig(incoming);
      return res.status(200).json({ success: true, config });
    } catch (error: unknown) {
      const status = typeof (error as any)?.status === 'number' ? (error as any).status : 500;
      const msg = error instanceof Error ? error.message : String(error);
      return res.status(status).json({ success: false, error: msg });
    }
  }

  res.setHeader('Allow', 'GET, PUT, PATCH');
  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
