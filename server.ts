import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  mixBackgroundSoundIntoWav,
  sanitizeBackgroundSound,
  type BackgroundSoundType,
} from './server/audioMixer';
import {
  buildDeterministicFallbackScript,
  generateScriptWithFreeFallback,
  synthesizeDialogueWithFreeFallback,
  synthesizeGoogleTranslateWav,
  synthesizeSpeechWithFreeFallback,
  synthesizeWeilnetWav,
} from './server/fallbackProviders';
import { cleanSpeechForExpressivePrimary } from './api/_lib/audioCore';
import { enforceApiGuard, sanitizeFailureReason } from './api/_lib/security';
import dialogueHandler from './api/dialogue';
import scriptHandler from './api/script';
import backupCHandler from './api/tts/backup-c';
import backupDHandler from './api/tts/backup-d';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const VALID_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

const LANGUAGE_NAMES: Record<string, string> = {
  'en-US': 'American English',
  'en-GB': 'British English',
  'es-ES': 'Spanish',
  'fr-FR': 'French',
  'de-DE': 'German',
  'ja-JP': 'Japanese',
  'ko-KR': 'Korean',
  'pt-BR': 'Brazilian Portuguese',
  'it-IT': 'Italian',
  'hi-IN': 'Hindi',
  'ar-XA': 'Arabic',
  'tr-TR': 'Turkish',
};

interface SynthesizeBody {
  title?: string;
  sourceText?: string;
  mode?: 'briefing' | 'verbatim' | 'dialogue';
  voice?: string;
  secondaryVoice?: string;
  language?: string;
  category?: string;
  deliveryStyle?: 'natural' | 'documentary' | 'broadcast' | 'storytelling';
  stability?: number;
  backgroundSound?: BackgroundSoundType;
  backgroundVolume?: number;
  style?: string;
  targetMinutes?: number;
}

interface DialogueTurn {
  speaker: string;
  line: string;
}

function cleanPlainTextForSpeech(input: string, preserveVocalTags = false): string {
  const withoutBlocks = input
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^#{1,6}\s+/gm, '');

  const cleaned = preserveVocalTags
    ? withoutBlocks.replace(/[*_~]+/g, ' ')
    : withoutBlocks.replace(/[*_~>-]{1,3}/g, ' ');

  return cleaned.replace(/\s+/g, ' ').trim();
}

function deriveFallbackTitle(text: string): string {
  const firstSentence = text.split(/[.!?\n]/)[0]?.trim() || 'Audio Briefing';
  const words = firstSentence.split(/\s+/).slice(0, 6);
  return words.join(' ') || 'Audio Briefing';
}

function parseTaggedSections(raw: string): {
  title: string;
  summary: string;
  takeaways: string[];
  body: string;
} {
  const titleMatch = raw.match(/TITLE:\s*(.+)/i);
  const summaryMatch = raw.match(/SUMMARY:\s*(.+)/i);
  const takeawaysBlock = raw.match(/TAKEAWAYS:\s*([\s\S]*?)(?=\nSCRIPT:|\nDIALOGUE:|$)/i);
  const bodyMatch = raw.match(/(?:SCRIPT|DIALOGUE):\s*([\s\S]*)$/i);

  const title = titleMatch ? titleMatch[1].trim() : '';
  const summary = summaryMatch ? summaryMatch[1].trim() : '';
  const takeaways = takeawaysBlock
    ? takeawaysBlock[1]
        .split('\n')
        .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, 4)
    : [];
  const body = bodyMatch ? bodyMatch[1].trim() : raw.trim();

  return { title, summary, takeaways, body };
}

function parseDialogueTurns(raw: string): DialogueTurn[] {
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const turns: DialogueTurn[] = [];
  for (const line of lines) {
    const match = line.match(/^(Elena|Marcus)\s*:\s*(.+)$/i);
    if (match) {
      turns.push({
        speaker: match[1].toLowerCase() === 'marcus' ? 'Marcus' : 'Elena',
        line: match[2].trim(),
      });
    } else if (turns.length > 0) {
      turns[turns.length - 1].line += ' ' + line;
    }
  }
  return turns.slice(0, 12);
}

