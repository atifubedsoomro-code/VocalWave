import { LANGUAGE_NAMES, synthesizeBackupDAudioBuffer } from '../_lib/audioCore.js';
import {
  enforceApiGuard,
  parseJsonBody,
  type ServerlessReqLike,
  type ServerlessResLike,
} from '../_lib/security.js';

export const maxDuration = 60;

export default async function handler(req: ServerlessReqLike, res: ServerlessResLike) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (
    !enforceApiGuard(req, res, {
      bucket: 'tts-backup-d',
      maxBodyBytes: 64 * 1024,
      limitPerMinute: 24,
      limitPerHour: 160,
    })
  ) {
    return;
  }

  const body = parseJsonBody(req.body);
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (text.length < 2) {
    res.status(400).json({ error: 'Provide at least 2 characters of script.' });
    return;
  }

  const language =
    typeof body.language === 'string' && LANGUAGE_NAMES[body.language] ? body.language : 'en-US';

  try {
    const result = await synthesizeBackupDAudioBuffer(text.slice(0, 5000), language);
    if (!result) {
      res.setHeader('X-VocalWave-Reason', 'backup-d-empty');
      res.status(503).json({ error: 'Backup Engine D unavailable for this language right now.' });
      return;
    }

    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('X-VocalWave-Provider', 'Backup Engine D');
    res.setHeader('X-VocalWave-BgMixed', '0');
    res.status(200).send(result.buffer);
  } catch {
    res.setHeader('X-VocalWave-Reason', 'backup-d-error');
    res.status(503).json({ error: 'Backup Engine D busy.' });
  }
}
