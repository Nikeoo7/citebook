import type { HealthResponse, OllamaStatus, StorageStatus } from '@citebook/shared';
import { Router } from 'express';

/**
 * GET /api/health: is the server up, is Ollama ready, and where are documents kept? The web app
 * shows the answer, so a missing model (or a search index that is still being built) is explained
 * on screen instead of failing later in a confusing way.
 */
export function healthRouter(
  getOllamaStatus: () => Promise<OllamaStatus>,
  getStorageStatus: () => Promise<StorageStatus>,
) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const [ollama, storage] = await Promise.all([getOllamaStatus(), getStorageStatus()]);
    const body: HealthResponse = {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      ollama,
      storage,
    };
    res.json(body);
  });

  return router;
}
