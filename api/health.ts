import { getConfiguredCloudEngines } from './_lib/audioCore.js';
import type { ServerlessReqLike, ServerlessResLike } from './_lib/security.js';

export default function handler(req: ServerlessReqLike, res: ServerlessResLike) {
  if (req.method && req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const configuredEngines = getConfiguredCloudEngines();

  res.status(200).json({
    ok: true,
    hasApiKey: configuredEngines.gemini,
    configuredEngines,
    freeFallbacksEnabled: true,
    runtime: 'vercel',
    endpoints: [
      '/api/tts',
      '/api/tts/backup-a',
      '/api/tts/backup-b',
      '/api/tts/backup-c',
      '/api/tts/backup-d',
      '/api/dialogue',
      '/api/script',
    ],
  });
}