function readWavDurationSeconds(wavBase64: string): number {
  try {
    const buf = Buffer.from(wavBase64, 'base64');
    if (buf.length < 44) return 0;
    const byteRate = buf.readUInt32LE(28);
    let offset = 12;
    while (offset + 8 <= buf.length) {
      const chunkId = buf.toString('ascii', offset, offset + 4);
      const chunkSize = buf.readUInt32LE(offset + 4);
      if (chunkId === 'data' && byteRate > 0) {
        return Math.max(1, Math.round((chunkSize / byteRate) * 10) / 10);
      }
      offset += 8 + chunkSize;
    }
    if (byteRate > 0) {
      return Math.max(1, Math.round(((buf.length - 44) / byteRate) * 10) / 10);
    }
  } catch {
    // ignore malformed header
  }
  return 0;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const statusMatch = raw.match(/\b(400|401|403|404|429|500|503)\b/);
  const status = statusMatch ? Number(statusMatch[1]) : 500;

  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || status === 403) {
    return {
      status: 403,
      message: 'Gemini API key is missing or unauthorized. Check Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return {
      status: 429,
      message: 'Gemini API rate limit reached. Wait a moment and retry.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: raw || 'Failed to synthesize audio briefing.',
  };
}

async function generateTextWithFallback(params: {
  systemInstruction?: string;
  prompt: string;
  fallbackSource: string;
  fallbackMode: 'briefing' | 'verbatim' | 'dialogue';
  approxWords: number;
}): Promise<string> {
  if (process.env.GEMINI_API_KEY) {
    try {
      const res = await ai.interactions.create({
        model: 'gemini-helium',
        ...(params.systemInstruction ? { system_instruction: params.systemInstruction } : {}),
        input: params.prompt,
        generation_config: { thinking_level: 'minimal' },
        store: false,
      });
      if (res.output_text?.trim()) {
        return res.output_text;
      }
    } catch (err) {
      console.warn('Gemini text failed, falling back to free internet API:', err instanceof Error ? err.message : err);
    }
  }

  const freeText = await generateScriptWithFreeFallback(
    params.systemInstruction || 'You are a concise studio voiceover script editor.',
    params.prompt
  );
  if (freeText) {
    return freeText;
  }

  return buildDeterministicFallbackScript(
    params.fallbackSource,
    params.fallbackMode,
    params.approxWords
  );
}

async function synthesizeSoloAudioWithFallback(params: {
  text: string;
  style: string;
  language: string;
  voice: string;
}): Promise<string> {
  if (process.env.GEMINI_API_KEY) {
    try {
      const ttsInteraction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: params.text,
            annotations: [{ type: 'speech_metadata', style: params.style }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: params.language, voice: params.voice }],
        },
        store: false,
      });
      if (ttsInteraction.output_audio?.data) {
        return ttsInteraction.output_audio.data;
      }
    } catch (err) {
      console.warn('Gemini solo TTS failed, falling back to free internet TTS:', err instanceof Error ? err.message : err);
    }
  }

  return synthesizeSpeechWithFreeFallback(params.text, params.language, params.voice);
}

async function synthesizeDialogueAudioWithFallback(params: {
  turns: DialogueTurn[];
  language: string;
  voice: string;
  secondaryVoice: string;
}): Promise<string> {
  if (process.env.GEMINI_API_KEY) {
    try {
      const ttsInteraction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-tts',
        input: params.turns.map((turn) => ({
          type: 'text' as const,
          text: `${turn.speaker}: ${turn.line}`,
          annotations: [
            {
              type: 'speech_metadata' as const,
              speaker: turn.speaker,
              style:
                turn.speaker === 'Elena'
                  ? 'Crisp, insightful lead host'
                  : 'Warm, curious co-host',
            },
          ],
        })),
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: {
            speakers: [
              { speaker: 'Elena', voice: params.voice },
              { speaker: 'Marcus', voice: params.secondaryVoice },
            ],
          },
        },
        store: false,
      });
      if (ttsInteraction.output_audio?.data) {
        return ttsInteraction.output_audio.data;
      }
    } catch (err) {
      console.warn('Gemini dialogue TTS failed, falling back to free internet TTS:', err instanceof Error ? err.message : err);
    }
  }

  return synthesizeDialogueWithFreeFallback(
    params.turns,
    params.language,
    params.voice,
    params.secondaryVoice
  );
}

