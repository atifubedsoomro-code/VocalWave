import { LANGUAGE_NAMES, synthesizeWeilnetMp3Buffer } from '../_lib/audioCore.js';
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
      bucket: 'tts-backup-a',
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

  const voice = typeof body.voice === 'string' ? body.voice : 'Kore';
  const language =
    typeof body.language === 'string' && LANGUAGE_NAMES[body.language] ? body.language : 'en-US';

  try {
    const mp3Buf = await synthesizeWeilnetMp3Buffer(text.slice(0, 5000), language, voice);
    if (!mp3Buf) {
      res.setHeader('X-VocalWave-Reason', 'backup-a-empty');
      res.status(503).json({ error: 'Backup Engine A unavailable for this voice or language.' });
      return;
    }

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-VocalWave-Provider', 'Backup Engine A');
    res.setHeader('X-VocalWave-BgMixed', '0');
    res.status(200).send(mp3Buf);
  } catch {
    res.setHeader('X-VocalWave-Reason', 'backup-a-error');
    res.status(503).json({ error: 'Backup Engine A busy.' });
  }
}
