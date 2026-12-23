import { GoogleGenAI } from '@google/genai';
import {
  LANGUAGE_NAMES,
  cleanSpeechForExpressivePrimary,
  concatWavBuffers,
  mixBackgroundSoundIntoWav,
  normalizeGeminiVoice,
  sanitizeBackgroundSound,
  synthesizeDialogueFallbackMp3Buffer,
  type ServerlessDialogueTurn,
} from './_lib/audioCore.js';
import {
  enforceApiGuard,
  parseJsonBody,
  sanitizeFailureReason,
  type ServerlessReqLike,
  type ServerlessResLike,
} from './_lib/security.js';

export const maxDuration = 60;

function sanitizeTurns(raw: unknown): ServerlessDialogueTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns: ServerlessDialogueTurn[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { speaker?: unknown; line?: unknown };
    const line = typeof obj.line === 'string' ? obj.line.trim().slice(0, 600) : '';
    if (!line) continue;
    const speakerStr = typeof obj.speaker === 'string' ? obj.speaker.toLowerCase() : 'elena';
    turns.push({
      speaker: speakerStr === 'marcus' ? 'Marcus' : 'Elena',
      line,
    });
    if (turns.length >= 16) break;
  }
  return turns;
}

export default async function handler(req: ServerlessReqLike, res: ServerlessResLike) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (
    !enforceApiGuard(req, res, {
      bucket: 'dialogue',
      maxBodyBytes: 512 * 1024,
      limitPerMinute: 18,
      limitPerHour: 120,
    })
  ) {
    return;
  }

  const body = parseJsonBody(req.body);
  const turns = sanitizeTurns(body.turns);
  if (turns.length < 1) {
    res.status(400).json({ error: 'Provide at least 1 dialogue turn.' });
    return;
  }

  const rawVoiceA = typeof body.voice === 'string' ? body.voice : 'Kore';
  const rawVoiceB = typeof body.secondaryVoice === 'string' ? body.secondaryVoice : 'Puck';
  const voiceA = normalizeGeminiVoice(rawVoiceA);
  const candidateB = normalizeGeminiVoice(rawVoiceB);
  const voiceB = candidateB === voiceA ? (voiceA === 'Puck' ? 'Kore' : 'Puck') : candidateB;
  const language =
    typeof body.language === 'string' && LANGUAGE_NAMES[body.language] ? body.language : 'en-US';
  const deliveryStyle =
    typeof body.deliveryStyle === 'string' ? body.deliveryStyle.slice(0, 40) : 'natural';
  const emotion = typeof body.emotion === 'string' ? body.emotion.slice(0, 40) : 'calm';
  const backgroundSound = sanitizeBackgroundSound(body.backgroundSound);
  const backgroundVolume = Math.min(45, Math.max(5, Number(body.backgroundVolume ?? 18)));

  const totalWords = turns.reduce(
    (sum, t) => sum + (t.line.trim() ? t.line.trim().split(/\s+/).length : 0),
    0
  );
  const exceedsPrimaryWordLimit = totalWords > 5000;

  let failureReason = exceedsPrimaryWordLimit ? 'exceeds-primary-word-limit' : 'no-api-key';

  // Gemini TTS: flash-lite solo turn join first, then flash multi-speaker dialogue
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

    try {
      const liteTurnWavs: Buffer[] = [];
      for (const turn of turns) {
        const turnVoice = turn.speaker === 'Marcus' ? voiceB : voiceA;
        const inter = await audioAi.interactions.create({
          model: 'gemini-3.8-flash-lite-tts',
          input: [
            {
              type: 'text',
              text: cleanSpeechForExpressivePrimary(turn.line),
              annotations: [
                {
                  type: 'speech_metadata',
                  style:
                    turn.speaker === 'Elena'
                      ? `Crisp, insightful lead host, ${deliveryStyle}, ${emotion} tone, natural human breathing`
                      : `Warm, curious co-host, ${deliveryStyle}, ${emotion} tone, natural human breathing`,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ language, voice: turnVoice }] },
          store: false,
        });
        if (!inter.output_audio?.data) {
          throw new Error('empty-audio-payload');
        }
        liteTurnWavs.push(Buffer.from(inter.output_audio.data, 'base64'));
      }
      const joined = concatWavBuffers(liteTurnWavs);
      if (joined) {
        const rawBase64 = joined.toString('base64');
        const finalBase64 =
          backgroundSound !== 'none'
            ? mixBackgroundSoundIntoWav(rawBase64, backgroundSound, backgroundVolume)
            : rawBase64;
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('X-VocalWave-Provider', 'Gemini Flash-Lite TTS (Primary)');
        res.setHeader('X-VocalWave-BgMixed', backgroundSound !== 'none' ? '1' : '0');
        res.status(200).send(Buffer.from(finalBase64, 'base64'));
        return;
      }
    } catch (err) {
      failureReason = sanitizeFailureReason(err);
      console.warn('[api/dialogue] Gemini Flash-Lite error:', failureReason);
    }

    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-tts',
        input: turns.map((turn) => ({
          type: 'text' as const,
          text: `${turn.speaker}: ${cleanSpeechForExpressivePrimary(turn.line)}`,
          annotations: [
            {
              type: 'speech_metadata' as const,
              speaker: turn.speaker,
              style:
                turn.speaker === 'Elena'
                  ? `Crisp, insightful lead host, ${deliveryStyle}, ${emotion} tone, natural human breathing and lifelike conversational inflections`
                  : `Warm, curious co-host, ${deliveryStyle}, ${emotion} tone, natural human breathing and spontaneous reactions`,
            },
          ],
        })),
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: {
            speakers: [
              { speaker: 'Elena', voice: voiceA },
              { speaker: 'Marcus', voice: voiceB },
            ],
          },
        },
        store: false,
      });

      const rawBase64 = interaction.output_audio?.data;
      if (rawBase64) {
        const finalBase64 =
          backgroundSound !== 'none'
            ? mixBackgroundSoundIntoWav(rawBase64, backgroundSound, backgroundVolume)
            : rawBase64;
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('X-VocalWave-Provider', 'Gemini Flash TTS (Primary)');
        res.setHeader('X-VocalWave-BgMixed', backgroundSound !== 'none' ? '1' : '0');
        res.status(200).send(Buffer.from(finalBase64, 'base64'));
        return;
      }
      failureReason = 'empty-audio-payload';
    } catch (err) {
      failureReason = sanitizeFailureReason(err);
      console.warn('[api/dialogue] Gemini Flash error:', failureReason);
    }
  }

  res.setHeader('X-VocalWave-Reason', failureReason);

  const fallbackMp3 = await synthesizeDialogueFallbackMp3Buffer(
    turns,
    language,
    rawVoiceA,
    rawVoiceB
  );
  if (fallbackMp3) {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-VocalWave-Provider', 'Backup Dialogue Engine');
    res.setHeader('X-VocalWave-BgMixed', '0');
    res.status(200).send(fallbackMp3);
    return;
  }

  res.status(503).json({
    error: 'Dialogue voice engines temporarily unavailable.',
    reason: failureReason,
  });
}
