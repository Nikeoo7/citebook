import type { HealthResponse, OllamaStatus } from '@citebook/shared';
import { Router } from 'express';

/**
 * GET /api/health: is the server up, and is Ollama ready? The web app shows the answer, so a
 * missing model is explained on screen instead of failing later in a confusing way.
 */
export function healthRouter(getOllamaStatus: () => Promise<OllamaStatus>) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const body: HealthResponse = {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      ollama: await getOllamaStatus(),
    };
    res.json(body);
  });

  return router;
}
