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

const GEMINI_LITE_MODEL = 'gemini-3.8-flash-lite-tts';
const GEMINI_FLASH_MODEL = 'gemini-3.8-flash-tts';

export default async function handler(req: ServerlessReqLike, res: ServerlessResLike) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (
    !enforceApiGuard(req, res, {
      bucket: 'tts',
      maxBodyBytes: 512 * 1024,
      limitPerMinute: 30,
      limitPerHour: 240,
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

  const wordCount = rawText.split(/\s+/).length;
  const exceedsPrimaryWordLimit = wordCount > 5000;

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
  const preferredModel =
    body.preferredModel === GEMINI_LITE_MODEL || body.preferredModel === GEMINI_FLASH_MODEL
      ? body.preferredModel
      : undefined;

  const preparedText = cleanSpeechForExpressivePrimary(rawText).slice(0, 3600);
  const candidateModels = preferredModel
    ? [preferredModel]
    : [GEMINI_LITE_MODEL, GEMINI_FLASH_MODEL];

  let failureReason = exceedsPrimaryWordLimit ? 'exceeds-primary-word-limit' : 'no-api-key';
  let failureStatus = exceedsPrimaryWordLimit ? 400 : 503;

  // Gemini TTS: Engine 1 (gemini-3.8-flash-lite-tts) -> Engine 2 (gemini-3.8-flash-tts)
  // Do NOT run Primary Gemini engines for scripts exceeding 5,000 words.
  if (!exceedsPrimaryWordLimit && process.env.GEMINI_API_KEY) {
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
          const providerLabel =
            modelName === GEMINI_LITE_MODEL
              ? 'Gemini Flash-Lite TTS (Primary)'
              : 'Gemini Flash TTS (Primary)';
          res.setHeader('Content-Type', 'audio/wav');
          res.setHeader('X-VocalWave-Provider', providerLabel);
          res.setHeader('X-VocalWave-Model', modelName);
          res.setHeader('X-VocalWave-BgMixed', backgroundSound !== 'none' ? '1' : '0');
          res.status(200).send(buf);
          return;
        }
        failureReason = 'empty-audio-payload';
        failureStatus = 502;
      } catch (err) {
        failureReason = sanitizeFailureReason(err);
        if (failureReason === 'api-quota-exhausted') failureStatus = 429;
        else if (failureReason === 'api-permission-denied' || failureReason === 'api-key-invalid')
          failureStatus = 403;
        else failureStatus = 503;
        console.warn(`[api/tts] Gemini (${modelName}) error:`, failureReason);
      }
    }
  }

  res.setHeader('X-VocalWave-Reason', failureReason);

  // When called from VocalWave's ordered client router, return explicit error status so
  // the router advances cleanly through Kokoro -> Piper -> Backups A-D -> Browser Voice.
  if (strictPrimary) {
    res.status(failureStatus).json({
      error: 'Gemini voice engine unavailable; failing over.',
      reason: failureReason,
    });
    return;
  }

  // Direct external API / cURL callers auto-failover across free backup engines
  if (language !== 'ur-PK') {
    const mp3A = await synthesizeWeilnetMp3Buffer(rawText.slice(0, 5000), language, rawVoice);
    if (mp3A) {
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('X-VocalWave-Provider', 'Backup Engine A');
      res.setHeader('X-VocalWave-BgMixed', '0');
      res.status(200).send(mp3A);
      return;
    }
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

  if (language !== 'ur-PK') {
    const resD = await synthesizeBackupDAudioBuffer(rawText.slice(0, 5000), language);
    if (resD) {
      res.setHeader('Content-Type', resD.mimeType);
      res.setHeader('X-VocalWave-Provider', 'Backup Engine D');
      res.setHeader('X-VocalWave-BgMixed', '0');
      res.status(200).send(resD.buffer);
      return;
    }
  }

  res.status(503).json({ error: 'Voice engines temporarily busy.', reason: failureReason });
}