async function runBriefingPipeline(
  body: SynthesizeBody,
  onProgress?: (step: number, label: string, detail: string) => void
) {
  const rawText = typeof body.sourceText === 'string' ? body.sourceText.trim() : '';
  if (rawText.length < 5) {
    throw Object.assign(new Error('Please enter at least 5 characters of text or script.'), {
      statusCode: 400,
    });
  }

  const mode = body.mode === 'verbatim' || body.mode === 'dialogue' ? body.mode : 'briefing';
  const voice = body.voice && VALID_VOICES.has(body.voice) ? body.voice : 'Kore';
  const secondaryVoice =
    body.secondaryVoice && VALID_VOICES.has(body.secondaryVoice) && body.secondaryVoice !== voice
      ? body.secondaryVoice
      : voice === 'Puck'
        ? 'Kore'
        : 'Puck';
  const language = body.language && LANGUAGE_NAMES[body.language] ? body.language : 'en-US';
  const languageName = LANGUAGE_NAMES[language];
  const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'Notes';
  const targetMinutes = Math.min(5, Math.max(1, Number(body.targetMinutes || 2)));
  const backgroundSound = sanitizeBackgroundSound(body.backgroundSound);
  const backgroundVolume = Math.min(45, Math.max(5, Number(body.backgroundVolume ?? 18)));
  const deliveryMap: Record<string, string> = {
    natural: 'Natural, balanced, warm studio voiceover narrator',
    documentary: 'Calm, authoritative documentary narrator with measured pacing',
    broadcast: 'Crisp, upbeat broadcast anchor with clear articulation',
    storytelling: 'Expressive, engaging storyteller with dynamic phrasing',
  };
  const stability = Math.min(100, Math.max(0, Number(body.stability ?? 65)));
  const stabilityCue =
    stability >= 75
      ? 'consistent even cadence and steady pitch'
      : stability <= 35
        ? 'expressive vocal variation and natural emotional inflection'
        : 'balanced natural cadence';
  const baseStyle =
    typeof body.style === 'string' && body.style.trim()
      ? body.style.trim()
      : deliveryMap[body.deliveryStyle || 'natural'] || deliveryMap.natural;
  const style = `${baseStyle}, ${stabilityCue}`;
  const providedTitle = typeof body.title === 'string' ? body.title.trim() : '';

  const trimmedSource = rawText.slice(0, 35000);

  let finalTitle = providedTitle || deriveFallbackTitle(trimmedSource);
  let summary = '';
  let keyTakeaways: string[] = [];
  let scriptText = '';
  let dialogueTurns: DialogueTurn[] = [];
  let audioBase64 = '';

  onProgress?.(1, 'Analyzing content', `Preparing script for ${languageName}...`);

  if (mode === 'verbatim') {
    const cleaned = cleanPlainTextForSpeech(trimmedSource, true).slice(0, 3600);
    scriptText = cleaned;

    // If non-English selected, briefly translate/adapt verbatim prose into target language
    if (!language.startsWith('en-')) {
      onProgress?.(2, 'Translating prose', `Adapting text into natural ${languageName}...`);
      const transText = await generateTextWithFallback({
        prompt: `Translate and adapt the following text into natural spoken ${languageName} while preserving all details. Output exact tags:\nTITLE: <title in ${languageName}>\nSUMMARY: <1-sentence summary in ${languageName}>\nTAKEAWAYS:\n- <point 1 in ${languageName}>\n- <point 2 in ${languageName}>\nSCRIPT:\n<full translated spoken text in ${languageName}>\n\nTEXT:\n${cleaned}`,
        fallbackSource: cleaned,
        fallbackMode: 'verbatim',
        approxWords: 220,
      });
      const parsed = parseTaggedSections(transText);
      finalTitle = providedTitle || parsed.title || finalTitle;
      summary = parsed.summary;
      keyTakeaways = parsed.takeaways;
      scriptText = cleanPlainTextForSpeech(parsed.body || cleaned, true);

      onProgress?.(3, 'Generating voice audio', `Synthesizing ${voice} speech in ${languageName}...`);
      audioBase64 = await synthesizeSoloAudioWithFallback({
        text: scriptText,
        style,
        language,
        voice,
      });
    } else {
      onProgress?.(2, 'Extracting notes & synthesizing', `Generating ${voice} audio in ${languageName}...`);
      const [metaText, soloAudio] = await Promise.all([
        generateTextWithFallback({
          prompt: `Extract a short title, a 1-sentence summary, and up to 3 takeaways in ${languageName} using exact labels:\nTITLE: <title>\nSUMMARY: <summary>\nTAKEAWAYS:\n- <point 1>\n- <point 2>\n\nTEXT:\n${cleaned.slice(0, 4000)}`,
          fallbackSource: cleaned,
          fallbackMode: 'verbatim',
          approxWords: 150,
        }).catch(() => ''),
        synthesizeSoloAudioWithFallback({
          text: cleaned,
          style,
          language,
          voice,
        }),
      ]);

      if (metaText) {
        const parsed = parseTaggedSections(metaText);
        finalTitle = providedTitle || parsed.title || finalTitle;
        summary = parsed.summary;
        keyTakeaways = parsed.takeaways;
      }
      onProgress?.(3, 'Finalizing audio stream', 'Encoding studio WAV buffer...');
      audioBase64 = soloAudio;
    }
  } else if (mode === 'briefing') {
    const approxWords = Math.min(420, targetMinutes * 125);
    onProgress?.(2, 'Writing spoken script', `Crafting ${targetMinutes}-min ${languageName} briefing...`);
    const scriptOutput = await generateTextWithFallback({
      systemInstruction: `Adapt articles and research notes into natural spoken audio briefings in ${languageName}. Write clean conversational prose meant to be heard: no markdown, no URLs, smooth transitions.`,
      prompt: `Adapt the source below into a ~${approxWords}-word single-narrator spoken briefing in ${languageName}. Output using this exact format:\nTITLE: <3 to 8 word title in ${languageName}>\nSUMMARY: <one sentence summary in ${languageName}>\nTAKEAWAYS:\n- <takeaway 1 in ${languageName}>\n- <takeaway 2 in ${languageName}>\n- <takeaway 3 in ${languageName}>\nSCRIPT:\n<the full spoken narration prose in ${languageName}>\n\nSOURCE:\n${trimmedSource}`,
      fallbackSource: trimmedSource,
      fallbackMode: 'briefing',
      approxWords,
    });

    const parsed = parseTaggedSections(scriptOutput);
    finalTitle = providedTitle || parsed.title || finalTitle;
    summary = parsed.summary;
    keyTakeaways = parsed.takeaways;
    scriptText = cleanPlainTextForSpeech(parsed.body || trimmedSource.slice(0, 2000));

    onProgress?.(3, 'Generating voice audio', `Synthesizing ${voice} narration (${languageName})...`);
    audioBase64 = await synthesizeSoloAudioWithFallback({
      text: scriptText,
      style,
      language,
      voice,
    });
  } else {
    const approxWords = Math.min(420, targetMinutes * 130);
    onProgress?.(2, 'Writing two-host dialogue', `Scripting Elena & Marcus in ${languageName}...`);
    const dialogueOutput = await generateTextWithFallback({
      systemInstruction: `Turn articles and research notes into a crisp two-host audio briefing in ${languageName} between Elena and Marcus. Keep speaker labels literally "Elena:" and "Marcus:". Use natural spoken turns with occasional conversational markers like |yeah| or <breath> where natural. No markdown or URLs.`,
      prompt: `Adapt the source below into a ~${approxWords}-word two-host briefing (6 to 10 alternating turns) in ${languageName}. Output using this exact format:\nTITLE: <3 to 8 word title in ${languageName}>\nSUMMARY: <one sentence summary in ${languageName}>\nTAKEAWAYS:\n- <takeaway 1 in ${languageName}>\n- <takeaway 2 in ${languageName}>\nDIALOGUE:\nElena: <line in ${languageName}>\nMarcus: <line in ${languageName}>\n\nSOURCE:\n${trimmedSource}`,
      fallbackSource: trimmedSource,
      fallbackMode: 'dialogue',
      approxWords,
    });

    const parsed = parseTaggedSections(dialogueOutput);
    finalTitle = providedTitle || parsed.title || finalTitle;
    summary = parsed.summary;
    keyTakeaways = parsed.takeaways;
    dialogueTurns = parseDialogueTurns(parsed.body);

    if (dialogueTurns.length === 0) {
      dialogueTurns = [
        { speaker: 'Elena', line: cleanPlainTextForSpeech(trimmedSource).slice(0, 900) },
      ];
    }
    scriptText = dialogueTurns.map((t) => `${t.speaker}: ${t.line}`).join('\n\n');

    onProgress?.(
      3,
      'Synthesizing studio podcast',
      `Recording ${voice} & ${secondaryVoice} (${languageName})...`
    );
    audioBase64 = await synthesizeDialogueAudioWithFallback({
      turns: dialogueTurns,
      language,
      voice,
      secondaryVoice,
    });
  }

  if (!audioBase64) {
    throw Object.assign(new Error('Gemini TTS returned no audio payload. Please retry.'), {
      statusCode: 502,
    });
  }

  if (backgroundSound !== 'none') {
    audioBase64 = mixBackgroundSoundIntoWav(audioBase64, backgroundSound, backgroundVolume);
  }

  const wavBuffer = Buffer.from(audioBase64, 'base64');
  const durationSec = readWavDurationSeconds(audioBase64);

  return {
    title: finalTitle,
    summary,
    keyTakeaways,
    scriptText,
    turns: dialogueTurns,
    mode,
    voice,
    secondaryVoice: mode === 'dialogue' ? secondaryVoice : undefined,
    language,
    category,
    backgroundSound,
    backgroundVolume,
    audioBase64,
    mimeType: 'audio/wav',
    durationSec,
    byteLength: wavBuffer.length,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  const voicePreviewCache = new Map<string, string>();
  const PREVIEW_LINES: Record<string, string> = {
    'en-US': 'Hello, I am ready to narrate your next briefing in clear studio quality.',
    'en-GB': 'Good day, I am ready to narrate your next briefing with clarity and pace.',
    'es-ES': 'Hola, estoy listo para narrar tu próximo resumen con calidad de estudio.',
    'fr-FR': 'Bonjour, je suis prêt à raconter votre prochain résumé avec clarté.',
    'de-DE': 'Hallo, ich bin bereit, Ihr nächstes Briefing klar und präzise vorzulesen.',
    'ja-JP': 'こんにちは。次のブリーフィングをクリアな音声でお届けします。',
    'ko-KR': '안녕하세요. 다음 브리핑을 선명한 스튜디오 음질로 들려드리겠습니다.',
    'pt-BR': 'Olá, estou pronto para narrar o seu próximo resumo com clareza.',
    'it-IT': 'Ciao, sono pronto a narrare il tuo prossimo briefing con qualità da studio.',
    'hi-IN': 'नमस्ते, मैं आपकी अगली ऑडियो ब्रीफिंग स्पष्ट आवाज़ में सुनाने के लिए तैयार हूँ।',
    'ar-XA': 'مرحبًا، أنا جاهز لسرد ملخصك القادم بجودة صوتية واضحة.',
    'tr-TR': 'Merhaba, bir sonraki özetinizi net stüdyo kalitesinde seslendirmeye hazırım.',
  };

  app.get('/robots.txt', (req, res) => {
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${baseUrl}/sitemap.xml\n`
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const routes = [
      { path: '/', priority: '1.0', changefreq: 'weekly' },
      { path: '/studio', priority: '0.95', changefreq: 'weekly' },
      { path: '/voiceovers', priority: '0.9', changefreq: 'weekly' },
      { path: '/library', priority: '0.8', changefreq: 'weekly' },
      { path: '/voices', priority: '0.8', changefreq: 'weekly' },
      { path: '/documentation', priority: '0.7', changefreq: 'monthly' },
      { path: '/policy', priority: '0.4', changefreq: 'monthly' },
      { path: '/support', priority: '0.6', changefreq: 'monthly' },
      { path: '/dev', priority: '0.5', changefreq: 'monthly' },
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${routes
      .map(
        (r) =>
          `  <url>\n    <loc>${baseUrl}${r.path}</loc>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>`
      )
      .join('\n')}\n</urlset>\n`;
    res.type('application/xml').send(xml);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
      freeFallbacksEnabled: true,
      runtime: 'express',
      endpoints: [
        '/api/tts',
        '/api/dialogue',
        '/api/script',
        '/api/tts/backup-a',
        '/api/tts/backup-b',
        '/api/tts/backup-c',
        '/api/tts/backup-d',
      ],
    });
  });

  app.post('/api/voice/preview', async (req, res) => {
    try {
      const voice = req.body?.voice && VALID_VOICES.has(req.body.voice) ? req.body.voice : 'Kore';
      const language =
        req.body?.language && LANGUAGE_NAMES[req.body.language] ? req.body.language : 'en-US';
      const deliveryStyle =
        typeof req.body?.deliveryStyle === 'string' ? req.body.deliveryStyle : 'natural';
      const backgroundSound = sanitizeBackgroundSound(req.body?.backgroundSound);
      const backgroundVolume = Math.min(45, Math.max(5, Number(req.body?.backgroundVolume ?? 18)));
      const baseCacheKey = `${voice}:${language}:${deliveryStyle}`;

      let rawVoiceBase64 = voicePreviewCache.get(baseCacheKey);
      if (!rawVoiceBase64) {
        const line = PREVIEW_LINES[language] || PREVIEW_LINES['en-US'];
        rawVoiceBase64 = await synthesizeSoloAudioWithFallback({
          text: line,
          style: `${deliveryStyle} studio voice audition`,
          language,
          voice,
        });
        if (!rawVoiceBase64) {
          res.status(502).json({ error: 'Voice audition audio unavailable.' });
          return;
        }
        voicePreviewCache.set(baseCacheKey, rawVoiceBase64);
      }

      const audioBase64 =
        backgroundSound !== 'none'
          ? mixBackgroundSoundIntoWav(rawVoiceBase64, backgroundSound, backgroundVolume)
          : rawVoiceBase64;

      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // =========================================================================
  // Ordered Waterfall TTS Endpoints (Primary Engine, Backup A, Backup B)
  // =========================================================================

  app.post('/api/tts', async (req, res) => {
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

    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (text.length < 2) {
        res.status(400).json({ error: 'Provide at least 2 characters of script.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.setHeader('X-VocalWave-Reason', 'no-api-key');
        res.status(503).json({ error: 'Primary voice engine unavailable; failing over.' });
        return;
      }

      const voice = req.body?.voice && VALID_VOICES.has(req.body.voice) ? req.body.voice : 'Kore';
      const language =
        req.body?.language && LANGUAGE_NAMES[req.body.language] ? req.body.language : 'en-US';
      const deliveryStyle =
        typeof req.body?.deliveryStyle === 'string' ? req.body.deliveryStyle : 'natural';
      const emotion = typeof req.body?.emotion === 'string' ? req.body.emotion : 'professional';
      const stability = Math.min(100, Math.max(0, Number(req.body?.stability ?? 60)));
      const stabilityCue =
        stability >= 75
          ? 'consistent even cadence and steady pitch'
          : stability <= 35
            ? 'expressive vocal variation and natural emotional inflection'
            : 'balanced natural cadence and lifelike conversational inflection';
      const backgroundSound = sanitizeBackgroundSound(req.body?.backgroundSound);
      const backgroundVolume = Math.min(45, Math.max(5, Number(req.body?.backgroundVolume ?? 18)));

      const preparedText = cleanSpeechForExpressivePrimary(cleanPlainTextForSpeech(text, true)).slice(0, 3600);
      const hasExpressiveTags =
        /<(?:breath|laugh|chuckle|gasp|sigh)>/i.test(text) ||
        /\|[^|]+\|/i.test(text) ||
        deliveryStyle === 'storytelling' ||
        emotion === 'warm' ||
        emotion === 'excited' ||
        emotion === 'whisper' ||
        req.body?.autoBreathing === true;

      const candidateModels = hasExpressiveTags
        ? ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
        : ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];

      let rawBase64: string | undefined;
      let lastModelErr: unknown = null;

      for (const modelName of candidateModels) {
        try {
          const ttsInteraction = await audioAi.interactions.create({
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
          if (ttsInteraction.output_audio?.data) {
            rawBase64 = ttsInteraction.output_audio.data;
            break;
          }
        } catch (modelErr) {
          lastModelErr = modelErr;
        }
      }

      if (!rawBase64) {
        if (lastModelErr) throw lastModelErr;
        res.setHeader('X-VocalWave-Reason', 'empty-audio-payload');
        res.status(502).json({ error: 'Empty audio from primary engine.' });
        return;
      }

      const finalBase64 =
        backgroundSound !== 'none'
          ? mixBackgroundSoundIntoWav(rawBase64, backgroundSound, backgroundVolume)
          : rawBase64;
      const wavBuffer = Buffer.from(finalBase64, 'base64');
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('X-VocalWave-Provider', 'Primary Voice Engine');
      res.setHeader('X-VocalWave-BgMixed', backgroundSound !== 'none' ? '1' : '0');
      res.status(200).send(wavBuffer);
    } catch (err) {
      res.setHeader('X-VocalWave-Reason', sanitizeFailureReason(err));
      const formatted = formatGeminiError(err);
      res.status(formatted.status >= 400 ? formatted.status : 503).json({ error: formatted.message });
    }
  });

  app.post('/api/dialogue', async (req, res) => {
    await dialogueHandler(req, res);
  });

  app.post('/api/script', async (req, res) => {
    await scriptHandler(req, res);
  });

  app.post('/api/tts/backup-a', async (req, res) => {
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

    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (text.length < 2) {
        res.status(400).json({ error: 'Provide at least 2 characters of script.' });
        return;
      }
      const voice = typeof req.body?.voice === 'string' ? req.body.voice : 'Kore';
      const language =
        req.body?.language && LANGUAGE_NAMES[req.body.language] ? req.body.language : 'en-US';
      const backgroundSound = sanitizeBackgroundSound(req.body?.backgroundSound);
      const backgroundVolume = Math.min(45, Math.max(5, Number(req.body?.backgroundVolume ?? 18)));

      let wavBase64 = await synthesizeWeilnetWav(text.slice(0, 2400), language, voice);
      if (backgroundSound !== 'none') {
        wavBase64 = mixBackgroundSoundIntoWav(wavBase64, backgroundSound, backgroundVolume);
      }

      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('X-VocalWave-Provider', 'Backup Engine A');
      res.setHeader('X-VocalWave-BgMixed', backgroundSound !== 'none' ? '1' : '0');
      res.status(200).send(Buffer.from(wavBase64, 'base64'));
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Backup Engine A busy.' });
    }
  });

  app.post('/api/tts/backup-b', async (req, res) => {
    if (
      !enforceApiGuard(req, res, {
        bucket: 'tts-backup-b',
        maxBodyBytes: 64 * 1024,
        limitPerMinute: 24,
        limitPerHour: 160,
      })
    ) {
      return;
    }

    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (text.length < 2) {
        res.status(400).json({ error: 'Provide at least 2 characters of script.' });
        return;
      }
      const language =
        req.body?.language && LANGUAGE_NAMES[req.body.language] ? req.body.language : 'en-US';
      const backgroundSound = sanitizeBackgroundSound(req.body?.backgroundSound);
      const backgroundVolume = Math.min(45, Math.max(5, Number(req.body?.backgroundVolume ?? 18)));

      let wavBase64 = await synthesizeGoogleTranslateWav(text.slice(0, 2400), language);
      if (backgroundSound !== 'none') {
        wavBase64 = mixBackgroundSoundIntoWav(wavBase64, backgroundSound, backgroundVolume);
      }

      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('X-VocalWave-Provider', 'Backup Engine B');
      res.setHeader('X-VocalWave-BgMixed', backgroundSound !== 'none' ? '1' : '0');
      res.status(200).send(Buffer.from(wavBase64, 'base64'));
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Backup Engine B busy.' });
    }
  });

  app.post('/api/tts/backup-c', async (req, res) => {
    await backupCHandler(req, res);
  });

  app.post('/api/tts/backup-d', async (req, res) => {
    await backupDHandler(req, res);
  });

  app.post('/api/briefing/synthesize', async (req, res) => {
    try {
      const result = await runBriefingPipeline(req.body as SynthesizeBody);
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      const code = (err as { statusCode?: number })?.statusCode || formatted.status;
      console.error('Briefing synthesis error:', err);
      res.status(code).json({ error: formatted.message });
    }
  });

  app.post('/api/briefing/synthesize-stream', async (req, res) => {

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(payload)}\n`);
      }
    };

    try {
      const result = await runBriefingPipeline(req.body as SynthesizeBody, (step, label, detail) => {
        writeEvent({ type: 'progress', step, label, detail });
      });
      writeEvent({ type: 'progress', step: 4, label: 'Saving offline audio', detail: 'Caching WAV in local storage...' });
      writeEvent({ type: 'complete', data: result });
      res.end();
    } catch (err) {
      const formatted = formatGeminiError(err);
      console.error('Briefing stream synthesis error:', err);
      writeEvent({ type: 'error', error: formatted.message });
      res.end();
    }
  });

  app.get('/sitemaps.xml', (_req, res) => {
    res.redirect(301, '/sitemap.xml');
  });

  app.all('/api/*', (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.path}`,
    });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VocalWave server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
