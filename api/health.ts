import type { ServerlessReqLike, ServerlessResLike } from './_lib/security.js';

export default function handler(req: ServerlessReqLike, res: ServerlessResLike) {
  if (req.method && req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  res.status(200).json({
    ok: true,
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    freeFallbacksEnabled: true,
    runtime: 'vercel',
    endpoints: [
      '/api/tts',
      '/api/dialogue',
      '/api/script',
      '/api/tts/backup-a',
      '/api/tts/backup-b',
    ],
  });
}
