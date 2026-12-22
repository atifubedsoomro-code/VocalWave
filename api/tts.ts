import { GoogleGenAI } from '@google/genai';

interface ServerlessReq {
  method?: string;
  body?: Record<string, unknown>;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
  send: (body: Buffer | string) => void;
}

const VALID_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

const WEILNET_MAP: Record<string, Record<string, string>> = {
  'en-US': { Kore: 'en_us_001', Zephyr: 'en_us_002', Puck: 'en_us_006', Charon: 'en_us_007', Fenrir: 'en_us_009' },
  'en-GB': { Kore: 'en_uk_001', Zephyr: 'en_uk_001', Puck: 'en_uk_003', Charon: 'en_uk_003', Fenrir: 'en_uk_003' },
  'es-ES': { Kore: 'es_002', Zephyr: 'es_002', Puck: 'es_mx_002', Charon: 'es_mx_002', Fenrir: 'es_mx_002' },
  'fr-FR': { Kore: 'fr_001', Zephyr: 'fr_001', Puck: 'fr_002', Charon: 'fr_002', Fenrir: 'fr_002' },
  'de-DE': { Kore: 'de_001', Zephyr: 'de_001', Puck: 'de_002', Charon: 'de_002', Fenrir: 'de_002' },
  'ja-JP': { Kore: 'jp_001', Zephyr: 'jp_003', Puck: 'jp_006', Charon: 'jp_006', Fenrir: 'jp_005' },
  'ko-KR': { Kore: 'kr_002', Zephyr: 'kr_003', Puck: 'kr_004', Charon: 'kr_004', Fenrir: 'kr_004' },
  'pt-BR': { Kore: 'br_003', Zephyr: 'br_001', Puck: 'br_005', Charon: 'br_005', Fenrir: 'br_005' },
};

const TRANSLATE_LANG: Record<string, string> = {
  'en-US': 'en', 'en-GB': 'en', 'es-ES': 'es', 'fr-FR': 'fr',
  'de-DE': 'de', 'ja-JP': 'ja', 'ko-KR': 'ko', 'pt-BR': 'pt',
  'it-IT': 'it', 'hi-IN': 'hi', 'ar-XA': 'ar', 'tr-TR': 'tr',
};

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = req.body || {};
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (text.length < 2) {
    res.status(400).json({ error: 'Provide at least 2 characters of text.' });
    return;
  }

  const rawVoice = typeof body.voice === 'string' ? body.voice : 'Kore';
  const voice = VALID_VOICES.has(rawVoice) ? rawVoice : 'Kore';
  const language = typeof body.language === 'string' ? body.language : 'en-US';
  const deliveryStyle = typeof body.deliveryStyle === 'string' ? body.deliveryStyle : 'natural';
  const emotion = typeof body.emotion === 'string' ? body.emotion : 'professional';

  // 1. Primary: Gemini TTS via server-side secret GEMINI_API_KEY
  if (process.env.GEMINI_API_KEY) {
    try {
      const audioAi = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        apiVersion: 'v1beta',
      });
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: text.slice(0, 3600),
            annotations: [{ type: 'speech_metadata', style: `${deliveryStyle}, ${emotion} delivery` }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ language, voice }] },
        store: false,
      });
      const base64 = interaction.output_audio?.data;
      if (base64) {
        const buf = Buffer.from(base64, 'base64');
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('X-VocalWave-Provider', 'Primary Voice Engine');
        res.status(200).send(buf);
        return;
      }
    } catch {
      // fail through to free backup engine
    }
  }

  // 2. Serverless Free Backup A: Weilnet Neural TTS
  const wVoice = WEILNET_MAP[language]?.[voice] || WEILNET_MAP['en-US'][voice] || 'en_us_001';
  try {
    const r = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text.slice(0, 280), voice: wVoice }),
      signal: AbortSignal.timeout(12000),
    });
    if (r.ok) {
      const j = (await r.json()) as { success?: boolean; data?: string };
      if (j.success && j.data) {
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('X-VocalWave-Provider', 'Backup Engine A');
        res.status(200).send(Buffer.from(j.data, 'base64'));
        return;
      }
    }
  } catch {
    // ignore
  }

  // 3. Serverless Free Backup B: Multilingual Google Translate TTS
  const tl = TRANSLATE_LANG[language] || 'en';
  try {
    const r = await fetch(
      `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(text.slice(0, 180))}`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (r.ok) {
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 256) {
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('X-VocalWave-Provider', 'Backup Engine B');
        res.status(200).send(buf);
        return;
      }
    }
  } catch {
    // ignore
  }

  res.status(503).json({ error: 'Voice engines temporarily busy.' });
}
