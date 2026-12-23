import { GoogleGenAI } from '@google/genai';
import {
  LANGUAGE_NAMES,
  cleanSpeechForExpressivePrimary,
  mixBackgroundSoundIntoWav,
  normalizeGeminiVoice,
  sanitizeBackgroundSound,
  synthesizeBackupDAudioBuffer,
  synthesizeGoogleTranslateMp3Buffer,
  synthesizeSoundOfTextMp3Buffer,
  synthesizeWeilnetMp3Buffer,
} from './_lib/audioCore.js';
import {
  enforceApiGuard,
  parseJsonBody,
  sanitizeFailureReason,
  type ServerlessReqLike,
  type ServerlessResLike,
} from './_lib/security.js';

export const maxDuration = 60;

export default async function handler(req: ServerlessReqLike, res: ServerlessResLike) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (
    !enforceApiGuard(req, res, {
      bucket: 'tts',
      maxBodyBytes: 64 * 1024,
      limitPerMinute: 20,
      limitPerHour: 120,
    })
  ) {
    return;
  }

  const body = parseJsonBody(req.body);
  const rawText = typeof body.text === 'string' ? body.text.trim() : '';
  if (rawText.length < 2) {
    res.status(400).json({ error: 'Provide at least 2 characters of text.' });
    return;
  }

  const rawVoice = typeof body.voice === 'string' ? body.voice : 'Kore';
  const voice = normalizeGeminiVoice(rawVoice);
  const language =
    typeof body.language === 'string' && LANGUAGE_NAMES[body.language] ? body.language : 'en-US';
  const deliveryStyle =
    typeof body.deliveryStyle === 'string' ? body.deliveryStyle.slice(0, 40) : 'natural';
  const emotion = typeof body.emotion === 'string' ? body.emotion.slice(0, 40) : 'professional';
  const stability = Math.min(100, Math.max(0, Number(body.stability ?? 60)));
  const stabilityCue =
    stability >= 75
      ? 'consistent even cadence and steady pitch'
      : stability <= 35
        ? 'expressive vocal variation and natural emotional inflection'
        : 'balanced natural cadence and lifelike conversational inflection';
  const backgroundSound = sanitizeBackgroundSound(body.backgroundSound);
  const backgroundVolume = Math.min(45, Math.max(5, Number(body.backgroundVolume ?? 18)));
  const strictPrimary = body.strictPrimary === true;

  const preparedText = cleanSpeechForExpressivePrimary(rawText).slice(0, 3600);
  const hasExpressiveTags =
    /<(?:breath|laugh|chuckle|gasp|sigh)>/i.test(rawText) ||
    /\|[^|]+\|/i.test(rawText) ||
    deliveryStyle === 'storytelling' ||
    emotion === 'warm' ||
    emotion === 'excited' ||
    emotion === 'whisper' ||
    body.autoBreathing === true;

  const candidateModels = hasExpressiveTags
    ? ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
    : ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];

  let failureReason = 'no-api-key';

  // 1. Primary: Gemini TTS via server-side secret GEMINI_API_KEY
  if (process.env.GEMINI_API_KEY) {
    const audioAi = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    for (const modelName of candidateModels) {
      try {
        const interaction = await audioAi.interactions.create({
          model: modelName,
          input: [
            {
              type: 'text',
              text: preparedText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: `${deliveryStyle}, ${emotion} studio delivery, ${stabilityCue}, natural human breathing between phrases and authentic expressive micro-reactions`,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ language, voice }] },
          store: false,
        });

        const rawBase64 = interaction.output_audio?.data;
        if (rawBase64) {
          const finalBase64 =
            backgroundSound !== 'none'
              ? mixBackgroundSoundIntoWav(rawBase64, backgroundSound, backgroundVolume)
              : rawBase64;
          const buf = Buffer.from(finalBase64, 'base64');
          res.setHeader('Content-Type', 'audio/wav');
          res.setHeader('X-VocalWave-Provider', 'Primary Voice Engine');
          res.setHeader('X-VocalWave-BgMixed', backgroundSound !== 'none' ? '1' : '0');
          res.status(200).send(buf);
          return;
        }
        failureReason = 'empty-audio-payload';
      } catch (err) {
        failureReason = sanitizeFailureReason(err);
        console.warn(`[api/tts] Primary engine (${modelName}) error:`, failureReason);
      }
    }
  }

  res.setHeader('X-VocalWave-Reason', failureReason);

  // When called from VocalWave's client circuit-breaker router, return 503 so
  // Backup Engines A–D run cleanly with accurate UI status updates.
  if (strictPrimary) {
    res.status(503).json({
      error: 'Primary voice engine unavailable; failing over.',
      reason: failureReason,
    });
    return;
  }

  // Direct external API / cURL callers auto-failover seamlessly inside /api/tts
  const mp3A = await synthesizeWeilnetMp3Buffer(rawText.slice(0, 5000), language, rawVoice);
  if (mp3A) {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-VocalWave-Provider', 'Backup Engine A');
    res.setHeader('X-VocalWave-BgMixed', '0');
    res.status(200).send(mp3A);
    return;
  }

  const mp3B = await synthesizeGoogleTranslateMp3Buffer(rawText.slice(0, 5000), language);
  if (mp3B) {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-VocalWave-Provider', 'Backup Engine B');
    res.setHeader('X-VocalWave-BgMixed', '0');
    res.status(200).send(mp3B);
    return;
  }

  const mp3C = await synthesizeSoundOfTextMp3Buffer(rawText.slice(0, 5000), language);
  if (mp3C) {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-VocalWave-Provider', 'Backup Engine C');
    res.setHeader('X-VocalWave-BgMixed', '0');
    res.status(200).send(mp3C);
    return;
  }

  const resD = await synthesizeBackupDAudioBuffer(rawText.slice(0, 5000), language);
  if (resD) {
    res.setHeader('Content-Type', resD.mimeType);
    res.setHeader('X-VocalWave-Provider', 'Backup Engine D');
    res.setHeader('X-VocalWave-BgMixed', '0');
    res.status(200).send(resD.buffer);
    return;
  }

  res.status(503).json({ error: 'Voice engines temporarily busy.', reason: failureReason });
}
