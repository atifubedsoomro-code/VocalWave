import { LANGUAGE_NAMES, synthesizeSoundOfTextMp3Buffer } from '../_lib/audioCore.js';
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
      bucket: 'tts-backup-c',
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
    const mp3Buf = await synthesizeSoundOfTextMp3Buffer(text.slice(0, 5000), language);
    if (!mp3Buf) {
      res.setHeader('X-VocalWave-Reason', 'backup-c-empty');
      res.status(503).json({ error: 'Backup Engine C unavailable right now.' });
      return;
    }

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-VocalWave-Provider', 'Backup Engine C');
    res.setHeader('X-VocalWave-BgMixed', '0');
    res.status(200).send(mp3Buf);
  } catch {
    res.setHeader('X-VocalWave-Reason', 'backup-c-error');
    res.status(503).json({ error: 'Backup Engine C busy.' });
  }
}
