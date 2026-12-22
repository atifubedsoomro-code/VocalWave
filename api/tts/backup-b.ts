import { parseJsonBody, synthesizeGoogleTranslateMp3Buffer } from '../../server/serverlessTts';

interface ServerlessReq {
  method?: string;
  body?: unknown;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
  send: (body: Buffer | string) => void;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = parseJsonBody(req.body);
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (text.length < 2) {
    res.status(400).json({ error: 'Provide at least 2 characters of script.' });
    return;
  }

  const language = typeof body.language === 'string' ? body.language : 'en-US';

  try {
    const mp3Buf = await synthesizeGoogleTranslateMp3Buffer(text.slice(0, 2400), language);
    if (!mp3Buf) {
      res.status(503).json({ error: 'Backup Engine B unavailable.' });
      return;
    }

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-VocalWave-Provider', 'Backup Engine B');
    res.setHeader('X-VocalWave-BgMixed', '0');
    res.status(200).send(mp3Buf);
  } catch (err) {
    res.status(503).json({ error: err instanceof Error ? err.message : 'Backup Engine B busy.' });
  }
}
