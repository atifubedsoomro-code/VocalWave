import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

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
  style?: string;
  targetMinutes?: number;
}

interface DialogueTurn {
  speaker: string;
  line: string;
}

function cleanPlainTextForSpeech(input: string): string {
  return input
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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

async function runBriefingPipeline(
  body: SynthesizeBody,
  onProgress?: (step: number, label: string, detail: string) => void
) {
  const rawText = typeof body.sourceText === 'string' ? body.sourceText.trim() : '';
  if (rawText.length < 20) {
    throw Object.assign(new Error('Please paste at least 20 characters of an article or notes.'), {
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
  const deliveryMap: Record<string, string> = {
    natural: 'Natural, balanced, warm studio briefing narrator',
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

  onProgress?.(1, 'Analyzing content', `Preparing source text for ${languageName}...`);

  if (mode === 'verbatim') {
    const cleaned = cleanPlainTextForSpeech(trimmedSource).slice(0, 3600);
    scriptText = cleaned;

    // If non-English selected, briefly translate/adapt verbatim prose into target language
    if (!language.startsWith('en-')) {
      onProgress?.(2, 'Translating prose', `Adapting text into natural ${languageName}...`);
      const transRes = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Translate and adapt the following text into natural spoken ${languageName} while preserving all details. Output exact tags:\nTITLE: <title in ${languageName}>\nSUMMARY: <1-sentence summary in ${languageName}>\nTAKEAWAYS:\n- <point 1 in ${languageName}>\n- <point 2 in ${languageName}>\nSCRIPT:\n<full translated spoken text in ${languageName}>\n\nTEXT:\n${cleaned}`,
        generation_config: { thinking_level: 'minimal' },
        store: false,
      });
      const parsed = parseTaggedSections(transRes.output_text || '');
      finalTitle = providedTitle || parsed.title || finalTitle;
      summary = parsed.summary;
      keyTakeaways = parsed.takeaways;
      scriptText = cleanPlainTextForSpeech(parsed.body || cleaned);

      onProgress?.(3, 'Generating voice audio', `Synthesizing ${voice} speech in ${languageName}...`);
      const ttsRes = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: scriptText,
            annotations: [{ type: 'speech_metadata', style }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language, voice }],
        },
        store: false,
      });
      audioBase64 = ttsRes.output_audio?.data || '';
    } else {
      onProgress?.(2, 'Extracting notes & synthesizing', `Generating ${voice} audio in ${languageName}...`);
      const [metaRes, ttsRes] = await Promise.all([
        ai.interactions
          .create({
            model: 'gemini-helium',
            input: `Extract a short title, a 1-sentence summary, and up to 3 takeaways in ${languageName} using exact labels:\nTITLE: <title>\nSUMMARY: <summary>\nTAKEAWAYS:\n- <point 1>\n- <point 2>\n\nTEXT:\n${cleaned.slice(0, 4000)}`,
            generation_config: { thinking_level: 'minimal' },
            store: false,
          })
          .catch(() => null),
        audioAi.interactions.create({
          model: 'gemini-3.8-flash-lite-tts',
          input: [
            {
              type: 'text',
              text: cleaned,
              annotations: [{ type: 'speech_metadata', style }],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ language, voice }],
          },
          store: false,
        }),
      ]);

      if (metaRes?.output_text) {
        const parsed = parseTaggedSections(metaRes.output_text);
        finalTitle = providedTitle || parsed.title || finalTitle;
        summary = parsed.summary;
        keyTakeaways = parsed.takeaways;
      }
      onProgress?.(3, 'Finalizing audio stream', 'Encoding studio WAV buffer...');
      audioBase64 = ttsRes.output_audio?.data || '';
    }
  } else if (mode === 'briefing') {
    const approxWords = Math.min(420, targetMinutes * 125);
    onProgress?.(2, 'Writing spoken script', `Crafting ${targetMinutes}-min ${languageName} briefing...`);
    const scriptInteraction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `Adapt articles and research notes into natural spoken audio briefings in ${languageName}. Write clean conversational prose meant to be heard: no markdown, no URLs, smooth transitions.`,
      input: `Adapt the source below into a ~${approxWords}-word single-narrator spoken briefing in ${languageName}. Output using this exact format:\nTITLE: <3 to 8 word title in ${languageName}>\nSUMMARY: <one sentence summary in ${languageName}>\nTAKEAWAYS:\n- <takeaway 1 in ${languageName}>\n- <takeaway 2 in ${languageName}>\n- <takeaway 3 in ${languageName}>\nSCRIPT:\n<the full spoken narration prose in ${languageName}>\n\nSOURCE:\n${trimmedSource}`,
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });

    const parsed = parseTaggedSections(scriptInteraction.output_text || '');
    finalTitle = providedTitle || parsed.title || finalTitle;
    summary = parsed.summary;
    keyTakeaways = parsed.takeaways;
    scriptText = cleanPlainTextForSpeech(parsed.body || trimmedSource.slice(0, 2000));

    onProgress?.(3, 'Generating voice audio', `Synthesizing ${voice} narration (${languageName})...`);
    const ttsInteraction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: scriptText,
          annotations: [{ type: 'speech_metadata', style }],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [{ language, voice }],
      },
      store: false,
    });
    audioBase64 = ttsInteraction.output_audio?.data || '';
  } else {
    const approxWords = Math.min(420, targetMinutes * 130);
    onProgress?.(2, 'Writing two-host dialogue', `Scripting Elena & Marcus in ${languageName}...`);
    const dialogueInteraction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `Turn articles and research notes into a crisp two-host audio briefing in ${languageName} between Elena and Marcus. Keep speaker labels literally "Elena:" and "Marcus:". Use natural spoken turns with occasional conversational markers like |yeah| or <breath> where natural. No markdown or URLs.`,
      input: `Adapt the source below into a ~${approxWords}-word two-host briefing (6 to 10 alternating turns) in ${languageName}. Output using this exact format:\nTITLE: <3 to 8 word title in ${languageName}>\nSUMMARY: <one sentence summary in ${languageName}>\nTAKEAWAYS:\n- <takeaway 1 in ${languageName}>\n- <takeaway 2 in ${languageName}>\nDIALOGUE:\nElena: <line in ${languageName}>\nMarcus: <line in ${languageName}>\n\nSOURCE:\n${trimmedSource}`,
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });

    const parsed = parseTaggedSections(dialogueInteraction.output_text || '');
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
    const ttsInteraction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-tts',
      input: dialogueTurns.map((turn) => ({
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
            { speaker: 'Elena', voice },
            { speaker: 'Marcus', voice: secondaryVoice },
          ],
        },
      },
      store: false,
    });
    audioBase64 = ttsInteraction.output_audio?.data || '';
  }

  if (!audioBase64) {
    throw Object.assign(new Error('Gemini TTS returned no audio payload. Please retry.'), {
      statusCode: 502,
    });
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
      { path: '/create', priority: '0.9', changefreq: 'weekly' },
      { path: '/playlist', priority: '0.8', changefreq: 'weekly' },
      { path: '/offline', priority: '0.7', changefreq: 'weekly' },
      { path: '/export', priority: '0.7', changefreq: 'weekly' },
      { path: '/privacy', priority: '0.5', changefreq: 'monthly' },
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
    res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/voice/preview', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'GEMINI_API_KEY is not configured.' });
        return;
      }
      const voice = req.body?.voice && VALID_VOICES.has(req.body.voice) ? req.body.voice : 'Kore';
      const language =
        req.body?.language && LANGUAGE_NAMES[req.body.language] ? req.body.language : 'en-US';
      const deliveryStyle =
        typeof req.body?.deliveryStyle === 'string' ? req.body.deliveryStyle : 'natural';
      const cacheKey = `${voice}:${language}:${deliveryStyle}`;

      const cached = voicePreviewCache.get(cacheKey);
      if (cached) {
        res.json({ audioBase64: cached, mimeType: 'audio/wav' });
        return;
      }

      const line = PREVIEW_LINES[language] || PREVIEW_LINES['en-US'];
      const ttsRes = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: line,
            annotations: [{ type: 'speech_metadata', style: `${deliveryStyle} studio voice audition` }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language, voice }],
        },
        store: false,
      });

      const audioBase64 = ttsRes.output_audio?.data || '';
      if (!audioBase64) {
        res.status(502).json({ error: 'Voice audition audio unavailable.' });
        return;
      }
      voicePreviewCache.set(cacheKey, audioBase64);
      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/briefing/synthesize', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.',
        });
        return;
      }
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
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.',
      });
      return;
    }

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
